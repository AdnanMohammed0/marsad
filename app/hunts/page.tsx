import Link from 'next/link'
import { HuntTable } from '@/components/hunt-table.tsx'

export const metadata = { title: 'Hunts' }
export default function Hunts() {
  return <><div className="head"><h1>Hunts</h1><Link className="btn primary" href="/hunts/new">New hunt</Link></div><section className="card"><HuntTable /></section></>
}
