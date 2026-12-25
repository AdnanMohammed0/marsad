'use client'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeftRight, Bell, BellOff, BookOpen, Boxes, Bug, CalendarClock, Crosshair, FolderKanban, Inbox, Moon, Network, OctagonX, Orbit, Plus, Repeat, Search, Settings, ShieldAlert, Sun, X } from 'lucide-react'
import { api } from './client.ts'
import { Palette, type Command } from './palette.tsx'
import { STATUS } from './ui.tsx'
import type { HuntStatus } from '@/lib/types.ts'

const NAV = [
  [
    { href: '/', label: 'Sky', icon: Orbit }, { href: '/inbox', label: 'Inbox', icon: Inbox }, { href: '/hunts', label: 'Hunts', icon: Crosshair },
    { href: '/findings', label: 'Findings', icon: Bug }, { href: '/traffic', label: 'Traffic', icon: ArrowLeftRight }, { href: '/map', label: 'Map', icon: Network },
    { href: '/repeater', label: 'Repeater', icon: Repeat },
  ],
  [
    { href: '/programs', label: 'Programs', icon: FolderKanban }, { href: '/skills', label: 'Skills', icon: BookOpen },
    { href: '/schedules', label: 'Schedules', icon: CalendarClock }, { href: '/settings', label: 'Settings', icon: Settings },
  ],
]

type Live = { id: number; target: string; status: HuntStatus; kind: string; requests: number; max_requests: number }
type Status = { review: number; version: number; live: Live[]; ended: Pick<Live, 'id' | 'target' | 'status'>[] }
type Toast = { key: number; href: string; text: string; detail: string }

/** A telescope sight: the ring, the hairs and one star off centre. */
const Mark = () => (
  <svg width="38" height="38" viewBox="0 0 38 38" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
    <circle cx="19" cy="19" r="13" /><path d="M19 2v9M19 27v9M2 19h9M27 19h9" /><path d="M23 10.5l1.3 3.2 3.2 1.3-3.2 1.3L23 19.500l-1.300-3.200-3.200-1.300 3.200-1.300z" fill="currentColor" stroke="none" />
  </svg>
)

