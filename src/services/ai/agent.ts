/**
 * The agent turn (docs/ai/agent.md, docs/ai/prompts.md): build the prompt, stream the answer through
 * the router, run the tool loop (read tools answer at once, propose tools fill a draft), and turn
 * the draft into one pending proposal at the end.
 *
 * The agent never writes the user's data. `runTurn` is an async generator of `AgentEvent`s: the UI
 * folds them into what it shows, and every persisted record is already in the database when its
 * event arrives.
 */
import type { Repositories } from '@/db/instance';
import {
  AllProvidersFailedError,
  EmptyAnswerError,
  ProviderError,
  type ChatMessage,
  type ChatRequest,
  type ToolCall,
} from '@/domain/ai/chat';
import { fitHistory, sanitizeHistory } from '@/domain/ai/history';
import { operationSchema, parseOperation, type ProposalOperation } from '@/domain/ai/operations';
import {
  estimateTokens,
  findJsonObject,
  jsonModeEnvelope,
  parseQuickReplies,
  stripReasoning,
  titleFromMessage,
} from '@/domain/ai/text';
import type {
  AiConversation,
  AiMessageRecord,
  AiMode,
  AiProposalRecord,
  AiProvider,
} from '@/domain/ai/types';
import { validateOperations } from '@/domain/ai/validate';
import type { Settings } from '@/domain/settings/schema';
import { getLogicalDate, type Clock } from '@/domain/time';
import { logger } from '@/services/logger';
import { ChatAccumulator } from './collect';
import { assembleContext } from './context';
import { baseSystemPrompt, PROMPT_VERSION } from './prompts/base';
import { jsonModeInstructions } from './prompts/jsonMode';
import { MAX_TOOL_ROUNDS, MODE_INSTRUCTIONS, temperatureFor } from './prompts/modes';
import type { Router } from './router';
import {
  ProposalDraft,
  runTool,
  toolDefinition,
  type ToolEnv,
  type ToolSpec,
} from './tools/registry';
import { prefetchFor, toolsFor } from './tools/toolsets';
import { buildWorld } from './world';

export interface AgentDeps {
  repos: Repositories;
  router: Router;
  clock: Clock;
  getSettings: () => Settings;
  timeZone: string;
}

export type AgentEvent =
  | { type: 'user_message'; message: AiMessageRecord }
  /** A provider starts (or restarts) the answer. */
  | { type: 'attempt'; provider: AiProvider }
  /** Throw away the text received so far: another provider restarts the answer. */
  | { type: 'reset' }
  /** The whole visible text of the answer so far. */
  | { type: 'text'; text: string }
  | {
      type: 'switch';
      from: AiProvider;
      to: AiProvider;
      reason: string;
      note: AiMessageRecord | null;
    }
  /** How many characters of hidden reasoning the model has produced in this attempt. */
  | { type: 'thinking'; chars: number }
  | { type: 'tool_start'; call: ToolCall }
  | { type: 'tool_end'; call: ToolCall; ok: boolean }
  /** A finished message was stored (an intermediate one carries tool calls). */
  | { type: 'message'; message: AiMessageRecord }
  | { type: 'proposal'; proposal: AiProposalRecord }
  | {
      type: 'notice';
      kind: 'json_mode' | 'recovered_proposal' | 'invalid_proposal';
      detail?: string;
    }
  | { type: 'stopped' }
  | { type: 'error'; error: Error }
  | { type: 'done' };

export interface TurnInput {
  conversationId: string;
  /** The new user message. Omit to continue after an error, or to regenerate. */
  text?: string | undefined;
  preferProviderId?: string | undefined;
  signal?: AbortSignal | undefined;
}

/** The prompt of a very long conversation is cut to about this many tokens. */
const DEFAULT_PROMPT_BUDGET = 24_000;
const SUMMARY_MAX_TOKENS = 350;
const MAX_REPAIR_ATTEMPTS = 1;
/** The thinking counter moves in steps of about this many characters. */
const THINKING_STEP = 60;
/** An answer cut off by the output limit is retried with a larger one, up to this many tokens. */
const MAX_OUTPUT_RETRY = 16_384;

interface PreparedPrompt {
  system: string;
  history: ChatMessage[];
  jsonMode: boolean;
  tools: ToolSpec[];
}

interface LoopResult {
  text: string;
  providerId: string | null;
  model: string | null;
  messageId: string | null;
}

