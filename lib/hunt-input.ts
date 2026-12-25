import { number, oneOf, required, text } from './api.ts'
import { get } from './db.ts'
import type { NewHunt } from './engine.ts'
import { assertReady } from './providers.ts'
import { PROVIDERS } from './types.ts'

/** Shared by hunts started now and by schedules. */
export function huntInput(b: any): NewHunt {
  const provider = oneOf(b.provider, 'Provider', PROVIDERS.map((p) => p.id))
  assertReady(provider)
  const mcp: unknown[] = Array.isArray(b.mcp) ? b.mcp : []
  if (!mcp.every((id) => Number.isInteger(id) && get('SELECT id FROM mcp_servers WHERE id = ?', id as number))) throw new Error('MCP server not found')
  return {
    program_id: number(b.program_id, 'Program', 1, Number.MAX_SAFE_INTEGER),
    target: new URL(required(b.target, 'Target', 2000)).href,
    objective: text(b.objective ?? '', 'Objective'),
    provider,
    model: required(b.model, 'Model', 200),
    effort: oneOf(b.effort, 'Reasoning', ['default', 'low', 'medium', 'high']),
    approval_mode: oneOf(b.approval_mode, 'Approval', ['writes', 'all', 'turbo']),
    max_steps: number(b.max_steps, 'Steps', 1, 500),
    max_requests: number(b.max_requests, 'Requests', 1, 5000),
    max_minutes: number(b.max_minutes, 'Minutes', 1, 720),
    max_tokens: number(b.max_tokens, 'Tokens', 10_000, 50_000_000),
    auto_verify: b.auto_verify ? 1 : 0,
    helpers: b.helpers ? 1 : 0,
    mcp: JSON.stringify(mcp),
  }
}
