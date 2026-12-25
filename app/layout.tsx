import type { Metadata } from 'next'
import { GeistSans } from 'geist/font/sans'
import { GeistMono } from 'geist/font/mono'
import { Shell } from '@/components/shell.tsx'
import './globals.css'

export const metadata: Metadata = { title: { default: 'Marsad', template: '%s · Marsad' } }
export const dynamic = 'force-dynamic'

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body><Shell>{children}</Shell></body>
    </html>
  )
}
