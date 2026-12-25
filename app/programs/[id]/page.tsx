import { notFound } from 'next/navigation'
import { get } from '@/lib/db.ts'
import { accountsOf } from '@/lib/accounts.ts'
import type { Program } from '@/lib/types.ts'
import { Accounts } from './accounts.tsx'
import { ProgramForm } from '@/components/program-form.tsx'

export const metadata = { title: 'Program' }
export default async function Page({ params }: PageProps<'/programs/[id]'>) {
  const id = Number((await params).id)
  const p = Number.isInteger(id) ? get<Program>('SELECT * FROM programs WHERE id = ?', id) : undefined
  if (!p) notFound()
  return <><h1>{p.name}</h1><ProgramForm program={p} canDelete={!get('SELECT id FROM hunts WHERE program_id = ?', id)} /><Accounts programId={id} allowed={p.accounts_allowed === 1} accounts={accountsOf(id).map(({ secret_enc: _, session_enc: __, ...a }) => a)} /></>
}
