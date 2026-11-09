import type { UseNavigateResult } from '@tanstack/react-router';
import { notesActions } from './actions';

/** Ctrl+D: go to the Notes page and open (creating if needed) today's daily note. */
export async function openDailyNote(navigate: UseNavigateResult<string>): Promise<void> {
  await navigate({ to: '/notes' });
  await notesActions.openDaily();
}
