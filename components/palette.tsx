'use client'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { Bug, Crosshair, FolderKanban, type LucideIcon } from 'lucide-react'
import { api } from './client.ts'

export type Command = { label: string; detail?: string; icon: LucideIcon; run: () => void }
type Hit = { kind: 'hunt' | 'finding' | 'program'; id: number; title: string; detail: string }
const KIND = { hunt: Crosshair, finding: Bug, program: FolderKanban }

export function Palette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const router = useRouter()
  const box = useRef<HTMLDialogElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Hit[]>([])
  const [at, setAt] = useState(0)
  useEffect(() => { box.current?.showModal() }, [])
  useEffect(() => {
    let stale = false
    const t = setTimeout(() => api<Hit[]>(`/api/search?q=${encodeURIComponent(q)}`).then((h) => { if (!stale) setHits(h) }, () => { if (!stale) setHits([]) }), 120)
    return () => { stale = true; clearTimeout(t) }
  }, [q])
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const mine = commands.filter((c) => words.every((w) => c.label.toLowerCase().includes(w)))
  const found: Command[] = hits.map((h) => ({ label: `${h.kind === 'program' ? '' : `#${h.id} `}${h.title}`, detail: h.detail, icon: KIND[h.kind], run: () => router.push(`/${h.kind}s/${h.id}`) }))
  // With a search the results come first, without one the commands do.
  const rows = q ? [...found, ...mine] : [...mine, ...found]
  const on = Math.min(at, rows.length - 1)
  const go = (c?: Command) => { if (!c) return; box.current?.close(); c.run() }
  const move = (d: number) => {
    const next = (on + d + rows.length) % Math.max(1, rows.length)
    setAt(next)
    list.current?.children[next]?.scrollIntoView({ block: 'nearest' })
  }
  return (
    <dialog ref={box} className="palette" aria-label="Search and commands" onClose={onClose} onClick={(e) => { if (e.target === box.current) box.current.close() }}>
      <input autoFocus role="combobox" aria-expanded aria-controls="palette-list" aria-activedescendant={rows.length ? `cmd-${on}` : undefined} aria-label="Search" placeholder="Search hunts, findings and programs, or type a command" value={q}
        onChange={(e) => { setQ(e.target.value); setAt(0) }}
        onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); move(1) } else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) } else if (e.key === 'Enter') { e.preventDefault(); go(rows[on]) } }} />
      <ul ref={list} id="palette-list" role="listbox">
        {rows.map((c, i) => <li key={i} id={`cmd-${i}`} role="option" aria-selected={i === on} onMouseMove={() => setAt(i)} onClick={() => go(c)}><c.icon /><span>{c.label}</span>{c.detail && <span className="muted small">{c.detail}</span>}</li>)}
      </ul>
      {!rows.length && <p className="muted" style={{ padding: '14px 18px' }}>Nothing matches “{q}”.</p>}
      <footer className="muted small"><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></footer>
    </dialog>
  )
}
