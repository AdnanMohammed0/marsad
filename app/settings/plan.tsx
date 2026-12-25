'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { api } from '@/components/client.ts'

const URL = '/api/providers/claude-code'

export function PlanForm({ label, on, model }: { label: string; on: boolean; model: string }) {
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
  return (
    <form className="card narrow" onSubmit={(e) => {
      e.preventDefault()
      const model = new FormData(e.currentTarget).get('model')
      act(async () => {
        const r = await api<{ models: string[] }>(`${URL}/models`)
        setModels(r.models)
        await api(URL, 'PUT', { model })
        return 'Connected to your Claude plan'
      })
    }}>
      <div className="head"><h2>{label}</h2><span className="muted small">{on ? 'On' : 'Off'}</span></div>
      <p>Uses the login you made in Claude Code on this computer, with no API key. Marsad does not read or store that login.</p>
      <label className="field"><span>Default model</span><input name="model" required defaultValue={model} list="models-plan" /><datalist id="models-plan">{models.map((m) => <option key={m} value={m} />)}</datalist></label>
      <p className="hint">Hunts count toward your plan's usage limits, and long ones can use them up. Keep this for yourself: anyone else who uses Marsad needs their own API key. To sign in, run <span className="mono">claude</span> in a terminal and type <span className="mono">/login</span>.</p>
      <div className="actions">
        <button className="btn primary" disabled={busy}>{busy ? 'Checking…' : on ? 'Check and save' : 'Turn on'}</button>
        {on && <button type="button" className="btn" disabled={busy} onClick={() => act(async () => { await api(URL, 'DELETE'); return 'Turned off' })}>Turn off</button>}
        {note && <span role="status" className={note.bad ? 'error' : 'muted'}>{note.text}</span>}
      </div>
    </form>
  )
}
