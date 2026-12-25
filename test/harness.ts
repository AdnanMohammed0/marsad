import { after, before } from 'node:test'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marsad-test-'))
process.env.MARSAD_DATA_DIR = dir
process.env.MARSAD_KEY_DIR = dir

export const { all, db, get, insert, now, run } = await import('../lib/db.ts')
export const { createHunt, decide, steerHunt, stopAll, stopHunt, verifyFinding } = await import('../lib/engine.ts')
export const { labModel, requestIds } = await import('../scripts/lab-model.ts')
const { labTarget } = await import('../scripts/lab-target.ts')
export type Step = import('../scripts/lab-model.ts').Step
export type Hunt = import('../lib/types.ts').Hunt

export const hits: string[] = []
const target = labTarget(hits)
/** Closed when the tests end. */
export const models: http.Server[] = []
export let base = ''
export const listen = (s: http.Server) => new Promise<number>((r) => s.listen(0, '127.0.0.1', () => r((s.address() as AddressInfo).port)))

before(async () => { base = `http://127.0.0.1:${await listen(target)}` })
after(() => {
  for (const s of [target, ...models]) { s.closeAllConnections(); s.close() }
  db().close()
  fs.rmSync(dir, { recursive: true, force: true })
})

export async function hunt(script: Step[], over: Partial<Hunt> = {}, prog: Record<string, any> = {}) {
  hits.length = 0
  const seen: any[] = []
  const server = labModel(script, seen)
  models.push(server)
  const url = `http://127.0.0.1:${await listen(server)}/v1`
  run(`INSERT INTO providers (id, base_url, model) VALUES ('custom', ?, 'lab') ON CONFLICT(id) DO UPDATE SET base_url = excluded.base_url`, url)
  const program_id = insert('programs', { name: 'Lab', platform: 'local', policy_url: '', notes: '', in_scope: base, out_scope: `${base}/admin`, rps: 100, ident_headers: '{"X-Researcher":"tester"}', automation_confirmed_at: now(), created_at: now(), ...prog })
  const id = createHunt({ program_id, target: base + '/', objective: 'test', provider: 'custom', model: 'lab', effort: 'default', approval_mode: 'writes', max_steps: 20, max_requests: 50, max_minutes: 5, max_tokens: 1e6, auto_verify: 0, mcp: '[]', ...over })
  return { id, seen, program_id }
}
export const row = (id: number) => get<Hunt>('SELECT * FROM hunts WHERE id = ?', id)!
export async function until(what: string, f: () => boolean, ms = 8000) {
  const end = Date.now() + ms
  while (!f()) { if (Date.now() > end) throw new Error(`Timed out: ${what}`); await new Promise((r) => setTimeout(r, 15)) }
}
export const ended = (id: number) => until('hunt end', () => ['completed', 'failed', 'stopped'].includes(row(id).status))
export const req = (url: string, method = 'GET', extra = {}): [string, unknown] => ['http_request', { method, url, purpose: 'test', ...extra }]
export const finish: Step = { calls: [['finish_hunt', { summary: 'done' }]] }

