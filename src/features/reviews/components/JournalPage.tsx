import { useNavigate } from '@tanstack/react-router';
import { CalendarCheck, CalendarDays, CalendarRange, FileText } from 'lucide-react';
import { useMemo, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { weekLabel, type ReviewType } from '@/domain/reviews/periods';
import { customText } from '@/domain/reviews/questions';
import { addDays, type LogicalDate } from '@/domain/time';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import { NativeSelect } from '@/ui/Input';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { useFormatters } from '@/ui/useFormatters';
import { notesActions } from '../../notes/actions';
import { useToday } from '../../tasks/useToday';
import {
  useDailyNotes,
  useMoodByDay,
  useReviews,
  type DailyNoteEntry,
  type Review,
} from '../hooks';

type TypeFilter = 'all' | ReviewType | 'notes';

/** Days shown in the mood strip. */
const STRIP_DAYS = 35;

const MOOD_CLASS: Record<number, string> = {
  1: 'bg-danger',
  2: 'bg-warning',
  3: 'bg-text-faint',
  4: 'bg-accent/70',
  5: 'bg-success',
};

type FeedItem =
  | { kind: 'review'; date: LogicalDate; review: Review }
  | { kind: 'note'; date: LogicalDate; note: DailyNoteEntry };

/**
 * The journal (docs/features/reviews-journal-focus.md "Journal page"): a calendar strip coloured
 * by mood on top, then a chronological feed of reviews and daily notes with filters by type and
 * mood. A day of the strip opens its daily review (and from there its note).
 */
export function JournalPage(): ReactElement {
  const { t } = useTranslation('journal');
  const f = useFormatters();
  const navigate = useNavigate();
  const today = useToday();
  const [type, setType] = useState<TypeFilter>('all');
  const [moodMin, setMoodMin] = useState(1);
  const [moodMax, setMoodMax] = useState(5);
  const moodFiltered = moodMin > 1 || moodMax < 5;

  const from = addDays(today, -(STRIP_DAYS - 1));
  const moods = useMoodByDay(from, today);
  const reviews = useReviews({
    types: type === 'all' || type === 'notes' ? undefined : [type],
    ...(moodFiltered ? { moodMin, moodMax } : {}),
    limit: 300,
  });
  const notes = useDailyNotes();

  const feed = useMemo((): FeedItem[] => {
    const items: FeedItem[] = [];
    if (type !== 'notes') {
      for (const review of reviews ?? []) {
        items.push({ kind: 'review', date: review.periodEnd, review });
      }
    }
    if ((type === 'all' || type === 'notes') && !moodFiltered) {
      for (const note of notes ?? []) items.push({ kind: 'note', date: note.date, note });
    }
    return items.sort((a, b) => b.date.localeCompare(a.date) || (a.kind === 'review' ? -1 : 1));
  }, [reviews, notes, type, moodFiltered]);

  const openReview = (reviewType: ReviewType, date: LogicalDate): void => {
    void navigate({ to: '/journal/review/$type/$date', params: { type: reviewType, date } });
  };

  const stripDays: LogicalDate[] = [];
  for (let d = from; d <= today; d = addDays(d, 1)) stripDays.push(d);

  return (
    <div className="pb-16">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[24px] text-text">{t('title')}</h1>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              openReview('daily', today);
            }}
          >
            <CalendarCheck size={14} strokeWidth={1.75} aria-hidden="true" />
            {t('actions.daily')}
          </Button>
          <Button
            onClick={() => {
              openReview('weekly', today);
            }}
          >
            <CalendarRange size={14} strokeWidth={1.75} aria-hidden="true" />
            {t('actions.weekly')}
          </Button>
          <Button
            onClick={() => {
              openReview('monthly', today);
            }}
          >
            <CalendarDays size={14} strokeWidth={1.75} aria-hidden="true" />
            {t('actions.monthly')}
          </Button>
        </div>
      </header>

      <section aria-label={t('strip.label')} className="mb-6">
        <div className="flex flex-wrap gap-1">
          {stripDays.map((day) => {
            const mood = moods?.get(day);
            return (
              <button
                key={day}
                type="button"
                onClick={() => {
                  openReview('daily', day);
                }}
                title={`${f.shortDate(day)}${mood ? ` · ${t('strip.mood', { mood })}` : ''}`}
                aria-label={`${f.longDate(day)}${mood ? `, ${t('strip.mood', { mood })}` : ''}`}
                className={cn(
                  'h-6 w-6 rounded-[5px] transition-transform duration-(--motion-fast) hover:scale-110 focus-visible:outline-2 focus-visible:outline-accent',
                  mood ? MOOD_CLASS[mood] : 'bg-bg-hover',
                  day === today && 'ring-1 ring-text-muted ring-offset-1 ring-offset-bg',
                )}
              />
            );
          })}
        </div>
        <div className="mt-2 flex items-center gap-3 text-[11px] text-text-faint">
          <span>{t('strip.legend')}</span>
          {[1, 2, 3, 4, 5].map((mood) => (
            <span key={mood} className="flex items-center gap-1">
              <span className={cn('h-2.5 w-2.5 rounded-[3px]', MOOD_CLASS[mood])} />
              {mood}
            </span>
          ))}
        </div>
      </section>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SegmentedControl<TypeFilter>
          aria-label={t('filters.type')}
          value={type}
          onValueChange={setType}
          options={(['all', 'daily', 'weekly', 'monthly', 'notes'] as const).map((value) => ({
            value,
            label: t(`filters.${value}`),
          }))}
        />
        <label className="flex items-center gap-1.5 text-[12px] text-text-muted">
          {t('filters.mood')}
          <NativeSelect
            aria-label={t('filters.mood_min')}
            value={moodMin}
            onChange={(event) => {
              const value = Number(event.target.value);
              setMoodMin(value);
              if (value > moodMax) setMoodMax(value);
            }}
          >
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </NativeSelect>
          —
          <NativeSelect
            aria-label={t('filters.mood_max')}
            value={moodMax}
            onChange={(event) => {
              const value = Number(event.target.value);
              setMoodMax(value);
              if (value < moodMin) setMoodMin(value);
            }}
          >
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </NativeSelect>
        </label>
      </div>

      {feed.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          hint={t('empty.hint')}
          action={
            <Button
              variant="primary"
              onClick={() => {
                openReview('daily', today);
              }}
            >
              {t('actions.daily')}
            </Button>
          }
        />
      ) : (
        <ol className="space-y-2">
          {feed.map((item) =>
            item.kind === 'review' ? (
              <ReviewCard
                key={`r-${item.review.id}`}
                review={item.review}
                onOpen={() => {
                  openReview(item.review.type, item.review.periodStart);
                }}
              />
            ) : (
              <NoteCard key={`n-${item.note.path}`} note={item.note} />
            ),
          )}
        </ol>
      )}
    </div>
  );
}

