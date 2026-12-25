'use client'
import { useState } from 'react'
import { api } from '@/components/client.ts'

type Item = { name: string; description: string; enabled: boolean }

export function SkillList({ skills }: { skills: Item[] }) {
  const [items, setItems] = useState(skills)
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const mark = (name: string, enabled: boolean) => setItems((all) => all.map((s) => (s.name === name ? { ...s, enabled } : s)))
  const toggle = (name: string, enabled: boolean) => {
    mark(name, enabled)
    api(`/api/skills/${name}`, 'PUT', { enabled }).then(() => setError(''), (e) => { mark(name, !enabled); setError(e.message) })
  }
  const q = query.toLowerCase()
  const shown = items.filter((s) => `${s.name} ${s.description}`.toLowerCase().includes(q))
  return (
    <section className="card">
      {!items.length ? <div className="empty"><p>No skills found. Put each one in its own folder under data/skills, with a SKILL.md file.</p></div> : (
        <>
          <div className="head" style={{ marginBottom: 12 }}>
            <input style={{ maxWidth: 320 }} aria-label="Filter skills" placeholder="Filter" value={query} onChange={(e) => setQuery(e.target.value)} />
            <span className="muted num">{items.filter((s) => s.enabled).length} of {items.length} on</span>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="skills">{shown.map((s) => (
            <label key={s.name} className="check"><input type="checkbox" checked={s.enabled} onChange={(e) => toggle(s.name, e.target.checked)} />
              <span><span className="mono">{s.name}</span><br /><span className="muted small clamp">{s.description}</span></span></label>))}</div>
          {!shown.length && <p className="muted">Nothing matches.</p>}
        </>)}
    </section>
  )
}
