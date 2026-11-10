import { z } from 'zod';
import type { ToolCall } from '@/domain/ai/chat';
import type { UsageCounters } from '@/domain/ai/routing';
import {
  AI_CONTEXT_TYPES,
  AI_MODES,
  PROPOSAL_STATUSES,
  PROVIDER_KINDS,
  applyResultSchema,
  storedOperations,
  type AiConversation,
  type AiMessageRecord,
  type AiMessageRole,
  type AiProposalRecord,
  type AiProvider,
  type ApplyResult,
  type ProposalStatus,
  type ProviderUsageSummary,
} from '@/domain/ai/types';
import type { ProposalOperation } from '@/domain/ai/operations';
import type { LogicalDate } from '@/domain/time';
import { newId } from '@/lib/id';
import type { Clock } from '@/domain/time';
import type { DbExecutor } from '../client';
import { bool01 } from '../schemas/common';

// ---- Row schemas ----------------------------------------------------------------------------

const providerRow = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(PROVIDER_KINDS).catch('openai_compatible'),
  base_url: z.string(),
  model: z.string(),
  enabled: bool01,
  priority: z.number().int(),
  supports_tools: bool01,
  supports_json: bool01,
  context_tokens: z.number().int().nullable(),
  rpm_limit: z.number().int().nullable(),
  rpd_limit: z.number().int().nullable(),
  tpm_limit: z.number().int().nullable(),
  extra_headers: z.string(),
  key_ref: z.string().nullable(),
  cooldown_until: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

const conversationRow = z.object({
  id: z.string(),
  title: z.string(),
  context_type: z.enum(AI_CONTEXT_TYPES).nullable().catch(null),
  context_id: z.string().nullable(),
  mode: z.enum(AI_MODES).catch('chat'),
  created_at: z.string(),
  updated_at: z.string(),
  archived_at: z.string().nullable(),
});

const messageRow = z.object({
  id: z.string(),
  conversation_id: z.string(),
  role: z.enum(['user', 'assistant', 'tool', 'system_note']),
  content: z.string(),
  tool_calls: z.string().nullable(),
  tool_call_id: z.string().nullable(),
  provider_id: z.string().nullable(),
  proposal_id: z.string().nullable(),
  model: z.string().nullable(),
  prompt_version: z.number().int().nullable(),
  created_at: z.string(),
});

const proposalRow = z.object({
  id: z.string(),
  conversation_id: z.string().nullable(),
  title: z.string(),
  summary: z.string(),
  status: z.enum(PROPOSAL_STATUSES).catch('pending'),
  operations: z.string(),
  apply_result: z.string().nullable(),
  created_at: z.string(),
  applied_at: z.string().nullable(),
  reverted_at: z.string().nullable(),
});

const toolCallSchema = z.array(
  z.object({ id: z.string(), name: z.string(), arguments: z.string() }),
);