export function Shell({ children, light: lightAtFirst }: { children: React.ReactNode; light: boolean }) {
  const path = usePathname()
  const router = useRouter()
  const [status, setStatus] = useState<Status>()
  const [error, setError] = useState('')
  const [light, setLight] = useState(lightAtFirst)
  const [alerts, setAlerts] = useState(false)
  const [palette, setPalette] = useState(false)
  const [toasts, setToasts] = useState<Toast[]>([])
  const last = useRef<Status>(undefined)
  const open = useRef(path)
  open.current = path

  useEffect(() => {
    const allowed = () => 'Notification' in window && Notification.permission === 'granted' && localStorage.getItem('alerts') === 'on'
    setAlerts(allowed())
    const say = (id: number, text: string, detail: string) => {
      const href = `/hunts/${id}`
      if (document.hidden && allowed()) {
        const n = new Notification(text, { body: detail, tag: `${id}-${text}` })
        n.onclick = () => { window.focus(); router.push(href) }
      }
      // These pages already show it.
      if (open.current === href || open.current === '/inbox') return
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

  const toggleTheme = () => {
    const next = light ? 'dark' : 'light'
    setLight(!light)
    document.documentElement.dataset.theme = next
    document.cookie = `theme=${next}; path=/; max-age=31536000; samesite=strict`
  }
  const toggleAlerts = async () => {
    if (alerts) { localStorage.setItem('alerts', 'off'); return setAlerts(false) }
    if (!('Notification' in window) || (await Notification.requestPermission()) !== 'granted') return setError('This browser blocks notifications for the app. Allow them in its site settings.')
    localStorage.setItem('alerts', 'on')
    setAlerts(true)
  }
  const live = status?.live ?? []
  const waiting = live.filter((h) => h.status === 'waiting').length
  const stopAll = () => { api('/api/stop-all', 'POST').catch((e) => setError(e.message)) }
  const badge = (href: string) => href === '/inbox' && waiting ? <b className="call" aria-label={`${waiting} waiting for you`}>{waiting}</b> : href === '/findings' && status?.review ? <b aria-label={`${status.review} to review`}>{status.review}</b> : null
  const commands: Command[] = [
    { label: 'New hunt', icon: Plus, run: () => router.push('/hunts/new') },
    ...(waiting ? [{ label: 'Answer what is waiting', detail: String(waiting), icon: ShieldAlert, run: () => router.push('/inbox') }] : []),
    ...NAV.flat().map((i) => ({ label: `Go to ${i.label}`, icon: i.icon, run: () => router.push(i.href) })),
    { label: 'Go to Assets', icon: Boxes, run: () => router.push('/assets') },
    { label: 'Add a program', icon: FolderKanban, run: () => router.push('/programs/new') },
    { label: light ? 'Use the night theme' : 'Use the light theme', icon: light ? Moon : Sun, run: toggleTheme },
    ...(live.length ? [{ label: 'Stop all hunts', icon: OctagonX, run: stopAll }] : []),
  ]

  return (
    <div className={`shell${live.length ? ' docked' : ''}`}>
      <nav className="rail" aria-label="Main">
        <Link href="/" className="logo" aria-label="Marsad"><Mark /></Link>
        {NAV.map((g, n) => <div key={n} style={{ display: 'contents' }}>{n > 0 && <div className="gap" />}{g.map((i) => {
          const on = i.href === '/' ? path === '/' : path.startsWith(i.href)
          return <Link key={i.href} href={i.href} aria-current={on ? 'page' : undefined} className={`nav${on ? ' on' : ''}`}><i.icon /><span>{i.label}</span>{badge(i.href)}</Link>
        })}</div>)}
      </nav>
      <div className="main">
        <div className="top">
          <button className="btn search" onClick={() => setPalette(true)}><Search />Search or run a command<kbd>Ctrl K</kbd></button>
          <span className="error small grow" role="status">{error}</span>
          <button className="btn icon" onClick={toggleAlerts} aria-pressed={alerts} aria-label="Desktop notifications" title={alerts ? 'Turn desktop notifications off' : 'Notify me when a hunt ends or needs me'}>{alerts ? <Bell color="var(--ice)" /> : <BellOff />}</button>
          <button className="btn icon" onClick={toggleTheme} aria-label={light ? 'Use the night theme' : 'Use the light theme'} title={light ? 'Night theme' : 'Light theme'}>{light ? <Moon /> : <Sun />}</button>
          <Link href="/hunts/new" className="btn primary"><Plus />New hunt</Link>
        </div>
        <main className="page">{children}</main>
        {live.length > 0 && <div className="dock" role="region" aria-label="Active hunts">
          <div className="lives">{live.map((h) => (
            <Link key={h.id} href={`/hunts/${h.id}`} style={{ '--c': STATUS[h.status].color } as React.CSSProperties}>
              <div><i className="pulse" /><b className="num">#{h.id}</b><span className="cut">{h.status === 'waiting' ? 'Needs you' : h.target.replace(/^https?:\/\//, '')}</span><span className="muted small num" style={{ marginLeft: 'auto' }}>{h.requests}/{h.max_requests}</span></div>
              <div className="bar"><i style={{ width: `${Math.min(100, (h.requests / h.max_requests) * 100)}%` }} /></div>
            </Link>))}</div>
          <button className="btn danger" onClick={stopAll}><OctagonX />Stop all</button>
        </div>}
      </div>
      <div className="toasts" role="status">{toasts.map((t) => (
        <div key={t.key} className="toast"><Link href={t.href}><b>{t.text}</b><div className="muted small cut">{t.detail}</div></Link>
          <button aria-label="Dismiss" onClick={() => setToasts((l) => l.filter((x) => x.key !== t.key))}><X size={15} /></button></div>))}</div>
      {palette && <Palette commands={commands} onClose={() => setPalette(false)} />}
    </div>
  )
}
