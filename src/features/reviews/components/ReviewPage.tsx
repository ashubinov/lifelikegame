import { useNavigate, useParams } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, FileText, Sparkles } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import {
  REVIEW_TYPES,
  monthLabel,
  previousPeriod,
  reviewPeriod,
  weekLabel,
  type ReviewPeriod,
  type ReviewType,
} from '@/domain/reviews/periods';
import { customText, questionsForAnswers, reviewQuestions } from '@/domain/reviews/questions';
import { addDays, isLogicalDate, type LogicalDate } from '@/domain/time';
import type { Task } from '@/domain/tasks/types';
import { Button } from '@/ui/Button';
import { IconButton } from '@/ui/IconButton';
import { TextInput, Textarea } from '@/ui/Input';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { useFormatters } from '@/ui/useFormatters';
import { useAiConfigured } from '../../ai/hooks';
import { notesActions } from '../../notes/actions';
import { useSetting } from '../../settings/hooks';
import { useToday } from '../../tasks/useToday';
import { useTasksOverview } from '../../tasks/hooks';
import { reviewActions, type Top3Draft } from '../actions';
import { useNoteEdits, useReview, useReviewSummary, type Review } from '../hooks';
import type { ReviewSummary } from '../load';
import { ReviewSummaryView } from './ReviewSummaryView';
import { ScaleInput } from './ScaleInput';

function isReviewType(value: string): value is ReviewType {
  return (REVIEW_TYPES as readonly string[]).includes(value);
}

/** `/journal/review/$type/$date`: write or edit the review of the period containing `date`. */
export function ReviewPage(): ReactElement {
  const params: { type?: string; date?: string } = useParams({ strict: false });
  const today = useToday();
  const weekStart = useSetting('general.week_start');
  const rawType = params.type ?? '';
  const type: ReviewType = isReviewType(rawType) ? rawType : 'daily';
  const rawDate = params.date ?? '';
  const date = isLogicalDate(rawDate) ? rawDate : today;
  const period = reviewPeriod(type, date, weekStart);
  const review = useReview(type, period.start);
  const summary = useReviewSummary(period);

  return (
    <div className="pb-16">
      <ReviewHeader period={period} today={today} />
      {summary ? <ReviewSummaryView summary={summary} /> : <div className="h-24" />}
      {review === undefined ? null : (
        <ReviewForm
          key={`${period.type}:${period.start}:${review?.updatedAt ?? 'new'}`}
          period={period}
          review={review}
          summary={summary}
        />
      )}
    </div>
  );
}

function periodTitle(period: ReviewPeriod, f: ReturnType<typeof useFormatters>): string {
  if (period.type === 'daily') return f.dayHeader(period.start);
  if (period.type === 'weekly') {
    return `${weekLabel(period)} · ${f.shortDate(period.start)} — ${f.shortDate(period.end)}`;
  }
  return (
    f.capitalize(
      new Date(`${period.start}T12:00:00Z`).toLocaleDateString(f.locale, {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }),
    ) || monthLabel(period)
  );
}

function ReviewHeader({
  period,
  today,
}: {
  period: ReviewPeriod;
  today: LogicalDate;
}): ReactElement {
  const { t } = useTranslation('journal');
  const f = useFormatters();
  const navigate = useNavigate();
  const weekStart = useSetting('general.week_start');
  const go = (type: ReviewType, date: LogicalDate): void => {
    void navigate({ to: '/journal/review/$type/$date', params: { type, date } });
  };
  const next = reviewPeriod(period.type, addDays(period.end, 1), weekStart);

  return (
    <header className="mb-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <SegmentedControl
          aria-label={t('review.type')}
          value={period.type}
          onValueChange={(value) => {
            go(value, period.start > today ? today : period.end > today ? today : period.start);
          }}
          options={REVIEW_TYPES.map((value) => ({ value, label: t(`types.${value}`) }))}
        />
        <Button variant="ghost" size="sm" onClick={() => void navigate({ to: '/journal' })}>
          {t('review.to_journal')}
        </Button>
      </div>
      <div className="flex items-center gap-2">
        <IconButton
          label={t('review.previous')}
          onClick={() => {
            go(period.type, previousPeriod(period, weekStart).start);
          }}
          icon={<ChevronLeft size={16} strokeWidth={1.75} />}
        />
        <h1 className="min-w-0 flex-1 truncate text-[22px] text-text">
          {t(`review.title_${period.type}`)}
          <span className="ml-2 text-text-muted">{periodTitle(period, f)}</span>
        </h1>
        <IconButton
          label={t('review.next')}
          disabled={next.start > today}
          onClick={() => {
            go(period.type, next.start);
          }}
          icon={<ChevronRight size={16} strokeWidth={1.75} />}
        />
      </div>
    </header>
  );
}

