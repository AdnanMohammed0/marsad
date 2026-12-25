import { SEVERITIES, type Finding, type HuntStatus, type Severity, type Verdict } from '@/lib/types.ts'

export const STATUS: Record<HuntStatus, { label: string; color: string }> = {
  queued: { label: 'Queued', color: '#8a94a0' },
  running: { label: 'Running', color: '#a6ba94' },
  waiting: { label: 'Needs you', color: '#d79b54' },
  completed: { label: 'Completed', color: '#6f9b8b' },
  failed: { label: 'Failed', color: '#d76464' },
  stopped: { label: 'Stopped', color: '#777' },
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
  reproduced: { label: 'Reproduced', color: '#a6ba94' },
  not_reproduced: { label: 'Not reproduced', color: '#d76464' },
  inconclusive: { label: 'Inconclusive', color: '#d79b54' },
}
export const VerdictTag = ({ verdict }: { verdict: Verdict }) => <Tag color={VERDICT[verdict].color}>{VERDICT[verdict].label}</Tag>

export const date = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
export function duration(from: string | null, to: string | null) {
  if (!from) return '–'
  const s = Math.max(0, Math.round(((to ? Date.parse(to) : Date.now()) - Date.parse(from)) / 1000))
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}
