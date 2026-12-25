import { BlockList, isIP } from 'node:net'
import { getPublicSuffix } from 'tldts'

/** The port this app listens on. The agent may never call its own control panel. */
export const APP_PORT = Number(process.env.PORT ?? 3210)

export type Rule = {
  raw: string
  scheme?: 'http' | 'https'
  host: string
  wildcard: boolean
  port?: number
  path?: string
}

export type Verdict = { allowed: true; rule: string; allowPrivate: boolean } | { allowed: false; reason: string }

/**
 * Rule syntax: [http(s)://]host[:port][/path-prefix], where host may start with "*.".
 * "*.example.com" covers subdomains only; list "example.com" separately.
 */
export function parseRule(input: string): Rule {
  const raw = input.trim()
  const m = /^(?:(https?):\/\/)?(\*\.)?(\[[0-9a-f:.]+\]|[^/:?#@\s*]+)(?::(\d{1,5}))?(\/[^?#\s]*)?$/i.exec(raw)
  if (!m) throw new Error(`Invalid scope rule: "${raw}"`)
  const [, scheme, star, hostRaw, portRaw, path] = m
  let host: string
  try {
    host = normalizeHost(new URL(`http://${hostRaw}`).hostname)
  } catch {
    throw new Error(`Invalid host in scope rule: "${raw}"`)
  }
  const port = portRaw ? Number(portRaw) : undefined
  if (port !== undefined && (port < 1 || port > 65535)) throw new Error(`Invalid port in scope rule: "${raw}"`)
  if (star) {
    if (isIP(bare(host))) throw new Error(`Wildcards do not work with IP addresses: "${raw}"`)
    if (!host.includes('.') || getPublicSuffix(host, { allowPrivateDomains: true }) === host)
      throw new Error(`Wildcard is too broad: "${raw}"`)
  } else if (!isIP(bare(host)) && host !== 'localhost' && !host.includes('.')) {
    throw new Error(`Host must be a full domain name: "${raw}"`)
  }
  return {
    raw,
    scheme: scheme?.toLowerCase() as Rule['scheme'],
    host,
    wildcard: Boolean(star),
    port,
    path: path && path !== '/' ? new URL(`http://x${path}`).pathname : undefined,
  }
}

export function parseRules(lines: string[]): Rule[] {
  return lines.map((l) => l.trim()).filter(Boolean).map(parseRule)
}

const bare = (host: string) => host.replace(/^\[|\]$/g, '')
const normalizeHost = (host: string) => host.toLowerCase().replace(/\.+$/, '')
const effectivePort = (u: URL) => Number(u.port || (u.protocol === 'https:' ? 443 : 80))

/** Every way a server might read this path, so an encoded form cannot dodge a rule. */
function pathForms(pathname: string): string[] {
  const forms = new Set([pathname])
  let current = pathname
  for (let i = 0; i < 4; i++) {
    let decoded: string
    try {
      decoded = decodeURIComponent(current)
    } catch {
      break
    }
    const normal = new URL('http://x/' + decoded.replace(/^[/\\]+/, '').replace(/[?#]/g, encodeURIComponent)).pathname
      .replace(/\/{2,}/g, '/')
    forms.add(normal)
    if (decoded === current) break
    current = decoded
  }
  return [...forms]
}

const underPrefix = (path: string, prefix: string) => {
  const p = prefix.replace(/\/+$/, '')
  return path === p || path.startsWith(p + '/')
}

const hostMatches = (rule: Rule, host: string) =>
  rule.wildcard ? host.endsWith('.' + rule.host) : host === rule.host

function inRuleMatches(rule: Rule, u: URL, host: string): boolean {
  if (!hostMatches(rule, host)) return false
  if (rule.scheme && u.protocol !== rule.scheme + ':') return false
  const port = effectivePort(u)
  // Without an explicit port only the scheme's default port is in scope.
  if (rule.port !== undefined ? port !== rule.port : u.port !== '') return false
  return !rule.path || pathForms(u.pathname).every((p) => underPrefix(p, rule.path!))
}

function outRuleMatches(rule: Rule, u: URL, host: string): boolean {
  // An exclusion is read broadly: "*.x.com" excludes x.com too, and scheme is ignored.
  if (!hostMatches(rule, host) && !(rule.wildcard && host === rule.host)) return false
  if (rule.port !== undefined && effectivePort(u) !== rule.port) return false
  return !rule.path || pathForms(u.pathname).some((p) => underPrefix(p.toLowerCase(), rule.path!.toLowerCase()))
}

/** The only place that decides whether a URL may be contacted. Denies by default. */
export function checkScope(url: string, inScope: Rule[], outScope: Rule[]): Verdict {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return { allowed: false, reason: 'Not a valid absolute URL' }
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:')
    return { allowed: false, reason: `Protocol ${u.protocol} is not allowed` }
  if (u.username || u.password) return { allowed: false, reason: 'Credentials in the URL are not allowed' }
  const host = normalizeHost(u.hostname)
  if (isLoopbackName(host) && effectivePort(u) === APP_PORT)
    return { allowed: false, reason: 'This is the control panel itself' }
  const excluded = outScope.find((r) => outRuleMatches(r, u, host))
  if (excluded) return { allowed: false, reason: `Excluded by out-of-scope rule "${excluded.raw}"` }
  const rule = inScope.find((r) => inRuleMatches(r, u, host))
  if (!rule) return { allowed: false, reason: `${u.origin} matches no in-scope rule` }
  const allowPrivate = !rule.wildcard && (rule.host === 'localhost' || isIP(bare(rule.host)) !== 0)
  return { allowed: true, rule: rule.raw, allowPrivate }
}

const isLoopbackName = (host: string) =>
  host === 'localhost' || host.endsWith('.localhost') || /^127\./.test(host) || host === '0.0.0.0' ||
  host === '[::1]' || host === '[::]' || host.startsWith('[::ffff:7f')

const linkLocal = new BlockList()
linkLocal.addSubnet('169.254.0.0', 16)
linkLocal.addSubnet('fe80::', 10, 'ipv6')
linkLocal.addAddress('fd00:ec2::254', 'ipv6')

const internal = new BlockList()
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) internal.addSubnet(net, bits)
for (const [net, bits] of [['::', 127], ['fc00::', 7], ['ff00::', 8], ['64:ff9b::', 96]] as const)
  internal.addSubnet(net, bits, 'ipv6')

/** Checked against the address actually connected to, so DNS cannot point a public name inward. */
export function checkAddress(address: string, allowPrivate: boolean): string | null {
  const ip = bare(address)
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1]
  const addr = mapped ?? ip
  const family = isIP(addr) === 6 ? 'ipv6' : 'ipv4'
  if (!isIP(addr)) return `Not an IP address: ${address}`
  if (linkLocal.check(addr, family)) return `${addr} is a link-local or cloud metadata address`
  if (!allowPrivate && internal.check(addr, family)) return `${addr} is a private address`
  return null
}
