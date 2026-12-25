import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { createSdkMcpServer, query, tool, type Options, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { dataDir } from './db.ts'
import type { ToolDef } from './providers.ts'

/**
 * Runs a hunt through Claude Code, using the login the user already made there with Anthropic's own flow.
 * This app never reads or stores that login. For the user's own use only: Anthropic requires API keys in
 * products offered to other people.
 */

const DAY = String(24 * 60 * 60 * 1000)

/** API settings from the environment are removed, or they would silently bill an API account instead of the plan. */
function planEnv(): Record<string, string | undefined> {
  const kept = Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC|CLAUDE)/i.test(k) || k === 'CLAUDE_CONFIG_DIR')
  return Object.fromEntries(kept)
}

export type Connection = { env: Record<string, string | undefined>; requirePlan: boolean }
const PLAN = (): Connection => ({ env: planEnv(), requirePlan: true })

/**
 * Closing a query lets the program run for about two more seconds, in which it can go on calling the model.
 * Holding the process here makes a stop immediate.
 */
function killable() {
  let child: ChildProcess | undefined
  let dead = false
  return {
    kill() {
      dead = true
      child?.kill('SIGKILL')
    },
    spawnClaudeCodeProcess: ((o) => {
      const c = spawn(o.command, o.args, { cwd: o.cwd, env: o.env as NodeJS.ProcessEnv, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
      child = c
      // Writes that were on their way when the process was killed.
      c.stdin.on('error', () => {})
      if (dead) c.kill('SIGKILL')
      return c
    }) satisfies Options['spawnClaudeCodeProcess'],
  }
}

/** Nothing of Claude Code itself is left on: no built-in tools, settings, hooks, skills, memory or other MCP servers. */
function isolated(c: Connection): Options {
  const cwd = path.join(dataDir(), 'claude-code')
  fs.mkdirSync(cwd, { recursive: true })
  return {
    cwd,
    tools: [],
    skills: [],
    settingSources: [],
    strictMcpConfig: true,
    persistSession: false,
    permissionMode: 'dontAsk',
    verbatimPrompts: true,
    env: {
      ...c.env,
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
      CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
      ENABLE_TOOL_SEARCH: 'false',
      // A tool call can wait a long time for the user's approval.
      MCP_TOOL_TIMEOUT: DAY,
      CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: DAY,
      CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: DAY,
    },
  }
}

const LOGIN = 'Claude Code is not signed in with a Claude plan on this computer. Run "claude" in a terminal, type /login, and choose your Claude account.'

export async function claudeCodeStatus(connection = PLAN()): Promise<{ plan: string; models: string[] }> {
  let release = () => {}
  const silent = (async function* (): AsyncGenerator<SDKUserMessage> { await new Promise<void>((r) => { release = r }) })()
  const { kill, spawnClaudeCodeProcess } = killable()
  const q = query({ prompt: silent, options: { ...isolated(connection), spawnClaudeCodeProcess } })
  const timer = setTimeout(kill, 30_000)
  try {
    const account = await q.accountInfo()
    if (connection.requirePlan && !account.subscriptionType) throw new Error(LOGIN)
    return { plan: account.subscriptionType ?? 'none', models: (await q.supportedModels()).map((m) => m.value) }
  } finally {
    clearTimeout(timer)
    release()
    q.close()
    kill()
  }
}

export type ClaudeCodeRun = {
  system: string
  first: string
  model: string
  effort: string
  tools: ToolDef[]
  /** The tool that ends the run, named in the reminder an idle agent gets. */
  finisher?: string
  signal: AbortSignal
  call(name: string, input: unknown): Promise<{ content: string; isError?: boolean; done?: boolean }>
  onStep(): void
  onUsage(tokensIn: number, tokensOut: number): void
  onText(text: string): void
  onReasoning(text: string): void
  /** Takes the messages the user has sent since the last call. */
  takeSteer(): string[]
  /** Registers a function to call when the user sends one. */
  onSteer(wake: () => void): void
  /** Return the first answer instead of waiting for a finishing tool call. */
  single?: boolean
  connection?: Connection
}

const SERVER = 'marsad'
const PREFIX = `mcp__${SERVER}__`

/** The schema of an outside MCP tool may use features zod cannot express. Its arguments are then passed as one object. */
const WRAPPED = 'tool_arguments'
function shapeOf(t: ToolDef): z.ZodRawShape {
  try {
    const shape = (z.fromJSONSchema(t.parameters as never) as z.ZodObject).shape
    if (shape || !t.external) return shape ?? {}
  } catch (e) {
    if (!t.external) throw e
  }
  return { [WRAPPED]: z.record(z.string(), z.unknown()).describe(`Arguments matching this JSON Schema: ${JSON.stringify(t.parameters)}`) }
}

/** Resolves with the closing text when the agent finishes. Throws when it cannot go on. */
export async function runClaudeCode(r: ClaudeCodeRun): Promise<string> {
  const connection = r.connection ?? PLAN()
  let wake = () => {}
  const outbox: string[] = [r.first]
  let closed = false
  const push = (text?: string) => {
    if (text) outbox.push(text)
    wake()
  }
  r.onSteer(() => push())
  async function* input(): AsyncGenerator<SDKUserMessage> {
    while (!closed) {
      outbox.push(...r.takeSteer().map((t) => `Message from the researcher: ${t}`))
      const text = outbox.shift()
      if (text) yield { type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null }
      else await new Promise<void>((resolve) => { wake = resolve })
    }
  }

  // Claude Code may call tools in parallel. The engine handles one at a time, so that the user sees one approval at a time.
  let queue: Promise<unknown> = Promise.resolve()
  let finished = false
  let failure: unknown
  const inTurn = <T>(f: () => Promise<T>): Promise<T> => {
    const result = queue.then(f)
    queue = result.catch(() => {})
    return result
  }
  const server = createSdkMcpServer({
    name: SERVER,
    alwaysLoad: true,
    tools: r.tools.map((t) =>
      tool(t.name, t.description, shapeOf(t), (args) =>
        inTurn(async () => {
          if (finished || failure || r.signal.aborted) return { content: [{ type: 'text' as const, text: 'The hunt has ended' }], isError: true }
          try {
            const out = await r.call(t.name, WRAPPED in args ? args[WRAPPED] : args)
            if (out.done) {
              finished = true
              end()
            }
            return { content: [{ type: 'text' as const, text: out.content }], isError: out.isError }
          } catch (e) {
            failure = e
            end()
            return { content: [{ type: 'text' as const, text: 'The hunt has ended' }], isError: true }
          }
        }),
      ),
    ),
  })

  const { kill, spawnClaudeCodeProcess } = killable()
  const end = () => {
    kill()
    q.close()
  }
  const q = query({
    prompt: input(),
    options: {
      ...isolated(connection),
      spawnClaudeCodeProcess,
      systemPrompt: r.system,
      model: r.model,
      ...(r.effort !== 'default' && { effort: r.effort as 'low' | 'medium' | 'high' }),
      mcpServers: { [SERVER]: server },
      allowedTools: r.tools.map((t) => PREFIX + t.name),
      includePartialMessages: true,
    },
  })
  r.signal.addEventListener('abort', end, { once: true })

  let last = ''
  let idle = 0
  let calledTool = false
  try {
    r.signal.throwIfAborted()
    if (connection.requirePlan && !(await q.accountInfo()).subscriptionType) throw new Error(LOGIN)
    for await (const m of q) {
      if (finished || failure || r.signal.aborted) break
      if (m.type === 'system' && m.subtype === 'init') {
        // Refuse to run rather than trust that the isolation options were honoured.
        const extra = [...m.tools.filter((t) => !t.startsWith(PREFIX)), ...m.mcp_servers.map((s) => s.name).filter((n) => n !== SERVER)]
        if (extra.length) throw new Error(`Claude Code started with tools outside Marsad, so the hunt was not run: ${extra.join(', ')}`)
        if (connection.requirePlan && m.apiKeySource !== 'none') throw new Error(`Claude Code would use an API key (${m.apiKeySource}) instead of your plan, so the hunt was not run`)
      } else if (m.type === 'stream_event' && !m.parent_tool_use_id) {
        const e = m.event
        if (e.type === 'message_start') {
          const u = e.message.usage
          r.onStep()
          r.onUsage(u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), 0)
        } else if (e.type === 'message_delta') r.onUsage(0, e.usage.output_tokens)
      } else if (m.type === 'assistant') {
        if (m.error === 'authentication_failed') throw new Error(LOGIN)
        const text = m.message.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
        if (m.error) throw new Error(m.error === 'rate_limit' ? `Your Claude plan reached its usage limit. ${text}` : text || `Claude Code error: ${m.error}`)
        for (const b of m.message.content) {
          if (b.type === 'thinking' && b.thinking.trim()) r.onReasoning(b.thinking)
          else if (b.type === 'tool_use') calledTool = true
        }
        if (text.trim()) {
          last = text
          r.onText(text)
        }
      } else if (m.type === 'result') {
        if (m.subtype !== 'success') throw new Error(m.errors.join('\n') || m.subtype)
        if (m.is_error) throw new Error(m.result || 'Claude Code stopped with an error')
        if (m.stop_reason === 'refusal') throw new Error('The model declined to continue. Try another model or a narrower objective.')
        if (calledTool) idle = 0
        calledTool = false
        const steered = r.takeSteer()
        if (steered.length) for (const t of steered) push(`Message from the researcher: ${t}`)
        else if (r.single || ++idle > 1) return last
        else push(`Continue with the next tool call, or call ${r.finisher ?? 'finish_hunt'} if you are done.`)
      }
    }
  } catch (e) {
    // Closing the process on purpose can surface here as an error of its own.
    if (!finished && !failure) {
      r.signal.throwIfAborted()
      throw e
    }
  } finally {
    closed = true
    wake()
    r.signal.removeEventListener('abort', end)
    end()
  }
  r.signal.throwIfAborted()
  if (failure) throw failure
  if (!finished) throw new Error('Claude Code ended before the hunt was finished')
  return last
}
