import { Link } from '@tanstack/react-router';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Textarea } from '@/ui/Input';
import { goalActions } from '../actions';
import { useCompletionStore, type GoalCompletionNotice } from '../completionStore';

/**
 * The "goal completed" moment: calmer than the level-up. A thin ring, the time it took, the tasks
 * done and the XP earned, and a place for a short retrospective that is saved to the goal.
 * Intensity follows `appearance.celebration` (the "off" case gets a toast instead).
 */
export function GoalCompletedOverlay(): ReactElement {
  const { t } = useTranslation('goals');
  const current = useCompletionStore((state) => state.queue[0]);
  const dismiss = useCompletionStore((state) => state.dismiss);

  return (
    <Dialog
      open={current !== undefined}
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
      title={t('completed.dialog_label')}
      className="w-[400px] overflow-visible"
      overlayClassName="bg-black/60 backdrop-blur-[6px]"
    >
      {/* Keyed by the notice so each goal starts with an empty retrospective. */}
      {current ? <CompletionBody key={current.id} notice={current} onDone={dismiss} /> : null}
    </Dialog>
  );
}

function Stat({ value, label }: { value: string; label: string }): ReactElement {
  return (
    <div className="flex flex-col items-center gap-0.5">
      <dd className="tabular text-[20px] text-text">{value}</dd>
      <dt className="text-[11px] text-text-faint">{label}</dt>
    </div>
  );
}

function CompletionBody({
  notice,
  onDone,
}: {
  notice: GoalCompletionNotice;
  onDone: () => void;
}): ReactElement {
  const { t } = useTranslation('goals');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const finish = async (save: boolean): Promise<void> => {
    if (save && text.trim() !== '') {
      setBusy(true);
      await goalActions.saveRetrospective(notice.goalId, text, t('completed.retro_heading'));
      setBusy(false);
    }
    onDone();
  };

  return (
    <div className="flex flex-col items-center gap-1 pt-2 text-center">
      <span
        aria-hidden="true"
        className="relative flex size-14 items-center justify-center text-accent"
      >
        {/* A single soft ring expands once behind a calm, still one. */}
        <span className="ring-burst absolute inset-0 rounded-full border border-accent" />
        <span className="absolute inset-0 rounded-full border border-border-strong" />
        <svg
          viewBox="0 0 24 24"
          className="relative size-6"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </span>
      <p className="mt-2 text-[12px] font-medium tracking-wider text-text-faint uppercase">
        {t('completed.title')}
      </p>
      <p className="text-[16px] text-text">{notice.title}</p>

      <dl className="mt-4 grid w-full grid-cols-3 gap-2 border-y border-border py-3">
        <Stat
          value={String(notice.daysTaken)}
          label={t('completed.days', { count: notice.daysTaken })}
        />
        <Stat
          value={String(notice.tasksDone)}
          label={t('completed.tasks', { count: notice.tasksDone })}
        />
        <Stat value={`+${String(notice.xp)}`} label="XP" />
      </dl>

      <label className="mt-4 flex w-full flex-col gap-1.5 text-left">
        <span className="text-[12px] text-text-muted">{t('completed.retro_label')}</span>
        <Textarea
          value={text}
          rows={3}
          placeholder={t('completed.retro_placeholder')}
          onChange={(event) => {
            setText(event.target.value);
          }}
        />
      </label>

      <div className="mt-4 flex w-full items-center justify-between gap-2">
        <Link
          to="/goals/$goalId"
          params={{ goalId: notice.goalId }}
          onClick={() => {
            void finish(true);
          }}
          className="text-[12px] text-text-muted hover:text-text hover:underline"
        >
          {t('completed.open_goal')}
        </Link>
        <div className="flex gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              void finish(false);
            }}
          >
            {t('completed.skip')}
          </Button>
          <Button
            variant="primary"
            autoFocus
            disabled={busy}
            onClick={() => {
              void finish(true);
            }}
          >
            {text.trim() === '' ? t('completed.continue') : t('completed.save')}
          </Button>
        </div>
      </div>
    </div>
  );
}
