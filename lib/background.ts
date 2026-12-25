import { runDue } from './schedule.ts'
import { restartTelegram } from './telegram.ts'

const g = globalThis as { __marsadClock?: NodeJS.Timeout }

export function startBackground() {
  restartTelegram()
  clearInterval(g.__marsadClock)
  const tick = () => {
    try {
      runDue()
    } catch (e) {
      console.error('Schedules could not be checked:', e instanceof Error ? e.message : e)
    }
  }
  tick()
  g.__marsadClock = setInterval(tick, 20_000)
}
