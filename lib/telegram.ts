import crypto from 'node:crypto'
import { all, get, run } from './db.ts'
import { bus, decide, stopAll } from './engine.ts'
import { headerLines } from './report.ts'
import { open, seal } from './secrets.ts'
import type { Approval, Finding, Hunt, HuntEvent } from './types.ts'

type Row = { token_enc: string; bot: string; code: string | null; code_until: string | null; chat_id: number | null; chat_name: string | null; error: string | null }
export const telegramRow = () => get<Row>('SELECT * FROM telegram WHERE id = 1')

const API = () => process.env.MARSAD_TELEGRAM_API ?? 'https://api.telegram.org'

/** The token is part of the address, so errors are reported without it. */
async function callApi<T>(token: string, method: string, body: unknown, signal: AbortSignal = AbortSignal.timeout(20_000)): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${API()}/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal, redirect: 'error' })
  } catch {
    throw new Error('Telegram could not be reached')
  }
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string }
  if (!data.ok) throw new Error(`Telegram: ${data.description ?? `status ${res.status}`}`)
  return data.result as T
}

/** Saves the bot and returns a one-time code. Only the chat that sends this code can use the bot. */
export async function connectBot(token: string) {
  if (!/^\d+:[\w-]{20,}$/.test(token)) throw new Error('This is not a bot token')
  const me = await callApi<{ username: string }>(token, 'getMe', {})
  const code = crypto.randomBytes(5).toString('hex')
  run(`INSERT INTO telegram (id, token_enc, bot, code, code_until) VALUES (1, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET
    token_enc = excluded.token_enc, bot = excluded.bot, code = excluded.code, code_until = excluded.code_until, chat_id = NULL, chat_name = NULL, error = NULL`,
    seal(token), me.username, code, new Date(Date.now() + 15 * 60_000).toISOString())
  restartTelegram()
  return { bot: me.username, code }
}

export function disconnectBot() {
  run('DELETE FROM telegram')
  restartTelegram()
}

type Button = { text: string; callback_data: string }
const BODY_LIMIT = 1500

/** Plain text without link previews: a preview would make Telegram's servers request the target. */
const send = (token: string, chat_id: number, text: string, buttons?: Button[]) =>
  callApi(token, 'sendMessage', { chat_id, text: text.slice(0, 4000), link_preview_options: { is_disabled: true }, ...(buttons && { reply_markup: { inline_keyboard: [buttons] } }) })

const SECRET = /((?:pass(?:word|wd)?|token|secret|api_?key|authorization|session|otp|pin)["']?\s*[=:]\s*["']?(?:(?:bearer|basic)\s+)?)[^"'&\s,}]+/gi

export function approvalMessage(a: Approval): { text: string; buttons?: Button[] } {
  const r = JSON.parse(a.request)
  const detail = r.tool ? `${r.server}: ${r.tool}\n${JSON.stringify(r.arguments, null, 1)}`
    : `${r.method} ${r.url}\n${headerLines(JSON.stringify(r.headers ?? {}))}${r.body ? `\n\n${r.body}` : ''}`
  const shown = detail.replace(SECRET, '$1[hidden]')
  const head = `Approval needed, hunt #${a.hunt_id}\n${a.why}.\nThe agent says: ${a.purpose.slice(0, 300)}\n\n`
  // Nobody should approve something they cannot read in full.
  if (shown.length > BODY_LIMIT) return { text: `${head}${shown.slice(0, BODY_LIMIT)}…\n\nThis is too long to show here. Decide in the app.`, buttons: [{ text: 'Deny', callback_data: `deny:${a.id}` }] }
  return { text: head + shown, buttons: [{ text: 'Approve once', callback_data: `approve:${a.id}` }, { text: 'Deny', callback_data: `deny:${a.id}` }] }
}

function messageFor(e: HuntEvent): { text: string; buttons?: Button[] } | null {
  const d = JSON.parse(e.data)
  if (e.type === 'approval') {
    const a = get<Approval>('SELECT * FROM approvals WHERE id = ?', d.id)
    return a ? approvalMessage(a) : null
  }
  if (e.type === 'question') return { text: `Hunt #${e.hunt_id} has a question. Answer it on the hunt page in the app.\n\n${String(d.text).slice(0, 800)}` }
  if (e.type === 'finding') return { text: `New ${d.severity} finding, hunt #${e.hunt_id}\n${d.title}\n\nWritten by an AI model and not reviewed yet.` }
  if (e.type === 'change') return { text: `The target released new code, hunt #${e.hunt_id}. A script names ${d.routes.length} new ${d.routes.length === 1 ? 'address' : 'addresses'}. The next round of a hunt that keeps going starts with them.` }
  if (e.type === 'keep' && d.ended) return { text: `Hunt #${e.hunt_id} no longer keeps going: ${d.note}` }
  if (e.type === 'verdict') return { text: `Second agent, check #${e.hunt_id}: ${String(d.verdict).replaceAll('_', ' ')}\n\n${String(d.text).slice(0, 600)}` }
  if (e.type === 'status' && ['completed', 'failed', 'stopped'].includes(d.status)) {
    const h = get<Hunt>('SELECT * FROM hunts WHERE id = ?', e.hunt_id)
    if (h?.kind !== 'hunt') return null
    const n = get<{ n: number }>('SELECT COUNT(*) AS n FROM findings WHERE hunt_id = ?1 OR hunt_id IN (SELECT id FROM hunts WHERE parent_id = ?1)', h.id)!.n
    return { text: `Hunt #${h.id} ${d.status}${d.reason ? `: ${d.reason}` : ''}\n${h.target}\nFindings: ${n}. Requests: ${h.requests}.${h.summary ? `\n\n${h.summary.slice(0, 1200)}` : ''}` }
  }
  return null
}

