import { isIP } from 'node:net'
import { chromium, type Browser, type BrowserContext, type Page, type Route } from 'playwright-core'
import { getDomain } from 'tldts'
import type { Method, OutgoingRequest } from './http-guard.ts'

/** A response to hand to the page, or null when the request was blocked, denied or failed. */
export type Served = { id?: number; status: number; headers: Record<string, string>; raw: Buffer } | null
export type BrowserHooks = {
  /** Sends a request through the same scope check, rate limit, approval and log as every other request. */
  send(req: OutgoingRequest, type: string): Promise<Served>
  /** Fetches a script or style from a host the user listed as a page resource. */
  asset(url: string): Promise<Served>
  isAsset(url: string): boolean
  /** True while the user is deciding, so that waiting for them is not treated as a slow page. */
  waiting(): boolean
}

const SKIP = new Set(['image', 'media', 'font', 'ping', 'cspviolationreport', 'texttrack', 'manifest'])
const DROP_REQUEST = new Set(['host', 'connection', 'content-length', 'accept-encoding', 'cookie', 'upgrade', 'te', 'expect', 'transfer-encoding', 'keep-alive'])
const DROP_RESPONSE = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive', 'strict-transport-security'])
/** Nothing listens here. The page has no network of its own, so what is not intercepted cannot leave. */
const DEAD_PROXY = 'http://127.0.0.1:1'
const SETTLE_MS = 45_000

const siteOf = (url: string) => {
  if (!URL.canParse(url)) return url
  const host = new URL(url).hostname
  return isIP(host.replace(/^\[|\]$/g, '')) ? host : getDomain(host, { allowPrivateDomains: true }) ?? host
}

export class GuardedBrowser {
  readonly requestIds: number[] = []
  readonly notes: string[] = []
  private inflight = 0
  private lastActivity = 0
  private cache = new Map<string, NonNullable<Served>>()
  private browser: Browser
  private context: BrowserContext
  private hooks: BrowserHooks
  private page!: Page

  private constructor(browser: Browser, context: BrowserContext, hooks: BrowserHooks) {
    this.browser = browser
    this.context = context
    this.hooks = hooks
  }

