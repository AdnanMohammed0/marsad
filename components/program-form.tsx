'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { Program } from '@/lib/types.ts'
import { api } from './client.ts'

export function ProgramForm({ program: p, canDelete }: { program?: Program; canDelete?: boolean }) {
  const router = useRouter()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const headers = p ? Object.entries(JSON.parse(p.ident_headers)).map(([k, v]) => `${k}: ${v}`).join('\n') : ''
  const go = async (f: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await f()
      router.push('/programs')
      router.refresh()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <form className="card narrow" onSubmit={(e) => { e.preventDefault(); const b = Object.fromEntries(new FormData(e.currentTarget)); go(() => api(p ? `/api/programs/${p.id}` : '/api/programs', p ? 'PUT' : 'POST', b)) }}>
      <div className="row">
        <label className="field"><span>Name</span><input name="name" required defaultValue={p?.name} /></label>
        <label className="field"><span>Platform</span><input name="platform" defaultValue={p?.platform ?? 'HackerOne'} /></label>
      </div>
      <label className="field"><span>Policy URL</span><input name="policy_url" type="url" defaultValue={p?.policy_url} /></label>
      <label className="field"><span>In scope</span><textarea name="in_scope" className="mono" required defaultValue={p?.in_scope} placeholder={'example.com\n*.example.com\nhttps://api.example.com:8443/v2'} />
        <small>One rule per line. *.example.com covers subdomains only, so list example.com too if it is in scope. Ports other than 80 and 443 must be written.</small></label>
      <label className="field"><span>Out of scope</span><textarea name="out_scope" className="mono" defaultValue={p?.out_scope} placeholder={'payments.example.com\nexample.com/admin'} /><small>These always win over the in-scope rules.</small></label>
      <label className="field"><span>Page resources</span><textarea name="asset_hosts" className="mono" style={{ minHeight: 60 }} defaultValue={p?.asset_hosts} placeholder="cdn.example.net" /><small>Other hosts whose scripts and styles the browser may load so pages work. They are not tested. Leave this empty if every file comes from in-scope hosts.</small></label>
      <label className="field"><span>Program rules for the agent</span><textarea name="notes" defaultValue={p?.notes} placeholder="Forbidden tests, excluded bug types, test accounts to use" /></label>
      <div className="row">
        <label className="field"><span>Requests per second</span><input name="rps" type="number" step="0.1" min="0.1" max="20" required defaultValue={p?.rps ?? 2} /><small>Shared by all hunts of this program.</small></label>
        <label className="field"><span>Identification headers</span><textarea name="ident_headers" className="mono" style={{ minHeight: 60 }} defaultValue={headers} placeholder="X-Bug-Bounty: your-username" /><small>Added to every request, if the policy asks for one.</small></label>
      </div>
      <label className="check"><input type="checkbox" name="accounts_allowed" defaultChecked={Boolean(p?.accounts_allowed)} /><span>The agent may create test accounts and sign in without asking me.<br /><span className="hint">Turn this on only if the policy allows it. It covers ordinary sign-up and sign-in forms with accounts saved in this program, up to 10 times per hunt. Other changes still ask you.</span></span></label>
      <label className="field"><span>Email for test accounts</span><input name="account_email" type="email" defaultValue={p?.account_email} placeholder="you@example.com" /><small>Optional. New accounts use this address with a tag, such as you+a1b2c3@example.com, so confirmation codes reach you. The target sees it.</small></label>
      <label className="check"><input type="checkbox" name="automation_confirmed" defaultChecked={Boolean(p?.automation_confirmed_at)} /><span>I read the policy. It allows automated testing of these assets, and I am authorized to test them.<br /><span className="hint">Without this, no hunt can start.</span></span></label>
      <div className="actions">
        <button className="btn primary" disabled={busy}>{p ? 'Save changes' : 'Add program'}</button>
        {canDelete && <button type="button" className="btn danger" disabled={busy} onClick={() => confirm(`Delete ${p!.name}?`) && go(() => api(`/api/programs/${p!.id}`, 'DELETE'))}>Delete</button>}
        {error && <span className="error" role="alert">{error}</span>}
      </div>
    </form>
  )
}
