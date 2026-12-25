import Anthropic from '@anthropic-ai/sdk'
import OpenAI from 'openai'
import { all, get } from './db.ts'
import { open } from './secrets.ts'
import { claudeCodeStatus, runClaudeCode } from './claude-code.ts'
import { PROVIDERS, type ProviderId, type ProviderRow } from './types.ts'

export type ToolDef = { name: string; description: string; parameters: { type: 'object'; properties: Record<string, unknown>; required: string[]; additionalProperties: false }; external?: boolean }
export type ToolCall = { id: string; name: string; input: unknown }
export type ToolResult = { id: string; content: string; isError: boolean }
export type Turn = {
  text: string
  reasoning: string
  calls: ToolCall[]
  stop: 'tools' | 'end' | 'length' | 'refusal'
  detail?: string
  tokensIn: number
  tokensOut: number
  costUsd?: number
}
export interface Conversation {
  next(signal: AbortSignal): Promise<Turn>
  add(results: ToolResult[], userText?: string): void
}

/** Throws with an explanation when the provider cannot be used yet. */
export function assertReady(id: ProviderId) {
  if (id !== 'claude-code') credentials(id)
  else if (!get('SELECT id FROM providers WHERE id = ?', id)) throw new Error('Turn on the Claude plan in Settings first')
}

export function credentials(id: ProviderId): { row: ProviderRow; key: string; baseUrl?: string } {
  const row = get<ProviderRow>('SELECT * FROM providers WHERE id = ?', id)
  const def = PROVIDERS.find((p) => p.id === id)
  if (!def) throw new Error('Unknown provider')
  if (!row?.key_enc && id !== 'custom') throw new Error(`Add an API key for ${def.label} in Settings first`)
  const baseUrl = id === 'custom' ? row?.base_url ?? undefined : def.baseUrl
  if (id === 'custom' && !baseUrl) throw new Error('Set the base URL of the custom provider in Settings first')
  return { row: row!, key: row?.key_enc ? open(row.key_enc) : 'none', baseUrl }
}

export async function listModels(id: ProviderId): Promise<string[]> {
  if (id === 'claude-code') return (await claudeCodeStatus()).models
  const { key, baseUrl } = credentials(id)
  const ids: string[] = []
  const timeout = 20_000
  if (id === 'anthropic') for await (const m of new Anthropic({ apiKey: key, timeout, maxRetries: 0 }).models.list()) ids.push(m.id)
  else for await (const m of new OpenAI({ apiKey: key, baseURL: baseUrl, timeout, maxRetries: 0 }).models.list()) ids.push(m.id)
  return ids.sort()
}

/** One question, no tools. */
export async function askOnce(o: { provider: ProviderId; model: string; system: string; prompt: string; signal: AbortSignal }): Promise<string> {
  if (o.provider === 'claude-code') return runClaudeCode({
    system: o.system, first: o.prompt, model: o.model, effort: 'default', tools: [], signal: o.signal, single: true,
    call: async () => ({ content: 'No tools here', isError: true }),
    onStep() {}, onUsage() {}, onText() {}, onReasoning() {}, takeSteer: () => [], onSteer() {},
  })
  const turn = await startConversation({ provider: o.provider, model: o.model, effort: 'default', system: o.system, first: o.prompt, tools: [] }).next(o.signal)
  if (turn.stop === 'refusal' || !turn.text.trim()) throw new Error('The model did not answer. Try another model.')
  return turn.text
}

export function startConversation(o: { provider: ProviderId; model: string; effort: string; system: string; first: string; tools: ToolDef[] }): Conversation {
  const { key, baseUrl } = credentials(o.provider)
  return o.provider === 'anthropic' ? claude(o, key) : openaiCompatible(o, key, baseUrl!)
}

type Options = Parameters<typeof startConversation>[0]

