'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { api } from '@/components/client.ts'

type Props = { programs: { id: number; name: string; scope: string }[]; providers: { id: string; label: string; model: string }[]; servers: { id: number; name: string }[]; schedule: boolean; from?: Copy; programId?: number }
type Limits = { max_requests: number; max_steps: number; max_minutes: number; max_tokens: number }
type Copy = { program_id: number; target: string; objective: string; provider: string; model: string; effort: string; approval_mode: string; auto_verify: number; helpers: number; mcp: number[]; limits: Limits }

const SIZES: { name: string; about: string; limits: Limits }[] = [
  { name: 'Quick', about: 'A first look or one narrow question', limits: { max_requests: 60, max_steps: 25, max_minutes: 20, max_tokens: 600_000 } },
  { name: 'Standard', about: 'A normal hunt on one application', limits: { max_requests: 200, max_steps: 60, max_minutes: 60, max_tokens: 2_000_000 } },
  { name: 'Deep', about: 'Several areas, with room for helpers', limits: { max_requests: 800, max_steps: 200, max_minutes: 240, max_tokens: 8_000_000 } },
]
const MODES = [
  { id: 'writes', name: 'Ask before changes', about: 'Reads run by themselves. Requests that can change data wait for you.' },
  { id: 'all', name: 'Ask before everything', about: 'Every request waits for you.' },
  { id: 'turbo', name: 'Turbo', about: 'Never asks. It can change data on the target, create test accounts and sign in.' },
]
const LIMITS: { key: keyof Limits; label: string; min: number; max: number }[] = [
  { key: 'max_requests', label: 'Max requests', min: 1, max: 5000 }, { key: 'max_steps', label: 'Max steps', min: 1, max: 500 },
  { key: 'max_minutes', label: 'Max minutes', min: 1, max: 720 }, { key: 'max_tokens', label: 'Max tokens', min: 10000, max: 50000000 },
]

export function NewHunt({ programs, providers, servers, schedule, from, programId }: Props) {
  const [limits, setLimits] = useState<Record<keyof Limits, number | string>>(from?.limits ?? SIZES[1].limits)
  const [mode, setMode] = useState(from?.approval_mode ?? 'writes')
  const [when, setWhen] = useState(schedule ? 'daily' : 'now')
  const router = useRouter()
  const [program, setProgram] = useState(programs.find((p) => p.id === (from?.program_id ?? programId)) ?? programs[0])
  const [provider, setProvider] = useState(providers.find((p) => p.id === from?.provider) ?? providers[0])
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
      <label className="field"><span>Target URL</span><input name="target" type="url" required defaultValue={from?.target} placeholder="https://app.example.com/" /></label>
      <label className="field"><span>Objective (optional)</span><textarea name="objective" defaultValue={from?.objective} placeholder="What to test, which test account to use, and what to leave alone" /><small>Leave it empty and the agent explores the target and chooses what to test.</small></label>
      <div className="row">
        <label className="field"><span>AI provider</span>
          <select name="provider" value={provider.id} onChange={(e) => setProvider(providers.find((p) => p.id === e.target.value)!)}>
            {providers.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label className="field"><span>Model</span><input key={provider.id} name="model" required defaultValue={provider.id === from?.provider ? from.model : provider.model} /></label>
        <label className="field"><span>Reasoning</span>
          <select name="effort" defaultValue={from?.effort ?? 'default'}><option value="default">Model default</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select>
        </label>
      </div>
      <fieldset className="choices"><legend>Permission</legend>{MODES.map((m) => (
        <label key={m.id} className={`choice${m.id === 'turbo' ? ' hot' : ''}`}><input type="radio" name="approval_mode" value={m.id} checked={mode === m.id} onChange={() => setMode(m.id)} /><span><b>{m.name}</b><span className="hint">{m.about}</span></span></label>))}</fieldset>
      {mode === 'turbo' && <p className="hint">Use Turbo only where the policy allows accounts and changes. The scope, the rate limit, the limits below and the activity log still apply, and Stop works at any time. It also covers helpers and automatic checks.</p>}
      <fieldset className="choices"><legend>Size</legend>{SIZES.map((s) => (
        <label key={s.name} className="choice"><input type="radio" name="size" checked={LIMITS.every((l) => Number(limits[l.key]) === s.limits[l.key])} onChange={() => setLimits(s.limits)} /><span><b>{s.name}</b><span className="hint">{s.about}</span></span></label>))}</fieldset>
      <div className="row">{LIMITS.map((l) => <label key={l.key} className="field"><span>{l.label}</span><input name={l.key} type="number" required value={limits[l.key]} onChange={(e) => setLimits({ ...limits, [l.key]: e.target.value })} min={l.min} max={l.max} /></label>)}</div>
      <label className="check"><input type="checkbox" name="auto_verify" defaultChecked={from ? Boolean(from.auto_verify) : true} /><span>Check each finding with a second agent when the hunt ends<br /><span className="hint">It sees only the claim, not the first agent's reasoning, and tries to reproduce it. This uses more requests and tokens.</span></span></label>
      <label className="check"><input type="checkbox" name="helpers" defaultChecked={from ? Boolean(from.helpers) : true} /><span>Let the agent split large work between helper agents<br /><span className="hint">Up to three at a time. They share this hunt's request and token limits.</span></span></label>
      {servers.length > 0 && <fieldset><legend>MCP servers for this hunt</legend>{servers.map((s) => <label key={s.id} className="check"><input type="checkbox" name="mcp" value={s.id} defaultChecked={from?.mcp.includes(s.id)} /><span>{s.name}</span></label>)}</fieldset>}
      <div className="row">
        <label className="field"><span>Start</span><select name="when" value={when} onChange={(e) => setWhen(e.target.value)}><option value="now">Now</option><option value="daily">Every day</option>{['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => <option key={d} value={i}>Every {d}</option>)}</select></label>
        {when !== 'now' && <><label className="field"><span>Time</span><input name="time" type="time" required defaultValue="21:00" /></label><label className="field"><span>Schedule name</span><input name="name" required maxLength={100} /></label></>}
      </div>
      <p className="hint">The hunt stops at whichever limit it reaches first. Requests and responses are sent to the AI provider you choose.</p>
      <div className="actions"><button className="btn primary" disabled={busy}>{when !== 'now' ? 'Save schedule' : mode === 'turbo' ? 'Start in Turbo' : 'Start hunt'}</button>{error && <span className="error" role="alert">{error}</span>}</div>
    </form>
  )
}
