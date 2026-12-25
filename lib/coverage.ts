import { all, now, run } from './db.ts'
import { buildMap, template, type Endpoint } from './map.ts'
import { checkScope, parseRules } from './scope.ts'
import { listSkills } from './skills.ts'
import type { Change, Coverage, HuntEvent, Memory, Program } from './types.ts'

const READS = ['GET', 'HEAD', 'OPTIONS']
const isApi = (e: Endpoint) => /(?:^|\/)(?:api|graphql|rest|v\d)(?:\/|$)/i.test(e.path)

type Check = { label: string; about: string; weight: number; skills: string[]; fits: (e: Endpoint) => boolean }
/** What can be tested on an endpoint. The weight says how much a gap usually matters. */
export const CHECKS: Record<Coverage['check_id'], Check> = {
  access: { label: 'Access control', weight: 5, skills: ['hunt-idor', 'strix-broken-function-level-authorization'], fits: (e) => e.path.includes('{id}') || isApi(e) || e.params.some((p) => /id\b|_id/i.test(p)),
    about: 'Compare the owner, the other test account and no session on the same object and action.' },
  logic: { label: 'Application rules', weight: 4, skills: ['hunt-business-logic', 'strix-mass-assignment'], fits: (e) => e.methods.some((m) => !READS.includes(m)),
    about: 'Steps out of order, repeated or skipped steps, limits, states and extra fields that only the page enforces.' },
  input: { label: 'Input handling', weight: 4, skills: ['hunt-sqli', 'hunt-ssrf'], fits: (e) => e.params.length > 0 || e.methods.some((m) => !READS.includes(m)),
    about: 'Fields that may reach a query, a template, a file name or an address the server fetches. Use harmless markers.' },
  session: { label: 'Sign-in and sessions', weight: 3, skills: ['hunt-session', 'hunt-ato'], fits: (e) => /log[-_]?(?:in|out)|sign|auth|session|password|totp|2fa|mfa|email|token|invit|person|account/i.test(e.path),
    about: 'Session lifetime, changes of email, password or security settings of the test accounts, and what stays valid afterwards.' },
  api: { label: 'Unlisted API', weight: 3, skills: ['hunt-shadow-api', 'hunt-api-misconfig'], fits: isApi,
    about: 'Routes named in scripts but not used by the page, other versions, other methods and other content types.' },
  client: { label: 'Browser side', weight: 2, skills: ['hunt-dom', 'hunt-cors'], fits: (e) => !isApi(e) && (e.methods.includes('GET') || e.state === 'seen'),
    about: 'Script that handles addresses, messages between windows, redirects, and cross-origin access with a session.' },
}
export type CheckId = Coverage['check_id']
export const CHECK_IDS = Object.keys(CHECKS) as CheckId[]

/** Accepts paths written with {id}. */
const place = (url: string) => { const u = new URL(url); return { origin: u.origin, path: template(u.pathname.replace(/%7B[^/]*?%7D/gi, '1')) } }

export function markCoverage(programId: number, huntId: number, e: { method: string; url: string; check: CheckId; result: Coverage['result']; note: string; ids: number[] }) {
  const { origin, path } = place(e.url)
  run(`INSERT INTO coverage (program_id, hunt_id, origin, path, method, check_id, result, note, evidence, first_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)
    ON CONFLICT(program_id, origin, path, method, check_id) DO UPDATE SET result = excluded.result, note = excluded.note, hunt_id = excluded.hunt_id, evidence = excluded.evidence, created_at = excluded.created_at`,
    programId, huntId, origin, path, e.method, e.check, e.result, e.note.trim().slice(0, 500), JSON.stringify(e.ids), now())
}

type Gap = { e: Endpoint; open: number }
type Row = { origin: string; endpoints: number; cells: Record<CheckId, { done: number; total: number; gaps: Gap[] }> }

/** One row per host in scope, also for hosts nobody has visited. */
export function coverageTable(programId: number): Row[] {
  const p = all<Program>('SELECT * FROM programs WHERE id = ?', programId)[0]
  if (!p) return []
  const [inScope, outScope] = [p.in_scope, p.out_scope].map((s) => parseRules(s.split('\n')))
  const map = buildMap(programId)
  const listed = inScope.filter((r) => !r.wildcard).map((r) => new URL(`${r.scheme ?? 'https'}://${r.host}${r.port ? `:${r.port}` : ''}${r.path ?? '/'}`)).filter((u) => checkScope(u.href, inScope, outScope).allowed).map((u) => u.origin)
  const results = new Map<string, Coverage['result']>()
  for (const c of all<Coverage>('SELECT * FROM coverage WHERE program_id = ?', programId)) {
    const key = `${c.origin}${c.path} ${c.check_id}`
    if (results.get(key) === undefined || c.result !== 'inconclusive') results.set(key, c.result)
  }
  return [...new Set([...listed, ...map.map((e) => e.origin)])].map((origin) => {
    const mine = map.filter((e) => e.origin === origin)
    const cells = Object.fromEntries(CHECK_IDS.map((id) => {
      const fits = mine.filter((e) => CHECKS[id].fits(e))
      const gaps = fits.flatMap((e): Gap[] => {
        const r = results.get(`${e.origin}${e.path} ${id}`)
        // A note from before this table does not say which check it was, so it counts for a part.
        return r === undefined ? [{ e, open: e.state === 'tested' || e.state === 'finding' ? 0.3 : 1 }] : r === 'inconclusive' ? [{ e, open: 0.4 }] : []
      })
      return [id, { done: fits.length - gaps.length, total: fits.length, gaps: gaps.sort((a, b) => b.open - a.open) }]
    })) as Row['cells']
    return { origin, endpoints: mine.length, cells }
  })
}

