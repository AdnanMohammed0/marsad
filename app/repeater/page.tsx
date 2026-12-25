import Link from 'next/link'
import { all, get } from '@/lib/db.ts'
import { readyProviders } from '@/lib/providers.ts'
import type { HttpLog, Program, Repeat } from '@/lib/types.ts'
import { Repeater } from './repeater.tsx'

export const metadata = { title: 'Repeater' }
export default async function Page({ searchParams }: PageProps<'/repeater'>) {
  const from = Number((await searchParams).from)
  const programs = all<Program>('SELECT * FROM programs WHERE automation_confirmed_at IS NOT NULL ORDER BY name')
  if (!programs.length)
    return <><h1>Repeater</h1><section className="card empty"><p>Add a program first. Repeater only sends requests that are in its scope.</p><Link className="btn" href="/programs/new">Add a program</Link></section></>
  const source = Number.isInteger(from) && from > 0
    ? get<HttpLog & { program_id: number }>('SELECT l.*, h.program_id FROM http_log l JOIN hunts h ON h.id = l.hunt_id WHERE l.id = ?', from) : undefined
  const history = all<Repeat>('SELECT * FROM repeats ORDER BY id DESC LIMIT 50')
  return <Repeater key={from || 0} programs={programs.map((p) => ({ id: p.id, name: p.name, ident: Object.keys(JSON.parse(p.ident_headers)) }))} source={source} history={history} providers={readyProviders()} />
}
