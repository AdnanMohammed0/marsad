import { handle, httpUrl, oneOf, required, text } from '@/lib/api.ts'
import { insert, now } from '@/lib/db.ts'
import { seal } from '@/lib/secrets.ts'

export const POST = (request: Request) =>
  handle(async () => {
    const b = await request.json()
    const kind = oneOf(b.kind, 'Type', ['stdio', 'http'])
    const name = required(b.name, 'Name', 20)
    if (!/^[\w-]+$/.test(name)) throw new Error('Use letters, digits, - and _ in the name')
    const secrets: Record<string, string> = {}
    for (const line of text(b.secrets ?? '', kind === 'stdio' ? 'Environment' : 'Headers').split('\n').map((l) => l.trim()).filter(Boolean)) {
      const i = line.indexOf(kind === 'stdio' ? '=' : ':')
      if (i < 1) throw new Error(kind === 'stdio' ? 'Write environment variables as NAME=value' : 'Write headers as "Name: value"')
      secrets[line.slice(0, i).trim()] = line.slice(i + 1).trim()
    }
    return {
      id: insert('mcp_servers', {
        name, kind,
        command: kind === 'stdio' ? required(b.command, 'Command', 1000) : '',
        args: JSON.stringify(kind === 'stdio' ? text(b.args ?? '', 'Arguments').split('\n').map((l) => l.trim()).filter(Boolean) : []),
        url: kind === 'http' ? httpUrl(required(b.url, 'URL', 2000), 'URL') : '',
        secrets_enc: Object.keys(secrets).length ? seal(JSON.stringify(secrets)) : null,
        created_at: now(),
      }),
    }
  })
