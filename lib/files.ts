import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Served } from './browser.ts'
import { all, dataDir, get, now, run } from './db.ts'
import { template } from './map.ts'

/** Copies of scripts and styles, so that each round does not load a whole application again. */

const KEEP_MS = 6 * 60 * 60_000
type File = NonNullable<Served>

const folder = () => path.join(dataDir(), 'files')
const fileOf = (programId: number, url: string) => path.join(folder(), `${crypto.createHash('sha256').update(`${programId} ${url}`).digest('hex')}.json`)

/** Only plain files that are the same for everybody. A script made for one account must never be shown to another. */
function shareable(url: string, s: File): boolean {
  return s.status === 200 && /\.(?:m?js|css)$/i.test(new URL(url).pathname) && !s.headers['set-cookie'] && !/no-store|no-cache|private/i.test(s.headers['cache-control'] ?? '') && !/cookie|authorization/i.test(s.headers.vary ?? '')
}

export function savedFile(programId: number, url: string): File | null {
  try {
    const f = JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ fileOf(programId, url), 'utf8'))
    return Date.now() - f.at < KEEP_MS ? { status: 200, headers: f.headers, raw: Buffer.from(f.raw, 'base64') } : null
  } catch {
    return null
  }
}

export function saveFile(programId: number, url: string, s: File) {
  if (!shareable(url, s)) return
  fs.mkdirSync(folder(), { recursive: true })
  fs.writeFileSync(fileOf(programId, url), JSON.stringify({ at: Date.now(), headers: s.headers, raw: s.raw.toString('base64') }))
}

export function dropOldFiles(at = Date.now()) {
  let names: string[] = []
  try { names = fs.readdirSync(/* turbopackIgnore: true */ folder()) } catch {}
  for (const n of names) {
    const f = path.join(folder(), n)
    if (at - fs.statSync(/* turbopackIgnore: true */ f).mtimeMs > KEEP_MS) fs.rmSync(f, { force: true })
  }
}

/** The name of a script without the parts that change with each release. */
export function scriptKey(url: string): string {
  const u = new URL(url)
  const parts = u.pathname.split('/').map((s) => (/^v?\d+(?:\.\d+)+$/.test(s) || /^[0-9a-f]{12,}$/i.test(s) ? '*' : s))
  const last = parts.pop()!.replace(/[-.]([\w-]{8,}?)(?=(?:\.min)?\.m?js$)/i, (m, hash) => (/\d|[a-z][A-Z]|_/.test(hash) ? '-*' : m))
  return [u.origin + parts.join('/'), last].join('/')
}

const NOISE = /^(?:text|image|application|audio|video|font|multipart)\/[\w.+-]+$|\.(?:m?js|css|map|png|jpe?g|gif|svg|ico|webp|woff2?|ttf|html?|vue|tsx?|scss)$|^\.{1,2}\/|^\/\/|w3\.org/i

/** Addresses a script names, with variables as {x}. */
export function routesIn(code: string): string[] {
  const found = new Set<string>()
  for (const m of code.matchAll(/["'`]((?:https?:\/\/[\w.-]{3,80})?\/?(?:[\w-]{1,60}|\$\{[^{}`]{1,80}\})(?:\/(?:[\w.-]{1,60}|\$\{[^{}`]{1,80}\})){1,12})\/?(?=["'`?])/g)) {
    const r = m[1].replace(/\$\{[^}]*\}/g, '{x}')
    if (NOISE.test(r) || !(r.startsWith('/') || r.startsWith('http') || r.includes('{x}') || /(?:^|\/)(?:api|graphql|v\d)(?:\/|$)/i.test(r))) continue
    found.add(template(r))
    if (found.size >= 5000) break
  }
  return [...found]
}

type Script = { hash: string; routes: string }

/** Remembers what each script names. Returns the addresses that are new in a script that was seen before in another version. */
export function watchScript(programId: number, url: string, code: string): string[] {
  const key = scriptKey(url)
  const hash = crypto.createHash('sha256').update(code).digest('hex')
  const old = get<Script>('SELECT hash, routes FROM scripts WHERE program_id = ? AND key = ?', programId, key)
  if (old?.hash === hash) return []
  const routes = routesIn(code)
  const known = new Set(old ? all<Script>('SELECT routes FROM scripts WHERE program_id = ?', programId).flatMap((s) => JSON.parse(s.routes) as string[]) : [])
  // Known addresses stay known when a release moves them to another script.
  run(`INSERT INTO scripts (program_id, key, hash, routes, seen_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(program_id, key) DO UPDATE SET hash = excluded.hash, routes = excluded.routes, seen_at = excluded.seen_at`,
    programId, key, hash, JSON.stringify(old ? [...new Set([...JSON.parse(old.routes), ...routes])].slice(-8000) : routes), now())
  const fresh = old ? routes.filter((r) => !known.has(r)).slice(0, 200) : []
  if (fresh.length) run('INSERT INTO changes (program_id, script, routes, created_at) VALUES (?, ?, ?, ?)', programId, key, JSON.stringify(fresh), now())
  return fresh
}
