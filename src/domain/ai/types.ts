/** Records of the AI feature as the app uses them (docs/02-data-model.md "AI"). */
import { z } from 'zod';
import type { ToolCall } from './chat';
import { operationSchema, type ProposalOperation } from './operations';

export const PROVIDER_KINDS = ['openai_compatible', 'gemini_native'] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];

export interface AiProvider {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  model: string;
  enabled: boolean;
  priority: number;
  supportsTools: boolean;
  supportsJson: boolean;
  contextTokens: number | null;
  rpmLimit: number | null;
  rpdLimit: number | null;
  tpmLimit: number | null;
  extraHeaders: Record<string, string>;
  /** The credential-manager account holding the key (the key itself is never stored here). */
  keyRef: string | null;
  cooldownUntil: string | null;
  createdAt: string;
  updatedAt: string;
}

/** The conversation modes of docs/ai/prompts.md. */
export const AI_MODES = [
  'chat',
  'goal_interview',
  'skill_tree_builder',
  'achievement_designer',
  'day_planner',
  'goal_analyst',
  'task_breakdown',
  'weekly_review',
  'tip_of_day',
] as const;
export type AiMode = (typeof AI_MODES)[number];

export const AI_CONTEXT_TYPES = ['goal', 'skill_tree', 'review', 'day_plan'] as const;
export type AiContextType = (typeof AI_CONTEXT_TYPES)[number];

export interface AiConversation {
  id: string;
  title: string;
  contextType: AiContextType | null;
  contextId: string | null;
  mode: AiMode;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export type AiMessageRole = 'user' | 'assistant' | 'tool' | 'system_note';

export interface AiMessageRecord {
  id: string;
  conversationId: string;
  role: AiMessageRole;
  content: string;
  toolCalls: ToolCall[] | null;
  toolCallId: string | null;
  providerId: string | null;
  proposalId: string | null;
  model: string | null;
  promptVersion: number | null;
  createdAt: string;
}

export const PROPOSAL_STATUSES = [
  'pending',
  'applied',
  'partially_applied',
  'rejected',
  'reverted',
  'expired',
] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

/** Pending proposals older than this become `expired`. */
export const PROPOSAL_EXPIRY_DAYS = 7;

export const APPLY_ENTITY_TYPES = [
  'area',
  'goal',
  'milestone',
  'task',
  'habit',
  'tree',
  'skill',
  'edge',
  'achievement',
  'note',
  'memory',
] as const;
export type ApplyEntityType = (typeof APPLY_ENTITY_TYPES)[number];

export const applyResultSchema = z.object({
  /** temp id → real id */
  idMap: z.record(z.string(), z.string()),
  ops: z.array(
    z.object({
      index: z.number().int().min(0),
      status: z.enum(['applied', 'skipped', 'failed']),
      entityType: z.enum(APPLY_ENTITY_TYPES).optional(),
      entityId: z.string().optional(),
      /**
       * `updated_at` of the entity right after the apply (the content hash for notes). Reverting
       * compares it with the current value to find what the user changed since.
       */
      stamp: z.string().optional(),
      /** What an update operation replaced, so reverting can put it back. */
      before: z.record(z.string(), z.unknown()).optional(),
      error: z.string().optional(),
    }),
  ),
  /** Memory text before a `memory_update` (reverting puts it back). */
  memoryBefore: z.string().optional(),
  warnings: z.array(z.string()).optional(),
});
export type ApplyResult = z.infer<typeof applyResultSchema>;
export type ApplyOpResult = ApplyResult['ops'][number];

export interface AiProposalRecord {
  id: string;
  conversationId: string | null;
  title: string;
  summary: string;
  status: ProposalStatus;
  operations: ProposalOperation[];
  /** The stored JSON could not be read (damaged by hand, or from a newer version). */
  damaged: boolean;
  applyResult: ApplyResult | null;
  createdAt: string;
  appliedAt: string | null;
  revertedAt: string | null;
}

export const storedOperations = z.array(operationSchema);

/** Everything the usage panel shows for one provider. */
export interface ProviderUsageSummary {
  providerId: string;
  requestsToday: number;
  requestsMonth: number;
  tokensInToday: number;
  tokensOutToday: number;
  tokensInMonth: number;
  tokensOutMonth: number;
  avgLatencyMs: number | null;
  /** Newest failed request, if any. */
  lastError: { status: string; at: string } | null;
  /** Newest request of any kind, to tell a stale error from a current one. */
  lastOk: string | null;
}

export function isProposalExpired(
  proposal: Pick<AiProposalRecord, 'status' | 'createdAt'>,
  now: Date,
): boolean {
  if (proposal.status !== 'pending') return false;
  return now.getTime() - new Date(proposal.createdAt).getTime() > PROPOSAL_EXPIRY_DAYS * 86_400_000;
}
