import { SEVERITIES, type Finding, type HuntStatus, type Severity, type Verdict } from '@/lib/types.ts'

export const STATUS: Record<HuntStatus, { label: string; color: string }> = {
  queued: { label: 'Queued', color: 'var(--info)' },
  running: { label: 'Running', color: 'var(--green)' },
  waiting: { label: 'Needs you', color: 'var(--high)' },
  completed: { label: 'Completed', color: 'var(--done)' },
  failed: { label: 'Failed', color: 'var(--critical)' },
  stopped: { label: 'Stopped', color: 'var(--off)' },
}
const Tag = ({ color, children }: { color: string; children: React.ReactNode }) => (
  <span className="tag" style={{ '--c': color } as React.CSSProperties}><i />{children}</span>
)
export const StatusTag = ({ status }: { status: HuntStatus }) => <Tag color={STATUS[status].color}>{STATUS[status].label}</Tag>
export const SeverityTag = ({ severity }: { severity: Severity }) => (
  <Tag color={`var(--${severity})`}>{SEVERITIES.find((s) => s.id === severity)!.label}</Tag>
)
export const REVIEW: Record<Finding['status'], string> = { unverified: 'Needs review', confirmed: 'Confirmed', dismissed: 'Dismissed' }

export const VERDICT: Record<Verdict, { label: string; color: string }> = {
  reproduced: { label: 'Reproduced', color: 'var(--green)' },
  not_reproduced: { label: 'Not reproduced', color: 'var(--critical)' },
  inconclusive: { label: 'Inconclusive', color: 'var(--high)' },
}
export const VerdictTag = ({ verdict }: { verdict: Verdict }) => <Tag color={VERDICT[verdict].color}>{VERDICT[verdict].label}</Tag>

export const date = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
export function duration(from: string | null, to: string | null) {
  if (!from) return '–'
  const s = Math.max(0, Math.round(((to ? Date.parse(to) : Date.now()) - Date.parse(from)) / 1000))
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}

export function Meter({ label, used, max, text }: { label: string; used: number; max: number; text?: string }) {
  const part = Math.min(1, max ? used / max : 0)
  return (
    <div className="meter"><div className="small"><span className="muted">{label}</span><span className="num" suppressHydrationWarning>{text ?? `${used.toLocaleString('en')} of ${max.toLocaleString('en')}`}</span></div>
      <div className="bar"><i suppressHydrationWarning style={{ width: `${part * 100}%`, ...(part > 0.85 && { '--c': 'var(--high)' }) } as React.CSSProperties} /></div></div>
  )
}
export const compact = (n: number) => Intl.NumberFormat('en', { notation: 'compact' }).format(n)
