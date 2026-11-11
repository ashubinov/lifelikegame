/**
 * The review service bound to the real app (the live database, the vault, the settings store and
 * the shared bus), plus the UI actions around a review: the "Top 3 for tomorrow" tasks, the
 * one-click actions on unfinished tasks and the weekly AI summary.
 */
import { getRepos } from '@/db/instance';
import type { Top3Item } from '@/db/repositories/reviewsRepo';
import { joinPath } from '@/domain/notes/paths';
import type { ReviewType } from '@/domain/reviews/periods';
import { addDays, type LogicalDate } from '@/domain/time';
import { getI18n } from '@/i18n';
import { bus } from '@/services/bus';
import { systemClock, systemTimeZone } from '@/services/clock';
import { logger } from '@/services/logger';
import { toast } from '@/ui/toast/toastStore';
import { aiActions } from '../ai/actions';
import { getVaultRuntime, useVaultStatus } from '../notes/runtime';
import { useSettingsStore } from '../settings/store';
import { taskActions } from '../tasks/actions';
import { createReviewService, ReviewError, type ReviewNotes, type ReviewService } from './service';

const t = (key: string, options?: Record<string, unknown>): string =>
  (getI18n().t as unknown as (key: string, options?: Record<string, unknown>) => string)(
    key,
    options,
  );

function vaultNotes(): ReviewNotes | null {
  if (useVaultStatus.getState().state !== 'ready') return null;
  const { notes, fs } = getVaultRuntime();
  return {
    async dailyPath(date) {
      return (await notes.openDaily(date)).path;
    },
    periodPath(kind, label) {
      return joinPath(
        notes.folders().daily,
        kind === 'weekly' ? 'Weekly' : 'Monthly',
        `${label}.md`,
      );
    },
    async read(path) {
      if (!(await fs.stat(path))) return null;
      const note = await notes.readNote(path);
      return { content: note.content, mtime: note.mtime };
    },
    async write(path, content, mtime) {
      await notes.saveNote(path, content, mtime ?? undefined);
    },
  };
}

let service: ReviewService | undefined;

export function getReviewService(): ReviewService {
  service ??= createReviewService({
    repos: getRepos(),
    clock: systemClock,
    getSettings: () => useSettingsStore.getState().settings,
    timeZone: systemTimeZone(),
    bus,
    t,
    notes: vaultNotes,
  });
  return service;
}

/** Test seam. */
export function resetReviewService(): void {
  service = undefined;
}

export interface Top3Draft {
  /** An existing task to plan for tomorrow, or `null` for a new one typed in. */
  taskId: string | null;
  title: string;
}

export const reviewActions = {
  /**
   * Saves a review. For a daily review the "Top 3" first become tasks for tomorrow: new titles are
   * created, picked tasks are moved to tomorrow. Returns `false` on failure (a toast explains).
   */
  async save(input: {
    type: ReviewType;
    date: LogicalDate;
    mood: number | null;
    energy: number | null;
    answers: Record<string, string>;
    top3?: Top3Draft[];
  }): Promise<boolean> {
    try {
      let top3Next: Top3Item[] | undefined;
      if (input.type === 'daily' && input.top3) {
        const tomorrow = addDays(input.date, 1);
        top3Next = [];
        for (const item of input.top3.slice(0, 3)) {
          const title = item.title.trim();
          if (!title) continue;
          if (item.taskId) {
            await taskActions.update(item.taskId, { scheduledDate: tomorrow });
            top3Next.push({ taskId: item.taskId, title });
          } else {
            const created = await taskActions.create({ title, scheduledDate: tomorrow });
            top3Next.push({ taskId: created?.id ?? null, title });
          }
        }
      }
      const result = await getReviewService().save({ ...input, top3Next });
      if (result.noteError) {
        logger.warn('review note write failed', result.noteError);
        toast.show({ title: t('journal:saved'), description: t('journal:errors.note_failed') });
      } else {
        toast.success(
          t('journal:saved'),
          result.xp > 0 ? t('journal:saved_xp', { xp: result.xp }) : undefined,
        );
      }
      return true;
    } catch (error) {
      if (error instanceof ReviewError) toast.error(t(`journal:errors.${error.code}`));
      else {
        logger.warn('review save failed', error);
        toast.error(t('journal:errors.save_failed'));
      }
      return false;
    }
  },

  /**
   * The weekly AI summary (docs/features/reviews-journal-focus.md): a `weekly_review` conversation
   * gets the period and the review id (the agent reads the week through its tools, review answers
   * only via `get_reviews`). The answer is stored in `reviews.ai_summary` and written to the note.
   * Without a provider (or on failure) the review simply stays without a summary.
   */
  async aiSummary(reviewId: string, period: { start: string; end: string }): Promise<boolean> {
    const conversation = await aiActions.start({
      mode: 'weekly_review',
      contextType: 'review',
      contextId: reviewId,
      title: t('journal:ai.conversation_title', { start: period.start, end: period.end }),
    });
    if (!conversation) return false;
    await aiActions.send(
      conversation.id,
      t('journal:ai.prompt', { start: period.start, end: period.end, id: reviewId }),
    );
    const messages = await getRepos().ai.listMessages(conversation.id);
    const answer = [...messages]
      .reverse()
      .find((message) => message.role === 'assistant' && message.content.trim().length > 0);
    if (!answer) {
      toast.error(t('journal:ai.failed'));
      return false;
    }
    await getReviewService().setAiSummary(reviewId, answer.content);
    toast.success(t('journal:ai.saved'));
    return true;
  },

  clearAiSummary: async (reviewId: string): Promise<void> => {
    await getReviewService().setAiSummary(reviewId, null);
  },

  /** One-click actions on an unfinished task of the day. */
  unfinished: {
    tomorrow: (taskId: string, date: LogicalDate) =>
      taskActions.update(taskId, { scheduledDate: addDays(date, 1) }),
    toDate: (taskId: string, date: LogicalDate) =>
      taskActions.update(taskId, { scheduledDate: date }),
    removeDate: (taskId: string) => taskActions.update(taskId, { scheduledDate: null }),
    cancel: (taskId: string) => taskActions.setStatus(taskId, 'cancelled'),
  },
};
