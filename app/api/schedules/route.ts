import { handle, number, required } from '@/lib/api.ts'
import { insert, now } from '@/lib/db.ts'
import { assertStartable } from '@/lib/engine.ts'
import { huntInput } from '@/lib/hunt-input.ts'
import { nextRun } from '@/lib/schedule.ts'

export const POST = (request: Request) =>
  handle(async () => {
    const b = await request.json()
    const hunt = huntInput(b)
    assertStartable(hunt)
    const time = required(b.time, 'Time', 5)
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Time must look like 21:30')
    const weekday = b.when === 'daily' ? null : number(b.when, 'Day', 0, 6)
    return { id: insert('schedules', { name: required(b.name, 'Schedule name', 100), hunt: JSON.stringify(hunt), weekday, time, next_run: nextRun(time, weekday), created_at: now() }) }
  })
