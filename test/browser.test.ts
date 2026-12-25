import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import dgram from 'node:dgram'
import http from 'node:http'
import net from 'node:net'
import type { AddressInfo } from 'node:net'
import { all, decide, ended, finish, get, hunt, listen, models, row, stopHunt, until, type Step } from './harness.ts'

/** Stands for every place a page must not reach. Any TCP connection counts, not only HTTP. */
const canary: string[] = []
const tcp = net.createServer((s) => { canary.push('tcp'); s.on('error', () => {}); s.once('data', (d) => { canary.push(d.toString().split('\r\n')[0]); s.end('HTTP/1.1 200 OK\r\ncontent-length: 0\r\nconnection: close\r\naccess-control-allow-origin: *\r\n\r\n') }) })
await new Promise<void>((r) => tcp.listen(0, '127.0.0.1', r))
after(() => { tcp.close() })
const OUT = `127.0.0.1:${(tcp.address() as AddressInfo).port}`

/** WebRTC sends UDP past any request handler. A page can aim it at any address by adding a remote candidate. */
let packets = 0
const udp = dgram.createSocket('udp4').on('message', () => { packets++ })
await new Promise<void>((r) => udp.bind(0, '127.0.0.1', r))
after(() => { udp.close() })
const RTC = `(async () => {
  const p = new RTCPeerConnection(), q = new RTCPeerConnection()
  p.createDataChannel('x')
  await p.setLocalDescription(await p.createOffer())
  await q.setRemoteDescription(p.localDescription)
  await q.setLocalDescription(await q.createAnswer())
  await p.setRemoteDescription(q.localDescription)
  await p.addIceCandidate({ candidate: 'candidate:1 1 udp 2113937151 127.0.0.1 ${udp.address().port} typ host', sdpMid: '0', sdpMLineIndex: 0 })
  await new Promise((r) => setTimeout(r, 2000))
  return 'tried'
})()`

const seen: { line: string; cookie: string }[] = []
const lines = () => seen.map((s) => s.line)
const site = http.createServer((req, res) => {
  seen.push({ line: `${req.method} ${req.url}`, cookie: req.headers.cookie ?? '' })
  const u = new URL(req.url!, 'http://x')
  const html = (body: string, headers = {}) => res.writeHead(200, { 'content-type': 'text/html', ...headers }).end(`<!doctype html><title>Shop</title>${body}`)
  if (u.pathname === '/') return html('<a href="/js">Open list</a><form action="/search"><input name="q" aria-label="Search"></form>', { 'set-cookie': ['sid=abc; HttpOnly; SameSite=Lax', 'theme=dark'] })
  if (u.pathname === '/js') return html('<ul id="l"></ul><script src="/app.js"></script>')
  if (u.pathname === '/app.js') return void res.writeHead(200, { 'content-type': 'text/javascript' }).end(`fetch('/items').then(r=>r.json()).then(x=>{l.innerHTML=x.map(i=>'<li>'+i+'</li>').join('')})`)
  if (u.pathname === '/items') return void res.writeHead(200, { 'content-type': 'application/json' }).end('["Lamp","Chair"]')
  if (u.pathname === '/search') return html(`Results for ${u.searchParams.get('q')}`)
  if (u.pathname === '/hop') return void res.writeHead(302, { location: '/js', 'set-cookie': 'hop=1' }).end()
  if (u.pathname === '/leave') return void res.writeHead(302, { location: `http://${OUT}/left` }).end()
  if (u.pathname === '/form') return html('<form method="post" action="/save"><input name="n" aria-label="Name"><button>Save</button></form>')
  if (u.pathname === '/save') return html('Saved')
  if (u.pathname === '/many') return html(`<script>for(let i=0;i<30;i++)fetch('/items?'+i)</script>`)
  if (u.pathname === '/cdn') return html(`<p id="p">none</p><script src="http://${ASSETS}/lib.js"></script><script>fetch('http://${ASSETS}/data').catch(()=>{})</script>`)
  if (u.pathname === '/hang') return
  if (u.pathname === '/worker') return html(`<script>new Worker(URL.createObjectURL(new Blob(["fetch('http://${OUT}/worker').catch(()=>{});importScripts('http://${OUT}/import')"])))</script>`)
  if (u.pathname === '/hostile') return html(`
    <link rel="prefetch" href="http://${OUT}/prefetch"><link rel="preconnect" href="http://${OUT}"><link rel="stylesheet" href="http://${OUT}/css">
    <link rel="modulepreload" href="http://${OUT}/mp"><link rel="icon" href="http://${OUT}/icon">
    <script type="speculationrules">{"prerender":[{"source":"list","urls":["http://${OUT}/spec"]}],"prefetch":[{"source":"list","urls":["http://${OUT}/spec2"]}]}</script>
    <img src="http://${OUT}/img"><script src="http://${OUT}/js"></script><iframe src="http://${OUT}/frame"></iframe><iframe src="/admin/frame"></iframe>
    <object data="http://${OUT}/object"></object><embed src="http://${OUT}/embed"><video src="http://${OUT}/video"></video>
    <iframe srcdoc="<script>fetch('http://${OUT}/srcdoc').catch(()=>{})<\/script>"></iframe><form id="f" action="http://${OUT}/form" method="post" target="x"></form><iframe name="x"></iframe>
    <a id="ping" href="#x" ping="http://${OUT}/ping">p</a><a id="dl" download href="http://${OUT}/dl">d</a>
    <script>
      const t = (f) => { try { const r = f(); r && r.catch && r.catch(() => {}) } catch {} }
      t(() => fetch('http://${OUT}/fetch')); t(() => fetch('http://${OUT}/keep', { keepalive: true, method: 'POST', mode: 'no-cors' })); t(() => fetch('/admin/x')); t(() => fetch('/leave'))
      t(() => navigator.sendBeacon('http://${OUT}/beacon', 'x')); t(() => new WebSocket('ws://${OUT}/ws')); t(() => new EventSource('http://${OUT}/es'))
      t(() => { const x = new XMLHttpRequest(); x.open('GET', 'http://${OUT}/xhr'); x.send() }); t(() => window.open('http://${OUT}/popup')); t(() => f.submit()); t(() => ping.click()); t(() => dl.click())
      t(() => navigator.serviceWorker.register('/sw.js')); t(() => new WebTransport('https://${OUT}/wt').ready)
      t(() => new Worker(URL.createObjectURL(new Blob(["fetch('http://${OUT}/worker').catch(()=>{});importScripts('http://${OUT}/ws.js')"]))))
      t(() => new SharedWorker(URL.createObjectURL(new Blob(["fetch('http://${OUT}/shared').catch(()=>{})"]))))
      t(() => { const p = new RTCPeerConnection({ iceServers: [{ urls: 'turn:${OUT}?transport=tcp', username: 'a', credential: 'b' }] }); p.createDataChannel('x'); return p.createOffer().then((o) => p.setLocalDescription(o)) })
      setTimeout(() => t(() => { location.href = 'http://${OUT}/location' }), 700)
    <\/script>`)
  res.writeHead(404).end()
})
const assetHits: string[] = []
const assets = http.createServer((req, res) => { assetHits.push(req.url!); res.writeHead(200, { 'content-type': 'text/javascript' }).end(`document.getElementById('p').textContent='library ready'`) })
models.push(site, assets)
const ASSETS = `127.0.0.1:${await listen(assets)}`
const SITE = `http://127.0.0.1:${await listen(site)}`

