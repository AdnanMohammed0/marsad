'use client'
import { useRouter } from 'next/navigation'

export function PickProgram({ id, programs, base }: { id: number; programs: { id: number; name: string }[]; base: string }) {
  const router = useRouter()
  return <select aria-label="Program" style={{ width: 'auto', maxWidth: '100%' }} value={id} onChange={(e) => router.push(`${base}?program=${e.target.value}`)}>{programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
}
