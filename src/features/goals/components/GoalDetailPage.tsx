import { Link, useRouterState } from '@tanstack/react-router';
import { ArrowLeft, CheckCheck, ChevronRight } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { ancestorsOf } from '@/domain/goals/tree';
import type { GoalView } from '@/domain/goals/view';
import { Button } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
import { EmptyState } from '@/ui/EmptyState';
import { TextInput } from '@/ui/Input';
import { ProgressRing } from '@/ui/ProgressRing';
import { TabBar } from '@/ui/TabBar';
import { useToday } from '../../tasks/useToday';
import { goalActions } from '../actions';
import { useGoalsSnapshot } from '../hooks';
import { GoalFormDialog } from './GoalFormDialog';
import { GoalIcon } from './GoalIcon';
import { GoalMenu } from './GoalMenu';
import { GoalTasksTab } from './GoalTasksTab';
import { MilestonesTab } from './MilestonesTab';
import { OverviewTab } from './OverviewTab';
import { PaceBadge } from './PaceBadge';
import { GoalHabitsTab } from '../../habits/components/GoalHabitsTab';
import { GoalSkillsTab } from '../../skills/components/GoalSkillsTab';
import { EntityNotes } from '@/features/notes/components/EntityNotes';
import { GoalAiTab } from '../../ai/components/GoalAiTab';
import { StatsTab } from './StatsTab';

const TABS = [
  'overview',
  'milestones',
  'tasks',
  'skills',
  'habits',
  'notes',
  'stats',
  'ai',
] as const;
type TabId = (typeof TABS)[number];

/** One goal: overview, milestones, tasks, stats (docs/features/goals.md "Goal detail page"). */
export function GoalDetailPage(): ReactElement {
  const { t } = useTranslation('goals');
  // `/goals/<id>`: read the id from the location (the code-based route tree types params loosely).
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const goalId = pathname.split('/')[2];
  const snapshot = useGoalsSnapshot();
  const view = goalId ? snapshot?.views.get(goalId) : undefined;
  const [tab, setTab] = useState<TabId>('overview');

  if (snapshot === undefined) return <div aria-busy="true" className="py-16" />;
  if (!view) {
    return (
      <EmptyState
        title={t('detail.not_found_title')}
        hint={t('detail.not_found_hint')}
        action={
          <Link to="/goals">
            <Button variant="secondary">
              <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
              {t('detail.back')}
            </Button>
          </Link>
        }
      />
    );
  }

  const ancestors = ancestorsOf(snapshot.goals, view.goal.id);

  return (
    <div>
      <nav
        aria-label={t('detail.breadcrumb')}
        className="mb-3 flex items-center gap-1 text-[12px] text-text-muted"
      >
        <Link to="/goals" className="flex items-center gap-1 hover:text-text hover:underline">
          <ArrowLeft size={12} strokeWidth={1.75} aria-hidden="true" />
          {t('detail.back')}
        </Link>
        {ancestors.map((ancestor) => (
          <span key={ancestor.id} className="flex items-center gap-1">
            <ChevronRight
              size={12}
              strokeWidth={1.75}
              aria-hidden="true"
              className="text-text-faint"
            />
            <Link
              to="/goals/$goalId"
              params={{ goalId: ancestor.id }}
              className="max-w-40 truncate hover:text-text hover:underline"
            >
              {snapshot.views.get(ancestor.id)?.goal.title}
            </Link>
          </span>
        ))}
      </nav>

      <Header
        view={view}
        areaColor={snapshot.areas.find((area) => area.id === view.goal.areaId)?.color ?? null}
      />

      {view.readyToComplete ? <ReadyBanner view={view} /> : null}

      <TabBar
        value={tab}
        onValueChange={setTab}
        idPrefix="goal"
        aria-label={t('detail.tabs')}
        className="mt-5 mb-5"
        tabs={TABS.map((value) => ({ value, label: t(`detail.tab_${value}`) }))}
      />

      <div role="tabpanel" id={`goal-panel-${tab}`} aria-labelledby={`goal-tab-${tab}`}>
        <TabPanel tab={tab} view={view} />
      </div>

      <GoalFormDialog />
    </div>
  );
}