interface FormProps {
  period: ReviewPeriod;
  review: Review | null;
  summary: ReviewSummary | undefined;
}

function ReviewForm({ period, review, summary }: FormProps): ReactElement {
  const { t } = useTranslation('journal');
  const navigate = useNavigate();
  const dailyQuestions = useSetting('reviews.daily_questions');
  const weeklyQuestions = useSetting('reviews.weekly_questions');
  const aiSummaryOn = useSetting('reviews.ai_summary');
  const hasAi = useAiConfigured() === true;
  const noteEdits = useNoteEdits(review);
  const [mood, setMood] = useState<number | null>(review?.mood ?? null);
  const [energy, setEnergy] = useState<number | null>(review?.energy ?? null);
  const [answers, setAnswers] = useState<Record<string, string>>(review?.answers ?? {});
  const [top3, setTop3] = useState<Top3Draft[]>(() => {
    const saved =
      review?.top3Next.map((item) => ({ taskId: item.taskId, title: item.title })) ?? [];
    return [
      ...saved,
      { taskId: null, title: '' },
      { taskId: null, title: '' },
      { taskId: null, title: '' },
    ].slice(0, 3);
  });
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);

  const questions = questionsForAnswers(
    reviewQuestions(period.type, { daily: dailyQuestions, weekly: weeklyQuestions }),
    answers,
  );
  const translate = t as unknown as (key: string) => string;
  const questionLabel = (key: string): string => customText(key) ?? translate(`questions.${key}`);
  const steps = [1, 2, 3, 4, 5].map((n) => t(`scale.step_${String(n) as '1'}`));

  const save = async (): Promise<void> => {
    setSaving(true);
    const ok = await reviewActions.save({
      type: period.type,
      date: period.start,
      mood,
      energy,
      answers,
      top3: period.type === 'daily' ? top3 : undefined,
    });
    setSaving(false);
    if (ok && period.type === 'daily') void navigate({ to: '/journal' });
  };

  return (
    <form
      className="mt-6 space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          void save();
        }
      }}
    >
      {noteEdits ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-info/40 bg-info-soft px-3 py-2 text-[13px] text-text">
          <span>{t('review.note_edited')}</span>
          <Button
            size="sm"
            type="button"
            onClick={() => {
              setMood(noteEdits.mood);
              setEnergy(noteEdits.energy);
              setAnswers(noteEdits.answers);
            }}
          >
            {t('review.load_from_note')}
          </Button>
        </div>
      ) : null}

      <section className="space-y-2">
        <ScaleInput label={t('scale.mood')} value={mood} onChange={setMood} stepLabels={steps} />
        <ScaleInput
          label={t('scale.energy')}
          value={energy}
          onChange={setEnergy}
          stepLabels={steps}
        />
      </section>

      <section className="space-y-4">
        {questions.map((question) => {
          const id = `review-q-${question.key}`;
          return (
            <div key={question.key}>
              <label htmlFor={id} className="mb-1.5 block text-[14px] text-text">
                {questionLabel(question.key)}
              </label>
              <Textarea
                id={id}
                value={answers[question.key] ?? ''}
                onChange={(event) => {
                  const value = event.target.value;
                  setAnswers((current) => ({ ...current, [question.key]: value }));
                }}
                rows={3}
              />
            </div>
          );
        })}
      </section>

      {period.type === 'daily' ? (
        <>
          <Top3Editor items={top3} onChange={setTop3} />
          {summary && summary.unfinished.length > 0 ? (
            <UnfinishedTasks tasks={summary.unfinished} date={period.start} />
          ) : null}
        </>
      ) : null}

      {period.type !== 'daily' && aiSummaryOn ? (
        <section className="rounded-lg border border-border bg-bg-elevated p-4">
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-[14px] text-text">
              <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
              {t('ai.title')}
            </h2>
            {hasAi ? (
              <Button
                type="button"
                size="sm"
                disabled={!review || asking}
                title={review ? undefined : t('ai.save_first')}
                onClick={() => {
                  if (!review) return;
                  setAsking(true);
                  void reviewActions
                    .aiSummary(review.id, { start: period.start, end: period.end })
                    .finally(() => {
                      setAsking(false);
                    });
                }}
              >
                {asking ? t('ai.working') : review?.aiSummary ? t('ai.again') : t('ai.ask')}
              </Button>
            ) : null}
          </div>
          {review?.aiSummary ? (
            <p className="text-[13px] whitespace-pre-wrap text-text">{review.aiSummary}</p>
          ) : (
            <p className="text-[13px] text-text-muted">
              {hasAi ? (review ? t('ai.empty') : t('ai.save_first')) : t('ai.no_provider')}
            </p>
          )}
        </section>
      ) : null}

      <div className="flex items-center gap-2">
        <Button type="submit" variant="primary" disabled={saving}>
          {review ? t('review.update') : t('review.save')}
        </Button>
        {period.type === 'daily' ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              void navigate({ to: '/notes' }).then(() => notesActions.openDaily(period.start));
            }}
          >
            <FileText size={14} strokeWidth={1.75} aria-hidden="true" />
            {t('review.open_note')}
          </Button>
        ) : review?.notePath ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              const path = review.notePath;
              if (path) void navigate({ to: '/notes' }).then(() => notesActions.open(path));
            }}
          >
            <FileText size={14} strokeWidth={1.75} aria-hidden="true" />
            {t('review.open_note')}
          </Button>
        ) : null}
        <span className="ml-auto text-[12px] text-text-faint">{t('review.shortcut')}</span>
      </div>
    </form>
  );
}

