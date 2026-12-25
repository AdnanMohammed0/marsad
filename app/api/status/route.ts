import { all, get } from '@/lib/db.ts'
import { handle } from '@/lib/api.ts'

export const dynamic = 'force-dynamic'
export const GET = () =>
  handle(() => ({
    ...get<{ review: number; version: number }>(`SELECT
      (SELECT COUNT(*) FROM findings WHERE status = 'unverified') AS review,
      (SELECT COALESCE(MAX(id), 0) FROM events WHERE type IN ('status', 'finding', 'verdict', 'memory', 'helpers_done')) AS version`),
    live: all(`SELECT id, target, status, kind, requests, max_requests FROM hunts WHERE status IN ('running', 'waiting', 'queued') ORDER BY id`),
    // Kept short: enough to announce how the hunts ended that were live at the last look.
    ended: all(`SELECT id, target, status FROM hunts WHERE status IN ('completed', 'failed', 'stopped') AND kind != 'sub' ORDER BY ended_at DESC LIMIT 10`),
  }))
