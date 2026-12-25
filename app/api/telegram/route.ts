import { handle, required } from '@/lib/api.ts'
import { connectBot, disconnectBot } from '@/lib/telegram.ts'

export const POST = (request: Request) => handle(async () => connectBot(required((await request.json()).token, 'Bot token', 200)))
export const DELETE = () => handle(() => disconnectBot())