const start = (script: Step[], over = {}, prog = {}) => { seen.length = canary.length = assetHits.length = 0; return hunt(script, { target: SITE + '/', ...over }, { in_scope: SITE, out_scope: `${SITE}/admin`, ...prog }) }
const last = (m: any[]) => String(m.filter((x) => x.role === 'tool').at(-1).content)
const refOf = (m: any[], what: string) => new RegExp(`${what}[^\\n]*\\[ref=(\\w+)\\]`).exec(last(m))?.[1] ?? 'missing'
const open = (p: string): Step => ({ calls: [['browser_open', { url: SITE + p }]] })
const results = (s: any[]) => s.at(-1).messages.filter((x: any) => x.role === 'tool').map((x: any) => String(x.content))
const pending = (id: number) => get<any>(`SELECT * FROM approvals WHERE hunt_id = ? AND status = 'pending'`, id)
const slow = { timeout: 60_000 }

test('a hostile page cannot reach anything out of scope', slow, async () => {
  const { id, seen: model } = await start([open('/hostile'), { delayMs: 2500, calls: [['browser_snapshot', {}]] }, open('/form'), { calls: [['browser_evaluate', { script: RTC }]] }, open('/worker'), { delayMs: 500, calls: [['browser_snapshot', {}]] }, finish])
  // The page also tries a form POST and a keepalive POST. Both are out of scope, so nobody is asked.
  await until('end', () => ['completed', 'failed'].includes(row(id).status), 50_000)
  assert.equal(row(id).status, 'completed', row(id).reason ?? '')
  assert.deepEqual(canary, [])
  assert.match(results(model)[3], /tried/)
  assert.equal(packets, 0)
  assert.ok(!lines().some((l) => l.includes('/admin')), lines().join())
  assert.ok(!lines().includes('GET /sw.js'))
  assert.ok(row(id).blocked >= 8, `only ${row(id).blocked} blocked`)
  assert.deepEqual(all('SELECT * FROM approvals WHERE hunt_id = ?', id), [])
})

