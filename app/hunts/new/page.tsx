import Link from 'next/link'
import { all, get } from '@/lib/db.ts'
import { DEFAULT_OBJECTIVE } from '@/lib/prompt.ts'
import { readyProviders } from '@/lib/providers.ts'
import type { Hunt, McpServer, Program } from '@/lib/types.ts'
import { NewHunt } from './form.tsx'

export const metadata = { title: 'New hunt' }
export default async function Page({ searchParams }: PageProps<'/hunts/new'>) {
  const query = await searchParams
  const schedule = Boolean(query.schedule)
  const old = get<Hunt>(`SELECT * FROM hunts WHERE id = ? AND kind = 'hunt'`, Number(query.from) || 0)
  // A continued hunt has grown limits, so the first ones are copied.
  const first: { steps: number; requests: number; tokens: number } | null = old?.allowance ? JSON.parse(old.allowance) : null
  const from = old && { program_id: old.program_id, target: old.target, objective: old.objective === DEFAULT_OBJECTIVE ? '' : old.objective, provider: old.provider, model: old.model, effort: old.effort, approval_mode: old.approval_mode,
    auto_verify: old.auto_verify, helpers: old.helpers, mcp: JSON.parse(old.mcp) as number[], limits: { max_requests: first?.requests ?? old.max_requests, max_steps: first?.steps ?? old.max_steps, max_minutes: old.max_minutes, max_tokens: first?.tokens ?? old.max_tokens } }
  const programs = all<Program>('SELECT * FROM programs WHERE automation_confirmed_at IS NOT NULL ORDER BY name')
  const providers = readyProviders()
  const servers = all<McpServer>('SELECT id, name FROM mcp_servers ORDER BY name').map(({ id, name }) => ({ id, name }))
  return (
    <>
      <div><h1>New hunt</h1>{old && <p className="muted">Filled in from hunt #{old.id}.</p>}</div>
      {!programs.length || !providers.length ? (
        <section className="card empty">
          {!providers.length && <><p>Connect an AI provider first.</p><Link className="btn" href="/settings">Open Settings</Link></>}
          {!programs.length && <><p>Add a program whose policy allows automated testing.</p><Link className="btn" href="/programs/new">Add a program</Link></>}
        </section>
      ) : <NewHunt programs={programs.map((p) => ({ id: p.id, name: p.name, scope: p.in_scope }))} providers={providers} servers={servers} schedule={schedule} from={from ?? undefined} programId={Number(query.program) || undefined} />}
    </>
  )
}
