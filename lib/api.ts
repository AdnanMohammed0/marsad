import { parseRules } from './scope.ts'
import { assertHeaders } from './http-guard.ts'
import { now } from './db.ts'

export class BadRequest extends Error {}

export async function handle(f: () => unknown): Promise<Response> {
  try {
    return Response.json((await f()) ?? { ok: true })
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 })
  }
}

export const idOf = async (ctx: { params: Promise<{ id: string }> }) => Number((await ctx.params).id)

export function text(v: unknown, field: string, max = 20_000): string {
  if (typeof v !== 'string') throw new BadRequest(`${field} is required`)
  if (v.length > max) throw new BadRequest(`${field} is too long`)
  return v.trim()
}
export function required(v: unknown, field: string, max?: number): string {
  const t = text(v, field, max)
  if (!t) throw new BadRequest(`${field} is required`)
  return t
}
export function number(v: unknown, field: string, min: number, max: number, whole = true): number {
  const n = Number(v)
  if (v === '' || v === null || !Number.isFinite(n) || n < min || n > max || (whole && !Number.isInteger(n)))
    throw new BadRequest(`${field} must be ${whole ? 'a whole number' : 'a number'} from ${min} to ${max}`)
  return n
}
export function oneOf<T extends string>(v: unknown, field: string, values: readonly T[]): T {
  if (!values.includes(v as T)) throw new BadRequest(`${field} is not valid`)
  return v as T
}
export function httpUrl(v: string, field: string): string {
  if (!v) return ''
  const u = URL.canParse(v) ? new URL(v) : null
  if (!u || !/^https?:$/.test(u.protocol)) throw new BadRequest(`${field} must be an http or https address`)
  return u.href
}

export function programInput(b: any) {
  const lines = (v: unknown, f: string) => text(v, f).split('\n').map((l) => l.trim()).filter(Boolean)
  const inScope = lines(b.in_scope, 'In scope')
  const outScope = lines(b.out_scope, 'Out of scope')
  if (!inScope.length) throw new BadRequest('Add at least one in-scope rule')
  parseRules(inScope)
  parseRules(outScope)
  const assets = lines(b.asset_hosts ?? '', 'Page resources')
  parseRules(assets)
  const headers: Record<string, string> = {}
  for (const l of lines(b.ident_headers, 'Identification headers')) {
    const i = l.indexOf(':')
    if (i < 1) throw new BadRequest(`Write headers as "Name: value": ${l}`)
    headers[l.slice(0, i).trim()] = l.slice(i + 1).trim()
  }
  assertHeaders(headers)
  const email = text(b.account_email ?? '', 'Email for test accounts', 200)
  if (email && !/^[^\s@"<>]+@[^\s@"<>]+\.[^\s@"<>]+$/.test(email)) throw new BadRequest('Email for test accounts is not an email address')
  return {
    name: required(b.name, 'Name', 200),
    platform: text(b.platform, 'Platform', 100),
    policy_url: httpUrl(text(b.policy_url, 'Policy URL', 2000), 'Policy URL'),
    notes: text(b.notes, 'Program rules'),
    in_scope: inScope.join('\n'),
    out_scope: outScope.join('\n'),
    asset_hosts: assets.join('\n'),
    rps: number(b.rps, 'Requests per second', 0.1, 20, false),
    ident_headers: JSON.stringify(headers),
    automation_confirmed_at: b.automation_confirmed ? now() : null,
    accounts_allowed: b.accounts_allowed ? 1 : 0,
    account_email: email,
  }
}
