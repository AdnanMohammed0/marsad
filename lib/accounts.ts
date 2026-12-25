import crypto from 'node:crypto'
import { all, get, insert, now, run } from './db.ts'
import type { OutgoingRequest } from './http-guard.ts'
import { open, seal } from './secrets.ts'
import type { Account, Program } from './types.ts'

/** Requests that sign in or sign up without asking, per hunt including its helpers. */
export const AUTO_LIMIT = 10
/** Turbo may also send sign-ins that match no saved account, so this cap is what keeps it from guessing passwords. */
export const TURBO_SIGN_INS = 30
export const NEW_LIMIT = 4

export const accountsOf = (programId: number) => all<Account>('SELECT * FROM accounts WHERE program_id = ? ORDER BY id', programId)
export const passwordOf = (a: Account) => open(a.secret_enc)

/** The ways a password can be written in a request or a log. */
export const formsOf = (password: string) => [...new Set([password, encodeURIComponent(password), new URLSearchParams([['', password]]).toString().slice(1), JSON.stringify(password).slice(1, -1)])].sort((a, b) => b.length - a.length)

/** Returns a function that takes the saved passwords of a program out of what is about to be stored. Very short ones would match ordinary words. */
export function hider(programId: number): <T>(value: T) => T {
  const forms = accountsOf(programId).map(passwordOf).filter((p) => p.length >= 6).flatMap(formsOf)
  const hide = (v: unknown): unknown =>
    typeof v === 'string' ? forms.reduce((t, f) => t.replaceAll(f, '[redacted password]'), v)
      : Array.isArray(v) ? v.map(hide)
        : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, hide(x)])) : v
  return <T>(value: T) => hide(value) as T
}

export function addAccount(programId: number, a: { label: string; username: string; email: string; password: string; note?: string }, huntId: number | null): number {
  return insert('accounts', {
    program_id: programId, hunt_id: huntId, label: a.label.slice(0, 100), username: a.username, email: a.email, secret_enc: seal(a.password),
    status: 'new', note: a.note ?? '', created_at: now(),
  })
}

/** The app picks the credentials, not the model, so a sign-in it lets through can only be for an account made here or by the user. */
export function newAccount(p: Program, huntId: number, label: string): Account {
  const tag = crypto.randomBytes(5).toString('hex')
  const [name, domain] = (p.account_email || 'marsad@example.com').split('@')
  const email = `${name.split('+')[0]}+${tag}@${domain}`
  const password = `Mr7!${crypto.randomBytes(12).toString('hex')}`
  const id = addAccount(p.id, { label, username: `mrs${tag}`, email, password }, huntId)
  return get<Account>('SELECT * FROM accounts WHERE id = ?', id)!
}

export const markAccount = (programId: number, id: number, status: Account['status'], note: string) =>
  run('UPDATE accounts SET status = ?, note = ? WHERE id = ? AND program_id = ?', status, note.slice(0, 500), id, programId).changes > 0

const AUTH_SEGMENT = /^(?:user[-_]?|account[-_]?|member[-_]?|customer[-_]?)?(?:log[-_]?in|sign[-_]?in|sign[-_]?up|register|registration|create[-_]?account)(?:\.\w{2,5})?$/i

export function isAuthPath(url: string): boolean {
  return AUTH_SEGMENT.test(new URL(url).pathname.split('/').filter(Boolean).at(-1) ?? '')
}

const READS = ['GET', 'HEAD', 'OPTIONS']
/** A request that hands over a name or password, as opposed to one that only opens the form. */
export const sendsSignIn = (req: OutgoingRequest) =>
  Object.entries(req.headers).some(([k, v]) => /^authorization$/i.test(k) && /^\s*basic/i.test(v))
  || (isAuthPath(req.url) && (!READS.includes(req.method) || Boolean(req.body) || [...new URL(req.url).searchParams.keys()].some((k) => /pass|pwd|pin|otp|code|user|login|email/i.test(k))))

/** Fields that would ask for more than a normal account. They go to the user like any other write. */
const ELEVATED = /admin|role|permission|privilege|staff|superuser|balance|credit|verified/i

/** The flat fields of a form or JSON body, or null when it has another shape, such as a list of passwords. */
function fields(body: string): [string, string][] | null {
  if (body.length > 8000) return null
  let list: [string, unknown][]
  if (body.trimStart().startsWith('{')) {
    try {
      const flat = (o: object): [string, unknown][] => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? [[k, ''] as [string, unknown], ...flat(v)] : [[k, v] as [string, unknown]]))
      list = flat(JSON.parse(body))
    } catch {
      return null
    }
  } else if (/^[^\s<>{}]*=/.test(body)) list = [...new URLSearchParams(body)]
  else return null
  if (list.some(([, v]) => Array.isArray(v)) || new Set(list.map(([k]) => k)).size !== list.length) return null
  return list.map(([k, v]) => [k, String(v)])
}

/** True only for a plain sign-in or sign-up that carries both the name and the password of one saved account. */
export function isOwnSignIn(programId: number, req: OutgoingRequest): boolean {
  if (req.method !== 'POST' || !req.body || !isAuthPath(req.url) || new URL(req.url).search.includes('_method')) return false
  if (Object.keys(req.headers).some((h) => /method-override/i.test(h))) return false
  const list = fields(req.body)
  if (!list || list.some(([k]) => ELEVATED.test(k) || k === '_method')) return false
  const values = new Set(list.map(([, v]) => v))
  return accountsOf(programId).some((a) => (values.has(a.username) || (a.email !== '' && values.has(a.email))) && values.has(passwordOf(a)))
}
