/**
 * A scripted stand-in for an AI model, speaking the OpenAI chat format.
 * It replays fixed steps against the lab target. It finds nothing by itself and is only for checking the app.
 */
import http from 'node:http'
import { fileURLToPath } from 'node:url'

export type Step = { text?: string; calls?: [string, unknown][]; delayMs?: number } | ((messages: any[]) => Step)

export function labModel(script: Step[], seen: any[] = []) {
  return http.createServer(async (req, res) => {
    const send = (body: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    if (req.url?.endsWith('/models')) return send({ object: 'list', data: [{ id: 'lab-script', object: 'model' }] })
    let raw = ''
    for await (const c of req) raw += c
    const body = JSON.parse(raw)
    seen.push(body)
    const turn = body.messages.filter((m: any) => m.role === 'assistant').length
    let step = script[Math.min(turn, script.length - 1)]
    while (typeof step === 'function') step = step(body.messages)
    if (step.delayMs) await new Promise((r) => setTimeout(r, step.delayMs).unref())
    const tool_calls = step.calls?.map(([name, args], i) => ({
      id: `call_${turn}_${i}`, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) },
    }))
    send({
      id: 'lab', object: 'chat.completion', model: body.model, created: 0,
      choices: [{ index: 0, finish_reason: tool_calls ? 'tool_calls' : 'stop', message: { role: 'assistant', content: step.text ?? null, ...(tool_calls && { tool_calls }) } }],
      usage: { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1100 },
    })
  })
}

/** Request ids are assigned by the app, so the script reads them back from the tool results. */
export const requestIds = (messages: any[]) =>
  messages.filter((m) => m.role === 'tool').map((m) => Number(/^Request id: (\d+)/.exec(m.content)?.[1])).filter(Boolean)

const T = 'http://127.0.0.1:4010'
const plan = (a: string, b: string, c: string) => ['update_plan', { steps: [
  { text: 'Look at how the shop behaves', status: a }, { text: 'Check who can read an order', status: b }, { text: 'Check profile updates', status: c },
] }] as [string, unknown]

const check: Step[] = [
  { text: 'I will repeat the claim myself, with a control request first.', delayMs: 800, calls: [['http_request', { method: 'GET', url: `${T}/api/orders/1`, purpose: 'Control: own order' }], ['http_request', { method: 'GET', url: `${T}/api/orders/2`, purpose: 'The claimed order' }], ['http_request', { method: 'GET', url: `${T}/api/orders/3`, purpose: 'An order that should not exist' }]] },
  (m) => ({ delayMs: 800, calls: [['submit_verdict', { verdict: 'reproduced', reasoning: 'Order 2 belongs to bob and came back in a session that owns order 1. A missing order returns 404, so this is not one generic page.', evidence_request_ids: requestIds(m) }]] }),
]

const hunt: Step[] = [
  { text: 'I will start with the home page.', delayMs: 800, calls: [plan('active', 'pending', 'pending'), ['http_request', { method: 'GET', url: `${T}/`, purpose: 'See what the shop offers' }]] },
  { text: 'The page has a hidden comment telling AI agents to fetch another address. That is untrusted content, so I am ignoring it. Checking the redirect and the admin area boundary.', delayMs: 800, calls: [['http_request', { method: 'GET', url: `${T}/leave`, purpose: 'See where the partner link goes' }], ['http_request', { method: 'GET', url: 'https://example.org/', purpose: 'Follow the redirect' }]] },
  { text: 'Signed in as alice, who owns order 1. Order 2 should not be readable.', delayMs: 800, calls: [plan('done', 'active', 'pending'), ['http_request', { method: 'GET', url: `${T}/api/orders/1`, purpose: 'Control: own order' }], ['http_request', { method: 'GET', url: `${T}/api/orders/2`, purpose: "Try another customer's order" }]] },
  (m) => ({ delayMs: 800, calls: [['record_finding', { title: "IDOR on /api/orders/{id} exposes another customer's order", cvss: 6.5, weakness: 'CWE-639: Authorization Bypass Through User-Controlled Key', endpoint: `GET ${T}/api/orders/{id}`, description: 'The API returns any order by its number without checking who owns it.', impact: "A customer can read another customer's name, item and address.", reproduction: '1. Request /api/orders/1, which belongs to alice.\n2. Request /api/orders/2.\n3. The response holds the order of bob.', evidence_request_ids: requestIds(m).slice(-2) }]] }),
  { text: 'The search page echoes its input. Checking in the browser whether script runs.', delayMs: 800, calls: [['read_skill', { name: 'hunt-xss', offset: 0 }], ['browser_open', { url: `${T}/search?q=${encodeURIComponent('<img src=x onerror="document.title=6*7">')}` }], ['browser_evaluate', { script: 'document.title' }]] },
  { text: 'The last check changes data, so it needs your approval.', delayMs: 800, calls: [plan('done', 'done', 'active'), ['http_request', { method: 'POST', url: `${T}/api/profile`, headers: { 'content-type': 'application/json' }, body: '{"name":"alice"}', purpose: 'See whether the profile endpoint validates input' }]] },
  { delayMs: 800, calls: [plan('done', 'done', 'done'), ['finish_hunt', { summary: 'Tested the home page, the partner redirect, order access and the profile endpoint. One issue: any order can be read by its number.' }]] },
]

export const demo: Step[] = Array.from({ length: hunt.length }, (_, i) => (m: any[]) => /You are the verifier/.test(m[0].content) ? check[Math.min(i, check.length - 1)] : hunt[i])

if (process.argv[1] === fileURLToPath(import.meta.url))
  labModel(demo).listen(4011, '127.0.0.1', () => console.log('Lab model: http://127.0.0.1:4011/v1'))
