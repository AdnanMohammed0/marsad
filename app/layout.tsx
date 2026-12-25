import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import '@fontsource-variable/archivo/wdth.css'
import '@fontsource/ibm-plex-sans-arabic/400.css'
import '@fontsource/ibm-plex-sans-arabic/600.css'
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
    <html lang="en" data-theme={light ? 'light' : 'dark'} className={GeistMono.variable}>
      <body><Shell light={light}>{children}</Shell></body>
    </html>
  )
}
