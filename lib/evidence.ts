import crypto from 'node:crypto'
import { chromium, type Browser } from 'playwright-core'
import { accountsOf, formsOf, passwordOf } from './accounts.ts'
import type { HttpLog } from './types.ts'

const HIDDEN = /(^|[-_])(authorization|cookie|api-?key|auth|token|csrf|xsrf|secret|session|password)/i
const PAIR = /((?:pass(?:word|wd)?|token|secret|api_?key|authorization|session(?:_?id)?|otp|signature|credential)(?:\\?["'])?\s*[=:]\s*(?:\\?["'])?(?:(?:bearer|basic)\s+)?)[^"'\\&\s,}<]+/gi
const PART = /(name="[^"\n]*(?:pass|token|secret|otp)[^"\n]*"[^\n]*\n(?:[^\r\n]+\r?\n)*\r?\n)[^\r\n]*/gi
const JWT = /eyJ[\w-]{5,}\.[\w-]{5,}\.?[\w-]*/g
const BODY = 2600

/** Lets a reader see that two requests used the same secret. Short values could be guessed from it, so they get none. */
const hide = (v: string) => (v.length >= 16 ? `[redacted, sha256 ${crypto.createHash('sha256').update(v).digest('hex').slice(0, 12)}]` : '[redacted]')
const cookies = (v: string) => v.split(/;\s*/).map((c) => { const i = c.indexOf('='); return i < 1 ? '[redacted]' : `${c.slice(0, i)}=${hide(c.slice(i + 1))}` }).join('; ')

function redact(text: string, known: string[]): string {
  let t = text
  for (const k of known) for (const form of formsOf(k)) t = t.replaceAll(form, '[redacted]')
  return t.replace(JWT, (m) => hide(m)).replace(PART, '$1[redacted]').replace(PAIR, (m, head) => (m.slice(head.length).startsWith('[redacted') ? m : `${head}[redacted]`))
}

const headers = (json: string | null, known: string[], only?: RegExp) => Object.entries(JSON.parse(json ?? '{}') as Record<string, string>)
  .filter(([k]) => !only || only.test(k))
  .map(([k, v]) => `${k}: ${/^cookie$/i.test(k) ? cookies(v) : HIDDEN.test(k) ? hide(v) : redact(v, known)}`).join('\n')

function body(text: string | null, known: string[]): string {
  let t = text ?? ''
  try { t = JSON.stringify(JSON.parse(t), null, 2) } catch {}
  // Before cutting, so that a secret at the cut is still recognised.
  t = redact(t, known)
  return t.length > BODY ? `${t.slice(0, BODY)}\n\n[${(t.length - BODY).toLocaleString('en')} more characters left out of this image]` : t
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

const STYLE = `*{box-sizing:border-box;margin:0}body{width:1280px;padding:32px;background:#fff;color:#16202a;font:16px/1.5 "Segoe UI",sans-serif}
h1{font-size:22px;line-height:1.35;overflow-wrap:anywhere}h2{font-size:15px;margin:20px 0 8px}h2 i{font-style:normal;font-weight:400;color:#5b6978;margin-left:10px}
pre{font:14px/1.55 Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere;background:#f3f6f8;border:1px solid #d5dde4;border-radius:6px;padding:14px 16px}footer{margin-top:20px;color:#5b6978;font-size:13px}`

export function evidenceHtml(r: HttpLog, known: string[]): string {
  const u = new URL(r.url)
  const time = r.created_at.replace('T', ' ').replace(/\.\d+Z$/, ' UTC')
  const path = redact(u.pathname + u.search, known)
  const request = `${r.method} ${path}\nHost: ${u.host}\n${headers(r.req_headers, known)}${r.req_body ? `\n\n${body(r.req_body, known)}` : ''}`
  const response = r.status === null ? r.error ?? 'No response' : `${headers(r.res_headers, known, /^(date|content-type|location|x-request-id|access-control-.*|cache-control|content-security-policy)$/i)}\n\n${body(r.res_body, known)}`
  return `<!doctype html><meta charset="utf-8"><style>${STYLE}</style><h1>${esc(`${r.method} ${u.host}${path.length > 160 ? path.slice(0, 160) + '…' : path}`)}</h1>
<h2>Request ${r.id}<i>${time}</i></h2><pre>${esc(request)}</pre><h2>Response ${r.status ?? 'failed'}</h2><pre>${esc(response)}</pre>
<footer>Made from the recorded traffic log. Secrets are redacted. The same sha256 value means the same secret.</footer>`
}

// One at a time, because each one starts a browser.
let queue: Promise<unknown> = Promise.resolve()

/** The page is built here from the log. It has no script and no network, so content from the target cannot do anything in it. */
export function evidenceImage(r: HttpLog, programId: number): Promise<Buffer> {
  const known = accountsOf(programId).map(passwordOf).filter((p) => p.length >= 4)
  const html = evidenceHtml(r, known)
  const work = queue.then(async () => {
    let browser: Browser | undefined
    for (const channel of ['msedge', 'chrome']) browser ??= await chromium.launch({ headless: true, channel }).catch(() => undefined)
    if (!browser) throw new Error('No browser could be started. Install Microsoft Edge or Google Chrome.')
    try {
      const context = await browser.newContext({ viewport: { width: 1280, height: 400 }, deviceScaleFactor: 1.5, offline: true, javaScriptEnabled: false })
      const page = await context.newPage()
      await page.setContent(html)
      return await page.screenshot({ fullPage: true })
    } finally {
      await browser.close().catch(() => {})
    }
  })
  queue = work.catch(() => {})
  return work
}
