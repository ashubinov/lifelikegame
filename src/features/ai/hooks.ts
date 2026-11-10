import { useQuery } from '@tanstack/react-query';
import { getRepos } from '@/db/instance';
import type {
  AiConversation,
  AiMessageRecord,
  AiProposalRecord,
  ProviderUsageSummary,
} from '@/domain/ai/types';
import { previewOutgoing, type OutgoingPreview } from '@/services/ai/context';
import { ProposalDraft } from '@/services/ai/tools/registry';
import { AI_ROOT } from '@/services/queryInvalidation';
import type { ProviderView } from '@/services/ai/providersService';
import { useSetting } from '../settings/hooks';
import { getAiRuntime } from './runtime';

export function useConversations(archived = false): AiConversation[] | undefined {
  return useQuery({
    queryKey: [AI_ROOT, 'conversations', archived],
    queryFn: () => getRepos().ai.listConversations({ archived }),
  }).data;
}

export function useConversation(id: string | null): AiConversation | null | undefined {
  return useQuery({
    queryKey: [AI_ROOT, 'conversation', id],
    queryFn: async () => (id ? ((await getRepos().ai.getConversation(id)) ?? null) : null),
  }).data;
}

export function useMessages(id: string | null): AiMessageRecord[] | undefined {
  return useQuery({
    queryKey: [AI_ROOT, 'messages', id],
    queryFn: () => (id ? getRepos().ai.listMessages(id) : []),
  }).data;
}

export function useProposals(conversationId: string | null): AiProposalRecord[] | undefined {
  return useQuery({
    queryKey: [AI_ROOT, 'proposals', conversationId],
    queryFn: () => (conversationId ? getRepos().ai.listProposals(conversationId) : []),
  }).data;
}

export function useProviders(): ProviderView[] | undefined {
  return useQuery({
    queryKey: [AI_ROOT, 'providers'],
    queryFn: () => getAiRuntime().providers.list(),
  }).data;
}

export function useUsage(): Map<string, ProviderUsageSummary> | undefined {
  return useQuery({
    queryKey: [AI_ROOT, 'usage'],
    queryFn: () => getAiRuntime().providers.usage(),
    refetchInterval: 15_000,
  }).data;
}

export function useMemoryText(): string | undefined {
  return useQuery({
    queryKey: [AI_ROOT, 'memory'],
    queryFn: () => getRepos().ai.getMemory(),
  }).data;
}

/** `undefined` while loading; `true` once at least one enabled provider exists. */
export function useAiConfigured(): boolean | undefined {
  const providers = useProviders();
  return providers ? providers.some((provider) => provider.enabled) : undefined;
}

/** The exact context the next message would carry (docs/ai/agent.md "Conversation UX"). */
export function useOutgoingPreview(
  conversation: AiConversation | null | undefined,
  enabled: boolean,
): OutgoingPreview | undefined {
  const settings = {
    notes: useSetting('ai.share_notes_content'),
    reviews: useSetting('ai.share_reviews'),
    bio: useSetting('ai.share_bio'),
  };
  return useQuery({
    queryKey: [AI_ROOT, 'preview', conversation?.id, conversation?.contextId, settings],
    enabled: enabled && Boolean(conversation),
    queryFn: async () => {
      if (!conversation) throw new Error('no conversation');
      const { agent } = getAiRuntime();
      const env = agent.makeEnv(new ProposalDraft());
      return previewOutgoing(env, conversation, conversation.mode, await getRepos().ai.getMemory());
    },
  }).data;
}

/** The title of the goal / name of the skill tree a conversation is about. */
export function useContextName(conversation: AiConversation): string | null | undefined {
  return useQuery({
    queryKey: [AI_ROOT, 'context-name', conversation.contextType, conversation.contextId],
    enabled: conversation.contextId !== null,
    queryFn: async () => {
      if (!conversation.contextId) return null;
      if (conversation.contextType === 'goal') {
        return (await getRepos().goals.get(conversation.contextId))?.title ?? null;
      }
      if (conversation.contextType === 'skill_tree') {
        return (await getRepos().skills.getTree(conversation.contextId))?.name ?? null;
      }
      return null;
    },
  }).data;
}
