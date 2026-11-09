import { createInlineParser } from '@/features/notes/parseBackend';
import { createMirrorService, type MirrorService } from '@/features/notes/mirrorService';
import { createNotesService, type NotesService } from '@/features/notes/service';
import { createVaultIndex, type VaultIndex } from '@/features/notes/vaultIndex';
import { createMemoryVaultFs, type MemoryVaultFs } from '@/services/vault/memoryVaultFs';
import type { MirrorLabels } from '@/domain/notes/mirror';
import type { Settings } from '@/domain/settings/schema';
import { createHarness, type Harness } from './harness';

export const TEST_LABELS: MirrorLabels = {
  header: 'generated',
  why: 'Why',
  progress: 'Progress',
  deadline: 'Deadline',
  milestones: 'Milestones',
  skills: 'Skills',
  tree: 'Tree',
  goal: 'Goal',
  openTasks: 'Open tasks',
  description: 'Description',
  mastery: 'Mastery',
  resources: 'Resources',
  prerequisites: 'Prerequisites',
  recent: 'Recent',
  level: 'Level',
  tier: 'Tier',
  xp: 'XP',
  levelOf: '{{level}}/{{max}}',
};

export interface NotesHarness extends Harness {
  fs: MemoryVaultFs;
  index: VaultIndex;
  notes: NotesService;
  mirror: MirrorService;
  /** Opens the vault and runs the first scan. */
  openVault(): Promise<void>;
}

/**
 * The task stack of `createHarness` plus a vault: an in-memory file system, the index and the
 * notes service. `files` seeds the vault before it is opened.
 */
export function createNotesHarness(
  files: Record<string, string> = {},
  settings: Partial<Settings> = {},
  start?: string,
): NotesHarness {
  const base = createHarness(start, settings);
  const fs = createMemoryVaultFs(files);
  const index = createVaultIndex({
    fs,
    repos: base.repos,
    clock: base.clock,
    getSettings: () => base.settings,
    bus: base.bus,
    parser: createInlineParser(),
  });
  const notes = createNotesService({
    fs,
    repos: base.repos,
    clock: base.clock,
    getSettings: () => base.settings,
    timeZone: 'UTC',
    bus: base.bus,
    index,
  });
  const mirror = createMirrorService({
    repos: base.repos,
    clock: base.clock,
    getSettings: () => base.settings,
    timeZone: 'UTC',
    bus: base.bus,
    fs,
    index,
    notes,
    goals: base.goals,
    labels: () => TEST_LABELS,
    debounceMs: 0,
    onError: (error) => {
      throw error instanceof Error ? error : new Error(String(error));
    },
  });
  return {
    ...base,
    fs,
    index,
    notes,
    mirror,
    async openVault() {
      await index.open();
      await index.syncAll();
    },
  };
}
