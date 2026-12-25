import { handle, number, oneOf, required, text } from '@/lib/api.ts'
import { sendRepeat } from '@/lib/repeater.ts'
import { METHODS } from '@/lib/http-guard.ts'

export const POST = (request: Request) =>
  handle(async () => {
    const b = await request.json()
    return sendRepeat({
      programId: number(b.program_id, 'Program', 1, Number.MAX_SAFE_INTEGER),
      method: oneOf(b.method, 'Method', METHODS),
      url: required(b.url, 'URL', 20_000),
      headers: text(b.headers ?? '', 'Headers', 100_000),
      // The body is sent exactly as written.
      body: typeof b.body === 'string' ? b.body.slice(0, 1_000_000) : '',
    }, request.signal)
  })
