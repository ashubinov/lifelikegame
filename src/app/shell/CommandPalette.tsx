import { useNavigate } from '@tanstack/react-router';
import { Command } from 'cmdk';
import {
  ChartColumn,
  Inbox,
  Keyboard,
  ListChecks,
  Maximize2,
  ListPlus,
  ListTodo,
  PanelLeft,
  PanelRight,
  Palette,
  Plus,
  Redo2,
  Repeat,
  Sparkles,
  Undo2,
  CalendarRange,
  CalendarDays,
  FileText,
  Network,
  NotebookPen,
  Target,
  Timer,
  Waypoints,
} from 'lucide-react';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { resolveSidebarItems } from '@/domain/nav';
import { parseQuickAdd } from '@/domain/parse/quickAdd';
import { BUILTIN_THEMES } from '@/domain/theme/builtin';
import { useGoalViews } from '@/features/goals/hooks';
import { openAiPanel } from '@/features/ai/actions';
import { aiEntries } from '@/features/ai/entries';
import { notesActions } from '@/features/notes/actions';
import { useNoteDialogs } from '@/features/notes/components/dialogsStore';
import { useNoteSearch } from '@/features/notes/hooks';
import { useHabitsSnapshot } from '@/features/habits/hooks';
import { useHabitsUi } from '@/features/habits/store';
import { useGoalsUi } from '@/features/goals/store';
import { useSkillsSnapshot } from '@/features/skills/hooks';
import { useSkillsUi } from '@/features/skills/store';
import { setSetting } from '@/features/settings/actions';
import { useSetting } from '@/features/settings/hooks';
import { useSettingsStore } from '@/features/settings/store';
import { useCosmeticState, useCosmetics } from '@/features/profile/hooks';
import { chooseTheme } from '@/features/settings/themeActions';
import { taskActions } from '@/features/tasks/actions';
import { useTasksUi } from '@/features/tasks/store';
import { useToday } from '@/features/tasks/useToday';
import { logger } from '@/services/logger';
import { Kbd } from '@/ui/Kbd';
import { ICON_STROKE, NAV_ICONS, NAV_PATHS } from './navItems';
import { focusActions } from '@/features/focus/actions';
import { useFocusMode } from '@/features/focus/modeStore';
import { useShellStore } from './shellStore';

const itemClass =
  'flex h-9 cursor-default items-center gap-3 rounded-md px-3 text-[13px] text-text-muted select-none ' +
  'data-[selected=true]:bg-bg-active data-[selected=true]:text-text';
const groupClass =
  '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] ' +
  '[&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider ' +
  '[&_[cmdk-group-heading]]:text-text-faint';

function report(action: string): (error: unknown) => void {
  return (error) => {
    logger.error(`command "${action}" failed`, error);
  };
}

/**
 * The global command palette (Ctrl+K), skeleton edition: navigation, theme switching and a
 * few interface toggles. Later milestones register more commands (create task, open note,
 * start focus, ask the AI).
 */
