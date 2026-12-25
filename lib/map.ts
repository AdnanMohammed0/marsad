import { all, get } from './db.ts'
import { checkScope, parseRules } from './scope.ts'
import type { Finding, HttpLog, Memory, Program } from './types.ts'

/** What is known about one endpoint. "seen" means a page links to it and nobody has requested it yet. */
export type State = 'finding' | 'tested' | 'visited' | 'seen'
export type Endpoint = {
  origin: string; path: string; methods: string[]; statuses: number[]; params: string[]; state: State
  findings: { id: number; title: string }[]; notes: string[]; lastRequest: number | null; example: string
}

const STATIC = /\.(?:css|js|mjs|map|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|eot|mp4|webm|pdf)$/i
const ID = /^(?:\d+|[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{16,})$/i

/** A long random value, such as a sign-in token. */
const TOKEN = /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])[\w-]{20,}$/

/** Paths that differ only by an identifier are one endpoint. */
export const template = (pathname: string) => pathname.split('/').map((s) => (ID.test(s) || TOKEN.test(s) ? '{id}' : s)).join('/') || '/'

export function links(row: Pick<HttpLog, 'url' | 'res_headers' | 'res_body'>): string[] {
  const type = String(JSON.parse(row.res_headers ?? '{}')['content-type'] ?? '')
  const body = row.res_body ?? ''
  const found: string[] = []
  if (type.includes('html')) for (const m of body.matchAll(/\b(?:href|src|action)\s*=\s*["']([^"'#<>]{1,500})/gi)) found.push(m[1].replaceAll('&amp;', '&'))
  if (/html|javascript/.test(type)) for (const m of body.matchAll(/["'`](\/[a-z0-9_][\w\-./]{1,200})["'`]/gi)) found.push(m[1])
  const location = JSON.parse(row.res_headers ?? '{}').location
  if (location) found.push(location)
  return found.filter((l) => URL.canParse(l, row.url)).map((l) => new URL(l, row.url).href)
}

export function buildMap(programId: number): Endpoint[] {
  const p = get<Program>('SELECT * FROM programs WHERE id = ?', programId)
  if (!p) return []
  const inScope = parseRules(p.in_scope.split('\n'))
  const outScope = parseRules(p.out_scope.split('\n'))
  const map = new Map<string, Endpoint>()
  const at = (url: string) => {
    if (!checkScope(url, inScope, outScope).allowed) return null
    const u = new URL(url)
    if (STATIC.test(u.pathname)) return null
    const path = template(u.pathname)
    const key = u.origin + path
    if (!map.has(key)) map.set(key, { origin: u.origin, path, methods: [], statuses: [], params: [], state: 'seen', findings: [], notes: [], lastRequest: null, example: u.href })
    const e = map.get(key)!
    for (const k of u.searchParams.keys()) if (!e.params.includes(k) && e.params.length < 30) e.params.push(k)
    return e
  }
  const rows = all<HttpLog>(`SELECT l.id, l.method, l.url, l.status, l.res_headers, substr(l.res_body, 1, 200000) AS res_body
    FROM http_log l JOIN hunts h ON h.id = l.hunt_id WHERE h.program_id = ? AND l.status IS NOT NULL ORDER BY l.id DESC LIMIT 2000`, programId)
  for (const r of rows.reverse()) {
    const e = at(r.url)
    if (e) {
      e.state = 'visited'
      e.lastRequest = r.id
      e.example = r.url
      if (!e.methods.includes(r.method)) e.methods.push(r.method)
      if (!e.statuses.includes(r.status!)) e.statuses.push(r.status!)
    }
    for (const l of links(r)) at(l)
  }
  const list = [...map.values()]
  const mentions = (text: string, e: Endpoint) =>
    (text.match(/(?:https?:\/\/[^\s/?#]+)?\/[^\s?#"'`,;)]*/g) ?? []).some((x) => {
      const u = URL.canParse(x, e.origin) ? new URL(x, e.origin) : null
      return u !== null && u.origin === e.origin && template(u.pathname.replace(/%7B[^/]*?%7D/gi, '1')) === e.path
    })
  for (const n of all<Memory>(`SELECT * FROM memories WHERE program_id = ? AND kind = 'tested'`, programId))
    for (const e of list) if (mentions(n.subject, e)) { e.notes.push(n.text); if (e.state !== 'seen') e.state = 'tested' }
  for (const f of all<Finding>(`SELECT * FROM findings WHERE program_id = ? AND status != 'dismissed'`, programId))
    for (const e of list) if (mentions(f.endpoint, e)) { e.findings.push({ id: f.id, title: f.title }); e.state = 'finding' }
  const order: State[] = ['finding', 'tested', 'visited', 'seen']
  return list.sort((a, b) => a.origin.localeCompare(b.origin) || order.indexOf(a.state) - order.indexOf(b.state) || a.path.localeCompare(b.path))
}

const LABEL: Record<State, string> = { finding: 'has a finding', tested: 'tested', visited: 'requested, not tested', seen: 'linked, never requested' }

/** Paths come from the target, so callers must present this as untrusted. */
export function mapText(programId: number, max = 9000): string {
  const list = buildMap(programId)
  if (!list.length) return 'Nothing is known about this program yet.'
  // The gaps matter most, so they come first if the list has to be cut.
  const gaps: State[] = ['visited', 'seen', 'finding', 'tested']
  let text = ''
  for (const e of [...list].sort((a, b) => gaps.indexOf(a.state) - gaps.indexOf(b.state))) {
    const line = `${LABEL[e.state]}: ${e.methods.join('/') || '?'} ${e.origin}${e.path}${e.params.length ? ` params ${e.params.join(', ')}` : ''}${e.statuses.length ? ` -> ${e.statuses.join(', ')}` : ''}${e.findings.length ? ` (finding ${e.findings.map((f) => f.id).join(', ')})` : ''}`.slice(0, 400)
    if (text.length + line.length > max) return text + `... and more. ${list.length} endpoints in total.`
    text += line + '\n'
  }
  return text
}
