import { NextResponse, type NextRequest } from 'next/server'

/**
 * The panel has no login because it only listens on this machine. These checks stop websites open in the
 * same browser from reaching it, through DNS rebinding (Host) or cross-site requests (Origin).
 */
export function proxy(request: NextRequest) {
  const host = request.headers.get('host') ?? ''
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return new NextResponse('Forbidden', { status: 403 })
  if (request.method !== 'GET' && request.method !== 'HEAD' && request.headers.get('origin') !== `http://${host}`)
    return new NextResponse('Forbidden', { status: 403 })
  return NextResponse.next()
}