function claude(o: Options, apiKey: string): Conversation {
  const client = new Anthropic({ apiKey })
  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [{ role: 'user', content: o.first }]
  // Haiku 4.5 predates adaptive thinking and effort.
  const adaptive = !/haiku-4-5/.test(o.model)
  // Security work can trip a safety classifier. The API then retries on a model suited to the category.
  const fallback = /fable-5-[12]|opus-5|sonnet-5-[56]/.test(o.model)
  return {
    async next(signal) {
      const stream = client.beta.messages.stream(
        {
          model: o.model,
          max_tokens: 32000,
          system: o.system,
          cache_control: { type: 'ephemeral' },
          tools: o.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })),
          messages,
          ...(adaptive && { thinking: { type: 'adaptive' as const, display: 'summarized' as const } }),
          ...(adaptive && o.effort !== 'default' && { output_config: { effort: o.effort as 'low' | 'medium' | 'high' } }),
          ...(fallback && { betas: ['server-side-fallback-2026-07-01' as const], fallbacks: 'default' as const }),
        },
        { signal },
      )
      const m = await stream.finalMessage()
      messages.push({ role: 'assistant', content: m.content })
      const calls: ToolCall[] = []
      let text = ''
      let reasoning = ''
      for (const b of m.content) {
        if (b.type === 'text') text += b.text
        else if (b.type === 'thinking') reasoning += b.thinking
        else if (b.type === 'tool_use') calls.push({ id: b.id, name: b.name, input: b.input })
      }
      const stop = m.stop_reason === 'tool_use' ? 'tools' : m.stop_reason === 'refusal' ? 'refusal' : m.stop_reason === 'max_tokens' ? 'length' : 'end'
      return {
        text, reasoning, calls, stop,
        detail: m.stop_details?.type === 'refusal' ? m.stop_details.category ?? undefined : undefined,
        tokensIn: m.usage.input_tokens + (m.usage.cache_read_input_tokens ?? 0) + (m.usage.cache_creation_input_tokens ?? 0),
        tokensOut: m.usage.output_tokens,
      }
    },
    add(results, userText) {
      const content: Anthropic.Beta.Messages.BetaContentBlockParam[] = results.map((r) => ({
        type: 'tool_result', tool_use_id: r.id, content: r.content, is_error: r.isError,
      }))
      if (userText) content.push({ type: 'text', text: userText })
      messages.push({ role: 'user', content })
    },
  }
}

function openaiCompatible(o: Options, apiKey: string, baseURL: string): Conversation {
  const client = new OpenAI({ apiKey, baseURL })
  const messages: OpenAI.ChatCompletionMessageParam[] = [
    { role: 'system', content: o.system },
    { role: 'user', content: o.first },
  ]
  return {
    async next(signal) {
      const res = await client.chat.completions.create(
        {
          model: o.model,
          messages,
          ...(o.tools.length > 0 && { tools: o.tools.map((t) => ({ type: 'function' as const, function: { name: t.name, description: t.description, parameters: t.parameters } })) }),
          ...(o.effort !== 'default' && { reasoning_effort: o.effort as 'low' | 'medium' | 'high' }),
          // OpenRouter reports the real price of each call when asked.
          ...(o.provider === 'openrouter' && { usage: { include: true } }),
        },
        { signal },
      )
      const choice = res.choices?.[0]
      if (!choice) throw new Error('The provider returned an empty response')
      const m = choice.message as OpenAI.ChatCompletionMessage & { reasoning_content?: string; reasoning?: string; reasoning_details?: unknown }
      const fnCalls = (m.tool_calls ?? []).filter((c) => c.type === 'function')
      const cut = choice.finish_reason === 'length'
      messages.push({
        role: 'assistant',
        content: m.content ?? '',
        // A call cut off mid-way is dropped, because it would need a result it can never get.
        ...(fnCalls.length > 0 && !cut && { tool_calls: fnCalls }),
        // These providers need their own reasoning back to continue a tool loop.
        ...(o.provider === 'deepseek' && m.reasoning_content !== undefined && { reasoning_content: m.reasoning_content }),
        ...(o.provider === 'openrouter' && m.reasoning_details !== undefined && { reasoning_details: m.reasoning_details }),
      } as OpenAI.ChatCompletionAssistantMessageParam)
      const calls = fnCalls.map((c) => {
        let input: unknown
        try {
          input = JSON.parse(c.function.arguments || '{}')
        } catch {
          input = undefined
        }
        return { id: c.id, name: c.function.name, input }
      })
      return {
        text: m.content ?? '',
        reasoning: m.reasoning_content ?? m.reasoning ?? '',
        calls: cut ? [] : calls,
        stop: cut ? 'length' : choice.finish_reason === 'content_filter' || m.refusal ? 'refusal' : calls.length ? 'tools' : 'end',
        detail: m.refusal ?? undefined,
        tokensIn: res.usage?.prompt_tokens ?? 0,
        tokensOut: res.usage?.completion_tokens ?? 0,
        costUsd: (res.usage as { cost?: number } | undefined)?.cost,
      }
    },
    add(results, userText) {
      for (const r of results) messages.push({ role: 'tool', tool_call_id: r.id, content: r.isError ? `ERROR: ${r.content}` : r.content })
      if (userText) messages.push({ role: 'user', content: userText })
    },
  }
}

/** Providers that are set up, for the pickers in the app. */
export function readyProviders() {
  const rows = all<ProviderRow>('SELECT * FROM providers')
  return PROVIDERS.flatMap((p) => {
    const r = rows.find((x) => x.id === p.id)
    return r && (r.key_enc || p.id === 'claude-code' || (p.id === 'custom' && r.base_url)) ? [{ id: p.id, label: p.label, model: r.model || p.defaultModel }] : []
  })
}
