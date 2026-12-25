/** A small MCP server for the tests. */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'

const server = new McpServer({ name: 'fixture', version: '1.0.0' })
server.registerTool('add', { description: 'Add two numbers', inputSchema: { a: z.number(), b: z.number() } }, async ({ a, b }) => ({ content: [{ type: 'text', text: String(a + b) }] }))
server.registerTool('env', { description: 'List environment names' }, async () => ({ content: [{ type: 'text', text: JSON.stringify({ pid: process.pid, names: Object.keys(process.env), given: process.env.GIVEN }) }] }))
await server.connect(new StdioServerTransport())
