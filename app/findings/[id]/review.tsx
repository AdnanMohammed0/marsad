'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { api } from '@/components/client.ts'
import type { Finding } from '@/lib/types.ts'

export function CopyReport({ id }: { id: number }) {
  const [state, setState] = useState('Copy as Markdown')
  return <button className="btn" onClick={() => fetch(`/api/findings/${id}/export`).then((r) => { if (!r.ok) throw new Error(); return r.text() }).then((t) => navigator.clipboard.writeText(t)).then(() => setState('Copied'), () => setState('Could not copy'))}>{state}</button>
}

type Props = { finding: Finding; checking: boolean; providers: { id: string; label: string; model: string }[] }

export function Review({ finding: f, checking, providers }: Props) {
  const router = useRouter()
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [provider, setProvider] = useState(providers[0])
  const act = (p: Promise<unknown>) => p.then(() => { setError(''); router.refresh() }, (e) => setError(e.message))
  const set = (status: Finding['status']) => act(api(`/api/findings/${f.id}`, 'PATCH', { status }))
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div className="actions">
        {f.status !== 'confirmed' && <button className="btn primary" onClick={() => set('confirmed')}>Confirm</button>}
        {f.status !== 'dismissed' && <button className="btn" onClick={() => set('dismissed')}>Dismiss</button>}
        {f.status !== 'unverified' && <button className="btn" onClick={() => set('unverified')}>Back to review</button>}
        <button className="btn" onClick={() => setEditing(!editing)}>{editing ? 'Cancel edit' : 'Edit report'}</button>
      </div>
      {provider && !checking && (
        <form className="actions" style={{ display: 'flex' }} onSubmit={(e) => {
          e.preventDefault()
          const model = new FormData(e.currentTarget).get('model')
          api<{ id: number }>(`/api/findings/${f.id}/verify`, 'POST', { provider: provider.id, model }).then((r) => router.push(`/hunts/${r.id}`), (err) => setError(err.message))
        }}>
          <button className="btn">{f.verdict ? 'Check again' : 'Check independently'}</button>
          <select aria-label="AI provider for the check" style={{ width: 'auto' }} value={provider.id} onChange={(e) => setProvider(providers.find((p) => p.id === e.target.value)!)}>{providers.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
          <input key={provider.id} name="model" aria-label="Model for the check" required defaultValue={provider.model} style={{ width: 180 }} />
        </form>)}
      {error && <span className="error" role="alert">{error}</span>}
      {editing && (
        <form onSubmit={(e) => {
          e.preventDefault()
          api(`/api/findings/${f.id}`, 'PUT', Object.fromEntries(new FormData(e.currentTarget))).then(() => { setError(''); setEditing(false); router.refresh() }, (err) => setError(err.message))
        }}>
          <label className="field"><span>Title</span><input name="title" required defaultValue={f.title} /></label>
          <div className="row">
            <label className="field"><span>CVSS</span><input name="cvss" type="number" step="0.1" min="0" max="10" required defaultValue={f.cvss} /></label>
            <label className="field"><span>Evidence request ids</span><input name="evidence" required defaultValue={JSON.parse(f.evidence).join(', ')} /></label>
          </div>
          <label className="field"><span>Weakness</span><input name="weakness" required defaultValue={f.weakness} /></label>
          <label className="field"><span>Affected</span><input name="endpoint" className="mono" required defaultValue={f.endpoint} /></label>
          <label className="field"><span>Description</span><textarea name="description" required rows={6} defaultValue={f.description} /></label>
          <label className="field"><span>Impact</span><textarea name="impact" required rows={4} defaultValue={f.impact} /></label>
          <label className="field"><span>Steps to reproduce</span><textarea name="reproduction" required rows={8} defaultValue={f.reproduction} /></label>
          <div className="actions"><button className="btn primary">Save report</button></div>
        </form>)}
    </div>
  )
}
