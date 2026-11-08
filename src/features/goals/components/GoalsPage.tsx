import { Columns3, ChartGantt, List, Plus, Settings2, Sparkles } from 'lucide-react';
import { useCallback, useMemo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { buildForest, filterGoals } from '@/domain/goals/filter';
import { getLogicalDate } from '@/domain/time';
import { systemTimeZone } from '@/services/clock';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { Tooltip } from '@/ui/Tooltip';
import { useSetting, useSettingBinding } from '../../settings/hooks';
import { reportFailure } from '../../settings/components/reportFailure';
import { useToday } from '../../tasks/useToday';
import { useGoalsSnapshot } from '../hooks';
import { useGoalsUi } from '../store';
import { AreasDialog } from './AreasDialog';
import { GoalBoardView } from './GoalBoardView';
import { GoalFormDialog } from './GoalFormDialog';
import { GoalListView } from './GoalListView';
import { GoalTimelineView } from './GoalTimelineView';
import { GoalsFilters } from './GoalsFilters';

/** The Goals screen: list, board and timeline over the same filtered goals (goals.md). */
export function GoalsPage(): ReactElement {
  const { t } = useTranslation('goals');
  const today = useToday();
  const snapshot = useGoalsSnapshot();
  const { value: view, set: setView } = useSettingBinding('goals.view');
  const { value: groupBy, set: setGroupBy } = useSettingBinding('goals.group_by');
  const { value: sort, set: setSort } = useSettingBinding('goals.sort');
  const { value: zoom, set: setZoom } = useSettingBinding('goals.timeline_zoom');
  const dayStart = useSetting('general.day_start_hour');
  const filter = useGoalsUi((state) => state.filter);
  const openForm = useGoalsUi((state) => state.openForm);
  const setAreasOpen = useGoalsUi((state) => state.setAreasOpen);

  const createdDateOf = useCallback(
    (goal: { createdAt: string }) =>
      getLogicalDate(new Date(goal.createdAt), dayStart, systemTimeZone()),
    [dayStart],
  );

  const all = useMemo(
    () => (snapshot ? snapshot.goals.map((goal) => snapshot.views.get(goal.id)) : []),
    [snapshot],
  );
  const filtered = useMemo(
    () =>
      filterGoals(
        all.flatMap((item) => (item ? [item] : [])),
        filter,
      ),
    [all, filter],
  );
  const forest = useMemo(() => buildForest(filtered, sort), [filtered, sort]);
  const sorted = useMemo(() => {
    // The board shows a flat list in the chosen order.
    const flat: typeof filtered = [];
    const visit = (item: (typeof filtered)[number]): void => {
      flat.push(item);
      for (const child of forest.children.get(item.goal.id) ?? []) visit(child);
    };
    for (const root of forest.roots) visit(root);
    return flat;
  }, [forest]);

  const loading = snapshot === undefined;
  const hasAny = (snapshot?.goals.length ?? 0) > 0;

  return (
    <div>
      <header className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-[24px] text-text">{t('page.title')}</h1>

        <SegmentedControl
          aria-label={t('views.label')}
          value={view}
          onValueChange={(next) => {
            setView(next).catch(reportFailure('goals.view'));
          }}
          options={[
            {
              value: 'list',
              label: (
                <ViewLabel icon={<List size={14} strokeWidth={1.75} />} text={t('views.list')} />
              ),
            },
            {
              value: 'board',
              label: (
                <ViewLabel
                  icon={<Columns3 size={14} strokeWidth={1.75} />}
                  text={t('views.board')}
                />
              ),
            },
            {
              value: 'timeline',
              label: (
                <ViewLabel
                  icon={<ChartGantt size={14} strokeWidth={1.75} />}
                  text={t('views.timeline')}
                />
              ),
            },
          ]}
        />
        {view === 'list' ? (
          <SegmentedControl
            aria-label={t('group_by.label')}
            value={groupBy}
            onValueChange={(next) => {
              setGroupBy(next).catch(reportFailure('goals.group_by'));
            }}
            options={[
              { value: 'area', label: t('group_by.area') },
              { value: 'status', label: t('group_by.status') },
            ]}
          />
        ) : null}

        <Button
          variant="ghost"
          onClick={() => {
            setAreasOpen(true);
          }}
        >
          <Settings2 size={14} strokeWidth={1.75} aria-hidden="true" />
          {t('page.areas')}
        </Button>
        <Tooltip content={t('page.new_ai_soon')}>
          <span>
            <Button variant="secondary" disabled>
              <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
              {t('page.new_ai')}
            </Button>
          </span>
        </Tooltip>
        <Button
          variant="primary"
          onClick={() => {
            openForm();
          }}
        >
          <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
          {t('page.new')}
        </Button>
      </header>

      {hasAny ? (
        <GoalsFilters
          areas={snapshot?.areas ?? []}
          sort={sort}
          onSortChange={(next) => {
            setSort(next).catch(reportFailure('goals.sort'));
          }}
          count={filtered.length}
        />
      ) : null}

      {loading ? (
        <div aria-busy="true" className="py-16" />
      ) : !hasAny ? (
        <EmptyState
          title={t('page.empty_title')}
          hint={t('page.empty_hint')}
          action={
            <Button
              variant="primary"
              onClick={() => {
                openForm();
              }}
            >
              <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
              {t('page.new')}
            </Button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState title={t('page.no_match_title')} hint={t('page.no_match_hint')} />
      ) : view === 'list' ? (
        <GoalListView forest={forest} areas={snapshot.areas} groupBy={groupBy} sort={sort} />
      ) : view === 'board' ? (
        <GoalBoardView views={sorted} areas={snapshot.areas} />
      ) : (
        <GoalTimelineView
          forest={forest}
          milestones={snapshot.milestones}
          areas={snapshot.areas}
          today={today}
          zoom={zoom}
          onZoomChange={(next) => {
            setZoom(next).catch(reportFailure('goals.timeline_zoom'));
          }}
          createdDateOf={createdDateOf}
        />
      )}

      <GoalFormDialog />
      <AreasDialog />
    </div>
  );
}

function ViewLabel({ icon, text }: { icon: ReactElement; text: string }): ReactElement {
  return (
    <span className="flex items-center gap-1.5">
      {icon}
      {text}
    </span>
  );
}
