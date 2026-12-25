import crypto from 'node:crypto'
import { all, get } from './db.ts'
import type { HttpLog, Hunt } from './types.ts'
import { compute } from './worker.ts'

/** Tools that only work on data the hunt already has. None of them can send anything. */

export const OPERATIONS = ['base64_encode', 'base64_decode', 'base64url_encode', 'base64url_decode', 'url_encode', 'url_encode_all', 'url_decode', 'hex_encode', 'hex_decode',
  'html_encode', 'html_decode', 'unicode_escape', 'reverse', 'md5', 'sha1', 'sha256', 'sha512', 'hmac_sha1', 'hmac_sha256', 'hmac_sha512'] as const

const HTML: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

export function transform(text: string, operations: string[], key?: string): string {
  let v = Buffer.from(text)
  for (const op of operations) {
    const s = v.toString('utf8')
    const step = (): string | Buffer => {
      switch (op) {
        case 'base64_encode': return v.toString('base64')
        case 'base64url_encode': return v.toString('base64url')
        case 'base64_decode': case 'base64url_decode': return Buffer.from(s, 'base64')
        case 'url_encode': return encodeURIComponent(s)
        case 'url_encode_all': return [...v].map((b) => '%' + b.toString(16).padStart(2, '0')).join('')
        case 'url_decode': return decodeURIComponent(s)
        case 'hex_encode': return v.toString('hex')
        case 'hex_decode': return Buffer.from(s.replace(/\s|0x/g, ''), 'hex')
        case 'html_encode': return s.replace(/[&<>"']/g, (c) => HTML[c])
        case 'html_decode': return s.replace(/&#x([0-9a-f]{1,6});|&#(\d{1,7});|&(?:amp|lt|gt|quot);/gi, (m, h, d) => {
          const n = h ? parseInt(h, 16) : Number(d)
          return h || d ? (n <= 0x10ffff ? String.fromCodePoint(n) : m) : Object.entries(HTML).find(([, e]) => e === m.toLowerCase())![0]
        })
        case 'unicode_escape': return s.replace(/[\s\S]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
        case 'reverse': return [...s].reverse().join('')
        case 'md5': case 'sha1': case 'sha256': case 'sha512': return crypto.createHash(op).update(v).digest('hex')
      }
      if (key === undefined) throw new Error(`${op} needs a key`)
      return crypto.createHmac(op.slice(5), key).update(v).digest('hex')
    }
    v = Buffer.from(step())
  }
  const out = v.toString('utf8')
  return Buffer.from(out).equals(v) ? out : `(not text) hex: ${v.toString('hex')}`
}

const logged = (hunt: Hunt, id: number) => {
  const r = get<HttpLog>('SELECT * FROM http_log WHERE id = ? AND hunt_id = ? AND status IS NOT NULL', id, hunt.id)
  if (!r) throw new Error(`Request ${id} is not an answered request of this hunt`)
  return r
}

export function searchResponses(hunt: Hunt, query: string): string {
  if (query.length < 2) throw new Error('Search for at least two characters')
  const wanted = query.toLowerCase()
  const lines: string[] = []
  for (const r of all<HttpLog>('SELECT * FROM http_log WHERE hunt_id = ? AND status IS NOT NULL ORDER BY id', hunt.id))
    for (const [part, text] of [['headers', r.res_headers ?? ''], ['body', r.res_body ?? '']]) {
      const low = text.toLowerCase()
      let shown = 0
      for (let at = low.indexOf(wanted); at >= 0 && shown < 3; at = low.indexOf(wanted, at + wanted.length), shown++)
        lines.push(`${r.id} ${r.method} ${r.url.slice(0, 200)} ${part}@${at}: ${text.slice(Math.max(0, at - 80), at + query.length + 80).replace(/\s+/g, ' ')}`)
      if (lines.length >= 40) return lines.join('\n') + '\nMore matches exist. Search for something narrower.'
    }
  return lines.join('\n') || 'No match'
}

export function compareResponses(hunt: Hunt, a: number, b: number): string {
  const [x, y] = [logged(hunt, a), logged(hunt, b)]
  const [hx, hy] = [x, y].map((r) => JSON.parse(r.res_headers ?? '{}') as Record<string, string>)
  const headers = [...new Set([...Object.keys(hx), ...Object.keys(hy)])].filter((k) => hx[k] !== hy[k]).map((k) => `  ${k}: ${hx[k] ?? '(absent)'} | ${hy[k] ?? '(absent)'}`)
  const [bx, by] = [x.res_body ?? '', y.res_body ?? '']
  const split = (s: string) => s.replace(/></g, '>\n<').split('\n').map((l) => l.trim()).filter(Boolean)
  const only = (from: string, other: string) => { const o = new Set(split(other)); return split(from).filter((l) => !o.has(l)) }
  const show = (l: string[]) => l.slice(0, 40).map((s) => '  ' + s.slice(0, 300)).join('\n') + (l.length > 40 ? `\n  ... ${l.length - 40} more lines` : '')
  if (bx === by && !headers.length && x.status === y.status) return `Identical: status ${x.status}, ${bx.length} characters`
  const [ox, oy] = [only(bx, by), only(by, bx)]
  return [`Status: ${x.status} | ${y.status}`, `Length: ${bx.length} | ${by.length}`, headers.length ? `Headers that differ:\n${headers.join('\n')}` : 'Same headers',
    bx === by ? 'Same body' : `Body lines only in ${a}:\n${show(ox)}\nBody lines only in ${b}:\n${show(oy)}`].join('\n')
}

export async function runCode(hunt: Hunt, code: string, ids: number[], signal: AbortSignal): Promise<{ text: string; failed: boolean }> {
  if (ids.length > 50) throw new Error('Pass at most 50 responses')
  const responses = ids.map((id) => logged(hunt, id)).map((r) => ({ id: r.id, method: r.method, url: r.url, status: r.status, ms: r.duration_ms, headers: JSON.parse(r.res_headers ?? '{}'), body: r.res_body }))
  const r = await compute<{ output: string; value?: unknown; error?: string }>('runCode', { code, responses }, 20, signal)
  return { failed: Boolean(r.error), text: [r.output, r.error ? `Failed: ${r.error}` : `Value: ${JSON.stringify(r.value) ?? 'undefined'}`].filter(Boolean).join('\n') }
}