function statusText() {
  const active = all<Hunt>(`SELECT * FROM hunts WHERE status IN ('queued', 'running', 'waiting') ORDER BY id`)
  return active.length ? active.map((h) => `#${h.id} ${h.status}: ${h.target}, ${h.requests} requests`).join('\n') : 'No hunt is active.'
}

type Update = {
  update_id: number
  message?: { text?: string; chat: { id: number; type: string }; from?: { id: number; first_name?: string } }
  callback_query?: { id: string; data?: string; from: { id: number }; message?: { message_id: number; chat: { id: number } } }
}

async function handleUpdate(token: string, u: Update) {
  const row = telegramRow()
  if (!row) return
  if (u.message) {
    const { chat, from, text = '' } = u.message
    // Private chats only: in a group, every member could approve requests.
    if (chat.type !== 'private' || from?.id !== chat.id) return
    const code = /^\/start\s+(\w+)$/.exec(text.trim())?.[1]
    if (code && row.code && code === row.code && Date.now() < Date.parse(row.code_until!)) {
      run('UPDATE telegram SET chat_id = ?, chat_name = ?, code = NULL, code_until = NULL WHERE id = 1', chat.id, from.first_name ?? '')
      return void await send(token, chat.id, 'Connected to Marsad.\n/status shows active hunts\n/stop stops all hunts')
    }
    if (row.chat_id === null || chat.id !== row.chat_id) return
    if (text.trim() === '/status') return void await send(token, chat.id, statusText())
    if (text.trim() === '/stop') { stopAll(); return void await send(token, chat.id, 'All hunts were stopped.') }
    return void await send(token, chat.id, '/status shows active hunts\n/stop stops all hunts')
  }
  const q = u.callback_query
  if (!q || row.chat_id === null || q.from.id !== row.chat_id || q.message?.chat.id !== row.chat_id) return
  const m = /^(approve|deny):(\d+)$/.exec(q.data ?? '')
  let answer = 'Unknown button'
  if (m) {
    try {
      const a = get<Approval>('SELECT * FROM approvals WHERE id = ?', Number(m[2]))
      if (!a) throw new Error('This request no longer exists')
      if (m[1] === 'approve' && !approvalMessage(a).buttons!.some((b) => b.callback_data === q.data)) throw new Error('Decide this one in the app')
      decide(a.id, m[1] as 'approve' | 'deny')
      answer = m[1] === 'approve' ? 'Approved' : 'Denied'
      await callApi(token, 'editMessageReplyMarkup', { chat_id: row.chat_id, message_id: q.message!.message_id }).catch(() => {})
    } catch (e) {
      answer = e instanceof Error ? e.message : String(e)
    }
  }
  await callApi(token, 'answerCallbackQuery', { callback_query_id: q.id, text: answer.slice(0, 190) })
}

const g = globalThis as { __marsadTelegram?: { stop: () => void } }

export function restartTelegram() {
  g.__marsadTelegram?.stop()
  g.__marsadTelegram = undefined
  const row = telegramRow()
  if (!row) return
  let token: string
  try {
    token = open(row.token_enc)
  } catch {
    run('UPDATE telegram SET error = ? WHERE id = 1', 'The saved token could not be read. Connect the bot again.')
    return
  }
  const ended = new AbortController()
  const { signal } = ended
  const setError = (text: string | null) => { if (!signal.aborted) run('UPDATE telegram SET error = ? WHERE id = 1', text) }

  // One message at a time, in order.
  let queue: Promise<unknown> = Promise.resolve()
  const onEvent = (e: HuntEvent) => {
    const chat = telegramRow()?.chat_id
    const m = chat ? messageFor(e) : null
    if (m) queue = queue.then(() => signal.aborted ? undefined : send(token, chat!, m.text, m.buttons)).catch((err) => setError(err.message))
  }
  bus.on('any', onEvent)
  g.__marsadTelegram = { stop: () => { ended.abort(); bus.off('any', onEvent) } }

  void (async () => {
    let offset = 0
    let first = true
    while (!signal.aborted) {
      try {
        const updates = await callApi<Update[]>(token, 'getUpdates', { offset, timeout: first ? 0 : 25, allowed_updates: ['message', 'callback_query'] }, AbortSignal.any([signal, AbortSignal.timeout(40_000)]))
        setError(null)
        for (const u of updates) {
          offset = u.update_id + 1
          await handleUpdate(token, u).catch((e) => setError(e.message))
        }
        first = false
      } catch (e) {
        if (signal.aborted) return
        setError((e as Error).message)
        await new Promise((r) => setTimeout(r, 5000))
      }
    }
  })()
}

