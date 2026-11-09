/**
 * The notes runtime bound to the real app: the Tauri (or in-memory) vault file system, the
 * indexer, the notes service and the mirror service. Components never touch these directly; they
 * call `notesActions` and read through hooks.
 */
import { isTauri } from '@tauri-apps/api/core';
import { create } from 'zustand';
import { getRepos } from '@/db/instance';
import type { MirrorLabels } from '@/domain/notes/mirror';
import { isScheduledOn } from '@/domain/habits/schedule';
import { getI18n } from '@/i18n';
import { bus } from '@/services/bus';
import { systemClock, systemTimeZone } from '@/services/clock';
import { logger } from '@/services/logger';
import { createMemoryVaultFs } from '@/services/vault/memoryVaultFs';
import { createTauriVaultFs } from '@/services/vault/tauriVaultFs';
import type { VaultFs, VaultInfo } from '@/services/vault/vaultFs';
import { getGoalService } from '../goals/actions';
import { useSettingsStore } from '../settings/store';
import { createMirrorService, type MirrorService } from './mirrorService';
import { createInlineParser, createWorkerParser, type ParseBackend } from './parseBackend';
import { createNotesService, type NotesService } from './service';
import { createVaultIndex, type VaultIndex } from './vaultIndex';

export interface VaultRuntime {
  fs: VaultFs;
  index: VaultIndex;
  notes: NotesService;
  mirror: MirrorService;
  parser: ParseBackend;
}

export type VaultState = 'idle' | 'opening' | 'scanning' | 'ready' | 'error';

interface VaultStatus {
  state: VaultState;
  info: VaultInfo | null;
  error: string | null;
  /** Number of notes in the index once the scan finished. */
  notes: number;
  setState: (patch: Partial<Omit<VaultStatus, 'setState'>>) => void;
}

export const useVaultStatus = create<VaultStatus>()((set) => ({
  state: 'idle',
  info: null,
  error: null,
  notes: 0,
  setState: (patch) => {
    set(patch);
  },
}));

function mirrorLabels(): MirrorLabels {
  const t = getI18n().t.bind(getI18n());
  return {
    header: t('notes:mirror.header'),
    why: t('notes:mirror.why'),
    progress: t('notes:mirror.progress'),
    deadline: t('notes:mirror.deadline'),
    milestones: t('notes:mirror.milestones'),
    skills: t('notes:mirror.skills'),
    tree: t('notes:mirror.tree'),
    goal: t('notes:mirror.goal'),
    openTasks: t('notes:mirror.open_tasks'),
    description: t('notes:mirror.description'),
    mastery: t('notes:mirror.mastery'),
    resources: t('notes:mirror.resources'),
    prerequisites: t('notes:mirror.prerequisites'),
    recent: t('notes:mirror.recent'),
    level: t('notes:mirror.level'),
    tier: t('notes:mirror.tier'),
    xp: t('notes:mirror.xp'),
    levelOf: '{{level}}/{{max}}',
  };
}

/** The template text lives in the locale files with `<<name>>` markers (i18next owns `{{…}}`). */
function dailyTemplate(): string {
  return getI18n()
    .t('notes:daily.template')
    .replace(/<<(\w+)>>/g, '{{$1}}');
}

let runtime: VaultRuntime | undefined;

export function createRuntime(fs: VaultFs, parser: ParseBackend): VaultRuntime {
  const repos = getRepos();
  const getSettings = () => useSettingsStore.getState().settings;
  const index = createVaultIndex({ fs, repos, clock: systemClock, getSettings, bus, parser });
  const notes = createNotesService({
    fs,
    repos,
    clock: systemClock,
    getSettings,
    timeZone: systemTimeZone(),
    bus,
    index,
    defaultDailyTemplate: dailyTemplate,
    dailySnapshot: async (date) => {
      const tasks = await repos.tasks.listScheduledBetween(date, date);
      const habits = await repos.habits.list();
      return {
        tasks: tasks.map((task) => task.title),
        habits: habits.filter((habit) => isScheduledOn(habit, date)).map((habit) => habit.title),
      };
    },
  });
  const mirror = createMirrorService({
    repos,
    clock: systemClock,
    getSettings,
    timeZone: systemTimeZone(),
    bus,
    fs,
    index,
    notes,
    goals: getGoalService(),
    labels: mirrorLabels,
    onError: (error) => {
      logger.error('mirror note sync failed', error);
    },
  });
  return { fs, index, notes, mirror, parser };
}

export function getVaultRuntime(): VaultRuntime {
  runtime ??= createRuntime(
    isTauri() ? createTauriVaultFs() : createMemoryVaultFs(),
    isTauri() ? createWorkerParser() : createInlineParser(),
  );
  return runtime;
}

/** Test seam. */
export function setVaultRuntime(next: VaultRuntime | undefined): void {
  runtime = next;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Opens the vault, scans it in the background and starts following the file system and the bus.
 * Never throws: a broken vault shows up as `state: 'error'` (the Notes page explains it).
 */
export async function startVault(options: { reset?: boolean } = {}): Promise<void> {
  const status = useVaultStatus.getState();
  const { index, mirror } = getVaultRuntime();
  status.setState({ state: 'opening', error: null });
  try {
    mirror.stop();
    await index.close();
    if (options.reset) await index.reset();
    const info = await index.open();
    status.setState({ state: 'scanning', info });
    const summary = await index.syncAll();
    logger.info('vault scanned', { ...summary });
    await index.watch();
    mirror.start();
    status.setState({ state: 'ready', notes: index.allRecords().length });
  } catch (error) {
    logger.error('could not open the vault', error);
    status.setState({ state: 'error', error: describe(error) });
  }
}

export function stopVault(): void {
  const rt = runtime;
  if (!rt) return;
  rt.mirror.stop();
  void rt.index.close();
}

/** Re-opens the vault when the user changes which vault to use. */
export function followVaultSettings(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const off = bus.on('settings.changed', ({ key }) => {
    if (key !== 'vault.mode' && key !== 'vault.path' && key !== 'vault.app_folder') return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      void startVault({ reset: true });
    }, 400);
  });
  return () => {
    off();
    if (timer) clearTimeout(timer);
  };
}
