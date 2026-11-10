import { Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { useEffect, type ReactElement } from 'react';
import { cn } from '@/lib/cn';
import { LevelUpOverlay } from '@/features/gamification/components/LevelUpOverlay';
import { AchievementEffects } from '@/features/achievements/AchievementEffects';
import { AskAiDialog } from '@/features/ai/components/AskAiDialog';
import { OnboardingWizard } from '@/features/profile/components/OnboardingWizard';
import { FocusEffects } from '@/features/focus/FocusEffects';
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
import { registerHotkey } from '@/services/hotkeys';
import { ToastViewport } from '@/ui/toast/ToastViewport';
import { CommandPalette } from './CommandPalette';
import { RightPanel } from './RightPanel';
import { Sidebar } from './Sidebar';
import { TitleBar } from './TitleBar';
import { useShellStore } from './shellStore';

/** Global in-app shortcuts that belong to the shell itself. */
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
        combo: 'mod+k',
        handler: () => {
          useShellStore.getState().togglePalette();
        },
      }),
      registerHotkey({
        id: 'right-panel.toggle',
        combo: 'mod+j',
        handler: () => {
          useShellStore.getState().toggleRightPanel();
        },
      }),
      // Today's daily note (Obsidian's Daily Notes habit), from anywhere in the app.
      registerHotkey({
        id: 'notes.daily',
        combo: 'mod+d',
        handler: () => {
          void openDailyNote(navigate);
        },
      }),
      registerHotkey({ id: 'task.new', combo: 'n', handler: newTask }),
      registerHotkey({ id: 'task.new.mod', combo: 'mod+n', handler: newTask }),
      // Inside a text field Ctrl+Z belongs to the field's own undo.
      registerHotkey({
        id: 'undo',
        combo: 'mod+z',
        skipInInput: true,
        handler: () => {
          void taskActions.undo();
        },
      }),
      registerHotkey({
        id: 'redo',
        combo: 'mod+shift+z',
        skipInInput: true,
        handler: () => {
          void taskActions.redo();
        },
      }),
      registerHotkey({
        id: 'redo.y',
        combo: 'mod+y',
        skipInInput: true,
        handler: () => {
          void taskActions.redo();
        },
      }),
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
    <div className="flex h-full flex-col bg-bg text-text">
      <TitleBar />
      <div className="relative flex min-h-0 flex-1">
        <Sidebar />
        <main className="min-w-0 flex-1 overflow-y-auto">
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
      <OnboardingWizard />
      <ToastViewport />
    </div>
  );
}
