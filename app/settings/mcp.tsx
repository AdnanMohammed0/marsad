'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { api } from '@/components/client.ts'

type Server = { id: number; name: string; kind: 'stdio' | 'http'; where: string; auto: string[] }
type Tool = { name: string; description: string }

export function McpSettings({ servers }: { servers: Server[] }) {
  const router = useRouter()
  const [kind, setKind] = useState<'stdio' | 'http'>('stdio')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <>
      <div style={{ marginTop: 14 }}><h1>MCP servers</h1><p className="muted">Extra tools you can turn on for a hunt. They run outside the scope check, so Marsad asks before each call unless you trust the tool here.</p></div>
      {servers.map((s) => <ServerCard key={s.id} s={s} />)}
      <form className="card narrow" onSubmit={async (e) => {
        e.preventDefault()
        const form = e.currentTarget
        setBusy(true)
        setError('')
        try { await api('/api/mcp', 'POST', Object.fromEntries(new FormData(form))); form.reset(); setKind('stdio'); router.refresh() } catch (err) { setError((err as Error).message) }
        setBusy(false)
      }}>
        <h2>Add a server</h2>
        <div className="row">
          <label className="field"><span>Name</span><input name="name" required maxLength={20} pattern="[\w\-]+" /></label>
          <label className="field"><span>Type</span><select name="kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="stdio">Program on this computer</option><option value="http">Web address</option></select></label>
        </div>
        {kind === 'stdio' ? <>
          <label className="field"><span>Command</span><input name="command" className="mono" required placeholder="npx" /></label>
          <label className="field"><span>Arguments</span><textarea name="args" className="mono" placeholder={'-y\nsome-mcp-server'} /><small>One per line. The program runs with your account's full access, so only add ones you trust.</small></label>
        </> : <label className="field"><span>URL</span><input name="url" type="url" required /></label>}
        <label className="field"><span>{kind === 'stdio' ? 'Environment variables' : 'Headers'}</span><textarea name="secrets" className="mono" style={{ minHeight: 60 }} autoComplete="off" placeholder={kind === 'stdio' ? 'API_KEY=…' : 'Authorization: Bearer …'} /><small>Encrypted on this computer and not shown again.</small></label>
        <div className="actions"><button className="btn primary" disabled={busy}>Add server</button>{error && <span className="error" role="alert">{error}</span>}</div>
      </form>
    </>
  )
}

function ServerCard({ s }: { s: Server }) {
  const router = useRouter()
  const [tools, setTools] = useState<Tool[]>()
  const [auto, setAuto] = useState(s.auto)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const act = async (f: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try { await f() } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  const trust = (name: string, on: boolean) => act(async () => {
    const next = on ? [...auto, name] : auto.filter((t) => t !== name)
    await api(`/api/mcp/${s.id}`, 'PATCH', { auto_tools: next })
    setAuto(next)
  })
  return (
    <section className="card narrow">
      <div className="head"><h2>{s.name}</h2><span className="muted small num">{auto.length} trusted</span></div>
      <p className="mono break muted" style={{ margin: '6px 0 14px' }}>{s.where}</p>
      <div className="actions">
        <button className="btn" disabled={busy} onClick={() => act(async () => setTools((await api<{ tools: Tool[] }>(`/api/mcp/${s.id}/tools`, 'POST')).tools))}>{busy ? 'Working…' : 'Connect and show tools'}</button>
        <button className="btn danger" disabled={busy} onClick={() => confirm(`Remove ${s.name}?`) && act(async () => { await api(`/api/mcp/${s.id}`, 'DELETE'); router.refresh() })}>Remove</button>
        {error && <span className="error break" role="alert">{error}</span>}
      </div>
      {tools && <div className="skills" style={{ marginTop: 16 }}><p className="hint">Tick a tool to let it run without asking.</p>{tools.map((t) => (
        <label key={t.name} className="check"><input type="checkbox" disabled={busy} checked={auto.includes(t.name)} onChange={(e) => trust(t.name, e.target.checked)} /><span><span className="mono">{t.name}</span><br /><span className="muted small clamp">{t.description}</span></span></label>))}</div>}
    </section>
  )
}
