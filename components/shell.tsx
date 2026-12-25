'use client'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { Bell, BellOff, BookOpen, Boxes, Bug, CalendarClock, Crosshair, FolderKanban, LayoutDashboard, Moon, Network, OctagonX, PanelLeft, Plus, Repeat, Search, Settings, ShieldAlert, Sun, Telescope, X } from 'lucide-react'
import { api } from './client.ts'
import { Palette, type Command } from './palette.tsx'
import { STATUS } from './ui.tsx'
import type { HuntStatus } from '@/lib/types.ts'

const NAV = [
  { group: 'Workspace', items: [
    { href: '/', label: 'Overview', icon: LayoutDashboard }, { href: '/hunts', label: 'Hunts', icon: Crosshair },
    { href: '/findings', label: 'Findings', icon: Bug }, { href: '/programs', label: 'Programs', icon: FolderKanban },
  ] },
  { group: 'Explore', items: [
    { href: '/map', label: 'Map', icon: Network }, { href: '/assets', label: 'Assets', icon: Boxes }, { href: '/repeater', label: 'Repeater', icon: Repeat },
  ] },
  { group: 'Agent', items: [
    { href: '/skills', label: 'Skills', icon: BookOpen }, { href: '/schedules', label: 'Schedules', icon: CalendarClock }, { href: '/settings', label: 'Settings', icon: Settings },
  ] },
]

type Live = { id: number; target: string; status: HuntStatus; kind: string }
type Status = { review: number; version: number; live: Live[]; ended: Omit<Live, 'kind'>[] }
type Toast = { key: number; href: string; text: string; detail: string }

