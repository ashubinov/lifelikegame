import { Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { useEffect, type ReactElement } from 'react';
import { cn } from '@/lib/cn';
import { LevelUpOverlay } from '@/features/gamification/components/LevelUpOverlay';
import { AchievementEffects } from '@/features/achievements/AchievementEffects';
import { AskAiDialog } from '@/features/ai/components/AskAiDialog';
import { OnboardingWizard } from '@/features/profile/components/OnboardingWizard';
import { FocusEffects } from '@/features/focus/FocusEffects';
import { FocusOverlay } from '@/features/focus/components/FocusOverlay';
import { XpEffects } from '@/features/gamification/components/XpEffects';
import { GoalCompletedOverlay } from '@/features/goals/components/GoalCompletedOverlay';
import { GoalEffects } from '@/features/goals/GoalEffects';
import { SkillEffects } from '@/features/skills/SkillEffects';
import { NotesEffects } from '@/features/notes/NotesEffects';
import { openDailyNote } from '@/features/notes/openDaily';
import { taskActions } from '@/features/tasks/actions';
import { DeleteConfirm } from '@/features/tasks/components/DeleteConfirm';
import { UiEffects } from '@/features/tasks/components/UiEffects';
import { useTasksUi } from '@/features/tasks/store';
import { focusActions } from '@/features/focus/actions';
import { useFocusMode } from '@/features/focus/modeStore';
import { getReviewService } from '@/features/reviews/actions';
import { registerHotkey } from '@/services/hotkeys';
import { CheatSheet } from './CheatSheet';
import { ToastViewport } from '@/ui/toast/ToastViewport';
import { AppBackground } from '@/ui/theme/AppBackground';
import { DataEffects } from '@/features/data/DataEffects';
import { SoundEffects } from '@/features/gamification/components/SoundEffects';
import { AppLockGate } from '@/features/lock/LockScreen';
import { CommandPalette } from './CommandPalette';
import { RightPanel } from './RightPanel';
import { Sidebar } from './Sidebar';
import { TitleBar } from './TitleBar';
import { useShellStore } from './shellStore';

/** Where the "G then X" shortcuts go. */
const GO_TARGETS: Record<string, string> = {
  'go.today': '/today',
  'go.goals': '/goals',
  'go.habits': '/habits',
  'go.calendar': '/calendar',
  'go.skills': '/skills',
  'go.achievements': '/achievements',
  'go.notes': '/notes',
  'go.graph': '/graph',
  'go.profile': '/profile',
  'go.journal': '/journal',
  'go.stats': '/stats',
};

/**
 * Global in-app shortcuts that belong to the shell itself. The keys come from the hotkey catalog
 * and the user's bindings (Settings → Горячие клавиши); only the handlers live here.
 */
function useShellHotkeys(): void {
  const navigate = useNavigate();

  useEffect(() => {
    const newTask = (): void => {
      // Quick-add lives on the task lists: go there first if the user is elsewhere.
      if (!window.location.pathname.startsWith('/today')) {
        void navigate({ to: '/today' }).then(() => {
          useTasksUi.getState().requestQuickAddFocus();
        });
      } else {
        useTasksUi.getState().requestQuickAddFocus();
      }
    };

    const offs = [
      registerHotkey({
        id: 'palette.toggle',
        handler: () => {
          useShellStore.getState().togglePalette();
        },
      }),
      registerHotkey({
        id: 'right-panel.toggle',
        handler: () => {
          useShellStore.getState().toggleRightPanel();
        },
      }),
      registerHotkey({
        id: 'settings.open',
        handler: () => {
          void navigate({ to: '/settings' });
        },
      }),
      registerHotkey({
        id: 'cheatsheet',
        handler: () => {
          useShellStore.getState().setCheatSheetOpen(true);
        },
      }),
      // Today's daily note (Obsidian's Daily Notes habit), from anywhere in the app.
      registerHotkey({
        id: 'notes.daily',
        handler: () => {
          void openDailyNote(navigate);
        },
      }),
      registerHotkey({
        id: 'review.daily',
        handler: () => {
          void navigate({ to: '/journal' }).then(() =>
            navigate({
              to: '/journal/review/$type/$date',
              params: { type: 'daily', date: getReviewService().today() },
            }),
          );
        },
      }),
      registerHotkey({ id: 'task.new', handler: newTask }),
      registerHotkey({ id: 'task.new.mod', handler: newTask }),
      // F on a focused task row is handled by the row (it knows the task); elsewhere F stops the
      // running session or starts one without a task.
      registerHotkey({
        id: 'focus.toggle',
        handler: () => {
          void focusActions.toggleForTask(null);
        },
      }),
      registerHotkey({
        id: 'focus.overlay',
        handler: () => {
          const mode = useFocusMode.getState();
          mode.setOverlay(!mode.overlayOpen);
        },
      }),
      // Inside a text field Ctrl+Z belongs to the field's own undo.
      registerHotkey({
        id: 'undo',
        skipInInput: true,
        handler: () => {
          void taskActions.undo();
        },
      }),
      registerHotkey({
        id: 'redo',
        skipInInput: true,
        handler: () => {
          void taskActions.redo();
        },
      }),
      registerHotkey({
        id: 'redo.y',
        skipInInput: true,
        handler: () => {
          void taskActions.redo();
        },
      }),
      ...Object.entries(GO_TARGETS).map(([id, to]) =>
        registerHotkey({
          id,
          handler: () => {
            void navigate({ to });
          },
        }),
      ),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [navigate]);
}

/**
 * The app frame (docs/03-design-system.md §5): custom title bar on top, then
 * sidebar | main content | right panel, with the command palette, toasts and the gamification
 * layers floating above.
 */
export function Shell(): ReactElement {
  useShellHotkeys();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  // Pages made of a wide grid use the whole width; the rest keep a comfortable reading column.
  const wide =
    pathname === '/' ||
    pathname.startsWith('/stats') ||
    pathname.startsWith('/calendar') ||
    pathname.startsWith('/skills') ||
    pathname.startsWith('/notes') ||
    pathname.startsWith('/graph') ||
    pathname.startsWith('/ai');

  return (
    <div className="app-shell flex h-full flex-col bg-bg text-text">
      <AppBackground />
      <TitleBar />
      <div className="relative flex min-h-0 flex-1">
        <Sidebar />
        <main className="glass-surface min-w-0 flex-1 overflow-y-auto">
          {/* Re-keyed per route so every page gets the short fade-in. */}
          <div
            key={pathname}
            className={cn('page-enter mx-auto h-full', wide ? 'px-6 py-6' : 'max-w-4xl px-8 py-8')}
          >
            <Outlet />
          </div>
        </main>
        <RightPanel />
      </div>
      <CommandPalette />
      <CheatSheet />
      <AskAiDialog />
      <DeleteConfirm />
      <LevelUpOverlay />
      <GoalCompletedOverlay />
      <XpEffects />
      <UiEffects />
      <GoalEffects />
      <SkillEffects />
      <NotesEffects />
      <AchievementEffects />
      <FocusEffects />
      <FocusOverlay />
      <OnboardingWizard />
      <SoundEffects />
      <DataEffects />
      <ToastViewport />
      <AppLockGate />
    </div>
  );
}
