import { all, get } from '@/lib/db.ts'
import type { Approval, Finding, Hunt, HuntEvent } from '@/lib/types.ts'
import { InboxView, type Item } from './view.tsx'

export const metadata = { title: 'Inbox' }
export default function Inbox() {
  const hunts = all<Hunt & { program: string }>(`SELECT h.*, p.name AS program FROM hunts h JOIN programs p ON p.id = h.program_id WHERE h.status = 'waiting' ORDER BY h.id`)
  const items: Item[] = hunts.flatMap((h): Item[] => {
    const base = { hunt: h.id, lead: h.parent_id ?? h.id, target: h.target, program: h.program }
    const approval = get<Approval>(`SELECT * FROM approvals WHERE hunt_id = ? AND status = 'pending'`, h.id)
    if (approval) return [{ ...base, approval }]
    const asked = get<HuntEvent>(`SELECT * FROM events WHERE hunt_id = ? AND type = 'question' ORDER BY id DESC LIMIT 1`, h.id)
    return asked ? [{ ...base, question: { id: asked.id, text: JSON.parse(asked.data).text as string } }] : []
  })
  const review = all<Pick<Finding, 'id' | 'title' | 'severity' | 'cvss'>>(`SELECT id, title, severity, cvss FROM findings WHERE status = 'unverified' ORDER BY cvss DESC, id DESC LIMIT 20`)
  return <InboxView items={items} review={review} />
}
