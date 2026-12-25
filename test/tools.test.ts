import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { all, base, decide, ended, finish, get, hits, hunt, insert, now, req, requestIds, row, run, until, verifyFinding, type Step } from './harness.ts'

process.env.ANTHROPIC_API_KEY = 'must-not-leak'
const dir = process.env.MARSAD_DATA_DIR!
const skills = path.join(dir, 'skills')
process.env.MARSAD_SKILLS_DIR = skills
const skill = (name: string, text: string) => { fs.mkdirSync(path.join(skills, name), { recursive: true }); fs.writeFileSync(path.join(skills, name, 'SKILL.md'), text) }
skill('hunt-idor', '---\nname: hunt-idor\ndescription: >\n  Find broken\n  access checks\nsources: x\n---\nCompare two accounts.')
skill('hunt-captcha-bypass', '---\ndescription: "No"\n---\nsecret text')
fs.writeFileSync(path.join(dir, 'SKILL.md'), 'outside')
const { listSkills } = await import('../lib/skills.ts')
const { sendRepeat } = await import('../lib/repeater.ts')
const { openMcp } = await import('../lib/mcp.ts')
const { seal } = await import('../lib/secrets.ts')

const tools = (seen: any[]) => seen.at(-1).messages.filter((m: any) => m.role === 'tool').map((m: any) => String(m.content))
const pending = (id: number) => get<any>(`SELECT * FROM approvals WHERE hunt_id = ? AND status = 'pending'`, id)
const server = (name: string, auto: string[] = []) => insert('mcp_servers', {
  name, kind: 'stdio', command: process.execPath, args: JSON.stringify([path.join(import.meta.dirname, 'mcp-server.ts')]), url: '',
  secrets_enc: seal(JSON.stringify({ GIVEN: 'yes' })), auto_tools: JSON.stringify(auto), created_at: now() })
const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
const finding = (m: any[]): Step => ({ calls: [['record_finding', { title: 'IDOR', cvss: 6.5, weakness: 'CWE-639', endpoint: 'x', description: 'claimed text', impact: 'i', reproduction: 'r', evidence_request_ids: requestIds(m).slice(-1) }]] })

test('skills: defaults, reading, and names that try to leave the folder', async () => {
  assert.deepEqual(listSkills().map((s) => [s.name, s.enabled, s.description]), [['hunt-captcha-bypass', false, 'No'], ['hunt-idor', true, 'Find broken access checks']])
  const { id, seen } = await hunt([{ calls: ['hunt-idor', 'hunt-captcha-bypass', '..', '../', '../skills/hunt-idor'].map((name) => ['read_skill', { name }] as [string, unknown]) }, finish])
  await ended(id)
  const r = tools(seen)
  assert.match(r[0], /Compare two accounts/)
  for (const x of r.slice(1, 5)) assert.match(x, /No such skill/)
  assert.match(seen[0].messages[0].content, /Available: hunt-idor\n/)
})

test('MCP: calls wait for a yes, trusted ones do not, keys do not leak, the process ends', { timeout: 40_000 }, async () => {
  const { id, seen } = await hunt([{ calls: [['one_add', { a: 2, b: 3 }]] }, { calls: [['one_add', { a: 4, b: 4 }], ['one_env', {}]] }, finish], { mcp: JSON.stringify([server('one', ['env'])]) })
  await until('approval', () => !!pending(id), 15_000)
  assert.deepEqual(JSON.parse(pending(id).request).arguments, { a: 2, b: 3 })
  decide(pending(id).id, 'approve')
  await until('second approval', () => all('SELECT id FROM approvals WHERE hunt_id = ?', id).length === 2 && !!pending(id))
  decide(pending(id).id, 'deny')
  await until('end', () => row(id).status === 'completed', 15_000)
  const r = tools(seen)
  assert.match(r[0], /untrusted_tool_result>\n5\n/)
  assert.match(r[1], /denied/)
  const env = JSON.parse(/\{.*\}/.exec(r[2])![0])
  assert.equal(env.given, 'yes')
  assert.ok(!env.names.includes('ANTHROPIC_API_KEY'))
  assert.ok(!alive(env.pid))
})

test('MCP: a server that does not start gives a clear reason', { timeout: 40_000 }, async () => {
  const bad = { id: 0, name: 'bad', kind: 'stdio' as const, command: 'no-such-program-here', args: '[]', url: '', secrets_enc: null, auto_tools: '[]', created_at: '' }
  await assert.rejects(openMcp([bad], new AbortController().signal), /"bad" did not start/)
})

test('a second agent checks each finding without seeing the first one\'s work', async () => {
  const id0 = { value: 0 }
  const script: Step[] = [(m) => {
    if (!/You are the verifier/.test(m[0].content)) return { text: 'PRIVATE REASONING', calls: [req(base + '/api/orders/2')] }
    return { calls: [['submit_verdict', { verdict: 'reproduced', reasoning: 'no proof', evidence_request_ids: [id0.value] }], req(base + '/api/orders/2'), ['read_response', { request_id: id0.value, offset: 0 }], ['record_finding', {}]] }
  }, (m) => {
    const verifier = /You are the verifier/.test(m[0].content)
    if (!verifier) { id0.value = requestIds(m)[0]; return finding(m) }
    return { calls: [['submit_verdict', { verdict: 'reproduced', reasoning: 'Order of bob came back', evidence_request_ids: requestIds(m).slice(-1) }]] }
  }, finish]
  const { id, seen } = await hunt(script, { auto_verify: 1 })
  await ended(id)
  const f = () => get<any>('SELECT * FROM findings WHERE hunt_id = ?', id)
  await until('verdict', () => f().verdict !== null)
  const check = row(f().verdict_hunt_id)
  await ended(check.id)
  assert.equal(check.kind, 'verify')
  assert.equal(row(check.id).status, 'completed', row(check.id).reason ?? '')
  assert.equal(f().verdict, 'reproduced')
  assert.match(f().verdict_note, /Order of bob/)
  assert.equal(f().status, 'unverified')
  const sent = seen.filter((b) => /You are the verifier/.test(b.messages[0].content))
  assert.ok(!JSON.stringify(sent).includes('PRIVATE REASONING'))
  const r = sent.at(-1).messages.filter((m: any) => m.role === 'tool').map((m: any) => m.content)
  assert.match(r[0], /not answered requests of this hunt/) // the first agent's evidence does not count
  assert.match(r[2], /bob/)
  assert.match(r[3], /^ERROR/)
  assert.throws(() => verifyFinding(999999), /not found/)
})

test('repeater keeps to the scope and logs what it sent', async () => {
  const { id, program_id } = await hunt([finish])
  await ended(id)
  hits.length = 0
  const send = (url: string, headers = '') => sendRepeat({ programId: program_id, method: 'GET', url, headers, body: '' }, new AbortController().signal)
  const ok = await send(base + '/api/orders/1', 'Accept: */*')
  assert.equal(ok.status, 200)
  assert.match(ok.req_headers, /X-Researcher/)
  for (const url of [base + '/admin', 'https://example.org/', 'http://169.254.169.254/']) assert.ok((await send(url)).error)
  await assert.rejects(send(base + '/', 'Host: evil.test'), /not allowed/)
  assert.deepEqual(hits, ['GET /api/orders/1'])
  run('UPDATE programs SET automation_confirmed_at = NULL WHERE id = ?', program_id)
  await assert.rejects(send(base + '/'), /authorized/)
})
