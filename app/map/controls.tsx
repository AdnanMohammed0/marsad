'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { api } from '@/components/client.ts'

export function PickProgram({ id, programs }: { id: number; programs: { id: number; name: string }[] }) {
  const router = useRouter()
  return <select aria-label="Program" style={{ width: 'auto', maxWidth: '100%' }} value={id} onChange={(e) => router.push(`/map?program=${e.target.value}`)}>{programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
}

export function Forget({ id }: { id: number }) {
  const router = useRouter()
  const [error, setError] = useState('')
  return <><button className="btn" onClick={() => api(`/api/memories/${id}`, 'DELETE').then(() => router.refresh(), (e) => setError(e.message))}>Delete</button>{error && <p className="error small">{error}</p>}</>
}
