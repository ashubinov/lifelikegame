/**
 * The AI feature bound to the real app: the live database, the Tauri HTTP plugin, the credential
 * manager, the settings store, the vault and the shared bus. Components never build these
 * themselves; they call `aiActions` (see `actions.ts`).
 */
import { getRepos } from '@/db/instance';
import { basename, dirname, joinPath } from '@/domain/notes/paths';
import { stripMdExtension } from './noteTitle';
import { getLogicalDate } from '@/domain/time';
import { createAgent, type Agent } from '@/services/ai/agent';
import {
  createProposalService,
  type NoteWriter,
  type ProposalService,
} from '@/services/ai/applyProposal';
import { aiFetch } from '@/services/ai/http';
import { createOpenAiCompatibleProvider } from '@/services/ai/providers/openaiCompatible';
import { createProviderService, type ProviderService } from '@/services/ai/providersService';
import { createRouter, type Router } from '@/services/ai/router';
import { secrets } from '@/services/ai/secrets';
import { bus } from '@/services/bus';
import { systemClock, systemTimeZone } from '@/services/clock';
import { getAchievementEngine } from '../achievements/actions';
import { getVaultRuntime } from '../notes/runtime';
import { useSettingsStore } from '../settings/store';

export interface AiRuntime {
  providers: ProviderService;
  router: Router;
  agent: Agent;
  proposals: ProposalService;
}

const getSettings = () => useSettingsStore.getState().settings;

/** Notes a proposal creates go through the vault service, so they are indexed like any other. */
function vaultNoteWriter(): NoteWriter {
  return {
    async create(relativePath, content) {
      const { notes, index } = getVaultRuntime();
      const folder = joinPath(index.appPrefix(), dirname(relativePath));
      const record = await notes.createNote({
        title: stripMdExtension(basename(relativePath)),
        folder,
        content,
      });
      // The hash the vault itself computes, so a later check compares like with like.
      const stored = await notes.readNote(record.path);
      return { path: record.path, hash: stored.hash };
    },
    async check(path, hash) {
      try {
        const stored = await getVaultRuntime().notes.readNote(path);
        return stored.hash === hash ? 'unchanged' : 'changed';
      } catch {
        return 'missing';
      }
    },
    async trash(path) {
      await getVaultRuntime().notes.deleteNote(path);
    },
  };
}

let runtime: AiRuntime | undefined;

export function getAiRuntime(): AiRuntime {
  if (runtime) return runtime;
  const repos = getRepos();
  const timeZone = systemTimeZone();

  const providers = createProviderService({
    repos,
    secrets,
    clock: systemClock,
    bus,
    createAdapter: (config, getKey) =>
      createOpenAiCompatibleProvider({ provider: config, fetch: aiFetch, getKey }),
  });

  const router = createRouter({
    listProviders: () => repos.ai.listProviders(),
    usageCounters: (now) => repos.ai.usageCounters(now),
    recordUsage: (row) => repos.ai.insertUsage(row),
    setCooldown: (id, until) => repos.ai.setCooldown(id, until),
    createProvider: (provider) =>
      createOpenAiCompatibleProvider({
        provider,
        fetch: aiFetch,
        getKey: (ref) => secrets.get(ref),
      }),
    now: () => systemClock.now(),
    logicalDate: (now) => getLogicalDate(now, getSettings()['general.day_start_hour'], timeZone),
    fallbackEnabled: () => getSettings()['ai.fallback_enabled'],
  });

  const agent = createAgent({ repos, router, clock: systemClock, getSettings, timeZone });

  const proposals = createProposalService({
    repos,
    clock: systemClock,
    getSettings,
    timeZone,
    bus,
    notes: vaultNoteWriter(),
    afterChange: async () => {
      await getAchievementEngine().evaluateAll();
    },
  });

  runtime = { providers, router, agent, proposals };
  return runtime;
}

/** Test seam. */
export function resetAiRuntime(): void {
  runtime = undefined;
}