function TabPanel({ tab, view }: { tab: TabId; view: GoalView }): ReactElement {
  const today = useToday();
  switch (tab) {
    case 'overview':
      return <OverviewTab view={view} today={today} />;
    case 'milestones':
      return <MilestonesTab goal={view.goal} today={today} />;
    case 'tasks':
      return <GoalTasksTab goal={view.goal} today={today} />;
    case 'stats':
      return <StatsTab goal={view.goal} today={today} />;
    case 'habits':
      return <GoalHabitsTab goalId={view.goal.id} />;
    case 'skills':
      return <GoalSkillsTab goalId={view.goal.id} />;
    case 'notes':
      return (
        <EntityNotes
          type="goal"
          id={view.goal.id}
          title={view.goal.title}
          notePath={view.goal.notePath}
        />
      );
    case 'ai':
      return <GoalAiTab goal={view.goal} />;
  }
}

function Header({ view, areaColor }: { view: GoalView; areaColor: string | null }): ReactElement {
  const { t } = useTranslation('goals');
  const { goal, progress, pace } = view;
  const open = goal.status === 'active' || goal.status === 'paused';
  const done = goal.status === 'completed';
  const tone = done ? 'success' : pace && pace.status !== 'on_track' ? 'warning' : 'accent';

  return (
    <header className="group flex items-start gap-4">
      <GoalIcon name={goal.icon} color={goal.color ?? areaColor} size={44} />
      <div className="min-w-0 flex-1">
        <TitleField key={goal.title} goalId={goal.id} title={goal.title} done={done} />
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-1">
          <Chip tone={done ? 'success' : goal.status === 'active' ? 'accent' : 'neutral'}>
            {t(`status.${goal.status}`)}
          </Chip>
          {pace ? <PaceBadge pace={pace} /> : null}
        </div>
      </div>
      <ProgressRing
        value={progress}
        size={56}
        stroke={4}
        tone={tone}
        label={t('card.progress_label', { title: goal.title })}
      >
        <span className="text-[13px] text-text">{Math.round(progress * 100)}%</span>
      </ProgressRing>
      {open ? (
        <Button
          variant={view.readyToComplete ? 'primary' : 'secondary'}
          onClick={() => {
            void goalActions.complete(goal.id);
          }}
        >
          <CheckCheck size={14} strokeWidth={1.75} aria-hidden="true" />
          {t('detail.complete')}
        </Button>
      ) : null}
      {done ? (
        <Button
          variant="secondary"
          onClick={() => {
            void goalActions.reopen(goal.id);
          }}
        >
          {t('menu.reopen')}
        </Button>
      ) : null}
      <GoalMenu goal={goal} showOpen={false} />
    </header>
  );
}

function TitleField({
  goalId,
  title,
  done,
}: {
  goalId: string;
  title: string;
  done: boolean;
}): ReactElement {
  const { t } = useTranslation('goals');
  const [draft, setDraft] = useState(title);

  const commit = (): void => {
    const next = draft.trim();
    if (next !== '' && next !== title) void goalActions.update(goalId, { title: next });
    else setDraft(title);
  };

  return (
    <TextInput
      value={draft}
      aria-label={t('detail.title_label')}
      maxLength={200}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') {
          setDraft(title);
          event.currentTarget.blur();
        }
      }}
      className={
        'h-10 border-transparent bg-transparent px-1 text-[22px] font-medium hover:border-border ' +
        (done ? 'text-text-muted' : '')
      }
    />
  );
}

/** Progress reached 100% on a goal that is still open: offer to complete it (never forced). */
function ReadyBanner({ view }: { view: GoalView }): ReactElement {
  const { t } = useTranslation('goals');
  return (
    <div
      role="status"
      className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-success/30 bg-success-soft px-4 py-3"
    >
      <p className="text-[13px] text-text">{t('detail.ready_banner')}</p>
      <Button
        variant="primary"
        size="sm"
        onClick={() => {
          void goalActions.complete(view.goal.id);
        }}
      >
        {t('detail.complete')}
      </Button>
    </div>
  );
}