interface Hooks {
  assistant?(input: {
    content: string;
    toolCalls?: ToolCall[];
    providerId: string | null;
    model: string | null;
  }): Promise<AiMessageRecord>;
  tool?(input: { content: string; toolCallId: string }): Promise<AiMessageRecord>;
  note?(content: string): Promise<AiMessageRecord>;
}

function toChatMessages(records: readonly AiMessageRecord[]): ChatMessage[] {
  const messages: ChatMessage[] = [];
  for (const record of records) {
    if (record.role === 'system_note') continue;
    if (record.role === 'tool') {
      messages.push({ role: 'tool', content: record.content, toolCallId: record.toolCallId ?? '' });
    } else if (record.role === 'assistant') {
      messages.push({
        role: 'assistant',
        content: record.content,
        ...(record.toolCalls ? { toolCalls: record.toolCalls } : {}),
      });
    } else {
      messages.push({ role: 'user', content: record.content });
    }
  }
  return messages;
}

export function createAgent(deps: AgentDeps) {
  const { repos, router, clock } = deps;
  /** Summaries of the dropped start of long conversations, so each turn does not pay for them. */
  const summaries = new Map<string, { dropped: number; text: string }>();

  function makeEnv(draft: ProposalDraft): ToolEnv {
    const settings = deps.getSettings();
    const now = clock.now();
    return {
      repos,
      settings,
      today: getLogicalDate(now, settings['general.day_start_hour'], deps.timeZone),
      timeZone: deps.timeZone,
      now,
      draft,
    };
  }

  /** A short model call that condenses the dropped part of a conversation. `null` on any failure. */
  async function summarize(
    key: string,
    dropped: readonly ChatMessage[],
    signal?: AbortSignal,
  ): Promise<string | null> {
    const cached = summaries.get(key);
    if (cached?.dropped === dropped.length) return cached.text;
    const transcript = dropped
      .filter(
        (message) => message.role === 'user' || (message.role === 'assistant' && message.content),
      )
      .map((message) => `${message.role}: ${message.content.slice(0, 1200)}`)
      .join('\n')
      .slice(0, 12_000);
    if (!transcript) return null;
    try {
      const accumulator = new ChatAccumulator();
      for await (const event of router.chat(
        {
          messages: [
            {
              role: 'system',
              content:
                'Summarise this earlier part of a coaching conversation in at most 150 words: what the user wants, what was decided, which items were proposed. Keep names and numbers. Output only the summary.',
            },
            { role: 'user', content: transcript },
          ],
          temperature: 0.2,
          maxTokens: SUMMARY_MAX_TOKENS,
          stream: false,
        },
        { signal },
      )) {
        if (event.type === 'attempt') accumulator.content = '';
        else if (event.type !== 'switch') accumulator.push(event);
      }
      const text = stripReasoning(accumulator.content).trim();
      if (!text) return null;
      summaries.set(key, { dropped: dropped.length, text });
      return text;
    } catch {
      return null;
    }
  }

  /** The system prompt, the (possibly shortened) history and the tools for one turn. */
  async function prepare(
    conversation: Pick<AiConversation, 'id' | 'mode' | 'contextType' | 'contextId'>,
    records: readonly AiMessageRecord[],
    env: ToolEnv,
    signal?: AbortSignal,
  ): Promise<PreparedPrompt> {
    const settings = env.settings;
    const mode = conversation.mode;
    const tools = toolsFor(mode);
    const wantsTools = tools.length > 0;

    // Without any tool-capable provider the agent falls back to JSON mode.
    let jsonMode = false;
    if (wantsTools) {
      const withTools = await router.plan({ tools: true, json: false, promptTokens: 0 });
      if (withTools.candidates.length === 0) {
        const without = await router.plan({ tools: false, json: false, promptTokens: 0 });
        jsonMode = without.candidates.length > 0;
      }
    }

    const memory = await repos.ai.getMemory();
    const context = await assembleContext(env, conversation);
    const sanitized = sanitizeHistory(toChatMessages(records));

    const toolsTokens = jsonMode ? 3000 : estimateTokens(JSON.stringify(tools.map(toolDefinition)));
    const fixed =
      estimateTokens(MODE_INSTRUCTIONS[mode]) +
      context.tokens +
      estimateTokens(memory) +
      toolsTokens +
      2500;
    const budget = Math.max(2000, DEFAULT_PROMPT_BUDGET - fixed - settings['ai.max_output_tokens']);
    const { kept, dropped } = fitHistory(sanitized, budget);

    let summary: string | null = null;
    if (dropped.length > 0) summary = await summarize(conversation.id, dropped, signal);

    let system = baseSystemPrompt({
      language: settings['ai.response_language'],
      today: env.today,
      contextJson: context.json,
      memory,
      trimmed: dropped.length > 0,
    });
    system += `\n\n${MODE_INSTRUCTIONS[mode]}`;
    if (summary)
      system += `\n<earlier_conversation_summary>\n${summary}\n</earlier_conversation_summary>`;

    if (jsonMode) {
      system += `\n\n${jsonModeInstructions()}`;
      for (const name of prefetchFor(mode)) {
        const spec =
          toolsFor('chat').find((tool) => tool.name === name) ??
          toolsFor(mode).find((tool) => tool.name === name);
        if (!spec) continue;
        const outcome = await runTool(
          [spec],
          { id: `prefetch_${name}`, name, arguments: '{}' },
          env,
        );
        system += `\n<data tool="${name}">${outcome.content.slice(0, 6000)}</data>`;
      }
    }
    return { system, history: kept, jsonMode, tools: jsonMode ? [] : tools };
  }

  /**
   * The model loop over an in-memory message list. Persistence goes through `hooks`; `draft` collects
   * the proposal operations.
   */
  async function* loop(args: {
    mode: AiMode;
    prepared: PreparedPrompt;
    env: ToolEnv;
    hooks: Hooks;
    preferProviderId?: string | undefined;
    signal?: AbortSignal | undefined;
  }): AsyncGenerator<AgentEvent, LoopResult> {
    const { mode, prepared, env, hooks, signal } = args;
    const settings = env.settings;
    const messages: ChatMessage[] = [
      { role: 'system', content: prepared.system },
      ...prepared.history,
    ];
    const definitions = prepared.tools.map(toolDefinition);
    const temperature = temperatureFor(mode, settings['ai.temperature']);
    let provider: AiProvider | undefined;
    let visible = '';
    let repairs = 0;
    let outputBudget = settings['ai.max_output_tokens'];

    for (let round = 1; round <= MAX_TOOL_ROUNDS + 1; round += 1) {
      // After the last tool round the model must answer in words.
      const allowTools = !prepared.jsonMode && definitions.length > 0 && round <= MAX_TOOL_ROUNDS;
      const request: ChatRequest = {
        messages,
        tools: allowTools ? definitions : undefined,
        temperature,
        maxTokens: outputBudget,
        stream: settings['ai.stream'],
        jsonMode: prepared.jsonMode,
      };

      let accumulator = new ChatAccumulator();
      let thinkingChars = 0;
      let thinkingShown = 0;
      for await (const event of router.chat(request, {
        signal,
        preferProviderId: args.preferProviderId,
      })) {
        if (event.type === 'attempt') {
          provider = event.provider;
          if (accumulator.content !== '' || accumulator.hasToolCalls) yield { type: 'reset' };
          accumulator = new ChatAccumulator();
          visible = '';
          thinkingChars = 0;
          thinkingShown = 0;
          yield { type: 'attempt', provider: event.provider };
        } else if (event.type === 'switch') {
          const note = hooks.note
            ? await hooks.note(
                JSON.stringify({
                  kind: 'switch',
                  from: event.from.name,
                  to: event.to.name,
                  reason: event.reason,
                }),
              )
            : null;
          yield { type: 'switch', from: event.from, to: event.to, reason: event.reason, note };
        } else if (event.type === 'reasoning') {
          // Progress only: the thinking is neither stored nor sent back to the model.
          thinkingChars += event.delta.length;
          if (thinkingChars - thinkingShown >= THINKING_STEP) {
            thinkingShown = thinkingChars;
            yield { type: 'thinking', chars: thinkingChars };
          }
        } else {
          accumulator.push(event);
          if (event.type === 'text' && !prepared.jsonMode) {
            const next = stripReasoning(accumulator.content);
            if (next !== visible) {
              visible = next;
              yield { type: 'text', text: visible };
            }
          }
        }
      }

      const result = accumulator.result();
      const text = stripReasoning(result.content).trim();
      const providerId = provider?.id ?? null;
      const model = provider?.model ?? null;

      // ---- Nothing came back: no words, no tool call -------------------------------------------
      if (text === '' && result.toolCalls.length === 0) {
        const cutOff = result.finishReason === 'length';
        if (cutOff && outputBudget < MAX_OUTPUT_RETRY) {
          // A reasoning model spends the limit on thinking: give it room and ask again.
          outputBudget = Math.min(outputBudget * 4, MAX_OUTPUT_RETRY);
          round -= 1;
          continue;
        }
        throw new EmptyAnswerError(
          cutOff ? 'length' : 'empty',
          provider?.name ?? '',
          model ?? '',
          result.tokensOut,
        );
      }

      // ---- Tool calls: answer them and ask again ------------------------------------------------
      if (result.toolCalls.length > 0 && allowTools) {
        const stored = hooks.assistant
          ? await hooks.assistant({ content: text, toolCalls: result.toolCalls, providerId, model })
          : null;
        if (stored) yield { type: 'message', message: stored };
        messages.push({ role: 'assistant', content: text, toolCalls: result.toolCalls });
        for (const call of result.toolCalls) {
          yield { type: 'tool_start', call };
          const outcome = await runTool(prepared.tools, call, env);
          const record = hooks.tool
            ? await hooks.tool({ content: outcome.content, toolCallId: call.id })
            : null;
          if (record) yield { type: 'message', message: record };
          messages.push({ role: 'tool', content: outcome.content, toolCallId: call.id });
          yield { type: 'tool_end', call, ok: outcome.ok };
        }
        visible = '';
        continue;
      }

      // ---- A final answer --------------------------------------------------------------------------
      let finalText = text;
      if (prepared.jsonMode) {
        const parsed = await readJsonReply(text, env);
        if (parsed.kind === 'repair' && repairs < MAX_REPAIR_ATTEMPTS) {
          repairs += 1;
          messages.push(
            { role: 'assistant', content: text },
            { role: 'user', content: parsed.message },
          );
          continue;
        }
        if (parsed.kind === 'ok') {
          finalText = parsed.reply;
          if (parsed.operations.length > 0) env.draft.add(parsed.operations);
        } else {
          finalText = parsed.kind === 'repair' ? parsed.reply : text;
          yield {
            type: 'notice',
            kind: 'invalid_proposal',
            ...(parsed.kind === 'repair' && parsed.problems ? { detail: parsed.problems } : {}),
          };
        }
        yield { type: 'text', text: finalText };
      } else if (env.draft.isEmpty && prepared.tools.some((tool) => tool.kind === 'propose')) {
        // Weaker models sometimes write the proposal as JSON in the message instead of calling tools.
        const found = await recoverProposal(text, env);
        if (found) {
          finalText = found.visible;
          env.draft.add(found.operations);
          yield { type: 'notice', kind: 'recovered_proposal' };
          yield { type: 'text', text: finalText };
        }
      }

      const stored = hooks.assistant
        ? await hooks.assistant({ content: finalText, providerId, model })
        : null;
      if (stored) yield { type: 'message', message: stored };
      return { text: finalText, providerId, model, messageId: stored?.id ?? null };
    }
    return {
      text: '',
      providerId: provider?.id ?? null,
      model: provider?.model ?? null,
      messageId: null,
    };
  }

  type JsonReply =
    | { kind: 'ok'; reply: string; operations: ProposalOperation[] }
    | { kind: 'repair'; message: string; reply: string; problems?: string }
    | { kind: 'plain' };

  /** Reads the JSON-mode envelope and checks its proposal like the tools would. */
  async function readJsonReply(text: string, env: ToolEnv): Promise<JsonReply> {
    const found = findJsonObject(text);
    const envelope = jsonModeEnvelope.safeParse(found?.value);
    if (!found || !envelope.success) {
      return {
        kind: 'repair',
        reply: text,
        message:
          'Your reply was not valid. Answer again with ONLY one JSON object of the form {"reply": string, "proposal": array | null}.',
      };
    }
    const operations: ProposalOperation[] = [];
    const problems: string[] = [];
    for (const [index, raw] of (envelope.data.proposal ?? []).entries()) {
      const op = parseOperation(raw);
      if (op.ok) operations.push(op.op);
      else problems.push(`operation ${String(index + 1)}: ${op.error}`);
    }
    if (problems.length === 0 && operations.length > 0) {
      const world = await buildWorld(env.repos, env.today, operations);
      problems.push(...validateOperations([], operations, world));
    }
    if (problems.length > 0) {
      const joined = problems.slice(0, 8).join('\n');
      return {
        kind: 'repair',
        reply: envelope.data.reply,
        problems: joined,
        message: `The proposal has problems:\n${joined}\nAnswer again with ONLY the corrected JSON object.`,
      };
    }
    return { kind: 'ok', reply: envelope.data.reply, operations };
  }

  /** Looks for `{ "proposal": [...] }` (or `operations`) in the text and validates it. */
  async function recoverProposal(
    text: string,
    env: ToolEnv,
  ): Promise<{ operations: ProposalOperation[]; visible: string } | null> {
    const found = findJsonObject(text);
    if (!found || typeof found.value !== 'object' || found.value === null) return null;
    const record = found.value as Record<string, unknown>;
    const list = record.proposal ?? record.operations ?? record.ops;
    if (!Array.isArray(list) || list.length === 0) return null;
    const operations: ProposalOperation[] = [];
    for (const raw of list) {
      if (!operationSchema.safeParse(raw).success) return null;
      const op = parseOperation(raw);
      if (!op.ok) return null;
      operations.push(op.op);
    }
    const world = await buildWorld(env.repos, env.today, operations);
    if (validateOperations([], operations, world).length > 0) return null;
    const visible = `${text.slice(0, found.start)}${text.slice(found.end)}`.trim();
    return { operations, visible };
  }

  // ---- A persistent turn ----------------------------------------------------------------------------------

  async function* runTurn(input: TurnInput): AsyncGenerator<AgentEvent> {
    const { signal } = input;
    const conversation = await repos.ai.getConversation(input.conversationId);
    if (!conversation) {
      yield { type: 'error', error: new Error('Conversation not found') };
      return;
    }

    if (input.text !== undefined && input.text.trim() !== '') {
      const message = await repos.ai.insertMessage({
        conversationId: conversation.id,
        role: 'user',
        content: input.text.trim(),
      });
      if (conversation.title === '') {
        await repos.ai.updateConversation(conversation.id, { title: titleFromMessage(input.text) });
      }
      yield { type: 'user_message', message };
    }
    await repos.ai.touchConversation(conversation.id);

    const draft = new ProposalDraft();
    const env = makeEnv(draft);
    let partial = '';
    let providerId: string | null = null;
    let model: string | null = null;
    /** The last assistant message stored in this turn: a cut-off turn hangs its proposal there. */
    let lastAssistantId: string | null = null;

    /**
     * A turn that ends in an error or a stop still keeps what the model had proposed so far:
     * the propose_* calls were validated one by one, so the draft is a usable proposal on its own.
     * Without this a provider failing after the propose calls (a free-tier limit, say) loses them.
     */
    const conversationId = conversation.id;
    async function* keepDraft(messageId: string | null, text: string): AsyncGenerator<AgentEvent> {
      if (draft.isEmpty) return;
      let target = messageId;
      if (target === null) {
        const message = await repos.ai.insertMessage({
          conversationId,
          role: 'assistant',
          content: text,
          providerId,
          model,
          promptVersion: PROMPT_VERSION,
        });
        yield { type: 'message', message };
        target = message.id;
      }
      const proposal = await repos.ai.insertProposal({
        conversationId,
        title: draft.title,
        summary: parseQuickReplies(text).text.slice(0, 4000),
        operations: draft.ops,
      });
      await repos.ai.setMessageProposal(target, proposal.id);
      logger.info('ai proposal kept after an interrupted turn', { ops: draft.ops.length });
      yield { type: 'proposal', proposal };
    }

    try {
      const records = await repos.ai.listMessages(conversation.id);
      const prepared = await prepare(conversation, records, env, signal);
      if (prepared.jsonMode) yield { type: 'notice', kind: 'json_mode' };

      const hooks: Hooks = {
        assistant: (message) =>
          repos.ai.insertMessage({
            conversationId,
            role: 'assistant',
            content: message.content,
            toolCalls: message.toolCalls ?? null,
            providerId: message.providerId,
            model: message.model,
            promptVersion: PROMPT_VERSION,
          }),
        tool: (message) =>
          repos.ai.insertMessage({
            conversationId: conversation.id,
            role: 'tool',
            content: message.content,
            toolCallId: message.toolCallId,
          }),
        note: (content) =>
          repos.ai.insertMessage({ conversationId: conversation.id, role: 'system_note', content }),
      };

      const generator = loop({
        mode: conversation.mode,
        prepared,
        env,
        hooks,
        preferProviderId: input.preferProviderId,
        signal,
      });
      let outcome: IteratorResult<AgentEvent, LoopResult>;
      for (;;) {
        outcome = await generator.next();
        if (outcome.done) break;
        if (outcome.value.type === 'text') partial = outcome.value.text;
        if (outcome.value.type === 'message' && outcome.value.message.role === 'assistant') {
          lastAssistantId = outcome.value.message.id;
        }
        if (outcome.value.type === 'attempt') {
          providerId = outcome.value.provider.id;
          model = outcome.value.provider.model;
        }
        yield outcome.value;
      }
      const final = outcome.value;

      if (!draft.isEmpty) {
        const proposal = await repos.ai.insertProposal({
          conversationId: conversation.id,
          title: draft.title,
          summary: parseQuickReplies(final.text).text.slice(0, 4000),
          operations: draft.ops,
        });
        if (final.messageId) await repos.ai.setMessageProposal(final.messageId, proposal.id);
        yield { type: 'proposal', proposal };
      }
    } catch (error) {
      if (error instanceof ProviderError && error.code === 'aborted') {
        // Stop pressed: keep what had streamed so far, so nothing the user saw is lost.
        let kept = lastAssistantId;
        if (partial.trim() !== '') {
          const message = await repos.ai.insertMessage({
            conversationId: conversation.id,
            role: 'assistant',
            content: partial,
            providerId,
            model,
            promptVersion: PROMPT_VERSION,
          });
          yield { type: 'message', message };
          kept = message.id;
        }
        yield* keepDraft(kept, partial);
        yield { type: 'stopped' };
      } else {
        // Reasons only (codes, statuses, provider names): never the prompt or a key.
        logger.error('ai turn failed', {
          error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
          ...(error instanceof EmptyAnswerError
            ? { model: error.model, tokensOut: error.tokensOut }
            : {}),
          ...(error instanceof AllProvidersFailedError ? { failures: error.failures } : {}),
        });
        yield* keepDraft(lastAssistantId, partial);
        yield {
          type: 'error',
          error: error instanceof Error ? error : new Error('The assistant failed'),
        };
      }
    } finally {
      await repos.ai.touchConversation(conversation.id);
    }
    yield { type: 'done' };
  }

  /**
   * Forgets the last answer (and what depended on it) so the turn can run again. A proposal that
   * was never applied is withdrawn; an applied one stays.
   */
  async function rewindLastAnswer(conversationId: string): Promise<boolean> {
    const records = await repos.ai.listMessages(conversationId);
    let lastUser = -1;
    for (let i = records.length - 1; i >= 0; i -= 1) {
      if (records[i]?.role === 'user') {
        lastUser = i;
        break;
      }
    }
    if (lastUser < 0) return false;
    const after = records.slice(lastUser + 1);
    const first = after[0];
    if (!first) return true; // nothing to remove: the last message is the user's
    for (const record of after) {
      if (!record.proposalId) continue;
      const proposal = await repos.ai.getProposal(record.proposalId);
      if (proposal?.status === 'pending') await repos.ai.setProposalStatus(proposal.id, 'rejected');
    }
    await repos.ai.deleteMessagesFrom(conversationId, first.id);
    return true;
  }

  // ---- A one-off completion (tip of the day, weekly summary) -----------------------------------------

  /** Runs a mode once without storing anything. Proposals are ignored. */
  async function completeOnce(input: {
    mode: AiMode;
    text: string;
    signal?: AbortSignal | undefined;
  }): Promise<{ text: string; providerId: string | null; model: string | null }> {
    const env = makeEnv(new ProposalDraft());
    const conversation = {
      id: `ephemeral-${input.mode}`,
      mode: input.mode,
      contextType: null,
      contextId: null,
    } satisfies Pick<AiConversation, 'id' | 'mode' | 'contextType' | 'contextId'>;
    const prepared = await prepare(
      conversation,
      [
        {
          id: 'u',
          conversationId: conversation.id,
          role: 'user',
          content: input.text,
          toolCalls: null,
          toolCallId: null,
          providerId: null,
          proposalId: null,
          model: null,
          promptVersion: null,
          createdAt: env.now.toISOString(),
        },
      ],
      env,
      input.signal,
    );
    const generator = loop({ mode: input.mode, prepared, env, hooks: {}, signal: input.signal });
    for (;;) {
      const step = await generator.next();
      if (step.done) {
        return {
          text: step.value.text,
          providerId: step.value.providerId,
          model: step.value.model,
        };
      }
    }
  }

  return { runTurn, rewindLastAnswer, completeOnce, prepare, makeEnv };
}

export type Agent = ReturnType<typeof createAgent>;

export { AllProvidersFailedError };
