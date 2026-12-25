import http from 'node:http'
import https from 'node:https'
import dns from 'node:dns'
import { isIP } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import zlib from 'node:zlib'
import { checkAddress, checkScope, type Rule } from './scope.ts'

export const METHODS = ['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE'] as const
export type Method = (typeof METHODS)[number]
export type OutgoingRequest = { method: Method; url: string; headers: Record<string, string>; body?: string }
export type GuardedResponse = {
  status: number
  headers: Record<string, string>
  body: string
  raw: Buffer
  truncated: boolean
  durationMs: number
}

export class BlockedError extends Error {}

const MAX_BODY = 1024 * 1024
const TIMEOUT_MS = 30_000

/** Hop-by-hop headers, plus headers that could re-route a request away from the URL that was checked. */
const FORBIDDEN = new Set([
  'host', 'content-length', 'transfer-encoding', 'connection', 'keep-alive', 'upgrade', 'te', 'trailer', 'expect',
  'x-original-url', 'x-rewrite-url', ':authority',
])

const nextSlot = new Map<string, number>()

/** One queue per program, shared by all its hunts, so parallel hunts cannot exceed the limit. */
async function takeSlot(key: string, rps: number, signal: AbortSignal) {
  const now = Date.now()
  const at = Math.max(now, nextSlot.get(key) ?? 0)
  nextSlot.set(key, at + 1000 / rps)
  if (at > now) await sleep(at - now, undefined, { signal })
}

const SIDE_EFFECT_PATH = /(^|[^a-z])(delete|remove|destroy|logout|signout|cancel|purge|reset|disable|unsubscribe|transfer|refund|pay)([^a-z]|$)/i

/** Why a request needs the user's yes, or null when it is a plain read. */
export function approvalReason(req: OutgoingRequest): string | null {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return `${req.method} can change data on the target`
  if (Object.keys(req.headers).some((h) => /method-override/i.test(h))) return 'The header overrides the HTTP method'
  const u = new URL(req.url)
  if (u.searchParams.has('_method')) return 'The query overrides the HTTP method'
  if (req.body) return `${req.method} with a body is unusual`
  let text = u.pathname + u.search
  try {
    text = decodeURIComponent(text)
  } catch {}
  if (/^mutation\b/i.test(u.searchParams.get('query')?.trim() ?? '')) return 'GraphQL mutation'
  if (SIDE_EFFECT_PATH.test(text)) return 'The URL suggests an action, not a read'
  return null
}

export function assertHeaders(headers: Record<string, string>) {
  for (const [name, value] of Object.entries(headers)) {
    if (!/^[!#$%&'*+.^_`|~0-9a-z-]+$/i.test(name)) throw new BlockedError(`Invalid header name "${name}"`)
    if (/[\r\n\0]/.test(value)) throw new BlockedError(`Invalid value for header "${name}"`)
    if (FORBIDDEN.has(name.toLowerCase()) || /^proxy-/i.test(name))
      throw new BlockedError(`Header "${name}" is not allowed because it can change where the request goes`)
  }
}

export async function guardedRequest(
  req: OutgoingRequest,
  opts: { inScope: Rule[]; outScope: Rule[]; rps: number; rateKey: string; identHeaders: Record<string, string>; signal: AbortSignal; maxBody?: number },
): Promise<GuardedResponse> {
  const verdict = checkScope(req.url, opts.inScope, opts.outScope)
  if (!verdict.allowed) throw new BlockedError(verdict.reason)
  assertHeaders(req.headers)
  assertHeaders(opts.identHeaders)
  const u = new URL(req.url)
  const literal = u.hostname.replace(/^\[|\]$/g, '')
  if (isIP(literal)) {
    const bad = checkAddress(literal, verdict.allowPrivate)
    if (bad) throw new BlockedError(bad)
  }
  const maxBody = opts.maxBody ?? MAX_BODY
  await takeSlot(opts.rateKey, opts.rps, opts.signal)
  opts.signal.throwIfAborted()

  const started = Date.now()
  const signal = AbortSignal.any([opts.signal, AbortSignal.timeout(TIMEOUT_MS)])
  return new Promise((resolve, reject) => {
    const outgoing = (u.protocol === 'https:' ? https : http).request(
      u,
      {
        method: req.method,
        agent: false,
        signal,
        headers: { 'user-agent': 'Marsad/0.1 (authorized security testing)', 'accept-encoding': 'identity', ...lower(req.headers), ...lower(opts.identHeaders) },
        lookup: (hostname, options, cb) => {
          dns.lookup(hostname, { ...options, all: true }, (err, found) => {
            if (err) return (cb as (e: Error) => void)(err)
            const list = found as dns.LookupAddress[]
            for (const { address } of list) {
              const bad = checkAddress(address, verdict.allowPrivate)
              if (bad) return (cb as (e: Error) => void)(new BlockedError(`${hostname}: ${bad}`))
            }
            if (options.all) (cb as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list)
            else cb(null, list[0].address, list[0].family)
          })
        },
      },
      (res) => {
        // Redirects are returned as they are. Following one is a new request with its own check.
        const chunks: Buffer[] = []
        let size = 0
        let truncated = false
        const finish = () => {
          const raw = decode(Buffer.concat(chunks), String(res.headers['content-encoding'] ?? ''), truncated, maxBody * 4)
          resolve({
            status: res.statusCode ?? 0,
            headers: Object.fromEntries(
              Object.entries(res.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join('\n') : String(v)]),
            ),
            body: raw.subarray(0, 1000).includes(0) ? `[${raw.length} bytes of binary data]` : raw.subarray(0, MAX_BODY).toString('utf8'),
            raw,
            truncated,
            durationMs: Date.now() - started,
          })
        }
        // Some servers wrongly send a body after a HEAD answer, which would fail the request although its answer arrived.
        if (req.method === 'HEAD') { res.on('error', () => {}); finish(); res.destroy(); return }
        res.on('data', (c: Buffer) => {
          if (truncated) return
          const room = maxBody - size
          chunks.push(c.subarray(0, room))
          size += Math.min(c.length, room)
          if (c.length > room) {
            truncated = true
            finish()
            res.destroy()
          }
        })
        res.on('end', finish)
        res.on('error', reject)
      },
    )
    outgoing.on('error', (err) => {
      if (opts.signal.aborted) reject(opts.signal.reason)
      else reject(signal.aborted ? new Error(`No response within ${TIMEOUT_MS / 1000}s`) : err)
    })
    if (req.body !== undefined) outgoing.setHeader('content-length', Buffer.byteLength(req.body))
    outgoing.end(req.body)
  })
}

const lower = (h: Record<string, string>) => Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), v]))

function decode(raw: Buffer, encoding: string, truncated: boolean, maxOutputLength: number): Buffer {
  const opts = { maxOutputLength }
  try {
    if (!truncated && encoding === 'gzip') return zlib.gunzipSync(raw, opts)
    if (!truncated && encoding === 'br') return zlib.brotliDecompressSync(raw, opts)
    if (!truncated && encoding === 'deflate') return zlib.inflateSync(raw, opts)
  } catch {
    return Buffer.from(`[${raw.length} bytes, could not decode ${encoding}]`)
  }
  if (encoding && encoding !== 'identity') return Buffer.from(`[${raw.length} bytes of ${encoding} data]`)
  return raw
}
