import { beforeEach, describe, expect, it } from 'vitest';
import {
  createReviewService,
  ReviewError,
  type ReviewNotes,
  type ReviewService,
} from '@/features/reviews/service';
import { createHarness, type Harness } from './utils/harness';

/** An in-memory vault: path → content. */
function memoryNotes(files: Map<string, { content: string; mtime: number }>): ReviewNotes {
  let clock = 1;
  return {
    dailyPath(date) {
      const path = `LifeLikeGame/Journal/${date}.md`;
      if (!files.has(path))
        files.set(path, { content: `# ${date}\n\n## Заметки\n`, mtime: clock++ });
      return Promise.resolve(path);
    },
    periodPath(kind, label) {
      return `LifeLikeGame/Journal/${kind === 'weekly' ? 'Weekly' : 'Monthly'}/${label}.md`;
    },
    read(path) {
      return Promise.resolve(files.get(path) ?? null);
    },
    write(path, content, mtime) {
      const existing = files.get(path);
      if (existing && mtime !== null && existing.mtime !== mtime) {
        return Promise.reject(new Error('conflict'));
      }
      files.set(path, { content, mtime: clock++ });
      return Promise.resolve();
    },
  };
}

const t = (key: string, options?: Record<string, unknown>): string =>
  options ? `${key}:${JSON.stringify(options)}` : key.replace(/^journal:markdown\./, '');

let h: Harness;
let reviews: ReviewService;
let files: Map<string, { content: string; mtime: number }>;

beforeEach(() => {
  h = createHarness('2026-11-11T18:00:00.000Z');
  files = new Map();
  const notes = memoryNotes(files);
  reviews = createReviewService({
    repos: h.repos,
    clock: h.clock,
    getSettings: () => h.settings,
    timeZone: 'UTC',
    bus: h.bus,
    t,
    notes: () => notes,
  });
});

describe('review service', () => {
  it('pays the review XP once per period; editing later keeps it', async () => {
    const first = await reviews.save({
      type: 'daily',
      date: '2026-11-11',
      mood: 4,
      energy: 3,
      answers: { went_well: 'Глава написана' },
    });
    expect(first.xp).toBe(10);
    expect(first.first).toBe(true);
    expect(first.review.xpEventId).not.toBeNull();
    const again = await reviews.save({
      type: 'daily',
      date: '2026-11-11',
      mood: 5,
      energy: 3,
      answers: { went_well: 'Глава написана и вычитана' },
    });
    expect(again.xp).toBe(0);
    expect(again.review.id).toBe(first.review.id);
    expect(again.review.mood).toBe(5);
    expect(await h.repos.xp.totalProfileXp()).toBe(10);
    expect(h.eventsOf('review.saved').map((e) => e.xp)).toEqual([10, 0]);
  });

  it('weekly and monthly reviews pay 40 and 100 and use their own periods', async () => {
    const weekly = await reviews.save({
      type: 'weekly',
      date: '2026-11-11',
      mood: null,
      energy: null,
      answers: {},
    });
    expect(weekly.review).toMatchObject({ periodStart: '2026-11-09', periodEnd: '2026-11-15' });
    expect(weekly.xp).toBe(40);
    const monthly = await reviews.save({
      type: 'monthly',
      date: '2026-11-11',
      mood: null,
      energy: null,
      answers: {},
    });
    expect(monthly.review).toMatchObject({ periodStart: '2026-11-01', periodEnd: '2026-11-30' });
    expect(monthly.xp).toBe(100);
  });

  it('refuses future periods and invalid ratings', async () => {
    await expect(
      reviews.save({ type: 'daily', date: '2026-11-13', mood: null, energy: null, answers: {} }),
    ).rejects.toBeInstanceOf(ReviewError);
    await expect(
      reviews.save({ type: 'daily', date: '2026-11-11', mood: 6, energy: null, answers: {} }),
    ).rejects.toBeInstanceOf(ReviewError);
  });

  it('writes the daily review into the day note and replaces only its section on re-save', async () => {
    await reviews.save({
      type: 'daily',
      date: '2026-11-11',
      mood: 4,
      energy: 2,
      answers: { went_well: 'А' },
    });
    const path = 'LifeLikeGame/Journal/2026-11-11.md';
    const note = files.get(path);
    expect(note?.content).toContain('## Заметки');
    expect(note?.content).toContain('## heading_daily');
    // The user adds a line to their own section in Obsidian.
    files.set(path, { content: `${note?.content ?? ''}\n## Вечер\nмоя запись\n`, mtime: 999 });
    await reviews.save({
      type: 'daily',
      date: '2026-11-11',
      mood: 3,
      energy: 2,
      answers: { went_well: 'Б' },
    });
    const after = files.get(path)?.content ?? '';
    expect(after).toContain('## Вечер\nмоя запись');
    expect(after.match(/## heading_daily/g)).toHaveLength(1);
    expect(after).toContain('\nБ\n');
    expect((await reviews.find('daily', '2026-11-11'))?.notePath).toBe(path);
  });

  it('offers answers edited in the note, and writes weekly reviews to their own file', async () => {
    const saved = await reviews.save({
      type: 'weekly',
      date: '2026-11-11',
      mood: 3,
      energy: 3,
      answers: { main_win: 'Старт' },
    });
    const path = 'LifeLikeGame/Journal/Weekly/2026-W46.md';
    expect(files.get(path)?.content.startsWith('# 2026-W46')).toBe(true);
    expect(await reviews.readNoteEdits(saved.review)).toBeNull();
    const edited = (files.get(path)?.content ?? '').replace('Старт', 'Старт проекта');
    files.set(path, { content: edited, mtime: 5000 });
    const edits = await reviews.readNoteEdits(saved.review);
    expect(edits?.answers.main_win).toBe('Старт проекта');
  });

  it('stores the AI summary and writes it under its own heading', async () => {
    const saved = await reviews.save({
      type: 'weekly',
      date: '2026-11-11',
      mood: null,
      energy: null,
      answers: {},
    });
    await reviews.setAiSummary(saved.review.id, 'Хорошая неделя.');
    expect((await h.repos.reviews.get(saved.review.id))?.aiSummary).toBe('Хорошая неделя.');
    expect(files.get('LifeLikeGame/Journal/Weekly/2026-W46.md')?.content).toContain(
      '### ai\n\nХорошая неделя.',
    );
  });

  it('a failed note write leaves the review saved', async () => {
    const broken = createReviewService({
      repos: h.repos,
      clock: h.clock,
      getSettings: () => h.settings,
      timeZone: 'UTC',
      bus: h.bus,
      t,
      notes: () => ({ ...memoryNotes(files), write: () => Promise.reject(new Error('disk')) }),
    });
    const result = await broken.save({
      type: 'daily',
      date: '2026-11-11',
      mood: 2,
      energy: 2,
      answers: {},
    });
    expect(result.noteError).toBeInstanceOf(Error);
    expect(result.xp).toBe(10);
  });

  it('summarises a day: tasks, XP and the tasks still open', async () => {
    const done = await h.service.createTask({
      title: 'done',
      scheduledDate: '2026-11-11',
      difficulty: 'medium',
    });
    await h.service.completeTask(done.id);
    await h.service.createTask({ title: 'open', scheduledDate: '2026-11-11' });
    const summary = await reviews.summary(reviews.periodOf('daily', '2026-11-11'));
    expect(summary).toMatchObject({ tasksDone: 1, tasksPlanned: 2, xp: 20 });
    expect(summary.unfinished.map((task) => task.title)).toEqual(['open']);
  });
});
