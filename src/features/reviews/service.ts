/**
 * Reviews (docs/features/reviews-journal-focus.md). Saving a review:
 *  1. upserts the row of its period (one per type and period; editing later is allowed);
 *  2. pays the review XP once per period (gamification §1.5) — the row keeps the event id;
 *  3. writes the Markdown (docs/obsidian.md): the daily review as a section of the day's note,
 *     weekly / monthly ones as a section of `Journal/Weekly/YYYY-Www.md` / `Journal/Monthly/YYYY-MM.md`.
 *     A failed write never undoes the save; the review is reported as saved without a note.
 */
import type { Repositories } from '@/db/instance';
import type { Review, Top3Item } from '@/db/repositories/reviewsRepo';
import {
  extractSection,
  parseReviewSection,
  renderReviewSection,
  upsertSection,
} from '@/domain/reviews/markdown';
import {
  monthLabel,
  reviewPeriod,
  weekLabel,
  type ReviewPeriod,
  type ReviewType,
} from '@/domain/reviews/periods';
import { customText, questionsForAnswers, reviewQuestions } from '@/domain/reviews/questions';
import type { Settings } from '@/domain/settings/schema';
import { getLogicalDate, type Clock, type LogicalDate } from '@/domain/time';
import type { DomainEventMap, EventBus } from '@/services/bus';
import { announceAward, awardProfileXp } from '../gamification/award';
import { loadReviewSummary, type ReviewSummary } from './load';

export type Translate = (key: string, options?: Record<string, unknown>) => string;

/** Where review Markdown goes; implemented over the notes service in the app. */
export interface ReviewNotes {
  /** The note of a day (created from the daily template when missing). */
  dailyPath(date: LogicalDate): Promise<string>;
  /** The note of a week / month inside the journal folder (not created). */
  periodPath(kind: 'weekly' | 'monthly', label: string): string;
  /** `null` when the note does not exist. */
  read(path: string): Promise<{ content: string; mtime: number } | null>;
  /** Writes the whole note (creating it); `mtime` guards against overwriting an outside edit. */
  write(path: string, content: string, mtime: number | null): Promise<void>;
}

export interface ReviewServiceDeps {
  repos: Repositories;
  clock: Clock;
  getSettings: () => Settings;
  timeZone: string;
  bus: EventBus<DomainEventMap>;
  t: Translate;
  notes?: () => ReviewNotes | null;
}

export interface SaveReviewInput {
  type: ReviewType;
  /** Any date inside the period. */
  date: LogicalDate;
  mood: number | null;
  energy: number | null;
  answers: Record<string, string>;
  top3Next?: Top3Item[];
}

export interface SaveReviewResult {
  review: Review;
  /** XP paid by this save (0 when the period was already reviewed). */
  xp: number;
  first: boolean;
  /** Where the Markdown went, or why it did not. */
  notePath: string | null;
  noteError: unknown;
}

export class ReviewError extends Error {
  constructor(readonly code: 'future_period' | 'invalid_scale') {
    super(code);
    this.name = 'ReviewError';
  }
}

function checkScale(value: number | null): void {
  if (value === null) return;
  if (!Number.isInteger(value) || value < 1 || value > 5) throw new ReviewError('invalid_scale');
}

