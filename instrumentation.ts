/** Runs once when the server starts. Schedules and Telegram work only while the app is open. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { startBackground } = await import('./lib/background.ts')
  startBackground()
}
