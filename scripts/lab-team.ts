/** Like lab-model, but the lead agent starts two helpers. Scripted, for checking the app only. */
import { labModel, requestIds, type Step } from './lab-model.ts'

const T = 'http://127.0.0.1:4010'
const get = (path: string, purpose: string): [string, unknown] => ['http_request', { method: 'GET', url: T + path, purpose }]
const lead: Step[] = [
  { text: 'I will look at the shop first, then divide the work.', delayMs: 500, calls: [['read_map', {}], get('/', 'See what the shop offers')] },
  { delayMs: 500, calls: [['run_agents', { agents: [{ role: 'Order access', objective: 'Check whether one customer can read the order of another.' }, { role: 'Profile updates', objective: 'Check whether the profile endpoint validates input.' }] }]] },
  { delayMs: 500, calls: [['remember', { kind: 'lead', subject: 'Search page', text: 'It echoes its input. Nobody has tested it yet.' }], ['finish_hunt', { summary: 'Two helpers tested orders and profile updates.' }]] },
]
const orders: Step[] = [
  { delayMs: 500, calls: [get('/api/orders/1', 'Control: own order'), get('/api/orders/2', "Try another customer's order")] },
  (m) => ({ delayMs: 500, calls: [['record_finding', { title: "Orders of other customers can be read", cvss: 6.5, weakness: 'CWE-639', endpoint: `GET ${T}/api/orders/{id}`, description: 'No owner check.', impact: "Another customer's order is visible.", reproduction: '1. Request /api/orders/2 as alice.', evidence_request_ids: requestIds(m) }]] }),
  { delayMs: 500, calls: [['finish_hunt', { summary: 'Orders can be read by number.' }]] },
]
const profile: Step[] = [
  { delayMs: 500, calls: [['http_request', { method: 'POST', url: `${T}/api/profile`, body: '{"name":"alice"}', purpose: 'See whether input is validated' }]] },
  { delayMs: 500, calls: [['remember', { kind: 'tested', subject: 'POST /api/profile', text: 'Accepts a name and nothing unexpected happened.' }], ['finish_hunt', { summary: 'Nothing found in profile updates.' }]] },
]
const pick = (m: any[]) => /: Order access\./.test(m[0].content) ? orders : /: Profile updates\./.test(m[0].content) ? profile : lead
labModel(Array.from({ length: 4 }, (_, i) => (m: any[]) => { const s = pick(m); return s[Math.min(i, s.length - 1)] })).listen(4011, '127.0.0.1', () => console.log('Lab team model: http://127.0.0.1:4011/v1'))
