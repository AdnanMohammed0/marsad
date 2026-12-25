'use client'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { Boxes, Bug, CalendarClock, Crosshair, FolderKanban, LayoutDashboard, Network, OctagonX, Plus, Repeat, BookOpen, Settings, ShieldAlert, Telescope } from 'lucide-react'
import { api } from './client.ts'

const NAV = [
  { group: 'Workspace', items: [
    { href: '/', label: 'Overview', icon: LayoutDashboard }, { href: '/hunts', label: 'Hunts', icon: Crosshair },
    { href: '/findings', label: 'Findings', icon: Bug }, { href: '/programs', label: 'Programs', icon: FolderKanban },
    { href: '/map', label: 'Map', icon: Network }, { href: '/assets', label: 'Assets', icon: Boxes }, { href: '/repeater', label: 'Repeater', icon: Repeat },
    { href: '/skills', label: 'Skills', icon: BookOpen }, { href: '/schedules', label: 'Schedules', icon: CalendarClock },
  ] },
  { group: 'App', items: [{ href: '/settings', label: 'Settings', icon: Settings }] },
]

type Status = { active: number; approvals: number; approvalHunt: number | null; version: number }

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname()
  const router = useRouter()
  const [status, setStatus] = useState<Status>()
  const [error, setError] = useState('')
  const version = useRef<number>(undefined)

  useEffect(() => {
    const poll = () => api<Status>('/api/status').then((s) => {
      setStatus(s)
      setError('')
      if (version.current !== undefined && version.current !== s.version) router.refresh()
      version.current = s.version
    }).catch(() => setError('Lost contact with the app. Hunts may still be running.'))
    poll()
    const t = setInterval(poll, 2500)
    return () => clearInterval(t)
  }, [router])

  return (
    <div className="shell">
      <aside className="side">
        <Link href="/" className="brand"><Telescope size={19} color="var(--green-hi)" />Marsad</Link>
        <Link href="/hunts/new" className="btn primary"><Plus />New hunt</Link>
        {NAV.map((g) => (
          <nav key={g.group} aria-label={g.group}>
            <div className="group">{g.group}</div>
            {g.items.map((i) =>
              <Link key={i.label} href={i.href} className={`nav${(i.href === '/' ? path === '/' : path.startsWith(i.href)) ? ' on' : ''}`}><i.icon /><span>{i.label}</span></Link>)}
          </nav>
        ))}
      </aside>
      <div className="main">
        <div className="top">
          <span className="error small grow" role="status">{error}</span>
          {status?.approvals ? <Link className="btn" href={`/hunts/${status.approvalHunt}`}><ShieldAlert color="var(--high)" />{status.approvals} waiting for approval</Link> : null}
          <button className="btn danger" disabled={!status?.active} onClick={() => api('/api/stop-all', 'POST').catch((e) => setError(e.message))}>
            <OctagonX />Stop all hunts{status?.active ? ` (${status.active})` : ''}
          </button>
        </div>
        <main className="page">{children}</main>
      </div>
    </div>
  )
}
