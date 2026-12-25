import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { GeistSans } from 'geist/font/sans'
import { GeistMono } from 'geist/font/mono'
import { Shell } from '@/components/shell.tsx'
import './globals.css'

export const metadata: Metadata = { title: { default: 'Marsad', template: '%s · Marsad' } }
export const dynamic = 'force-dynamic'

export default async function Layout({ children }: { children: React.ReactNode }) {
  // Kept in cookies, so the first paint is already right.
  const saved = await cookies()
  const light = saved.get('theme')?.value === 'light'
  return (
    <html lang="en" data-theme={light ? 'light' : 'dark'} className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body><Shell light={light} slim={saved.get('slim')?.value === '1'}>{children}</Shell></body>
    </html>
  )
}