function Top3Editor({
  items,
  onChange,
}: {
  items: Top3Draft[];
  onChange: (items: Top3Draft[]) => void;
}): ReactElement {
  const { t } = useTranslation('journal');
  const open = useTasksOverview()?.open;
  const byTitle = new Map((open ?? []).map((task) => [task.title, task.id]));
  return (
    <section>
      <h2 className="mb-1 text-[14px] text-text">{t('top3.title')}</h2>
      <p className="mb-2 text-[12px] text-text-muted">{t('top3.hint')}</p>
      <datalist id="review-open-tasks">
        {(open ?? []).slice(0, 200).map((task) => (
          <option key={task.id} value={task.title} />
        ))}
      </datalist>
      <ol className="space-y-1.5">
        {items.map((item, index) => (
          <li key={index} className="flex items-center gap-2">
            <span className="tabular w-4 text-right text-[12px] text-text-faint">{index + 1}</span>
            <TextInput
              list="review-open-tasks"
              aria-label={t('top3.item', { n: index + 1 })}
              value={item.title}
              placeholder={t('top3.placeholder')}
              onChange={(event) => {
                const title = event.target.value;
                const next = [...items];
                next[index] = { title, taskId: byTitle.get(title) ?? null };
                onChange(next);
              }}
            />
            {item.taskId ? (
              <span className="shrink-0 text-[11px] text-text-faint">{t('top3.existing')}</span>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

function UnfinishedTasks({ tasks, date }: { tasks: Task[]; date: LogicalDate }): ReactElement {
  const { t } = useTranslation('journal');
  return (
    <section>
      <h2 className="mb-2 text-[14px] text-text">
        {t('unfinished.title', { count: tasks.length })}
      </h2>
      <ul className="divide-y divide-border rounded-lg border border-border">
        {tasks.map((task) => (
          <li key={task.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
            <span className="min-w-0 flex-1 truncate text-[13px] text-text">{task.title}</span>
            <Button
              type="button"
              size="sm"
              onClick={() => void reviewActions.unfinished.tomorrow(task.id, date)}
            >
              {t('unfinished.tomorrow')}
            </Button>
            <TextInput
              type="date"
              aria-label={t('unfinished.pick_date')}
              className="h-7 w-36"
              min={addDays(date, 1)}
              onChange={(event) => {
                const value = event.target.value;
                if (isLogicalDate(value)) void reviewActions.unfinished.toDate(task.id, value);
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => void reviewActions.unfinished.removeDate(task.id)}
            >
              {t('unfinished.no_date')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => void reviewActions.unfinished.cancel(task.id)}
            >
              {t('unfinished.cancel')}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