export function CommandPalette(): ReactElement {
  const { t } = useTranslation([
    'shell',
    'nav',
    'settings',
    'tasks',
    'goals',
    'habits',
    'skills',
    'notes',
    'focus',
    'journal',
  ]);
  const today = useToday();
  const cosmetics = useCosmetics();
  const cosmeticState = useCosmeticState();
  const currentThemeId = useSetting('appearance.theme_id');
  const weekStart = useSetting('general.week_start');
  const [search, setSearch] = useState('');
  const navigate = useNavigate();
  const open = useShellStore((state) => state.paletteOpen);
  const setOpen = useShellStore((state) => state.setPaletteOpen);
  const toggleRightPanel = useShellStore((state) => state.toggleRightPanel);
  const savedItems = useSetting('layout.sidebar_items');
  const sidebarCollapsed = useSetting('layout.sidebar_collapsed');
  const goalViews = useGoalViews();
  const openGoalForm = useGoalsUi((state) => state.openForm);
  const habitsSnapshot = useHabitsSnapshot();
  const openHabitForm = useHabitsUi((state) => state.openCreate);
  const skillsSnapshot = useSkillsSnapshot();
  const setNewTreeOpen = useSkillsUi((state) => state.setNewTreeOpen);
  const noteHits = useNoteSearch(open && search.trim().length >= 2 ? search : '').slice(0, 8);

  // Every screen is reachable from the palette, even if hidden in the sidebar.
  const screens = useMemo(() => resolveSidebarItems(savedItems), [savedItems]);

  const run = (action: () => unknown, name: string): void => {
    setOpen(false);
    Promise.resolve().then(action).catch(report(name));
  };

  const close = (): void => {
    setOpen(false);
    setSearch('');
  };

  // Typing a sentence offers to create it as a task, parsed like the quick-add bar.
  const draft = useMemo(
    () =>
      parseQuickAdd(search, {
        today,
        weekStart,
        links: { goals: false, skills: false },
      }),
    [search, today, weekStart],
  );

  const goTo = (to: '/today' | '/today/upcoming' | '/today/inbox' | '/today/all'): void => {
    close();
    navigate({ to }).catch(report(`navigate ${to}`));
  };

  const item = (
    key: string,
    label: string,
    icon: ReactNode,
    onSelect: () => void,
    keywords: string[] = [],
  ): ReactElement => (
    <Command.Item
      key={key}
      value={`${key} ${label}`}
      keywords={keywords}
      onSelect={onSelect}
      className={itemClass}
    >
      <span className="shrink-0 text-text-faint">{icon}</span>
      <span className="truncate">{label}</span>
    </Command.Item>
  );

  return (
    <Command.Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch('');
      }}
      label={t('shell:titlebar.search')}
      overlayClassName="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]"
      contentClassName="page-enter fixed top-[16%] left-1/2 z-50 w-[560px] max-w-[92vw] -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-bg-overlay shadow-lg"
    >
      <Command.Input
        value={search}
        onValueChange={setSearch}
        placeholder={t('shell:palette.placeholder')}
        className="h-12 w-full border-b border-border bg-transparent px-4 text-[14px] text-text outline-none placeholder:text-text-faint"
      />
      <Command.List className="max-h-[360px] overflow-y-auto p-2">
        <Command.Empty className="px-3 py-8 text-center text-[13px] text-text-muted">
          {t('shell:palette.empty')}
        </Command.Empty>

        {draft.title ? (
          <Command.Group heading={t('tasks:palette.group')} className={groupClass}>
            <Command.Item
              forceMount
              value={`create-task ${search}`}
              onSelect={() => {
                close();
                void taskActions.createFromQuickAdd(
                  draft,
                  {
                    defaultDate:
                      useSettingsStore.getState().settings['tasks.quick_add_default_date'] ===
                      'today'
                        ? today
                        : null,
                  },
                  today,
                );
              }}
              className={itemClass}
            >
              <span className="shrink-0 text-text-faint">
                <ListPlus size={16} strokeWidth={ICON_STROKE} />
              </span>
              <span className="truncate">{t('tasks:palette.create', { title: draft.title })}</span>
            </Command.Item>
          </Command.Group>
        ) : null}

        <Command.Group heading={t('focus:palette.group')} className={groupClass}>
          {item(
            'focus-toggle',
            t('focus:palette.toggle'),
            <Timer size={16} strokeWidth={ICON_STROKE} />,
            () => {
              close();
              void focusActions.toggleForTask(null);
            },
            ['pomodoro', 'помидор', 'фокус'],
          )}
          {item(
            'focus-overlay',
            t('focus:overlay.open'),
            <Maximize2 size={16} strokeWidth={ICON_STROKE} />,
            () => {
              close();
              useFocusMode.getState().setOverlay(true);
            },
          )}
          {item(
            'review-daily',
            t('journal:actions.daily'),
            <NotebookPen size={16} strokeWidth={ICON_STROKE} />,
            () => {
              close();
              navigate({
                to: '/journal/review/$type/$date',
                params: { type: 'daily', date: today },
              }).catch(report('navigate review'));
            },
            ['review', 'итоги'],
          )}
          {item(
            'review-weekly',
            t('journal:actions.weekly'),
            <CalendarRange size={16} strokeWidth={ICON_STROKE} />,
            () => {
              close();
              navigate({
                to: '/journal/review/$type/$date',
                params: { type: 'weekly', date: today },
              }).catch(report('navigate review'));
            },
            ['review', 'итоги'],
          )}
          {item(
            'cheatsheet',
            t('settings:hotkeys.cheatsheet'),
            <Keyboard size={16} strokeWidth={ICON_STROKE} />,
            () => {
              close();
              useShellStore.getState().setCheatSheetOpen(true);
            },
            ['hotkeys', 'клавиши', 'shortcuts'],
          )}
        </Command.Group>

        <Command.Group heading={t('tasks:palette.group')} className={groupClass}>
          {item(
            'task-new',
            t('tasks:palette.new_task'),
            <Plus size={16} strokeWidth={ICON_STROKE} />,
            () => {
              close();
              goTo('/today');
              useTasksUi.getState().requestQuickAddFocus();
            },
          )}
          {item(
            'task-inbox',
            t('tasks:palette.go_inbox'),
            <Inbox size={16} strokeWidth={ICON_STROKE} />,
            () => {
              goTo('/today/inbox');
            },
          )}
          {item(
            'task-upcoming',
            t('tasks:palette.go_upcoming'),
            <CalendarRange size={16} strokeWidth={ICON_STROKE} />,
            () => {
              goTo('/today/upcoming');
            },
          )}
          {item(
            'task-all',
            t('tasks:palette.go_all'),
            <ListTodo size={16} strokeWidth={ICON_STROKE} />,
            () => {
              goTo('/today/all');
            },
          )}
          {item(
            'undo',
            t('tasks:palette.undo'),
            <Undo2 size={16} strokeWidth={ICON_STROKE} />,
            () => {
              run(() => taskActions.undo(), 'undo');
            },
          )}
          {item(
            'redo',
            t('tasks:palette.redo'),
            <Redo2 size={16} strokeWidth={ICON_STROKE} />,
            () => {
              run(() => taskActions.redo(), 'redo');
            },
          )}
        </Command.Group>

        <Command.Group heading={t('goals:palette.group')} className={groupClass}>
          {item(
            'goal-new',
            t('goals:palette.new'),
            <Target size={16} strokeWidth={ICON_STROKE} />,
            () => {
              close();
              navigate({ to: '/goals' })
                .then(() => {
                  openGoalForm();
                })
                .catch(report('new goal'));
            },
          )}
          {(goalViews ?? [])
            .filter(({ goal }) => goal.status === 'active' || goal.status === 'paused')
            .map(({ goal }) =>
              item(
                `goal-${goal.id}`,
                t('goals:palette.open', { title: goal.title }),
                <Target size={16} strokeWidth={ICON_STROKE} />,
                () => {
                  close();
                  navigate({ to: '/goals/$goalId', params: { goalId: goal.id } }).catch(
                    report('open goal'),
                  );
                },
              ),
            )}
        </Command.Group>

        <Command.Group heading={t('habits:palette.group')} className={groupClass}>
          {item(
            'habit-new',
            t('habits:palette.new'),
            <Repeat size={16} strokeWidth={ICON_STROKE} />,
            () => {
              close();
              navigate({ to: '/habits' })
                .then(() => {
                  openHabitForm();
                })
                .catch(report('new habit'));
            },
          )}
          {(habitsSnapshot?.views ?? []).map(({ habit }) =>
            item(
              `habit-${habit.id}`,
              t('habits:palette.open', { title: habit.title }),
              <Repeat size={16} strokeWidth={ICON_STROKE} />,
              () => {
                close();
                navigate({ to: '/habits/$habitId', params: { habitId: habit.id } }).catch(
                  report('open habit'),
                );
              },
            ),
          )}
        </Command.Group>

        <Command.Group heading={t('skills:palette.group')} className={groupClass}>
          {item(
            'skill-tree-new',
            t('skills:palette.new_tree'),
            <Network size={16} strokeWidth={ICON_STROKE} />,
            () => {
              close();
              navigate({ to: '/skills' })
                .then(() => {
                  setNewTreeOpen(true);
                })
                .catch(report('new skill tree'));
            },
          )}
          {(skillsSnapshot?.trees ?? []).flatMap((view) =>
            view.skills.map((skill) =>
              item(
                `skill-${skill.id}`,
                t('skills:palette.open', { name: skill.name, tree: view.tree.name }),
                <Network size={16} strokeWidth={ICON_STROKE} />,
                () => {
                  close();
                  setSetting('skills.selected_tree', view.tree.id)
                    .then(() => navigate({ to: '/skills' }))
                    .then(() => {
                      useSkillsUi.getState().select(skill.id);
                    })
                    .catch(report('open skill'));
                },
                [view.tree.name],
              ),
            ),
          )}
        </Command.Group>

        <Command.Group heading={t('shell:palette.group_ai')} className={groupClass}>
          {item(
            'ai-ask',
            t('shell:palette.ai_ask'),
            <Sparkles size={16} strokeWidth={ICON_STROKE} />,
            () => {
              close();
              openAiPanel();
            },
            ['ai', 'ии', 'agent', 'агент', 'coach'],
          )}
          {item(
            'ai-goal',
            t('shell:palette.ai_goal'),
            <Target size={16} strokeWidth={ICON_STROKE} />,
            () => {
              close();
              aiEntries.newGoal();
            },
            ['ai', 'ии', 'goal', 'цель'],
          )}
          {item(
            'ai-plan',
            t('shell:palette.ai_plan'),
            <ListChecks size={16} strokeWidth={ICON_STROKE} />,
            () => {
              close();
              void aiEntries.planDay();
            },
            ['ai', 'ии', 'plan', 'план', 'день'],
          )}
          {item(
            'ai-tree',
            t('shell:palette.ai_tree'),
            <Network size={16} strokeWidth={ICON_STROKE} />,
            () => {
              close();
              aiEntries.buildTree();
            },
            ['ai', 'ии', 'skills', 'навыки', 'дерево'],
          )}
          {item(
            'ai-week',
            t('shell:palette.ai_week'),
            <ChartColumn size={16} strokeWidth={ICON_STROKE} />,
            () => {
              close();
              void aiEntries.weeklySummary();
            },
            ['ai', 'ии', 'week', 'неделя', 'итоги'],
          )}
        </Command.Group>

        <Command.Group heading={t('notes:palette.group')} className={groupClass}>
          {item(
            'note-new',
            t('notes:palette.new_note'),
            <NotebookPen size={16} strokeWidth={ICON_STROKE} />,
            () => {
              close();
              navigate({ to: '/notes' })
                .then(() => {
                  useNoteDialogs.getState().open({ kind: 'new-note' });
                })
                .catch(report('new note'));
            },
          )}
          {item(
            'note-daily',
            t('notes:palette.daily'),
            <CalendarDays size={16} strokeWidth={ICON_STROKE} />,
            () => {
              close();
              navigate({ to: '/notes' })
                .then(() => notesActions.openDaily())
                .catch(report('daily note'));
            },
          )}
          {item(
            'note-graph',
            t('notes:palette.open_graph'),
            <Waypoints size={16} strokeWidth={ICON_STROKE} />,
            () => {
              close();
              navigate({ to: '/graph' }).catch(report('open graph'));
            },
          )}
          {noteHits.map((hit) => (
            <Command.Item
              key={hit.id}
              forceMount
              value={`note-hit ${hit.id} ${search}`}
              onSelect={() => {
                close();
                navigate({ to: '/notes' })
                  .then(() => notesActions.open(hit.path))
                  .catch(report('open note'));
              }}
              className={itemClass}
            >
              <span className="shrink-0 text-text-faint">
                <FileText size={16} strokeWidth={ICON_STROKE} />
              </span>
              <span className="truncate">{t('notes:palette.open_note', { title: hit.title })}</span>
            </Command.Item>
          ))}
        </Command.Group>

        <Command.Group heading={t('shell:palette.group_navigate')} className={groupClass}>
          {screens.map(({ id }) => {
            const Icon = NAV_ICONS[id];
            return item(
              `nav-${id}`,
              t(`nav:${id}`),
              <Icon size={16} strokeWidth={ICON_STROKE} />,
              () => {
                setOpen(false);
                navigate({ to: NAV_PATHS[id] }).catch(report(`navigate ${id}`));
              },
              [id],
            );
          })}
        </Command.Group>

        <Command.Group heading={t('shell:palette.group_theme')} className={groupClass}>
          {BUILTIN_THEMES.filter((theme) => {
            // Themes still locked by level are not offered (the one in use stays).
            const cosmetic = cosmetics.find((entry) => entry.id === `theme.${theme.id}`);
            return theme.id === currentThemeId || !cosmetic || cosmeticState(cosmetic).unlocked;
          }).map((theme) =>
            item(
              `theme-${theme.id}`,
              `${t('settings:appearance.theme.label')}: ${t(`settings:themes.${theme.id as 'graphite'}`)}`,
              <Palette size={16} strokeWidth={ICON_STROKE} />,
              () => {
                run(() => chooseTheme(theme.id), `theme ${theme.id}`);
              },
              [theme.id, theme.mode],
            ),
          )}
        </Command.Group>

        <Command.Group heading={t('shell:palette.group_interface')} className={groupClass}>
          {item(
            'toggle-right-panel',
            t('shell:palette.toggle_right_panel'),
            <PanelRight size={16} strokeWidth={ICON_STROKE} />,
            () => {
              setOpen(false);
              toggleRightPanel();
            },
          )}
          {item(
            'toggle-sidebar',
            t('shell:palette.toggle_sidebar'),
            <PanelLeft size={16} strokeWidth={ICON_STROKE} />,
            () => {
              run(
                () => setSetting('layout.sidebar_collapsed', !sidebarCollapsed),
                'toggle sidebar',
              );
            },
          )}
        </Command.Group>
      </Command.List>
      <div className="flex items-center justify-end gap-4 border-t border-border px-3 py-2 text-[11px] text-text-faint">
        <span className="flex items-center gap-1.5">
          <Kbd>↵</Kbd>
          {t('shell:palette.hint_navigate')}
        </span>
        <span className="flex items-center gap-1.5">
          <Kbd>Esc</Kbd>
          {t('shell:palette.hint_close')}
        </span>
      </div>
    </Command.Dialog>
  );
}
