'use client'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { api } from '@/components/client.ts'

export function LocalTime({ at }: { at: string }) {
  const [text, setText] = useState('')
  useEffect(() => setText(new Date(at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })), [at])
  return <time dateTime={at}>{text}</time>
}

export function ScheduleActions({ id, name, enabled }: { id: number; name: string; enabled: boolean }) {
  const router = useRouter()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const act = async (f: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try { await f(); router.refresh() } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  return (
    <>
      <div className="actions">
        <button className="btn" disabled={busy} onClick={() => act(async () => router.push(`/hunts/${(await api<{ id: number }>(`/api/schedules/${id}/run`, 'POST')).id}`))}>Run now</button>
        <button className="btn" disabled={busy} onClick={() => act(() => api(`/api/schedules/${id}`, 'PATCH', { enabled: !enabled }))}>{enabled ? 'Turn off' : 'Turn on'}</button>
        <button className="btn danger" disabled={busy} onClick={() => confirm(`Delete the schedule ${name}?`) && act(() => api(`/api/schedules/${id}`, 'DELETE'))}>Delete</button>
      </div>
      {error && <p className="error small" role="alert">{error}</p>}
    </>
  )
}
