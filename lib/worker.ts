import { spawn } from 'node:child_process'
import path from 'node:path'

/** Starts workers/compute.ts for one job. The process is killed when the hunt stops or the time is up. */
export function compute<T>(job: 'recoverRsa' | 'runCode', input: unknown, seconds: number, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const file = path.join(/* turbopackIgnore: true */ process.cwd(), 'workers', 'compute.ts')
    // Windows needs SystemRoot to start a process. Nothing else is passed on, so no key can leak into it.
    const env = { SystemRoot: process.env.SystemRoot ?? '', NODE_ENV: 'production' as const }
    const child = spawn(process.execPath, ['--max-old-space-size=1024', file], { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    let out = ''
    let err = ''
    const timer = setTimeout(() => { child.kill(); fail(new Error(`Not finished within ${seconds} seconds`)) }, seconds * 1000)
    const onAbort = () => { child.kill(); fail(signal.reason) }
    const done = () => { clearTimeout(timer); signal.removeEventListener('abort', onAbort) }
    const fail = (e: unknown) => { done(); reject(e) }
    signal.addEventListener('abort', onAbort, { once: true })
    child.stdout.on('data', (c) => { out += c })
    child.stderr.on('data', (c) => { err = (err + c).slice(-2000) })
    child.stdin.on('error', () => {})
    child.on('error', fail)
    child.on('close', () => {
      done()
      try {
        const r = JSON.parse(out)
        if (r.failed) reject(new Error(r.failed))
        else resolve(r)
      } catch {
        reject(new Error(`The calculation ended without a result. ${err.split('\n').find((l) => /Error/.test(l)) ?? ''}`.trim()))
      }
    })
    child.stdin.end(JSON.stringify({ job, input }))
  })
}
