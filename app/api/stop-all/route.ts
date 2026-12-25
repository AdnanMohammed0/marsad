import { handle } from '@/lib/api.ts'
import { stopAll } from '@/lib/engine.ts'

export const POST = () => handle(() => stopAll())