export function createReviewService(deps: ReviewServiceDeps) {
  const { repos, clock, getSettings, timeZone, bus, t } = deps;

  const today = (): LogicalDate =>
    getLogicalDate(clock.now(), getSettings()['general.day_start_hour'], timeZone);

  function periodOf(type: ReviewType, date: LogicalDate): ReviewPeriod {
    return reviewPeriod(type, date, getSettings()['general.week_start']);
  }

  function heading(type: ReviewType): string {
    if (type === 'daily') {
      const custom = getSettings()['reviews.daily_heading'].trim();
      if (custom) return custom.replace(/^#+\s*/, '');
    }
    return t(`journal:markdown.heading_${type}`);
  }

  const labels = () => ({
    mood: t('journal:markdown.mood'),
    energy: t('journal:markdown.energy'),
    top3: t('journal:markdown.top3'),
    ai: t('journal:markdown.ai'),
  });

  function questionText(key: string): string {
    return customText(key) ?? t(`journal:questions.${key}`);
  }

  function facts(type: ReviewType, summary: ReviewSummary | null): string[] {
    if (!summary) return [];
    const list = [
      t('journal:markdown.fact_tasks', { done: summary.tasksDone, planned: summary.tasksPlanned }),
      t('journal:markdown.fact_xp', { xp: summary.xp }),
    ];
    if (summary.habitsDone > 0)
      list.push(t('journal:markdown.fact_habits', { count: summary.habitsDone }));
    if (summary.focusMinutes > 0) {
      list.push(t('journal:markdown.fact_focus', { minutes: summary.focusMinutes }));
    }
    if (type !== 'daily' && summary.achievements.length > 0) {
      list.push(t('journal:markdown.fact_achievements', { count: summary.achievements.length }));
    }
    return list;
  }

  function renderSection(review: Review, summary: ReviewSummary | null): string {
    const settings = getSettings();
    const current = reviewQuestions(review.type, {
      daily: settings['reviews.daily_questions'],
      weekly: settings['reviews.weekly_questions'],
    });
    const questions = questionsForAnswers(current, review.answers);
    return renderReviewSection({
      heading: heading(review.type),
      mood: review.mood,
      energy: review.energy,
      labels: labels(),
      facts: facts(review.type, summary),
      answers: questions.map((q) => ({
        question: questionText(q.key),
        text: review.answers[q.key] ?? '',
      })),
      top3: review.top3Next.map((item) => item.title),
      aiSummary: review.aiSummary,
    });
  }

  async function notePathFor(notes: ReviewNotes, review: Review): Promise<string> {
    if (review.type === 'daily') return notes.dailyPath(review.periodStart);
    const period = periodOf(review.type, review.periodStart);
    return notes.periodPath(
      review.type,
      review.type === 'weekly' ? weekLabel(period) : monthLabel(period),
    );
  }

  /** Writes (or rewrites) the review's section. Returns the note path. */
  async function writeMarkdown(review: Review): Promise<string | null> {
    const notes = deps.notes?.() ?? null;
    if (!notes) return null;
    const period = periodOf(review.type, review.periodStart);
    const summary = await loadReviewSummary(repos, period, {
      dayStartHour: getSettings()['general.day_start_hour'],
      timeZone,
    });
    const path = await notePathFor(notes, review);
    const existing = await notes.read(path);
    const section = renderSection(review, summary);
    let content: string;
    if (existing) {
      content = upsertSection(existing.content, heading(review.type), section);
    } else {
      const label = review.type === 'weekly' ? weekLabel(period) : monthLabel(period);
      content = `# ${label}\n\n${section}`;
    }
    if (existing?.content === content) return path;
    await notes.write(path, content, existing?.mtime ?? null);
    if (review.notePath !== path) await repos.reviews.setNotePath(review.id, path);
    return path;
  }

  async function save(input: SaveReviewInput): Promise<SaveReviewResult> {
    checkScale(input.mood);
    checkScale(input.energy);
    const period = periodOf(input.type, input.date);
    if (period.start > today()) throw new ReviewError('future_period');
    const settings = getSettings();
    const answers: Record<string, string> = {};
    for (const [key, value] of Object.entries(input.answers)) {
      const text = value.replace(/\r\n?/g, '\n').trim();
      if (text) answers[key] = text;
    }

    const outcome = await repos.inTx(async (r) => {
      const before = await r.reviews.find(period.type, period.start);
      const id = await r.reviews.upsert({
        type: period.type,
        periodStart: period.start,
        periodEnd: period.end,
        mood: input.mood,
        energy: input.energy,
        answers,
        top3Next: input.top3Next ?? before?.top3Next ?? [],
      });
      const first = !before?.xpEventId;
      let award = null;
      if (first) {
        award = await awardProfileXp(r, settings, {
          amount: settings['xp.review'][period.type],
          reason: 'review',
          sourceType: 'review',
          sourceId: id,
          logicalDate: today(),
          meta: { type: period.type, periodStart: period.start },
        });
        if (award.amount > 0) {
          const event = (await r.xp.listForSource('review', id)).find((e) => e.revertedAt === null);
          await r.reviews.setXpEvent(id, event?.id ?? null);
        }
      }
      const review = await r.reviews.get(id);
      if (!review) throw new Error('review vanished');
      return { review, award, first: first && (award?.amount ?? 0) > 0 };
    });

    if (outcome.award) {
      announceAward(bus, outcome.award, {
        reason: 'review',
        sourceId: outcome.review.id,
        logicalDate: today(),
      });
    }
    bus.emit({
      type: 'review.saved',
      reviewId: outcome.review.id,
      reviewType: period.type,
      periodStart: period.start,
      xp: outcome.award?.amount ?? 0,
    });

    let notePath: string | null = null;
    let noteError: unknown = null;
    try {
      notePath = await writeMarkdown(outcome.review);
    } catch (error) {
      noteError = error;
    }
    const review = (await repos.reviews.get(outcome.review.id)) ?? outcome.review;
    return { review, xp: outcome.award?.amount ?? 0, first: outcome.first, notePath, noteError };
  }

  /** Stores (or clears) the AI summary and rewrites the Markdown. */
  async function setAiSummary(
    reviewId: string,
    summary: string | null,
  ): Promise<Review | undefined> {
    const clean = summary?.trim() ? summary.trim() : null;
    await repos.reviews.setAiSummary(reviewId, clean);
    const review = await repos.reviews.get(reviewId);
    if (!review) return undefined;
    bus.emit({ type: 'review.summary_saved', reviewId });
    try {
      await writeMarkdown(review);
    } catch {
      // The summary is saved; the note is rewritten on the next save.
    }
    return review;
  }

  /**
   * The answers as they are in the note now, when they differ from the database (the user edited
   * the section in Obsidian). `null` when there is nothing different to offer.
   */
  async function readNoteEdits(
    review: Review,
  ): Promise<{
    mood: number | null;
    energy: number | null;
    answers: Record<string, string>;
  } | null> {
    const notes = deps.notes?.() ?? null;
    if (!notes || !review.notePath) return null;
    const note = await notes.read(review.notePath);
    if (!note) return null;
    const section = extractSection(note.content, heading(review.type));
    if (!section) return null;
    const parsed = parseReviewSection(section, labels());
    const settings = getSettings();
    const questions = questionsForAnswers(
      reviewQuestions(review.type, {
        daily: settings['reviews.daily_questions'],
        weekly: settings['reviews.weekly_questions'],
      }),
      review.answers,
    );
    const answers: Record<string, string> = {};
    for (const q of questions) {
      const text = parsed.answers.get(questionText(q.key));
      if (text) answers[q.key] = text;
    }
    const same =
      (parsed.mood ?? review.mood) === review.mood &&
      (parsed.energy ?? review.energy) === review.energy &&
      JSON.stringify(answers) === JSON.stringify(review.answers);
    if (same) return null;
    return { mood: parsed.mood ?? review.mood, energy: parsed.energy ?? review.energy, answers };
  }

  return {
    periodOf,
    today,
    find: (type: ReviewType, date: LogicalDate) =>
      repos.reviews.find(type, periodOf(type, date).start),
    summary: (period: ReviewPeriod) =>
      loadReviewSummary(repos, period, {
        dayStartHour: getSettings()['general.day_start_hour'],
        timeZone,
      }),
    save,
    setAiSummary,
    readNoteEdits,
    renderSection,
  };
}

export type ReviewService = ReturnType<typeof createReviewService>;
