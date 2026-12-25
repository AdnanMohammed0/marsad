import { all, now, run } from './db.ts'
import type { Memory } from './types.ts'

const MAX_PER_PROGRAM = 300

export function remember(programId: number, huntId: number, kind: Memory['kind'], subject: string, text: string) {
  run(`INSERT INTO memories (program_id, hunt_id, kind, subject, text, created_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(program_id, kind, subject) DO UPDATE SET text = excluded.text, hunt_id = excluded.hunt_id, created_at = excluded.created_at`,
    programId, huntId, kind, subject.trim().slice(0, 300), text.trim().slice(0, 800), now())
  run('DELETE FROM memories WHERE program_id = ?1 AND id NOT IN (SELECT id FROM memories WHERE program_id = ?1 ORDER BY created_at DESC, id DESC LIMIT ?2)', programId, MAX_PER_PROGRAM)
}

/** Newest first within the size limit. */
export function memoryText(programId: number, max = 8000): string {
  let text = ''
  for (const m of all<Memory>('SELECT * FROM memories WHERE program_id = ? ORDER BY created_at DESC, id DESC', programId)) {
    const line = `- [${m.kind}, hunt ${m.hunt_id}, ${m.created_at.slice(0, 10)}] ${m.subject}: ${m.text}\n`
    if (text.length + line.length > max) break
    text += line
  }
  // A note must not be able to close the block it is shown in.
  return text.replaceAll('<', '‹')
}
