import { HuntTable } from '@/components/hunt-table.tsx'

export const metadata = { title: 'Hunts' }
export default function Hunts() {
  return <><h1>Hunts</h1><section className="card"><HuntTable filters /></section></>
}