  static async launch(hooks: BrowserHooks): Promise<GuardedBrowser> {
    const options = {
      headless: true,
      proxy: { server: DEAD_PROXY, bypass: '<-loopback>' },
      // Headless Edge obeys the first WebRTC flag and ignores the second. Other builds do the reverse.
      args: ['--webrtc-ip-handling-policy=disable_non_proxied_udp', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-quic', '--disable-background-networking'],
    }
    let browser: Browser | undefined
    for (const channel of ['msedge', 'chrome'])
      browser ??= await chromium.launch({ ...options, channel }).catch(() => undefined)
    if (!browser) throw new Error('No browser could be started. Install Microsoft Edge or Google Chrome.')
    const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false, viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: false })
    const b = new GuardedBrowser(browser, context, hooks)
    await context.route('**/*', (route) => b.handle(route))
    await context.routeWebSocket(/.*/, (ws) => {
      b.notes.push(`WebSocket to ${ws.url()} was blocked. WebSockets are not supported yet.`)
      void ws.close()
    })
    context.on('page', (p) => b.adopt(p))
    b.page = await context.newPage()
    return b
  }

  private adopt(page: Page) {
    this.page = page
    page.on('dialog', (d) => {
      this.notes.push(`The page opened a ${d.type()} dialog: ${JSON.stringify(d.message().slice(0, 500))}`)
      void d.dismiss().catch(() => {})
    })
    page.on('pageerror', (e) => this.notes.push(`Page error: ${e.message.slice(0, 300)}`))
    page.on('close', () => {
      const left = this.context.pages().at(-1)
      if (this.page === page && left) this.page = left
    })
  }

  /** Page cookies the way a browser would attach them, since intercepted requests arrive without them. */
  private async cookies(url: string, from: string, navigation: boolean, method: string) {
    const sameSite = siteOf(url) === siteOf(from) || !/^https?:/.test(from)
    const list = await this.context.cookies(url)
    return list
      .filter((c) => sameSite || c.sameSite === 'None' || (navigation && c.sameSite === 'Lax' && ['GET', 'HEAD'].includes(method)))
      .map((c) => `${c.name}=${c.value}`).join('; ')
  }

  /** For using the session of the current page in direct requests. */
  async cookieHeader() {
    return /^https?:/.test(this.page.url()) ? this.cookies(this.page.url(), this.page.url(), true, 'GET') : ''
  }

  private async handle(route: Route) {
    this.inflight++
    try {
      const request = route.request()
      const type = request.resourceType()
      if (SKIP.has(type)) return await route.abort()
      const url = request.url()
      const navigation = request.isNavigationRequest()
      const cacheable = request.method() === 'GET' && (type === 'script' || type === 'stylesheet')
      const cached = cacheable && this.cache.get(url)
      if (cached) return await this.fulfill(route, cached)

      if (cacheable && this.hooks.isAsset(url)) {
        const served = await this.hooks.asset(url)
        if (!served) return await route.abort('blockedbyclient')
        this.cache.set(url, served)
        return await this.fulfill(route, served)
      }

      const data = request.postDataBuffer()
      const body = data?.toString('utf8')
      if (data && !Buffer.from(body!, 'utf8').equals(data)) {
        this.notes.push(`${request.method()} ${url} was not sent, because binary bodies are not supported in the browser`)
        return await route.abort('blockedbyclient')
      }
      const base = Object.fromEntries(Object.entries(request.headers()).filter(([k]) => !DROP_REQUEST.has(k) && !k.startsWith(':') && !k.startsWith('proxy-')))
      let from = ''
      try {
        from = navigation ? this.page.url() : request.frame().url()
      } catch {}

      let req: OutgoingRequest = { method: request.method() as Method, url, headers: base, ...(body && { body }) }
      for (let hop = 0; hop < 6; hop++) {
        const cookie = await this.cookies(req.url, from, navigation, req.method)
        const served = await this.hooks.send({ ...req, headers: { ...req.headers, ...(cookie && { cookie }) } }, type)
        if (!served) return await route.abort('blockedbyclient')
        if (served.id) this.requestIds.push(served.id)
        const location = served.headers.location
        if (![301, 302, 303, 307, 308].includes(served.status) || !location || !URL.canParse(location, req.url)) {
          if (cacheable && served.status === 200) this.cache.set(url, served)
          return await this.fulfill(route, served)
        }
        const next = new URL(location, req.url)
        const keepsMethod = served.status >= 307 && req.method !== 'GET'
        if (navigation) {
          if (keepsMethod) {
            this.notes.push(`A ${served.status} redirect of a ${req.method} to ${next.href} was not followed`)
            return await route.abort('blockedbyclient')
          }
          // The browser would follow a real redirect outside this handler. This page makes the next hop a new, checked navigation.
          return await route.fulfill({
            status: 200,
            headers: { 'content-type': 'text/html', ...(served.headers['set-cookie'] && { 'set-cookie': served.headers['set-cookie'] }) },
            body: `<!doctype html><html data-marsad-redirect><script>location.replace(${JSON.stringify(next.href).replace(/</g, '\\u003c')})</script></html>`,
          })
        }
        const headers = { ...req.headers }
        if (next.origin !== new URL(req.url).origin) delete headers.authorization
        req = { method: keepsMethod ? req.method : 'GET', url: next.href, headers, ...(keepsMethod && req.body && { body: req.body }) }
      }
      return await route.abort('blockedbyclient')
    } catch {
      // The hunt ended or the page moved on while this was pending.
      await route.abort().catch(() => {})
    } finally {
      this.inflight--
      this.lastActivity = Date.now()
    }
  }

  private fulfill(route: Route, s: NonNullable<Served>) {
    const headers = Object.fromEntries(Object.entries(s.headers).filter(([k]) => !DROP_RESPONSE.has(k)))
    return route.fulfill({ status: s.status, headers, body: s.raw })
  }

  /** Waits until the page has loaded, redirects are done and no request has been pending for a moment. */
  private async settle() {
    let left = SETTLE_MS
    let last = Date.now()
    this.lastActivity = Date.now()
    while (left > 0) {
      await new Promise((r) => setTimeout(r, 100))
      const t = Date.now()
      if (!this.hooks.waiting()) left -= t - last
      last = t
      if (!this.browser.isConnected()) throw new Error('The browser was closed')
      if (this.inflight || t - this.lastActivity < 500) continue
      const ready = await Promise.race([
        this.page.evaluate(`document.readyState === 'complete' && !document.documentElement.hasAttribute('data-marsad-redirect')`).catch(() => false),
        new Promise((r) => setTimeout(r, 3000, false)),
      ])
      if (ready) return
    }
    this.notes.push('The page was still loading after 45 seconds')
  }

  async open(url: string) {
    // Resolves when the first response arrives. Blocked pages reject, and the reason is already in the hook's report.
    await this.page.goto(url, { waitUntil: 'commit', timeout: 0 }).catch((e: Error) => {
      if (!/ERR_BLOCKED_BY_CLIENT|ERR_ABORTED|interrupted by another/.test(e.message)) throw e
      this.notes.push(`${url} did not open`)
    })
    await this.settle()
  }

  private at(ref: string) {
    if (!/^[a-z]*\d*e\d+$/i.test(ref)) throw new Error('ref must be one from the last page snapshot, such as e12')
    return this.page.locator(`aria-ref=${ref}`)
  }

  async click(ref: string) {
    await this.at(ref).click({ timeout: 10_000, noWaitAfter: true })
    await this.settle()
  }

  async type(ref: string, text: string, submit: boolean) {
    const target = this.at(ref)
    await target.fill(text, { timeout: 10_000 })
    if (submit) await target.press('Enter', { timeout: 10_000, noWaitAfter: true })
    await this.settle()
  }

  async select(ref: string, value: string) {
    await this.at(ref).selectOption(value, { timeout: 10_000, noWaitAfter: true })
    await this.settle()
  }

  async evaluate(script: string): Promise<string> {
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('The script did not finish within 15 seconds')), 15_000).unref())
    const value = await Promise.race([this.page.evaluate(script), timeout])
    await this.settle()
    return JSON.stringify(value) ?? 'undefined'
  }

  async session(): Promise<string> {
    return JSON.stringify(await this.context.storageState())
  }

  /** Replaces the cookies and storage of the browser. Returns the cookies for a page as a header value. */
  async useSession(saved: string, url: string): Promise<string> {
    await this.context.setStorageState(JSON.parse(saved))
    return this.cookies(url, url, true, 'GET')
  }

  url() {
    return this.page.url()
  }

  async snapshot(): Promise<string> {
    const [title, tree] = await Promise.all([this.page.title(), this.page.ariaSnapshot({ mode: 'ai', timeout: 10_000 })])
    return `Title: ${title}\n${tree}`
  }

  screenshot() {
    return this.page.screenshot({ type: 'jpeg', quality: 60, timeout: 10_000 })
  }

  async close() {
    await this.browser.close().catch(() => {})
  }
}
