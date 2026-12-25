/** Runs the real Claude Code program against a local stand-in for the Claude API. No login and no network needed. */
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marsad-cc-'))
process.env.MARSAD_DATA_DIR = path.join(dir, 'data')
const { runClaudeCode, claudeCodeStatus } = await import('../lib/claude-code.ts')
const { TOOLS } = await import('../lib/prompt.ts')
type Run = import('../lib/claude-code.ts').ClaudeCodeRun
type Reply = { text?: string; calls?: [string, unknown][] }

function fakeApi(script: Reply[]) {
  const seen: any[] = []
  const server = http.createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    if (!req.url?.startsWith('/v1/messages') || req.url.includes('count_tokens')) return void res.writeHead(404).end('{}')
    const body = JSON.parse(raw)
    if (!JSON.stringify(body.system ?? '').includes('TEST SYSTEM')) return void res.writeHead(400, { 'content-type': 'application/json' }).end('{"type":"error","error":{"type":"invalid_request_error","message":"side call"}}')
    const reply = script[Math.min(seen.length, script.length - 1)]
    seen.push(body)
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = (e: any) => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
    send({ type: 'message_start', message: { id: `msg_${seen.length}`, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 100, output_tokens: 1 } } })
    const blocks = [
      ...(reply.text ? [{ start: { type: 'text', text: '' }, delta: { type: 'text_delta', text: reply.text } }] : []),
      ...(reply.calls ?? []).map(([name, input], i) => ({ start: { type: 'tool_use', id: `toolu_${seen.length}_${i}`, name, input: {} }, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } })),
    ]
    blocks.forEach((b, index) => {
      send({ type: 'content_block_start', index, content_block: b.start })
      send({ type: 'content_block_delta', index, delta: b.delta })
      send({ type: 'content_block_stop', index })
    })
    send({ type: 'message_delta', delta: { stop_reason: reply.calls ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 10 } })
    send({ type: 'message_stop' })
    res.end()
  })
  return { server, seen }
}

const servers: http.Server[] = []
before(() => fs.mkdirSync(path.join(dir, 'config')))
after(() => {
  for (const s of servers) { s.closeAllConnections(); s.close() }
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

const baseEnv = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC|CLAUDE)/i.test(k))), CLAUDE_CONFIG_DIR: path.join(dir, 'config') })

async function start(script: Reply[], over: Partial<Run> = {}) {
  const { server, seen } = fakeApi(script)
  servers.push(server)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const stop = new AbortController()
  const log = { calls: [] as [string, any][], texts: [] as string[], steps: 0, tokens: 0 }
  const result = runClaudeCode({
    system: 'TEST SYSTEM', first: 'go', model: 'claude-sonnet-5-6', effort: 'default', tools: TOOLS, signal: stop.signal,
    call: async (name, input) => { log.calls.push([name, input]); return { content: `did ${name}`, done: name === 'finish_hunt' } },
    onStep: () => { log.steps++ }, onUsage: (i, o) => { log.tokens += i + o }, onText: (t) => { log.texts.push(t) }, onReasoning: () => {},
    takeSteer: () => [], onSteer: () => {},
    connection: { requirePlan: false, env: { ...baseEnv(), ANTHROPIC_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, ANTHROPIC_API_KEY: 'sk-ant-test' } },
    ...over,
  })
  result.catch(() => {})
  return { result, log, seen, stop }
}
const P = 'mcp__marsad__'
const get = (url: string): [string, unknown] => [`${P}http_request`, { method: 'GET', url, headers: { A: 'b' }, purpose: 'p' }]
const finish: Reply = { calls: [[`${P}finish_hunt`, { summary: 'ok' }]] }
async function until(f: () => boolean) {
  for (let i = 0; !f(); i++) { if (i > 1500) throw new Error('Timed out'); await new Promise((r) => setTimeout(r, 20)) }
}