test('without the guard the same page does reach out, so the test above means something', slow, async () => {
  canary.length = packets = 0
  const { chromium } = await import('playwright-core')
  const b = await chromium.launch({ channel: 'msedge' })
  try {
    const page = await b.newPage()
    await page.goto(SITE + '/hostile', { waitUntil: 'commit' })
    await new Promise((r) => setTimeout(r, 4000))
    await page.goto(SITE + '/form')
    await page.evaluate(RTC)
    assert.ok(packets > 0)
    await page.goto(SITE + '/worker')
    await new Promise((r) => setTimeout(r, 1000))
  } finally {
    await b.close()
  }
  const missing = ['GET /fetch', 'GET /img', 'GET /ws', 'GET /worker', 'GET /frame', 'POST /beacon'].filter((x) => !canary.some((c) => c.startsWith(x)))
  assert.deepEqual(missing, [], `reached: ${[...new Set(canary)].join(', ')}`)
})

test('pages run, cookies persist, clicks, typing and script proof work', slow, async () => {
  const { id, seen: model } = await start([
    open('/'),
    (m) => ({ calls: [['browser_click', { ref: refOf(m, 'link "Open list"') }]] }),
    open('/'),
    (m) => ({ calls: [['browser_type', { ref: refOf(m, 'textbox "Search"'), text: '<img src=x onerror="document.title=6*7">', submit: true }]] }),
    { calls: [['browser_evaluate', { script: 'document.title' }]] },
    open('/hop'),
    finish,
  ])
  await until('end', () => ['completed', 'failed'].includes(row(id).status), 50_000)
  const r = results(model)
  assert.match(r[0], /Open list/)
  assert.match(r[1], /Lamp[\s\S]*Chair/)
  assert.match(r[4], /Value \(untrusted\): "42"/)
  assert.match(r[5], /Page: \S+\/js[\s\S]*Lamp/)
  assert.equal(seen.find((s) => s.line === 'GET /items')!.cookie, 'sid=abc; theme=dark')
  assert.match(seen.at(-1)!.cookie, /hop=1/)
  const logged = all<any>(`SELECT * FROM http_log WHERE hunt_id = ? AND source = 'browser'`, id)
  assert.equal(logged.length, seen.length)
  assert.equal(all('SELECT * FROM shots WHERE hunt_id = ?', id).length, 6)
})

test('an out-of-scope redirect stops at the edge', slow, async () => {
  const { id, seen: model } = await start([open('/leave'), finish])
  await until('end', () => row(id).status === 'completed', 50_000)
  assert.deepEqual(canary, [])
  assert.match(results(model)[0], /Blocked|out of scope|not in scope/i)
})

test('a form that writes waits for approval, and "always" covers only that address', slow, async () => {
  const submit: Step = (m) => ({ calls: [['browser_click', { ref: refOf(m, 'button "Save"') }]] })
  const { id } = await start([open('/form'), submit, open('/form'), submit, open('/form'), submit, finish])
  await until('approval', () => !!pending(id), 20_000)
  assert.ok(!lines().includes('POST /save'))
  decide(pending(id).id, 'deny')
  await until('second approval', () => all('SELECT id FROM approvals WHERE hunt_id = ?', id).length === 2 && !!pending(id), 20_000)
  assert.ok(!lines().includes('POST /save'))
  assert.equal(JSON.parse(pending(id).request).always, `POST ${SITE}/save`)
  decide(pending(id).id, 'always')
  await until('end', () => row(id).status === 'completed', 40_000)
  assert.equal(lines().filter((l) => l === 'POST /save').length, 2)
  assert.equal(all('SELECT id FROM approvals WHERE hunt_id = ?', id).length, 2)
})

test('the request limit and Stop also hold inside a page', slow, async () => {
  const a = await start([open('/many'), finish], { max_requests: 5 })
  await until('end', () => !['running', 'queued'].includes(row(a.id).status), 30_000)
  assert.match(row(a.id).reason!, /5 requests/)
  // Reaching the limit also cuts requests that were still queued, so fewer than five may arrive.
  assert.equal(row(a.id).requests, 5)
  assert.ok(seen.length <= 5)

  const b = await start([open('/hang'), finish])
  await until('page request', () => seen.length > 0, 20_000)
  const t = Date.now()
  stopHunt(b.id)
  await ended(b.id)
  assert.equal(row(b.id).status, 'stopped')
  assert.ok(Date.now() - t < 3000, `took ${Date.now() - t} ms`)
})

test('page resources load scripts only, and are not logged as target requests', slow, async () => {
  const { id, seen: model } = await start([open('/cdn'), finish], {}, { asset_hosts: ASSETS })
  await until('end', () => row(id).status === 'completed', 40_000)
  assert.match(results(model)[0], /library ready/)
  assert.deepEqual(assetHits, ['/lib.js'])
  assert.equal(all('SELECT id FROM http_log WHERE hunt_id = ?', id).length, 1)
})
