/**
 * What the UI does with the AI: start and continue conversations, stop a stream, apply or revert a
 * proposal, manage providers. Every call is error-safe — a failure becomes a calm toast.
 */
import { getRepos } from '@/db/instance';
import { AllProvidersFailedError, EmptyAnswerError } from '@/domain/ai/chat';
import type { AiContextType, AiMode, AiProposalRecord } from '@/domain/ai/types';
import { getI18n } from '@/i18n';
import type { AgentEvent } from '@/services/ai/agent';
import { ProposalError } from '@/services/ai/applyProposal';
import {
  ProviderSetupError,
  type AddProviderInput,
  type ProviderPatch,
} from '@/services/ai/providersService';
import { bus } from '@/services/bus';
import { logger } from '@/services/logger';
import { currentLogicalDate } from '@/services/logicalDate';
import {
  addPastedPlan,
  buildPastePlanPrompt,
  type PastedPlanOutcome,
} from '@/services/ai/pastedPlan';
import { toast } from '@/ui/toast/toastStore';
import { useShellStore } from '@/app/shell/shellStore';
import { reportActionError } from '../tasks/errors';
import { useTasksUi } from '../tasks/store';
import { getAiRuntime } from './runtime';
import { useAiUi } from './store';
import { setSetting } from '../settings/actions';
import { useSettingsStore } from '../settings/store';

const controllers = new Map<string, AbortController>();

const changed = (): void => {
  bus.emit({ type: 'ai.changed' });
};

export function reportAiError(error: unknown): void {
  const { t } = getI18n();
  if (error instanceof ProposalError) {
    const detail = error.problems.slice(0, 3).join('\n') || error.message;
    logger.warn('proposal rejected', { code: error.code, detail });
    // The second argument is the description TEXT (an object here crashed the whole screen).
    toast.error(t(`ai:proposal.errors.${error.code}`), detail);
    return;
  }
  if (error instanceof ProviderSetupError) {
    toast.error(t(`ai:providers.errors.${error.kind}`));
    return;
  }
  reportActionError(error);
}

async function safely<T>(action: () => Promise<T>): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    reportAiError(error);
    return undefined;
  }
}

/** Shows the AI panel (and drops any task details that were in it). */
export function openAiPanel(): void {
  useTasksUi.getState().openDetail(null);
  useShellStore.getState().setRightPanelOpen(true);
}

/** Folds the agent's events into the UI store; every stored record also refreshes the queries. */
async function consume(conversationId: string, events: AsyncGenerator<AgentEvent>): Promise<void> {
  const ui = useAiUi.getState();
  ui.resetStream(conversationId);
  ui.patchStream(conversationId, { running: true });
  try {
    for await (const event of events) {
      switch (event.type) {
        case 'user_message':
        case 'message':
        case 'proposal':
          changed();
          break;
        case 'attempt':
          ui.patchStream(conversationId, {
            thinking: 0,
            provider: {
              id: event.provider.id,
              name: event.provider.name,
              model: event.provider.model,
            },
          });
          break;
        case 'reset':
          ui.patchStream(conversationId, { text: '', thinking: 0 });
          break;
        case 'thinking':
          ui.patchStream(conversationId, { thinking: event.chars });
          break;
        case 'text':
          ui.patchStream(conversationId, { text: event.text });
          break;
        case 'switch':
          ui.patchStream(conversationId, (current) => ({
            switches: [
              ...current.switches,
              { from: event.from.name, to: event.to.name, reason: event.reason },
            ],
          }));
          changed();
          break;
        case 'notice':
          ui.patchStream(conversationId, { notice: event.kind });
          break;
        case 'error':
          ui.patchStream(conversationId, { error: event.error });
          break;
        case 'stopped':
        case 'done':
        case 'tool_start':
        case 'tool_end':
          break;
      }
    }
  } catch (error) {
    ui.patchStream(conversationId, {
      error: error instanceof Error ? error : new Error('The assistant failed'),
    });
    logger.error('ai turn failed', error);
  } finally {
    controllers.delete(conversationId);
    ui.patchStream(conversationId, { running: false, text: '' });
    changed();
  }
}

export interface StartOptions {
  mode: AiMode;
  /** The opening message the app prepared for this entry point. */
  text?: string;
  contextType?: AiContextType;
  contextId?: string;
  title?: string;
}

