import {
  ArrowDownUp,
  Eye,
  LayoutList,
  Map as MapIcon,
  Network,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { useMemo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import { IconButton } from '@/ui/IconButton';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { Tooltip } from '@/ui/Tooltip';
import { useFormatters } from '@/ui/useFormatters';
import { setSetting } from '../../settings/actions';
import { useSetting } from '../../settings/hooks';
import { reportFailure } from '../../settings/components/reportFailure';
import { skillActions } from '../actions';
import { useSkillsSnapshot } from '../hooks';
import { useSkillsUi } from '../store';
import { NewTreeDialog } from './NewTreeDialog';
import { PrerequisiteDialog } from './PrerequisiteDialog';
import { SkillCanvas } from './SkillCanvas';
import { SkillDetailPanel } from './SkillDetailPanel';
import { SkillFormDialog } from './SkillFormDialog';
import { SkillListView } from './SkillListView';
import { SkillTaskDialog } from './SkillTaskDialog';
import { TreeFormDialog } from './TreeFormDialog';
import { TreeList } from './TreeList';

/** The Skills screen: trees on the left, the canvas (or list) in the middle, details on the right. */
export function SkillsPage(): ReactElement {
  const { t } = useTranslation('skills');
  const f = useFormatters();
  const snapshot = useSkillsSnapshot();
  const savedTree = useSetting('skills.selected_tree');
  const viewMode = useSetting('skills.view');
  const direction = useSetting('skills.direction');
  const minimap = useSetting('skills.show_minimap');
  const editMode = useSkillsUi((state) => state.editMode);
  const setEditMode = useSkillsUi((state) => state.setEditMode);
  const selectedSkillId = useSkillsUi((state) => state.selectedSkillId);
  const select = useSkillsUi((state) => state.select);
  const setNewTreeOpen = useSkillsUi((state) => state.setNewTreeOpen);
  const openSkillForm = useSkillsUi((state) => state.openSkillForm);

  const trees = useMemo(() => snapshot?.trees ?? [], [snapshot]);
  const current = trees.find((view) => view.tree.id === savedTree) ?? trees[0];
  // A skill selected in another tree (or deleted) has no panel here.
  const selectedSkill = current?.skills.find((skill) => skill.id === selectedSkillId);

  const selectTree = (treeId: string): void => {
    select(null);
    setSetting('skills.selected_tree', treeId).catch(reportFailure('skills.selected_tree'));
  };

  const empty = snapshot !== undefined && trees.length === 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-[24px] text-text">{t('page.title')}</h1>
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="primary"
            onClick={() => {
              setNewTreeOpen(true);
            }}
          >
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            {t('page.new_tree')}
          </Button>
        </div>
      </header>

      {empty ? (
        <EmptyState
          title={t('page.empty_title')}
          hint={t('page.empty_hint')}
          action={
            <Button
              variant="primary"
              onClick={() => {
                setNewTreeOpen(true);
              }}
            >
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
              {t('page.new_tree')}
            </Button>
          }
        />
      ) : (
        <div className="flex min-h-0 flex-1 gap-4">
          <aside className="w-56 shrink-0 overflow-y-auto">
            <TreeList trees={trees} selectedId={current?.tree.id ?? null} onSelect={selectTree} />
          </aside>

          <section className="flex min-w-0 flex-1 flex-col gap-3">
            {current ? (
              <>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="min-w-0">
                    <h2 className="truncate text-[16px] text-text">{current.tree.name}</h2>
                    <p className="tabular text-[12px] text-text-muted">
                      {t('page.stats', {
                        mastered: current.stats.mastered,
                        total: current.stats.total,
                        percent: f.number(Math.round(current.stats.progress * 100)),
                      })}
                    </p>
                  </div>
                  <div className="ml-auto flex flex-wrap items-center gap-2">
                    <SegmentedControl
                      aria-label={t('toolbar.view')}
                      value={viewMode}
                      onValueChange={(next) => {
                        setSetting('skills.view', next).catch(reportFailure('skills.view'));
                      }}
                      options={[
                        {
                          value: 'canvas',
                          label: (
                            <span className="flex items-center gap-1.5">
                              <Network size={13} strokeWidth={1.75} aria-hidden="true" />
                              {t('toolbar.canvas')}
                            </span>
                          ),
                        },
                        {
                          value: 'list',
                          label: (
                            <span className="flex items-center gap-1.5">
                              <LayoutList size={13} strokeWidth={1.75} aria-hidden="true" />
                              {t('toolbar.list')}
                            </span>
                          ),
                        },
                      ]}
                    />
                    {viewMode === 'canvas' ? (
                      <>
                        <Tooltip content={t('toolbar.direction_hint')}>
                          <IconButton
                            label={t(
                              direction === 'TB' ? 'toolbar.to_horizontal' : 'toolbar.to_vertical',
                            )}
                            icon={<ArrowDownUp size={14} strokeWidth={1.75} />}
                            variant="ghost"
                            className={direction === 'LR' ? '-rotate-90' : undefined}
                            onClick={() => {
                              setSetting(
                                'skills.direction',
                                direction === 'TB' ? 'LR' : 'TB',
                              ).catch(reportFailure('skills.direction'));
                            }}
                          />
                        </Tooltip>
                        <IconButton
                          label={t('toolbar.minimap')}
                          icon={<MapIcon size={14} strokeWidth={1.75} />}
                          variant={minimap ? 'active' : 'ghost'}
                          aria-pressed={minimap}
                          onClick={() => {
                            setSetting('skills.show_minimap', !minimap).catch(
                              reportFailure('skills.show_minimap'),
                            );
                          }}
                        />
                        <IconButton
                          label={t('toolbar.reset_layout')}
                          icon={<RotateCcw size={14} strokeWidth={1.75} />}
                          variant="ghost"
                          onClick={() => {
                            void skillActions.resetLayout(current.tree.id);
                          }}
                        />
                        <Tooltip content={t('toolbar.edit_hint')}>
                          <Button
                            variant={editMode ? 'primary' : 'secondary'}
                            aria-pressed={editMode}
                            onClick={() => {
                              setEditMode(!editMode);
                            }}
                          >
                            {editMode ? (
                              <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
                            ) : (
                              <Eye size={14} strokeWidth={1.75} aria-hidden="true" />
                            )}
                            {editMode ? t('toolbar.editing') : t('toolbar.viewing')}
                          </Button>
                        </Tooltip>
                      </>
                    ) : null}
                    <Button
                      onClick={() => {
                        openSkillForm({ mode: 'create', treeId: current.tree.id });
                      }}
                    >
                      <Plus size={14} strokeWidth={2} aria-hidden="true" />
                      {t('toolbar.add_skill')}
                    </Button>
                  </div>
                </div>

                {current.recommendations.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex items-center gap-1 text-[12px] text-text-faint">
                      <Sparkles size={12} strokeWidth={1.75} aria-hidden="true" />
                      {t('page.next')}
                    </span>
                    {current.recommendations.slice(0, 3).map((item) => {
                      const skill = current.skills.find((s) => s.id === item.skillId);
                      return skill ? (
                        <button
                          key={item.skillId}
                          type="button"
                          onClick={() => {
                            select(skill.id);
                          }}
                          title={
                            item.xpToUnlock !== null
                              ? t('page.next_hint', { xp: f.number(item.xpToUnlock) })
                              : undefined
                          }
                          className="rounded-md bg-bg-hover px-2 py-0.5 text-[12px] text-text-muted transition-colors hover:text-text"
                        >
                          {skill.name}
                        </button>
                      ) : null;
                    })}
                  </div>
                ) : null}

                <div className="min-h-72 flex-1">
                  {viewMode === 'canvas' ? (
                    <SkillCanvas view={current} statuses={snapshot?.statuses ?? new Map()} />
                  ) : (
                    <SkillListView view={current} statuses={snapshot?.statuses ?? new Map()} />
                  )}
                </div>
              </>
            ) : null}
          </section>

          {selectedSkill ? (
            <aside
              aria-label={t('detail.aria')}
              className="w-[340px] shrink-0 overflow-y-auto rounded-xl border border-border bg-bg-elevated"
            >
              <SkillDetailPanel skillId={selectedSkill.id} />
            </aside>
          ) : null}
        </div>
      )}

      <NewTreeDialog />
      <TreeFormDialog />
      <SkillFormDialog />
      <PrerequisiteDialog />
      <SkillTaskDialog />
    </div>
  );
}
