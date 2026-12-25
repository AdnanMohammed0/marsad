/**
 * Runs in its own process, started by lib/worker.ts with an empty environment. It holds work that can take long
 * or that runs code written by the model, so neither can stall or read the app.
 */
import crypto from 'node:crypto'
import os from 'node:os'
import { init } from 'gmp-wasm'
import { getQuickJS, shouldInterruptAfterDeadline } from 'quickjs-emscripten'

const DIGEST: Record<string, [string, string]> = {
  RS256: ['sha256', '3031300d060960864801650304020105000420'],
  RS384: ['sha384', '3041300d060960864801650304020205000430'],
  RS512: ['sha512', '3051300d060960864801650304020305000440'],
}

/**
 * An RSA signature s of a padded message m satisfies s^e - m = k*n. Two of them share the factor n,
 * so the public key follows from two tokens. Every candidate is checked against both signatures.
 */
async function recoverRsa({ tokens }: { tokens: [string, string] }) {
  os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL)
  const parts = tokens.map((t) => {
    const [h, p, s] = t.split('.')
    const alg: string = JSON.parse(Buffer.from(h, 'base64url').toString()).alg
    if (!DIGEST[alg]) throw new Error(`Both tokens must be signed with RS256, RS384 or RS512, not ${alg}`)
    const signature = Buffer.from(s, 'base64url')
    const [hash, prefix] = DIGEST[alg]
    const tail = Buffer.concat([Buffer.from(prefix, 'hex'), crypto.createHash(hash).update(`${h}.${p}`).digest()])
    const padded = Buffer.concat([Buffer.from([0, 1]), Buffer.alloc(signature.length - 3 - tail.length, 255), Buffer.from([0]), tail])
    return { hash, data: Buffer.from(`${h}.${p}`), signature, padded }
  })
  if (parts[0].signature.length !== parts[1].signature.length) throw new Error('The signatures differ in length, so the tokens use different keys')
  if (parts[0].signature.length > 512) throw new Error('Keys above 4096 bits are not supported')
  if (parts[0].data.equals(parts[1].data)) throw new Error('The two tokens are the same. Sign in again to get a different one')
  const { binding: g } = await init()
  const big = () => { const p = g.mpz_t(); g.mpz_init(p); return p }
  for (const e of [3, 65537]) {
    const [a, b] = parts.map(({ signature, padded }) => {
      const x = big()
      const m = big()
      g.mpz_set_string(x, signature.toString('hex'), 16)
      g.mpz_pow_ui(x, x, e)
      g.mpz_set_string(m, padded.toString('hex'), 16)
      g.mpz_sub(x, x, m)
      return x
    })
    const r = big()
    g.mpz_gcd(r, a, b)
    g.mpz_clear(a)
    g.mpz_clear(b)
    const bits = Number(g.mpz_sizeinbase(r, 2))
    if (bits < 1000 || bits > 4200) continue
    const shared = BigInt('0x' + g.mpz_to_string(r, 16))
    for (let k = 1n; k <= 1000n; k++) {
      if (shared % k) continue
      const hex = (shared / k).toString(16)
      const jwk = { kty: 'RSA', n: Buffer.from(hex.length % 2 ? '0' + hex : hex, 'hex').toString('base64url'), e: e === 3 ? 'Aw' : 'AQAB' }
      try {
        const key = crypto.createPublicKey({ key: jwk, format: 'jwk' })
        if (parts.every((p) => crypto.verify(p.hash, p.data, key, p.signature))) return { jwk }
      } catch {}
    }
  }
  throw new Error('No key fits both tokens. They were probably signed with different keys')
}

/** The code gets data and nothing else: no network, files, timers or modules exist inside the interpreter. */
async function runCode({ code, responses }: { code: string; responses: unknown[] }) {
  const quick = await getQuickJS()
  const runtime = quick.newRuntime()
  runtime.setMemoryLimit(64 * 1024 * 1024)
  runtime.setMaxStackSize(512 * 1024)
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + 10_000))
  const vm = runtime.newContext()
  const lines: string[] = []
  let size = 0
  vm.newFunction('print', (...args) => {
    const line = args.map((a) => { const v = vm.dump(a); return typeof v === 'string' ? v : JSON.stringify(v) }).join(' ')
    if ((size += line.length) < 50_000) lines.push(line)
  }).consume((f) => vm.setProp(vm.global, 'print', f))
  vm.newString(JSON.stringify(responses)).consume((s) => vm.setProp(vm.global, '__json', s))
  vm.unwrapResult(vm.evalCode('globalThis.responses = JSON.parse(__json); delete globalThis.__json')).dispose()
  const result = vm.evalCode(code)
  if (result.error) {
    const e = vm.dump(result.error)
    return { output: lines.join('\n'), error: typeof e === 'object' && e ? `${e.name}: ${e.message}` : String(e) }
  }
  const value = vm.dump(result.value)
  return { output: lines.join('\n'), value: typeof value === 'bigint' ? String(value) : value }
}

const jobs: Record<string, (input: any) => Promise<unknown>> = { recoverRsa, runCode }
let raw = ''
for await (const c of process.stdin) raw += c
const { job, input } = JSON.parse(raw)
const answer = await jobs[job](input).catch((e: Error) => ({ failed: e.message }))
process.stdout.write(JSON.stringify(answer), () => process.exit(0))