const save = (name: string, value: string) => { document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=strict` }

export function Shell({ children, slim: slimAtFirst, light: lightAtFirst }: { children: React.ReactNode; slim: boolean; light: boolean }) {
  const path = usePathname()
  const router = useRouter()
  const [status, setStatus] = useState<Status>()
  const [error, setError] = useState('')
  const [slim, setSlim] = useState(slimAtFirst)
  const [light, setLight] = useState(lightAtFirst)
  const [alerts, setAlerts] = useState(false)
  const [palette, setPalette] = useState(false)
  const [toasts, setToasts] = useState<Toast[]>([])
  const last = useRef<Status>(undefined)
  const open = useRef(path)
  open.current = path

  useEffect(() => {
    setAlerts('Notification' in window && Notification.permission === 'granted' && localStorage.getItem('alerts') === 'on')
    const say = (id: number, text: string, detail: string) => {
      const href = `/hunts/${id}`
      if (document.hidden && 'Notification' in window && Notification.permission === 'granted' && localStorage.getItem('alerts') === 'on') {
        const n = new Notification(text, { body: detail, tag: `${id}-${text}` })
        n.onclick = () => { window.focus(); router.push(href) }
      }
      // The hunt's own page already shows it.
      if (open.current === href) return
      const key = Date.now() + Math.random()
      setToasts((t) => [...t.slice(-3), { key, href, text, detail }])
      setTimeout(() => setToasts((t) => t.filter((x) => x.key !== key)), 8000)
    }
    const poll = () => api<Status>('/api/status').then((s) => {
      const before = last.current
      last.current = s
      setStatus(s)
      setError('')
      if (!before) return
      if (before.version !== s.version) router.refresh()
      for (const h of s.live) if (h.status === 'waiting' && before.live.find((x) => x.id === h.id)?.status !== 'waiting') say(h.id, `Hunt #${h.id} needs you`, h.target)
      for (const h of s.ended) if (before.live.some((x) => x.id === h.id)) say(h.id, `Hunt #${h.id}: ${STATUS[h.status].label.toLowerCase()}`, h.target)
    }).catch(() => setError('Lost contact with the app. Hunts may still be running.'))
    poll()
    const t = setInterval(poll, 2500)
    return () => clearInterval(t)
  }, [router])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!document.querySelector('dialog[open]')) setPalette(true) }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const toggleTheme = () => { const next = !light; setLight(next); document.documentElement.dataset.theme = next ? 'light' : 'dark'; save('theme', next ? 'light' : 'dark') }
  const toggleSlim = () => { setSlim(!slim); save('slim', slim ? '0' : '1') }
  const toggleAlerts = async () => {
    if (alerts) { localStorage.setItem('alerts', 'off'); return setAlerts(false) }
    if (!('Notification' in window) || (await Notification.requestPermission()) !== 'granted') return setError('This browser blocks notifications for the app. Allow them in its site settings.')
    localStorage.setItem('alerts', 'on')
    setAlerts(true)
  }
  const live = status?.live ?? []
  const waiting = live.filter((h) => h.status === 'waiting')
  const stopAll = () => { api('/api/stop-all', 'POST').catch((e) => setError(e.message)) }
  const badge = (href: string) => href === '/hunts' && live.length ? <b className="busy" aria-label={`${live.length} active`}>{live.length}</b> : href === '/findings' && status?.review ? <b aria-label={`${status.review} to review`}>{status.review}</b> : null
  const commands: Command[] = [
    { label: 'New hunt', icon: Plus, run: () => router.push('/hunts/new') },
    ...waiting.map((h) => ({ label: `Answer hunt #${h.id}`, detail: h.target, icon: ShieldAlert, run: () => router.push(`/hunts/${h.id}`) })),
    ...NAV.flatMap((g) => g.items.map((i) => ({ label: `Go to ${i.label}`, icon: i.icon, run: () => router.push(i.href) }))),
    { label: 'Add a program', icon: FolderKanban, run: () => router.push('/programs/new') },
    { label: light ? 'Use the dark theme' : 'Use the light theme', icon: light ? Moon : Sun, run: toggleTheme },
    ...(live.length ? [{ label: 'Stop all hunts', icon: OctagonX, run: stopAll }] : []),
  ]

  return (
    <div className={`shell${slim ? ' slim' : ''}`}>
      <aside className="side">
        <Link href="/" className="brand" aria-label="Marsad"><Telescope size={20} color="var(--green-hi)" /><span>Marsad</span></Link>
        <Link href="/hunts/new" className="btn primary" title="New hunt"><Plus /><span>New hunt</span></Link>
        {NAV.map((g) => (
          <nav key={g.group} aria-label={g.group}>
            <div className="group">{g.group}</div>
            {g.items.map((i) => {
              const on = i.href === '/' ? path === '/' : path.startsWith(i.href)
              return <Link key={i.label} href={i.href} title={i.label} aria-label={i.label} aria-current={on ? 'page' : undefined} className={`nav${on ? ' on' : ''}`}><i.icon /><span>{i.label}</span>{badge(i.href)}</Link>
            })}
          </nav>
        ))}
        <div className="foot">
          <button className="nav collapse" onClick={toggleSlim} title={slim ? 'Widen the menu' : 'Narrow the menu'}><PanelLeft /><span>Narrow the menu</span></button>
        </div>
      </aside>
      <div className="main">
        <div className="top">
          <button className="btn search" onClick={() => setPalette(true)}><Search />Search or run a command<kbd>Ctrl K</kbd></button>
          <span className="error small grow" role="status">{error}</span>
          {waiting.length > 0 && <Link className="btn" href={`/hunts/${waiting[0].id}`}><ShieldAlert color="var(--high)" />{waiting.length} waiting<span className="word"> for you</span></Link>}
          <button className="btn icon" onClick={toggleAlerts} aria-pressed={alerts} aria-label="Desktop notifications" title={alerts ? 'Turn desktop notifications off' : 'Notify me when a hunt ends or needs me'}>{alerts ? <Bell color="var(--green-hi)" /> : <BellOff />}</button>
          <button className="btn icon" onClick={toggleTheme} aria-label={light ? 'Use the dark theme' : 'Use the light theme'} title={light ? 'Dark theme' : 'Light theme'}>{light ? <Moon /> : <Sun />}</button>
          <button className="btn danger" disabled={!live.length} onClick={stopAll} aria-label="Stop all hunts"><OctagonX /><span className="word">Stop all</span>{live.length ? ` (${live.length})` : ''}</button>
        </div>
        <main className="page">{children}</main>
      </div>
      <div className="toasts" role="status">{toasts.map((t) => (
        <div key={t.key} className="toast"><Link href={t.href}><b>{t.text}</b><div className="muted small cut">{t.detail}</div></Link>
          <button aria-label="Dismiss" onClick={() => setToasts((l) => l.filter((x) => x.key !== t.key))}><X size={15} /></button></div>))}</div>
      {palette && <Palette commands={commands} onClose={() => setPalette(false)} />}
    </div>
  )
}
