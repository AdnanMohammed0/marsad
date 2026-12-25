'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { api } from '@/components/client.ts'
import type { Account } from '@/lib/types.ts'

const STATUS = { new: 'Not confirmed', working: 'Working', rejected: 'Rejected' }

export function Accounts({ programId, allowed, accounts }: { programId: number; allowed: boolean; accounts: Omit<Account, 'secret_enc' | 'session_enc'>[] }) {
  const router = useRouter()
  const [error, setError] = useState('')
  const [shown, setShown] = useState<Record<number, string>>({})
  const act = (f: () => Promise<unknown>) => f().then(() => { setError(''); router.refresh() }, (e) => setError(e.message))
  return (
    <section className="card narrow">
      <h2>Test accounts</h2>
      <p className="muted">Use accounts made for testing only. The AI model sees these passwords, and requests that use them are saved in the hunt log.{!allowed && ' The agent cannot use them until you allow test accounts above and save.'}</p>
      {accounts.map((a) => (
        <div key={a.id} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', padding: '9px 0' }}>
          <div className="break" style={{ flex: '1 1 260px' }}>
            <b>{a.label}</b> <span className="muted">{STATUS[a.status]} · {a.hunt_id === null ? 'added by you' : <Link href={`/hunts/${a.hunt_id}`}>made in hunt #{a.hunt_id}</Link>}</span>
            <div className="mono small">{a.username}{a.email && ` · ${a.email}`}{shown[a.id] !== undefined && ` · ${shown[a.id]}`}</div>
            {a.note && <div className="muted small">{a.note}</div>}
          </div>
          <div className="actions">
            {shown[a.id] === undefined && <button className="btn" onClick={() => api<{ password: string }>(`/api/accounts/${a.id}`).then((r) => setShown((s) => ({ ...s, [a.id]: r.password })), (e) => setError(e.message))}>Show password</button>}
            <button className="btn danger" onClick={() => confirm(`Remove ${a.username} from Marsad? The account stays on the target.`) && act(() => api(`/api/accounts/${a.id}`, 'DELETE'))}>Remove</button>
          </div>
        </div>
      ))}
      <form style={{ marginTop: 14 }} onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; const b = Object.fromEntries(new FormData(f)); act(() => api(`/api/programs/${programId}/accounts`, 'POST', b).then(() => f.reset())) }}>
        <div className="row">
          <label className="field"><span>Label</span><input name="label" required placeholder="Normal user" /></label>
          <label className="field"><span>Username</span><input name="username" required autoComplete="off" /></label>
        </div>
        <div className="row">
          <label className="field"><span>Email</span><input name="email" type="email" autoComplete="off" /></label>
          <label className="field"><span>Password</span><input name="password" required type="password" autoComplete="new-password" /></label>
        </div>
        <label className="field"><span>Note</span><input name="note" placeholder="Where to sign in, or what this account can do" /></label>
        <div className="actions"><button className="btn">Add account</button>{error && <span className="error" role="alert">{error}</span>}</div>
      </form>
    </section>
  )
}