export type Focus = { key: string; label: string; text: string; skills: string[]; changes?: number[] }

const safe = (s: string) => s.replaceAll('<', '‹')
const enabled = (names: string[]) => { const on = new Set(listSkills().filter((s) => s.enabled).map((s) => s.name)); return names.filter((n) => on.has(n)) }
/** A host with fewer known endpoints than this has not been explored. */
const EXPLORED = 3

/** Picks what the next round works on: new code first, now and then the open leads, otherwise the gap that matters most. */
export function chooseFocus(programId: number, round: number): Focus {
  const changes = all<Change>('SELECT * FROM changes WHERE program_id = ? AND handled_at IS NULL ORDER BY id LIMIT 20', programId)
  if (changes.length) {
    const routes = [...new Set(changes.flatMap((c) => JSON.parse(c.routes) as string[]))].slice(0, 60)
    return { key: 'change', label: 'New code on the target', skills: enabled(['hunt-spa-api', 'hunt-idor']), changes: changes.map((c) => c.id),
      text: `The target released new code. Its scripts now name addresses that were not there before. New features are the least tested part, so start with these. Some may belong to hosts out of scope, or not exist.\n<untrusted_map>\n${safe(routes.join('\n'))}\n</untrusted_map>` }
  }
  if (round % 4 === 0 && all<Memory>(`SELECT id FROM memories WHERE program_id = ? AND kind = 'lead' LIMIT 1`, programId).length)
    return { key: 'leads', label: 'Open leads', skills: enabled(['triage-validation']), text: 'Go through the notes marked lead. Settle each one with a test, or save it again with the reason it is closed or what it waits for.' }

  const past = all<HuntEvent>(`SELECT e.data FROM events e JOIN hunts h ON h.id = e.hunt_id WHERE h.program_id = ? AND e.type = 'continued' AND e.data LIKE '%"focus":%'`, programId).map((e) => String(JSON.parse(e.data).focus))
  type Option = { key: string; score: number; origin: string; id: CheckId | null; gaps: Gap[] }
  const options = coverageTable(programId).flatMap((r): Option[] => {
    const visits = past.filter((k) => k.endsWith(` ${r.origin}`)).length
    const share = (key: string) => 1 + 2 * past.filter((k) => k === key).length + 0.5 * visits
    if (r.endpoints < EXPLORED) { const key = `explore ${r.origin}`; return [{ key, score: 24 / (1 + visits) ** 3, origin: r.origin, id: null, gaps: [] }] }
    return CHECK_IDS.map((id) => {
      const key = `${id} ${r.origin}`
      return { key, score: (CHECKS[id].weight * Math.log2(1 + r.cells[id].gaps.reduce((n, g) => n + g.open, 0))) / share(key), origin: r.origin, id, gaps: r.cells[id].gaps }
    })
  }).sort((a, b) => b.score - a.score)
  const best = options[0]
  if (!best || best.score === 0) return { key: 'free', label: 'Free choice', skills: [], text: 'The table shows no gap. Look for features and roles that nobody has reached, or combine earlier observations.' }
  const host = new URL(best.origin).host
  if (!best.id) return { key: best.key, label: `First look at ${host}`, skills: enabled(CHECKS.api.skills),
    text: `Almost nothing is known about ${best.origin}. Find out what it serves and which application it belongs to, starting with the front page and addresses other pages or scripts name for it. Do not guess long lists of paths. Then test the most promising part. If it does not answer or only redirects, note that and use the round for another gap.` }
  const c = CHECKS[best.id]
  return { key: best.key, label: `${c.label} on ${host}`, skills: enabled(c.skills),
    text: `${c.label} on ${best.origin}. ${c.about}\nEndpoints without a result for this check, best candidates first:\n<untrusted_map>\n${safe(best.gaps.slice(0, 25).map(({ e }) => `${e.methods.join('/') || '?'} ${e.path}${e.params.length ? ` params ${e.params.slice(0, 8).join(', ')}` : ''}`.slice(0, 250)).join('\n'))}\n</untrusted_map>${best.gaps.length > 25 ? `\n${best.gaps.length - 25} more are in the map.` : ''}` }
}
