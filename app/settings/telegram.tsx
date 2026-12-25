'use client'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { api } from '@/components/client.ts'

type Props = { row: { bot: string; code: string | null; paired: boolean; name: string; error: string | null } | null }

export function TelegramSettings({ row }: Props) {
  const router = useRouter()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const waiting = Boolean(row && !row.paired)
  useEffect(() => {
    if (!waiting) return
    const t = setInterval(() => router.refresh(), 3000)
    return () => clearInterval(t)
  }, [waiting, router])
  const act = async (f: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try { await f(); router.refresh() } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  return (
    <>
      <div style={{ marginTop: 14 }}><h1>Telegram</h1><p className="muted">Get findings and approval requests on your phone, and stop hunts from there. Works while Marsad is open. Messages pass through Telegram and can include target data.</p></div>
      <section className="card narrow">
        {row ? <>
          <h2>@{row.bot}</h2>
          {row.paired ? <p style={{ margin: '6px 0 14px' }}>Connected to {row.name || 'your account'}. Only this account can use the bot.</p>
            : row.code ? <p style={{ margin: '6px 0 14px' }}>Open the bot in Telegram and send it this message within 15 minutes:<br /><b className="mono">/start {row.code}</b></p> : null}
          {row.error && <p className="error break" style={{ marginBottom: 14 }}>{row.error}</p>}
          <button className="btn danger" disabled={busy} onClick={() => confirm('Disconnect Telegram?') && act(() => api('/api/telegram', 'DELETE'))}>Disconnect</button>
        </> : (
          <form onSubmit={(e) => { e.preventDefault(); const token = String(new FormData(e.currentTarget).get('token')).trim(); act(() => api('/api/telegram', 'POST', { token })) }}>
            <label className="field"><span>Bot token</span><input name="token" type="password" required autoComplete="off" /><small>Create a bot with @BotFather in Telegram and paste its token. It is encrypted on this computer and not shown again.</small></label>
            <button className="btn primary" disabled={busy}>Connect</button>
          </form>)}
        {error && <p className="error break" role="alert" style={{ marginTop: 10 }}>{error}</p>}
      </section>
    </>
  )
}
