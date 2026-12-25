import { all } from './db.ts'
import { SEVERITIES, type Finding, type HttpLog } from './types.ts'

const SECRET = /^(authorization|cookie|set-cookie|x-api-key|x-auth-token|x-csrf-token)$/i

export function headerLines(json: string | null): string {
  return Object.entries(JSON.parse(json ?? '{}') as Record<string, string>)
    .map(([k, v]) => `${k}: ${SECRET.test(k) ? '[redacted]' : v}`).join('\n')
}

export function evidenceOf(f: Finding): HttpLog[] {
  const ids: number[] = JSON.parse(f.evidence)
  return all<HttpLog>(`SELECT * FROM http_log WHERE hunt_id = ? AND id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, f.hunt_id, ...ids)
}

/** A fence longer than any run of backticks inside, so a response cannot break out of its block. */
function fenced(text: string): string {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((r) => r.length))
  const fence = '`'.repeat(longest + 1)
  return `${fence}http\n${text}\n${fence}`
}

export function markdown(f: Finding): string {
  const evidence = evidenceOf(f).map((r) =>
    `### Request ${r.id}\n\n` +
    fenced(`${r.method} ${r.url}\n${headerLines(r.req_headers)}${r.req_body ? `\n\n${r.req_body}` : ''}`) + '\n\n' +
    fenced(`${r.status}\n${headerLines(r.res_headers)}\n\n${(r.res_body ?? '').slice(0, 3000)}`))
  return `# ${f.title}

- Severity: ${SEVERITIES.find((s) => s.id === f.severity)!.label} (CVSS ${f.cvss.toFixed(1)})
- Weakness: ${f.weakness}
- Affected: ${f.endpoint}
- Review status: ${f.status}

## Description

${f.description}

## Impact

${f.impact}

## Steps to reproduce

${f.reproduction}

## Evidence

${evidence.join('\n\n')}
`
}
