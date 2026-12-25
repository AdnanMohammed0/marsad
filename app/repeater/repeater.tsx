'use client'
import { useState } from 'react'
import { api } from '@/components/client.ts'
import type { Repeat } from '@/lib/types.ts'

type Source = Pick<Repeat, 'program_id' | 'method' | 'url' | 'req_headers' | 'req_body'>
type Props = {
  programs: { id: number; name: string; ident: string[] }[]; source?: Source; history: Repeat[]
  providers: { id: string; label: string; model: string }[]
}
const METHODS = ['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE']
const lines = (json: string | null, skip: string[] = []) =>
  Object.entries(JSON.parse(json ?? '{}')).filter(([k]) => !skip.includes(k)).map(([k, v]) => `${k}: ${v}`).join('\n')

export function Repeater({ programs, source, history, providers }: Props) {
  /** Identification headers are added on every send, so they are not repeated in the editor. */
  const editable = (s?: Source) => ({
    program_id: s?.program_id ?? programs[0].id, method: s?.method ?? 'GET', url: s?.url ?? '',
    headers: lines(s?.req_headers ?? null, programs.find((p) => p.id === s?.program_id)?.ident), body: s?.req_body ?? '',
  })
  const [form, setForm] = useState(() => editable(source))
  const [rows, setRows] = useState(history)
  const [shown, setShown] = useState<Repeat>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm({ ...form, [k]: k === 'program_id' ? Number(e.target.value) : e.target.value })

  async function send(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const r = await api<Repeat>('/api/repeater', 'POST', form)
      setShown(r)
      setRows((x) => [r, ...x].slice(0, 50))
    } catch (err) { setError((err as Error).message) }
    setBusy(false)
  }

  return (
    <>
      <div><h1>Repeater</h1><p className="muted">Send one request yourself. The scope and rate limit of the program apply. There is no approval step, so check requests that change data.</p></div>
      <div className="split">
        <form className="card" onSubmit={send}>
          <div className="reqline">
            <select aria-label="Method" value={form.method} onChange={set('method')}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select>
            <input aria-label="URL" className="mono" type="url" required value={form.url} onChange={set('url')} placeholder="https://app.example.com/api/items/1" />
          </div>
          <label className="field"><span>Program</span><select value={form.program_id} onChange={set('program_id')}>{programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="field"><span>Headers</span><textarea className="mono" value={form.headers} onChange={set('headers')} placeholder="Accept: application/json" spellCheck={false} /></label>
          <label className="field"><span>Body</span><textarea className="mono" value={form.body} onChange={set('body')} spellCheck={false} /></label>
          <div className="actions"><button className="btn primary" disabled={busy}>{busy ? 'Sending…' : 'Send'}</button>{error && <span className="error" role="alert">{error}</span>}</div>
        </form>
        <section className="card" aria-live="polite">
          <h2>Response</h2>
          {!shown ? <p className="muted">Send a request to see its response.</p> : shown.error ? <p className="error break">{shown.error}</p> : (
            <>
              <p className="num">{shown.status} <span className="muted">· {shown.duration_ms} ms · {(shown.res_body ?? '').length.toLocaleString('en')} characters</span></p>
              <pre>{lines(shown.res_headers)}</pre>
              <pre className="tall">{shown.res_body}</pre>
              {providers.length > 0 && <Ask key={shown.id} id={shown.id} providers={providers} />}
            </>)}
        </section>
      </div>
      <section className="card">
        <h2>Sent requests</h2>
        {!rows.length ? <p className="muted">None yet.</p> : <div className="log">{rows.map((r) => (
          <button key={r.id} className="req" onClick={() => { setForm(editable(r)); setShown(r) }}>
            <span className="line mono"><span>{r.method}</span><span className="break">{r.url}</span><span className={r.error ? 'error' : ''}>{r.error ? 'Not sent' : r.status}</span></span>
          </button>))}</div>}
      </section>
    </>
  )
}

function Ask({ id, providers }: { id: number; providers: Props['providers'] }) {
  const [provider, setProvider] = useState(providers[0])
  const [answer, setAnswer] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form style={{ marginTop: 18 }} onSubmit={async (e) => {
      e.preventDefault()
      const question = new FormData(e.currentTarget).get('question')
      setBusy(true)
      setError('')
      try { setAnswer((await api<{ answer: string }>('/api/repeater/ask', 'POST', { repeat_id: id, question, provider: provider.id, model: provider.model })).answer) } catch (err) { setError((err as Error).message) }
      setBusy(false)
    }}>
      <label className="field"><span>Ask about this exchange</span><input name="question" required placeholder="Does this response show another user's data?" /></label>
      <div className="actions">
        <button className="btn" disabled={busy}>{busy ? 'Asking…' : 'Ask'}</button>
        <select aria-label="AI provider" style={{ width: 'auto' }} value={provider.id} onChange={(e) => setProvider(providers.find((p) => p.id === e.target.value)!)}>{providers.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
        <span className="hint">Cookies and authorization headers are removed first.</span>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {answer && <p className="pre">{answer}</p>}
    </form>
  )
}
