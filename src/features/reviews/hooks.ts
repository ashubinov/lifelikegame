import { useQuery } from '@tanstack/react-query';
import { getRepos } from '@/db/instance';
import type { Review, ReviewFilter } from '@/db/repositories/reviewsRepo';

export type { Review } from '@/db/repositories/reviewsRepo';
import { isDailyPath, parseDailyPath } from '@/domain/notes/daily';
import type { ReviewPeriod, ReviewType } from '@/domain/reviews/periods';
import type { LogicalDate } from '@/domain/time';
import { JOURNAL_ROOT, NOTES_ROOT, PROGRESS_ROOT } from '@/services/queryInvalidation';
import { getVaultRuntime, useVaultStatus } from '../notes/runtime';
import { useSettingsStore } from '../settings/store';
import { getReviewService } from './actions';
import type { ReviewSummary } from './load';

/** The review of a period, `null` when it has not been written. */
export function useReview(type: ReviewType, periodStart: LogicalDate): Review | null | undefined {
  return useQuery({
    queryKey: [JOURNAL_ROOT, 'review', type, periodStart],
    queryFn: async () => (await getRepos().reviews.find(type, periodStart)) ?? null,
  }).data;
}

/** The auto summary of a period (it follows tasks, habits and XP, so it lives under progress). */
export function useReviewSummary(period: ReviewPeriod): ReviewSummary | undefined {
  return useQuery({
    queryKey: [PROGRESS_ROOT, 'review-summary', period.type, period.start, period.end],
    queryFn: () => getReviewService().summary(period),
  }).data;
}

/** Answers edited in the note outside the app, when they differ from the saved review. */
export function useNoteEdits(review: Review | null | undefined) {
  const vault = useVaultStatus((state) => state.state);
  return useQuery({
    queryKey: [JOURNAL_ROOT, 'note-edits', review?.id ?? null, review?.updatedAt ?? null, vault],
    queryFn: async () => (review ? await getReviewService().readNoteEdits(review) : null),
    enabled: review !== undefined && review !== null && vault === 'ready',
  }).data;
}

export function useReviews(filter: ReviewFilter): Review[] | undefined {
  return useQuery({
    queryKey: [JOURNAL_ROOT, 'list', filter],
    queryFn: () => getRepos().reviews.list(filter),
  }).data;
}

/** Mood of the daily reviews per day, for the journal's calendar strip. */
export function useMoodByDay(
  from: LogicalDate,
  to: LogicalDate,
): Map<LogicalDate, number> | undefined {
  return useQuery({
    queryKey: [JOURNAL_ROOT, 'mood', from, to],
    queryFn: async () => {
      const rows = await getRepos().stats.reviews(from, to);
      const map = new Map<LogicalDate, number>();
      for (const row of rows) if (row.mood !== null) map.set(row.date, row.mood);
      return map;
    },
  }).data;
}

export interface DailyNoteEntry {
  path: string;
  date: LogicalDate;
  title: string;
  words: number;
}

/** The daily notes of the vault (newest first), for the journal feed. */
export function useDailyNotes(): DailyNoteEntry[] | undefined {
  const vault = useVaultStatus((state) => state.state);
  return useQuery({
    queryKey: [NOTES_ROOT, 'journal-daily', vault],
    enabled: vault === 'ready',
    queryFn: () => {
      const { index, notes } = getVaultRuntime();
      const folder = notes.folders().daily;
      const format = useSettingsStore.getState().settings['vault.daily_format'];
      const entries: DailyNoteEntry[] = [];
      for (const record of index.allRecords()) {
        if (!isDailyPath(folder, format, record.path)) continue;
        const date = parseDailyPath(folder, format, record.path);
        if (!date) continue;
        entries.push({ path: record.path, date, title: record.title, words: record.wordCount });
      }
      return entries.sort((a, b) => b.date.localeCompare(a.date));
    },
  }).data;
}
