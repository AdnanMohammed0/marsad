import { handle, number, oneOf, required } from '@/lib/api.ts'
import { askAbout } from '@/lib/repeater.ts'
import { assertReady } from '@/lib/providers.ts'
import { PROVIDERS } from '@/lib/types.ts'

export const POST = (request: Request) =>
  handle(async () => {
    const b = await request.json()
    const provider = oneOf(b.provider, 'Provider', PROVIDERS.map((p) => p.id))
    assertReady(provider)
    return { answer: await askAbout(number(b.repeat_id, 'Request', 1, Number.MAX_SAFE_INTEGER), required(b.question, 'Question', 4000), provider, required(b.model, 'Model', 200), request.signal) }
  })
