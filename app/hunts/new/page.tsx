import Link from 'next/link'
import { all } from '@/lib/db.ts'
import { readyProviders } from '@/lib/providers.ts'
import type { McpServer, Program } from '@/lib/types.ts'
import { NewHunt } from './form.tsx'

export const metadata = { title: 'New hunt' }
export default async function Page({ searchParams }: PageProps<'/hunts/new'>) {
  const schedule = Boolean((await searchParams).schedule)
  const programs = all<Program>('SELECT * FROM programs WHERE automation_confirmed_at IS NOT NULL ORDER BY name')
  const providers = readyProviders()
  const servers = all<McpServer>('SELECT id, name FROM mcp_servers ORDER BY name').map(({ id, name }) => ({ id, name }))
  return (
    <>
      <h1>New hunt</h1>
      {!programs.length || !providers.length ? (
        <section className="card empty">
          {!providers.length && <><p>Connect an AI provider first.</p><Link className="btn" href="/settings">Open Settings</Link></>}
          {!programs.length && <><p>Add a program whose policy allows automated testing.</p><Link className="btn" href="/programs/new">Add a program</Link></>}
        </section>
      ) : <NewHunt programs={programs.map((p) => ({ id: p.id, name: p.name, scope: p.in_scope }))} providers={providers} servers={servers} schedule={schedule} />}
    </>
  )
}
