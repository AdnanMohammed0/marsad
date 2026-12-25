/**
 * Runs model-written JavaScript in a QuickJS interpreter, inside a worker thread. The code can call send() to make
 * a request; the request is handed to the parent, which sends it through the one guard (scope, rate limit, log) and
 * blocks this thread until the answer is written into shared memory. The code itself reaches no network, file or key.
 */
import { parentPort, workerData } from 'node:worker_threads'
import { getQuickJS, shouldInterruptAfterDeadline } from 'quickjs-emscripten'

type Data = { code: string; responses: unknown[]; control: SharedArrayBuffer; data: SharedArrayBuffer; seconds: number; maxSends: number }
const { code, responses, control, data, seconds, maxSends } = workerData as Data
const header = new Int32Array(control)
const bytes = new Uint8Array(data)
let sends = 0

/** Blocks until the parent answers. The parent is the only path to the network, so nothing here can dodge the guard. */
function sendSync(reqJson: string): string {
  if (++sends > maxSends) throw new Error(`A single run may send at most ${maxSends} requests`)
  Atomics.store(header, 0, 0)
  parentPort!.postMessage({ net: reqJson })
  Atomics.wait(header, 0, 0)
  return Buffer.from(bytes.subarray(0, header[1])).toString('utf8')
}

const Q = await getQuickJS()
const runtime = Q.newRuntime()
runtime.setMemoryLimit(128 * 1024 * 1024)
runtime.setMaxStackSize(1024 * 1024)
runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + seconds * 1000))
const vm = runtime.newContext()
const lines: string[] = []
let size = 0
vm.newFunction('print', (...args) => { const line = args.map((a) => { const v = vm.dump(a); return typeof v === 'string' ? v : JSON.stringify(v) }).join(' '); if ((size += line.length) < 100_000) lines.push(line) }).consume((f) => vm.setProp(vm.global, 'print', f))
vm.newFunction('__send', (arg) => vm.newString(sendSync(vm.getString(arg)))).consume((f) => vm.setProp(vm.global, '__send', f))
vm.newString(JSON.stringify(responses)).consume((s) => vm.setProp(vm.global, '__json', s))
vm.unwrapResult(vm.evalCode(`globalThis.responses = JSON.parse(__json); delete globalThis.__json
globalThis.send = (req) => JSON.parse(__send(JSON.stringify(req)))`)).dispose()

const result = vm.evalCode(code)
let answer: { output: string; value?: unknown; error?: string }
if (result.error) { const e = vm.dump(result.error); result.error.dispose(); answer = { output: lines.join('\n'), error: typeof e === 'object' && e ? `${e.name}: ${e.message}` : String(e) } }
else { const value = vm.dump(result.value); result.value.dispose(); answer = { output: lines.join('\n'), value: typeof value === 'bigint' ? String(value) : value } }
vm.dispose(); runtime.dispose()
parentPort!.postMessage({ done: answer })
