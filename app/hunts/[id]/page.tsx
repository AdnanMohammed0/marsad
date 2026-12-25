import { notFound } from 'next/navigation'
import { all, get } from '@/lib/db.ts'
import type { Approval, Hunt, HuntEvent } from '@/lib/types.ts'
import { HuntView } from './view.tsx'

export async function generateMetadata({ params }: PageProps<'/hunts/[id]'>) {
  return { title: `Hunt #${(await params).id}` }
}
export default async function Page({ params }: PageProps<'/hunts/[id]'>) {
  const id = Number((await params).id)
  const hunt = Number.isInteger(id) ? get<Hunt & { program: string }>('SELECT h.*, p.name AS program FROM hunts h JOIN programs p ON p.id = h.program_id WHERE h.id = ?', id) : undefined
  if (!hunt) notFound()
  const events = all<HuntEvent>('SELECT * FROM events WHERE hunt_id = ? ORDER BY id', id)
  const approval = get<Approval>(`SELECT * FROM approvals WHERE hunt_id = ? AND status = 'pending'`, id) ?? null
  return <HuntView key={id} program={hunt.program} initial={{ hunt, events, approval }} />
}
