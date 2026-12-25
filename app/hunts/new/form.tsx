'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { api } from '@/components/client.ts'

type Props = { programs: { id: number; name: string; scope: string }[]; providers: { id: string; label: string; model: string }[]; servers: { id: number; name: string }[]; schedule: boolean }

export function NewHunt({ programs, providers, servers, schedule }: Props) {
  const [when, setWhen] = useState(schedule ? 'daily' : 'now')
  const router = useRouter()
  const [program, setProgram] = useState(programs[0])
  const [provider, setProvider] = useState(providers[0])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setBusy(true)
    setError('')
    try {
      const { id } = await api<{ id: number }>(when === 'now' ? '/api/hunts' : '/api/schedules', 'POST', { ...Object.fromEntries(form), mcp: form.getAll('mcp').map(Number) })
      router.push(when === 'now' ? `/hunts/${id}` : '/schedules')
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="card narrow">
      <label className="field"><span>Program</span>
        <select name="program_id" value={program.id} onChange={(e) => setProgram(programs.find((p) => p.id === Number(e.target.value))!)}>
          {programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <small className="break">In scope: {program.scope.split('\n').join(', ')}</small>
      </label>
      <label className="field"><span>Target URL</span><input name="target" type="url" required placeholder="https://app.example.com/" /></label>
      <label className="field"><span>Objective (optional)</span><textarea name="objective" placeholder="What to test, which test account to use, and what to leave alone" /><small>Leave it empty and the agent explores the target and chooses what to test.</small></label>
      <div className="row">
        <label className="field"><span>AI provider</span>
          <select name="provider" value={provider.id} onChange={(e) => setProvider(providers.find((p) => p.id === e.target.value)!)}>
            {providers.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label className="field"><span>Model</span><input key={provider.id} name="model" required defaultValue={provider.model} /></label>
        <label className="field"><span>Reasoning</span>
          <select name="effort" defaultValue="default"><option value="default">Model default</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select>
        </label>
      </div>
      <label className="field"><span>Ask for approval</span>
        <select name="approval_mode" defaultValue="writes"><option value="writes">Before requests that can change data</option><option value="all">Before every request</option></select>
      </label>
      <div className="row">
        <label className="field"><span>Max requests</span><input name="max_requests" type="number" defaultValue={200} min={1} max={5000} /></label>
        <label className="field"><span>Max steps</span><input name="max_steps" type="number" defaultValue={60} min={1} max={500} /></label>
        <label className="field"><span>Max minutes</span><input name="max_minutes" type="number" defaultValue={60} min={1} max={720} /></label>
        <label className="field"><span>Max tokens</span><input name="max_tokens" type="number" defaultValue={2000000} min={10000} max={50000000} /></label>
      </div>
      <label className="check"><input type="checkbox" name="auto_verify" defaultChecked /><span>Check each finding with a second agent when the hunt ends<br /><span className="hint">It sees only the claim, not the first agent's reasoning, and tries to reproduce it. This uses more requests and tokens.</span></span></label>
      <label className="check"><input type="checkbox" name="helpers" defaultChecked /><span>Let the agent split large work between helper agents<br /><span className="hint">Up to three at a time. They share this hunt's request and token limits.</span></span></label>
      {servers.length > 0 && <fieldset><legend>MCP servers for this hunt</legend>{servers.map((s) => <label key={s.id} className="check"><input type="checkbox" name="mcp" value={s.id} /><span>{s.name}</span></label>)}</fieldset>}
      <div className="row">
        <label className="field"><span>Start</span><select name="when" value={when} onChange={(e) => setWhen(e.target.value)}><option value="now">Now</option><option value="daily">Every day</option>{['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => <option key={d} value={i}>Every {d}</option>)}</select></label>
        {when !== 'now' && <><label className="field"><span>Time</span><input name="time" type="time" required defaultValue="21:00" /></label><label className="field"><span>Schedule name</span><input name="name" required maxLength={100} /></label></>}
      </div>
      <p className="hint">The hunt stops at whichever limit it reaches first. Requests and responses are sent to the AI provider you choose.</p>
      <div className="actions"><button className="btn primary" disabled={busy}>{when === 'now' ? 'Start hunt' : 'Save schedule'}</button>{error && <span className="error" role="alert">{error}</span>}</div>
    </form>
  )
}