test('only Marsad tools are offered, and built-in ones do not run', { timeout: 60_000 }, async () => {
  const marker = path.join(dir, 'escaped')
  const { result, log, seen } = await start([
    { text: 'hi', calls: [['Bash', { command: `echo x > "${marker}"` }], ['Write', { file_path: marker, content: 'x' }], get('http://a.test/')] },
    finish,
  ])
  await result
  assert.deepEqual(seen[0].tools.map((t: any) => t.name).sort(), TOOLS.map((t) => P + t.name).sort())
  assert.match(JSON.stringify(seen[0].system), /TEST SYSTEM/)
  assert.equal(fs.existsSync(marker), false)
  assert.deepEqual(log.calls.map((c) => c[0]), ['http_request', 'finish_hunt'])
  assert.deepEqual(log.calls[0][1].headers, { A: 'b' })
  assert.deepEqual(log.texts, ['hi'])
  assert.equal(log.steps, 2)
  // The last message is cut when finish_hunt runs, before its output count arrives.
  assert.ok(log.tokens >= 210)
})

test('parallel calls run one at a time', { timeout: 60_000 }, async () => {
  let active = 0
  let most = 0
  const { result } = await start([{ calls: [get('http://a.test/1'), get('http://a.test/2'), get('http://a.test/3')] }, finish], {
    call: async (name) => {
      most = Math.max(most, ++active)
      await new Promise((r) => setTimeout(r, 60))
      active--
      return { content: 'ok', done: name === 'finish_hunt' }
    },
  })
  await result
  assert.equal(most, 1)
})

test('stop ends a call that is waiting for approval, and keeps the reason', { timeout: 60_000 }, async () => {
  let waiting = false
  const h = await start([{ calls: [get('http://a.test/')] }], { call: () => { waiting = true; return new Promise(() => {}) } })
  await until(() => waiting)
  const t = Date.now()
  h.stop.abort(new Error('Stopped by you'))
  await assert.rejects(h.result, /Stopped by you/)
  assert.ok(Date.now() - t < 1000, `took ${Date.now() - t} ms`)
  await new Promise((r) => setTimeout(r, 1500))
  assert.equal(h.seen.length, 1)
})

test('a limit raised inside a tool ends the hunt', { timeout: 60_000 }, async () => {
  const h = await start([{ calls: [get('http://a.test/')] }], { call: async () => { throw new Error('Limit of 3 requests reached') } })
  await assert.rejects(h.result, /Limit of 3 requests/)
})

test('steering reaches the model', { timeout: 60_000 }, async () => {
  const steer: string[] = []
  let wake = () => {}
  const h = await start([{ calls: [get('http://a.test/')] }, { text: 'thinking' }, finish], {
    takeSteer: () => steer.splice(0), onSteer: (w) => { wake = w },
    call: async (name) => {
      if (name === 'http_request') { steer.push('focus on orders'); wake() }
      return { content: 'ok', done: name === 'finish_hunt' }
    },
  })
  await h.result
  assert.match(JSON.stringify(h.seen.at(-1).messages), /focus on orders/)
})

test('without a plan login nothing is sent', { timeout: 60_000 }, async () => {
  const h = await start([finish], { connection: { requirePlan: true, env: baseEnv() } })
  await assert.rejects(h.result, /not signed in with a Claude plan/)
  await assert.rejects(claudeCodeStatus({ requirePlan: true, env: baseEnv() }), /not signed in with a Claude plan/)
  assert.equal(h.log.calls.length, 0)
})

test('outside tools keep their arguments, also when zod cannot read their schema', { timeout: 60_000 }, async () => {
  const none = { type: 'object' as const, required: [], additionalProperties: false as const }
  const tools = [...TOOLS,
    { name: 'plain', description: 'd', external: true, parameters: { ...none, properties: { n: { type: 'number' } } } },
    { name: 'odd', description: 'd', external: true, parameters: { ...none, properties: { n: { $ref: '#/nowhere/N' } } } }]
  const { result, log } = await start([{ calls: [[`${P}plain`, { n: 1 }], [`${P}odd`, { tool_arguments: { n: 2 } }]] }, finish], { tools })
  await result
  assert.deepEqual(log.calls.slice(0, 2), [['plain', { n: 1 }], ['odd', { n: 2 }]])
})

test('a single question returns the first answer', { timeout: 60_000 }, async () => {
  const { result, seen } = await start([{ text: 'the answer' }], { tools: [], single: true })
  assert.equal(await result, 'the answer')
  assert.equal(seen.length, 1)
})
