import { get } from '@/lib/db.ts'
import { handle } from '@/lib/api.ts'

export const dynamic = 'force-dynamic'
export const GET = () =>
  handle(() => get(`SELECT
    (SELECT COUNT(*) FROM hunts WHERE status IN ('running', 'waiting', 'queued')) AS active,
    (SELECT COUNT(*) FROM approvals WHERE status = 'pending') AS approvals,
    (SELECT MIN(hunt_id) FROM approvals WHERE status = 'pending') AS approvalHunt,
    (SELECT COALESCE(MAX(id), 0) FROM events WHERE type IN ('status', 'finding', 'verdict', 'memory', 'helpers_done')) AS version`))
