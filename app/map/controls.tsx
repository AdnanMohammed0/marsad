'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { api } from '@/components/client.ts'

export function Forget({ id }: { id: number }) {
  const router = useRouter()
  const [error, setError] = useState('')
  return <><button className="btn" onClick={() => api(`/api/memories/${id}`, 'DELETE').then(() => router.refresh(), (e) => setError(e.message))}>Delete</button>{error && <p className="error small">{error}</p>}</>
}
