'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { api } from '@/components/client.ts'

type Props = { id: string; label: string; hasKey: boolean; baseUrl: string; model: string; priceIn: number | null; priceOut: number | null }

export function ProviderForm(p: Props) {
  const router = useRouter()
  const [note, setNote] = useState<{ text: string; bad?: boolean }>()
  const [models, setModels] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const act = async (f: () => Promise<string>) => {
    setBusy(true)
    setNote(undefined)
    try { setNote({ text: await f() }); router.refresh() } catch (e) { setNote({ text: (e as Error).message, bad: true }) }
    setBusy(false)
  }
  const usable = p.hasKey || (p.id === 'custom' && p.baseUrl)
  return (
    <form className="card narrow" onSubmit={(e) => {
      e.preventDefault()
      const form = e.currentTarget
      act(async () => {
        await api(`/api/providers/${p.id}`, 'PUT', Object.fromEntries(new FormData(form)))
        ;(form.elements.namedItem('key') as HTMLInputElement).value = ''
        return 'Saved'
      })
    }}>
      <div className="head"><h2>{p.label}</h2><span className="muted small">{usable ? 'Set up' : 'Not set up'}</span></div>
      {p.id === 'custom' && <label className="field"><span>Base URL</span><input name="base_url" type="url" defaultValue={p.baseUrl} placeholder="http://127.0.0.1:11434/v1" /></label>}
      <div className="row">
        <label className="field"><span>API key</span><input name="key" type="password" autoComplete="off" placeholder={p.hasKey ? 'Saved. Type to replace it' : p.id === 'custom' ? 'Optional' : ''} /></label>
        <label className="field"><span>Default model</span><input name="model" defaultValue={p.model} list={`models-${p.id}`} /><datalist id={`models-${p.id}`}>{models.map((m) => <option key={m} value={m} />)}</datalist></label>
      </div>
      <div className="row">
        <label className="field"><span>Input price</span><input name="price_in" type="number" step="any" min="0" defaultValue={p.priceIn ?? ''} /></label>
        <label className="field"><span>Output price</span><input name="price_out" type="number" step="any" min="0" defaultValue={p.priceOut ?? ''} /></label>
      </div>
      <p className="hint">{p.id === 'openrouter' ? 'OpenRouter reports the cost of each call itself, so prices are optional.' : 'US dollars per million tokens, used to estimate cost. Cached input is counted at the full price, so the real bill can be lower.'}</p>
      <div className="actions">
        <button className="btn primary" disabled={busy}>Save</button>
        <button type="button" className="btn" disabled={busy || !usable} onClick={() => act(async () => { const r = await api<{ models: string[] }>(`/api/providers/${p.id}/models`); setModels(r.models); return `Connected. ${r.models.length} models are now suggested in the model field.` })}>Test connection</button>
        {p.hasKey && <button type="button" className="btn danger" disabled={busy} onClick={() => act(async () => { await api(`/api/providers/${p.id}`, 'DELETE'); return 'Key removed' })}>Remove key</button>}
        {note && <span role="status" className={note.bad ? 'error' : 'muted'}>{note.text}</span>}
      </div>
    </form>
  )
}
