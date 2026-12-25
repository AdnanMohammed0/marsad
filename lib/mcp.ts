import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { dataDir } from './db.ts'
import type { ToolDef } from './providers.ts'
import { open } from './secrets.ts'
import type { McpServer } from './types.ts'

export type McpTool = ToolDef & { server: string; remote: string; auto: boolean }
export type McpLink = {
  tools: McpTool[]
  call(tool: McpTool, input: Record<string, unknown>, signal: AbortSignal): Promise<{ content: string; isError: boolean }>
  close(): Promise<void>
}

async function connect(s: McpServer, signal: AbortSignal) {
  const secrets: Record<string, string> = s.secrets_enc ? JSON.parse(open(s.secrets_enc)) : {}
  const cwd = path.join(dataDir(), 'mcp')
  fs.mkdirSync(cwd, { recursive: true })
  const client = new Client({ name: 'marsad', version: '0.2.0' })
  const transport = s.kind === 'stdio'
    // Only the basic environment is passed on, so API keys set for this app do not leak to the server.
    ? new StdioClientTransport({ command: s.command, args: JSON.parse(s.args), env: { ...getDefaultEnvironment(), ...secrets }, cwd, stderr: 'ignore' })
    : new StreamableHTTPClientTransport(new URL(s.url), { requestInit: { headers: secrets } })
  try {
    await client.connect(transport, { timeout: 60_000, signal })
    return client
  } catch (e) {
    await client.close().catch(() => {})
    throw new Error(`MCP server "${s.name}" did not start: ${e instanceof Error ? e.message : e}`)
  }
}

/** Model APIs accept at most 64 characters, and Claude Code adds a prefix of its own. */
function toolName(server: string, tool: string) {
  const name = `${server}_${tool}`.replace(/[^\w-]/g, '_')
  return name.length <= 48 ? name : `${name.slice(0, 39)}_${crypto.createHash('sha256').update(name).digest('hex').slice(0, 8)}`
}

export async function openMcp(servers: McpServer[], signal: AbortSignal): Promise<McpLink> {
  const clients = new Map<string, Client>()
  const close = async () => { await Promise.allSettled([...clients.values()].map((c) => c.close())) }
  const tools: McpTool[] = []
  try {
    for (const s of servers) {
      const client = await connect(s, signal)
      clients.set(s.name, client)
      const auto = new Set<string>(JSON.parse(s.auto_tools))
      let cursor: string | undefined
      do {
        const page = await client.listTools({ cursor }, { signal })
        for (const t of page.tools)
          tools.push({ name: toolName(s.name, t.name), description: (t.description ?? t.name).slice(0, 2000), parameters: t.inputSchema as ToolDef['parameters'], external: true, server: s.name, remote: t.name, auto: auto.has(t.name) })
        cursor = page.nextCursor
      } while (cursor)
    }
  } catch (e) {
    await close()
    throw e
  }
  return {
    tools,
    close,
    async call(tool, input, callSignal) {
      const r = await clients.get(tool.server)!.callTool({ name: tool.remote, arguments: input }, undefined, { signal: callSignal, timeout: 300_000 })
      const parts = (r.content ?? []) as { type: string; text?: string }[]
      return { content: parts.map((p) => (p.type === 'text' ? p.text : `[${p.type}]`)).join('\n') || JSON.stringify(r.structuredContent ?? null), isError: r.isError === true }
    },
  }
}