function parseJson(text: string | null): unknown {
  if (text === null) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function mapProvider(row: z.infer<typeof providerRow>): AiProvider {
  const headers = z.record(z.string(), z.string()).safeParse(parseJson(row.extra_headers));
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    baseUrl: row.base_url,
    model: row.model,
    enabled: row.enabled,
    priority: row.priority,
    supportsTools: row.supports_tools,
    supportsJson: row.supports_json,
    contextTokens: row.context_tokens,
    rpmLimit: row.rpm_limit,
    rpdLimit: row.rpd_limit,
    tpmLimit: row.tpm_limit,
    extraHeaders: headers.success ? headers.data : {},
    keyRef: row.key_ref,
    cooldownUntil: row.cooldown_until,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapConversation(row: z.infer<typeof conversationRow>): AiConversation {
  return {
    id: row.id,
    title: row.title,
    contextType: row.context_type,
    contextId: row.context_id,
    mode: row.mode,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
  };
}

function mapMessage(row: z.infer<typeof messageRow>): AiMessageRecord {
  const calls = toolCallSchema.safeParse(parseJson(row.tool_calls));
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    toolCalls: calls.success && calls.data.length > 0 ? calls.data : null,
    toolCallId: row.tool_call_id,
    providerId: row.provider_id,
    proposalId: row.proposal_id,
    model: row.model,
    promptVersion: row.prompt_version,
    createdAt: row.created_at,
  };
}

function mapProposal(row: z.infer<typeof proposalRow>): AiProposalRecord {
  const ops = storedOperations.safeParse(parseJson(row.operations));
  const result = applyResultSchema.safeParse(parseJson(row.apply_result));
  return {
    id: row.id,
    conversationId: row.conversation_id,
    title: row.title,
    summary: row.summary,
    status: row.status,
    operations: ops.success ? ops.data : [],
    damaged: !ops.success,
    applyResult: result.success ? result.data : null,
    createdAt: row.created_at,
    appliedAt: row.applied_at,
    revertedAt: row.reverted_at,
  };
}

// ---- Inputs ----------------------------------------------------------------------------------------

export interface InsertProvider {
  name: string;
  kind?: AiProvider['kind'];
  baseUrl: string;
  model?: string;
  enabled?: boolean;
  priority: number;
  supportsTools?: boolean;
  supportsJson?: boolean;
  contextTokens?: number | null;
  rpmLimit?: number | null;
  rpdLimit?: number | null;
  tpmLimit?: number | null;
  extraHeaders?: Record<string, string>;
  keyRef?: string | null;
}

export type ProviderPatch = Partial<Omit<InsertProvider, 'priority'>> & { priority?: number };

export interface InsertUsage {
  providerId: string;
  model: string;
  startedAt: Date;
  latencyMs: number | null;
  tokensIn: number | null;
  tokensOut: number | null;
  status: string;
  logicalDate: LogicalDate;
}

export interface InsertMessage {
  conversationId: string;
  role: AiMessageRole;
  content: string;
  toolCalls?: ToolCall[] | null;
  toolCallId?: string | null;
  providerId?: string | null;
  proposalId?: string | null;
  model?: string | null;
  promptVersion?: number | null;
}

const PROVIDER_COLUMNS: Readonly<Record<string, string>> = {
  name: 'name',
  kind: 'kind',
  baseUrl: 'base_url',
  model: 'model',
  enabled: 'enabled',
  priority: 'priority',
  supportsTools: 'supports_tools',
  supportsJson: 'supports_json',
  contextTokens: 'context_tokens',
  rpmLimit: 'rpm_limit',
  rpdLimit: 'rpd_limit',
  tpmLimit: 'tpm_limit',
  keyRef: 'key_ref',
};

const utcDayStart = (now: Date): string =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
const utcMonthStart = (now: Date): string =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();

/** Providers, usage accounting, conversations, messages, proposals and memory of the AI feature. */
export function createAiRepo(db: DbExecutor, clock: Clock) {
  const stamp = (): string => clock.now().toISOString();

  return {
    // ---- Providers ------------------------------------------------------------------------

    async listProviders(): Promise<AiProvider[]> {
      const rows = await db.select(
        'SELECT * FROM ai_providers ORDER BY priority, created_at, id',
        [],
        providerRow,
      );
      return rows.map(mapProvider);
    },

    async getProvider(id: string): Promise<AiProvider | undefined> {
      const row = await db.selectOne('SELECT * FROM ai_providers WHERE id = ?', [id], providerRow);
      return row ? mapProvider(row) : undefined;
    },

    async maxProviderPriority(): Promise<number | null> {
      const row = await db.selectOne(
        'SELECT MAX(priority) AS top FROM ai_providers',
        [],
        z.object({ top: z.number().nullable() }),
      );
      return row?.top ?? null;
    },

    async insertProvider(input: InsertProvider, id: string = newId(clock.now())): Promise<string> {
      const now = stamp();
      await db.execute(
        `INSERT INTO ai_providers (
           id, name, kind, base_url, model, enabled, priority, supports_tools, supports_json,
           context_tokens, rpm_limit, rpd_limit, tpm_limit, extra_headers, key_ref,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.name,
          input.kind ?? 'openai_compatible',
          input.baseUrl,
          input.model ?? '',
          (input.enabled ?? true) ? 1 : 0,
          input.priority,
          (input.supportsTools ?? true) ? 1 : 0,
          (input.supportsJson ?? true) ? 1 : 0,
          input.contextTokens ?? null,
          input.rpmLimit ?? null,
          input.rpdLimit ?? null,
          input.tpmLimit ?? null,
          JSON.stringify(input.extraHeaders ?? {}),
          input.keyRef ?? null,
          now,
          now,
        ],
      );
      return id;
    },

    async updateProvider(id: string, patch: ProviderPatch): Promise<void> {
      const sets: string[] = [];
      const params: (string | number | null)[] = [];
      for (const [key, value] of Object.entries(patch) as [string, unknown][]) {
        if (value === undefined) continue;
        if (key === 'extraHeaders') {
          sets.push('extra_headers = ?');
          params.push(JSON.stringify(value));
          continue;
        }
        const column = PROVIDER_COLUMNS[key];
        if (!column) continue;
        sets.push(`${column} = ?`);
        params.push(
          typeof value === 'boolean' ? (value ? 1 : 0) : (value as string | number | null),
        );
      }
      if (sets.length === 0) return;
      sets.push('updated_at = ?');
      params.push(stamp(), id);
      await db.execute(`UPDATE ai_providers SET ${sets.join(', ')} WHERE id = ?`, params);
    },

    /** Priorities follow the order of `ids` (1, 2, 3 …). */
    async setProviderOrder(ids: readonly string[]): Promise<void> {
      for (const [index, id] of ids.entries()) {
        await db.execute('UPDATE ai_providers SET priority = ?, updated_at = ? WHERE id = ?', [
          (index + 1) * 10,
          stamp(),
          id,
        ]);
      }
    },

    async setCooldown(id: string, until: string | null): Promise<void> {
      await db.execute('UPDATE ai_providers SET cooldown_until = ? WHERE id = ?', [until, id]);
    },

    /** Deleting a provider deletes its usage rows (foreign key cascade). */
    async deleteProvider(id: string): Promise<void> {
      await db.execute('DELETE FROM ai_providers WHERE id = ?', [id]);
    },

    // ---- Usage ------------------------------------------------------------------------------

    async insertUsage(input: InsertUsage): Promise<void> {
      await db.execute(
        `INSERT INTO ai_usage (id, provider_id, model, started_at, latency_ms, tokens_in, tokens_out,
                               status, logical_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newId(clock.now()),
          input.providerId,
          input.model,
          input.startedAt.toISOString(),
          input.latencyMs,
          input.tokensIn,
          input.tokensOut,
          input.status,
          input.logicalDate,
        ],
      );
    },

    /** What the router needs to respect RPM / RPD / TPM: counts since a minute ago and UTC midnight. */
    async usageCounters(now: Date): Promise<Map<string, UsageCounters>> {
      const minuteAgo = new Date(now.getTime() - 60_000).toISOString();
      const dayStart = utcDayStart(now);
      const since = minuteAgo < dayStart ? minuteAgo : dayStart;
      const rows = await db.select(
        `SELECT provider_id,
                SUM(CASE WHEN started_at >= ? THEN 1 ELSE 0 END) AS per_minute,
                SUM(CASE WHEN started_at >= ? THEN 1 ELSE 0 END) AS per_day,
                SUM(CASE WHEN started_at >= ? THEN COALESCE(tokens_in, 0) + COALESCE(tokens_out, 0) ELSE 0 END) AS tokens_minute
           FROM ai_usage
          WHERE started_at >= ?
          GROUP BY provider_id`,
        [minuteAgo, dayStart, minuteAgo, since],
        z.object({
          provider_id: z.string(),
          per_minute: z.number(),
          per_day: z.number(),
          tokens_minute: z.number(),
        }),
      );
      return new Map(
        rows.map((row) => [
          row.provider_id,
          {
            requestsLastMinute: row.per_minute,
            requestsToday: row.per_day,
            tokensLastMinute: row.tokens_minute,
          },
        ]),
      );
    },

    /** Per provider: requests and tokens today / this month (UTC), latency, the last error. */
    async usageSummary(now: Date): Promise<Map<string, ProviderUsageSummary>> {
      const dayStart = utcDayStart(now);
      const monthStart = utcMonthStart(now);
      const totals = await db.select(
        `SELECT provider_id,
                SUM(CASE WHEN started_at >= ? THEN 1 ELSE 0 END) AS req_today,
                COUNT(*) AS req_month,
                SUM(CASE WHEN started_at >= ? THEN COALESCE(tokens_in, 0) ELSE 0 END) AS in_today,
                SUM(CASE WHEN started_at >= ? THEN COALESCE(tokens_out, 0) ELSE 0 END) AS out_today,
                SUM(COALESCE(tokens_in, 0)) AS in_month,
                SUM(COALESCE(tokens_out, 0)) AS out_month,
                AVG(CASE WHEN status = 'ok' THEN latency_ms END) AS avg_latency
           FROM ai_usage
          WHERE started_at >= ?
          GROUP BY provider_id`,
        [dayStart, dayStart, dayStart, monthStart],
        z.object({
          provider_id: z.string(),
          req_today: z.number(),
          req_month: z.number(),
          in_today: z.number(),
          out_today: z.number(),
          in_month: z.number(),
          out_month: z.number(),
          avg_latency: z.number().nullable(),
        }),
      );
      const errors = await db.select(
        `SELECT provider_id, status, MAX(started_at) AS at
           FROM ai_usage
          WHERE status != 'ok'
          GROUP BY provider_id`,
        [],
        z.object({ provider_id: z.string(), status: z.string(), at: z.string() }),
      );
      const oks = await db.select(
        `SELECT provider_id, MAX(started_at) AS at FROM ai_usage WHERE status = 'ok' GROUP BY provider_id`,
        [],
        z.object({ provider_id: z.string(), at: z.string() }),
      );
      const result = new Map<string, ProviderUsageSummary>();
      const ensure = (providerId: string): ProviderUsageSummary => {
        let entry = result.get(providerId);
        if (!entry) {
          entry = {
            providerId,
            requestsToday: 0,
            requestsMonth: 0,
            tokensInToday: 0,
            tokensOutToday: 0,
            tokensInMonth: 0,
            tokensOutMonth: 0,
            avgLatencyMs: null,
            lastError: null,
            lastOk: null,
          };
          result.set(providerId, entry);
        }
        return entry;
      };
      for (const row of totals) {
        Object.assign(ensure(row.provider_id), {
          requestsToday: row.req_today,
          requestsMonth: row.req_month,
          tokensInToday: row.in_today,
          tokensOutToday: row.out_today,
          tokensInMonth: row.in_month,
          tokensOutMonth: row.out_month,
          avgLatencyMs: row.avg_latency === null ? null : Math.round(row.avg_latency),
        });
      }
      for (const row of errors)
        ensure(row.provider_id).lastError = { status: row.status, at: row.at };
      for (const row of oks) ensure(row.provider_id).lastOk = row.at;
      return result;
    },

    /** "Reset counters": forget today's usage of a provider (or of all) and end cooldowns. */
    async resetUsage(now: Date, providerId?: string): Promise<void> {
      const dayStart = utcDayStart(now);
      if (providerId) {
        await db.execute('DELETE FROM ai_usage WHERE provider_id = ? AND started_at >= ?', [
          providerId,
          dayStart,
        ]);
        await db.execute('UPDATE ai_providers SET cooldown_until = NULL WHERE id = ?', [
          providerId,
        ]);
      } else {
        await db.execute('DELETE FROM ai_usage WHERE started_at >= ?', [dayStart]);
        await db.execute('UPDATE ai_providers SET cooldown_until = NULL', []);
      }
    },

    // ---- Conversations --------------------------------------------------------------------

    async insertConversation(input: {
      title?: string;
      mode: AiConversation['mode'];
      contextType?: AiConversation['contextType'];
      contextId?: string | null;
    }): Promise<AiConversation> {
      const id = newId(clock.now());
      const now = stamp();
      await db.execute(
        `INSERT INTO ai_conversations (id, title, context_type, context_id, mode, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.title ?? '',
          input.contextType ?? null,
          input.contextId ?? null,
          input.mode,
          now,
          now,
        ],
      );
      return {
        id,
        title: input.title ?? '',
        contextType: input.contextType ?? null,
        contextId: input.contextId ?? null,
        mode: input.mode,
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
      };
    },

    async getConversation(id: string): Promise<AiConversation | undefined> {
      const row = await db.selectOne(
        'SELECT * FROM ai_conversations WHERE id = ?',
        [id],
        conversationRow,
      );
      return row ? mapConversation(row) : undefined;
    },

    async listConversations(options: { archived?: boolean } = {}): Promise<AiConversation[]> {
      const rows = await db.select(
        `SELECT * FROM ai_conversations
          WHERE archived_at IS ${options.archived ? 'NOT' : ''} NULL
          ORDER BY updated_at DESC, id DESC`,
        [],
        conversationRow,
      );
      return rows.map(mapConversation);
    },

    async updateConversation(
      id: string,
      patch: {
        title?: string;
        contextType?: AiConversation['contextType'];
        contextId?: string | null;
        archived?: boolean;
      },
    ): Promise<void> {
      const sets: string[] = [];
      const params: (string | null)[] = [];
      if (patch.title !== undefined) {
        sets.push('title = ?');
        params.push(patch.title);
      }
      if (patch.contextType !== undefined) {
        sets.push('context_type = ?');
        params.push(patch.contextType);
      }
      if (patch.contextId !== undefined) {
        sets.push('context_id = ?');
        params.push(patch.contextId);
      }
      if (patch.archived !== undefined) {
        sets.push('archived_at = ?');
        params.push(patch.archived ? stamp() : null);
      }
      if (sets.length === 0) return;
      params.push(id);
      await db.execute(`UPDATE ai_conversations SET ${sets.join(', ')} WHERE id = ?`, params);
    },

    async touchConversation(id: string): Promise<void> {
      await db.execute('UPDATE ai_conversations SET updated_at = ? WHERE id = ?', [stamp(), id]);
    },

    /** Deletes a conversation with its messages; its proposals stay (they may have been applied). */
    async deleteConversation(id: string): Promise<void> {
      await db.execute('DELETE FROM ai_conversations WHERE id = ?', [id]);
    },

    // ---- Messages -------------------------------------------------------------------------

    async insertMessage(input: InsertMessage): Promise<AiMessageRecord> {
      const id = newId(clock.now());
      const createdAt = stamp();
      await db.execute(
        `INSERT INTO ai_messages (id, conversation_id, role, content, tool_calls, tool_call_id,
                                  provider_id, proposal_id, model, prompt_version, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.conversationId,
          input.role,
          input.content,
          input.toolCalls && input.toolCalls.length > 0 ? JSON.stringify(input.toolCalls) : null,
          input.toolCallId ?? null,
          input.providerId ?? null,
          input.proposalId ?? null,
          input.model ?? null,
          input.promptVersion ?? null,
          createdAt,
        ],
      );
      return {
        id,
        conversationId: input.conversationId,
        role: input.role,
        content: input.content,
        toolCalls: input.toolCalls && input.toolCalls.length > 0 ? input.toolCalls : null,
        toolCallId: input.toolCallId ?? null,
        providerId: input.providerId ?? null,
        proposalId: input.proposalId ?? null,
        model: input.model ?? null,
        promptVersion: input.promptVersion ?? null,
        createdAt,
      };
    },

    async listMessages(conversationId: string): Promise<AiMessageRecord[]> {
      const rows = await db.select(
        'SELECT * FROM ai_messages WHERE conversation_id = ? ORDER BY created_at, id',
        [conversationId],
        messageRow,
      );
      return rows.map(mapMessage);
    },

    async setMessageProposal(messageId: string, proposalId: string): Promise<void> {
      await db.execute('UPDATE ai_messages SET proposal_id = ? WHERE id = ?', [
        proposalId,
        messageId,
      ]);
    },

    /** Removes a message and every later one of its conversation (regenerate / edit and resend). */
    async deleteMessagesFrom(conversationId: string, messageId: string): Promise<void> {
      await db.execute(
        `DELETE FROM ai_messages
          WHERE conversation_id = ?
            AND (created_at, id) >= (SELECT created_at, id FROM ai_messages WHERE id = ?)`,
        [conversationId, messageId],
      );
    },

    // ---- Proposals ---------------------------------------------------------------------------

    async insertProposal(input: {
      conversationId: string | null;
      title: string;
      summary: string;
      operations: readonly ProposalOperation[];
    }): Promise<AiProposalRecord> {
      const id = newId(clock.now());
      const now = stamp();
      await db.execute(
        `INSERT INTO ai_proposals (id, conversation_id, title, summary, status, operations, created_at)
         VALUES (?, ?, ?, ?, 'pending', ?, ?)`,
        [
          id,
          input.conversationId,
          input.title,
          input.summary,
          JSON.stringify(input.operations),
          now,
        ],
      );
      return {
        id,
        conversationId: input.conversationId,
        title: input.title,
        summary: input.summary,
        status: 'pending',
        operations: [...input.operations],
        damaged: false,
        applyResult: null,
        createdAt: now,
        appliedAt: null,
        revertedAt: null,
      };
    },

    async getProposal(id: string): Promise<AiProposalRecord | undefined> {
      const row = await db.selectOne('SELECT * FROM ai_proposals WHERE id = ?', [id], proposalRow);
      return row ? mapProposal(row) : undefined;
    },

    async listProposals(conversationId: string): Promise<AiProposalRecord[]> {
      const rows = await db.select(
        'SELECT * FROM ai_proposals WHERE conversation_id = ? ORDER BY created_at, id',
        [conversationId],
        proposalRow,
      );
      return rows.map(mapProposal);
    },

    async setProposalOperations(
      id: string,
      operations: readonly ProposalOperation[],
    ): Promise<void> {
      await db.execute('UPDATE ai_proposals SET operations = ? WHERE id = ?', [
        JSON.stringify(operations),
        id,
      ]);
    },

    async setProposalStatus(
      id: string,
      status: ProposalStatus,
      extra: {
        applyResult?: ApplyResult | null;
        appliedAt?: string | null;
        revertedAt?: string | null;
      } = {},
    ): Promise<void> {
      const sets = ['status = ?'];
      const params: (string | null)[] = [status];
      if (extra.applyResult !== undefined) {
        sets.push('apply_result = ?');
        params.push(extra.applyResult === null ? null : JSON.stringify(extra.applyResult));
      }
      if (extra.appliedAt !== undefined) {
        sets.push('applied_at = ?');
        params.push(extra.appliedAt);
      }
      if (extra.revertedAt !== undefined) {
        sets.push('reverted_at = ?');
        params.push(extra.revertedAt);
      }
      params.push(id);
      await db.execute(`UPDATE ai_proposals SET ${sets.join(', ')} WHERE id = ?`, params);
    },

    /** Marks pending proposals older than `before` as expired; returns how many. */
    async expirePendingBefore(before: Date): Promise<number> {
      const result = await db.execute(
        `UPDATE ai_proposals SET status = 'expired' WHERE status = 'pending' AND created_at < ?`,
        [before.toISOString()],
      );
      return result.rowsAffected;
    },

    // ---- Memory -------------------------------------------------------------------------------

    async getMemory(): Promise<string> {
      const row = await db.selectOne(
        `SELECT content FROM ai_memory WHERE id = 'me'`,
        [],
        z.object({ content: z.string() }),
      );
      return row?.content ?? '';
    },

    async setMemory(content: string): Promise<void> {
      await db.execute(
        `INSERT INTO ai_memory (id, content, updated_at) VALUES ('me', ?, ?)
         ON CONFLICT (id) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at`,
        [content, stamp()],
      );
    },
  };
}

export type AiRepo = ReturnType<typeof createAiRepo>;