function ReviewCard({ review, onOpen }: { review: Review; onOpen: () => void }): ReactElement {
  const { t } = useTranslation('journal');
  const f = useFormatters();
  const translate = t as unknown as (key: string) => string;
  const first = Object.entries(review.answers).find(([, text]) => text.trim().length > 0);
  const when =
    review.type === 'daily'
      ? f.longDate(review.periodStart)
      : review.type === 'weekly'
        ? `${weekLabel({ start: review.periodStart })} · ${f.shortDate(review.periodStart)} — ${f.shortDate(review.periodEnd)}`
        : review.periodStart.slice(0, 7);
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="w-full rounded-lg border border-border bg-bg-elevated px-4 py-3 text-left transition-colors duration-(--motion-fast) hover:bg-bg-hover focus-visible:outline-2 focus-visible:outline-accent"
      >
        <div className="flex items-center gap-2 text-[12px] text-text-muted">
          <span className="rounded-sm bg-bg-hover px-1.5 py-0.5 text-text">
            {t(`types.${review.type}`)}
          </span>
          <span>{when}</span>
          {review.mood !== null ? (
            <span className="ml-auto flex items-center gap-1">
              <span className={cn('h-2 w-2 rounded-full', MOOD_CLASS[review.mood])} />
              {t('card.mood', { mood: review.mood })}
            </span>
          ) : null}
          {review.energy !== null ? (
            <span>{t('card.energy', { energy: review.energy })}</span>
          ) : null}
        </div>
        {first ? (
          <p className="mt-1.5 line-clamp-2 text-[13px] text-text">
            <span className="text-text-muted">
              {customText(first[0]) ?? translate(`questions.${first[0]}`)}{' '}
            </span>
            {first[1]}
          </p>
        ) : null}
        {review.aiSummary ? (
          <p className="mt-1 line-clamp-2 text-[12px] text-text-muted">{review.aiSummary}</p>
        ) : null}
      </button>
    </li>
  );
}

function NoteCard({ note }: { note: DailyNoteEntry }): ReactElement {
  const { t } = useTranslation('journal');
  const f = useFormatters();
  const navigate = useNavigate();
  return (
    <li>
      <button
        type="button"
        onClick={() => {
          void navigate({ to: '/notes' }).then(() => notesActions.open(note.path));
        }}
        className="flex w-full items-center gap-2 rounded-lg border border-dashed border-border px-4 py-2.5 text-left text-[13px] text-text-muted transition-colors duration-(--motion-fast) hover:bg-bg-hover focus-visible:outline-2 focus-visible:outline-accent"
      >
        <FileText size={14} strokeWidth={1.75} aria-hidden="true" />
        <span className="text-text">{t('card.daily_note')}</span>
        <span>{f.longDate(note.date)}</span>
        <span className="tabular ml-auto text-[12px]">
          {t('card.words', { count: note.words })}
        </span>
      </button>
    </li>
  );
}