export const aiActions = {
  /** Creates a conversation in a mode, shows the panel and sends the opening message. */
  start: (options: StartOptions) =>
    safely(async () => {
      const conversation = await getRepos().ai.insertConversation({
        mode: options.mode,
        contextType: options.contextType ?? null,
        contextId: options.contextId ?? null,
        title: options.title ?? '',
      });
      useAiUi.getState().setActive(conversation.id);
      void setSetting('ai.active_conversation', conversation.id).catch(() => undefined);
      changed();
      openAiPanel();
      if (options.text) void aiActions.send(conversation.id, options.text);
      return conversation;
    }),

  /** A fresh, empty conversation (the "+" button). */
  newChat: (contextType?: AiContextType, contextId?: string) =>
    aiActions.start({ mode: 'chat', contextType, contextId }),

  open: (conversationId: string) => {
    useAiUi.getState().setActive(conversationId);
    void setSetting('ai.active_conversation', conversationId).catch(() => undefined);
  },

  send: (conversationId: string, text: string, preferProviderId?: string) =>
    safely(async () => {
      if (useAiUi.getState().streams[conversationId]?.running) return;
      const controller = new AbortController();
      controllers.set(conversationId, controller);
      const { agent } = getAiRuntime();
      useAiUi.getState().setDraft(conversationId, '');
      await consume(
        conversationId,
        agent.runTurn({ conversationId, text, preferProviderId, signal: controller.signal }),
      );
    }),

  /** Runs the turn again after an error (the question is already stored). */
  retry: (conversationId: string, preferProviderId?: string) =>
    safely(async () => {
      if (useAiUi.getState().streams[conversationId]?.running) return;
      const controller = new AbortController();
      controllers.set(conversationId, controller);
      await consume(
        conversationId,
        getAiRuntime().agent.runTurn({
          conversationId,
          preferProviderId,
          signal: controller.signal,
        }),
      );
    }),

  /** Forgets the last answer and asks again, optionally through a specific provider. */
  regenerate: (conversationId: string, preferProviderId?: string) =>
    safely(async () => {
      if (useAiUi.getState().streams[conversationId]?.running) return;
      await getAiRuntime().agent.rewindLastAnswer(conversationId);
      changed();
      await aiActions.retry(conversationId, preferProviderId);
    }),

  stop: (conversationId: string) => {
    controllers.get(conversationId)?.abort();
  },

  rename: (conversationId: string, title: string) =>
    safely(async () => {
      await getRepos().ai.updateConversation(conversationId, { title: title.trim() });
      changed();
    }),

  archive: (conversationId: string, archived = true) =>
    safely(async () => {
      await getRepos().ai.updateConversation(conversationId, { archived });
      changed();
    }),

  remove: (conversationId: string) =>
    safely(async () => {
      controllers.get(conversationId)?.abort();
      await getRepos().ai.deleteConversation(conversationId);
      if (useAiUi.getState().activeId === conversationId) useAiUi.getState().setActive(null);
      changed();
    }),

  /** The context chip's "x": the conversation goes on without its goal / tree. */
  removeContext: (conversationId: string) =>
    safely(async () => {
      await getRepos().ai.updateConversation(conversationId, {
        contextType: null,
        contextId: null,
      });
      changed();
    }),

  /** Plans from chatbot sites, pasted as JSON (docs/ai/tools-and-proposals.md "Pasted plans"). */
  pastedPlan: {
    /** The instruction to copy into a chatbot site. */
    prompt: () =>
      safely(async () => {
        const settings = useSettingsStore.getState().settings;
        return buildPastePlanPrompt(getRepos(), {
          language: settings['general.language'],
          today: currentLogicalDate(),
          dailyCapacityMinutes: settings['tasks.daily_capacity_minutes'],
        });
      }),

    /** Validates the pasted answer; a valid plan opens as a proposal card in a new conversation. */
    add: (text: string): Promise<PastedPlanOutcome | undefined> =>
      safely(async () => {
        const { t } = getI18n();
        const outcome = await addPastedPlan(getRepos(), text, currentLogicalDate(), {
          defaultTitle: t('ai:paste_plan.default_title'),
          defaultSummary: t('ai:paste_plan.default_summary'),
        });
        if (outcome.ok) {
          logger.info('pasted plan added', { operations: outcome.operations });
          changed();
          aiActions.open(outcome.conversationId);
          openAiPanel();
        }
        return outcome;
      }),
  },

  proposals: {
    apply: (proposal: AiProposalRecord, selected: readonly number[]) =>
      safely(async () => {
        const outcome = await getAiRuntime().proposals.apply(proposal.id, selected);
        changed();
        return outcome;
      }),
    reject: (proposalId: string) =>
      safely(async () => {
        await getAiRuntime().proposals.reject(proposalId);
        changed();
      }),
    edit: (proposalId: string, index: number, op: unknown) =>
      safely(async () => {
        const updated = await getAiRuntime().proposals.editOperation(proposalId, index, op);
        changed();
        return updated;
      }),
    previewRevert: (proposalId: string) =>
      safely(() => getAiRuntime().proposals.previewRevert(proposalId)),
    revert: (proposalId: string, includeModified: boolean) =>
      safely(async () => {
        await getAiRuntime().proposals.revert(proposalId, { includeModified });
        changed();
        return true;
      }),
  },

  providers: {
    add: (input: AddProviderInput) => safely(() => getAiRuntime().providers.add(input)),
    update: (id: string, patch: ProviderPatch) =>
      safely(() => getAiRuntime().providers.update(id, patch)),
    setKey: (id: string, key: string | null) =>
      safely(async () => {
        await getAiRuntime().providers.setKey(id, key);
        return true;
      }),
    remove: (id: string) =>
      safely(async () => {
        await getAiRuntime().providers.remove(id);
        return true;
      }),
    reorder: (ids: readonly string[]) =>
      safely(async () => {
        await getAiRuntime().providers.reorder(ids);
        return true;
      }),
    test: (id: string) => safely(() => getAiRuntime().providers.test(id)),
    listModels: (id: string) => safely(() => getAiRuntime().providers.listModels(id)),
    resetCounters: (id?: string) =>
      safely(async () => {
        await getAiRuntime().providers.resetCounters(id);
        return true;
      }),
  },

  memory: {
    set: (text: string) =>
      safely(async () => {
        await getRepos().ai.setMemory(text.trim());
        changed();
        return true;
      }),
  },
};

/** Why a turn failed, in words for the person (the details stay in the log). */
export function describeFailure(error: Error): {
  kind: 'all_failed' | 'no_providers' | 'empty_answer' | 'other';
  error: AllProvidersFailedError | null;
  empty: EmptyAnswerError | null;
} {
  if (error instanceof AllProvidersFailedError) {
    return { kind: error.noProviders ? 'no_providers' : 'all_failed', error, empty: null };
  }
  if (error instanceof EmptyAnswerError) return { kind: 'empty_answer', error: null, empty: error };
  return { kind: 'other', error: null, empty: null };
}
