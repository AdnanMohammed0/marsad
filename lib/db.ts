import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS programs (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, platform TEXT NOT NULL, policy_url TEXT NOT NULL,
  notes TEXT NOT NULL, in_scope TEXT NOT NULL, out_scope TEXT NOT NULL, rps REAL NOT NULL,
  ident_headers TEXT NOT NULL, automation_confirmed_at TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS hunts (
  id INTEGER PRIMARY KEY, program_id INTEGER NOT NULL REFERENCES programs(id), target TEXT NOT NULL,
  objective TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, effort TEXT NOT NULL,
  approval_mode TEXT NOT NULL, max_steps INTEGER NOT NULL, max_requests INTEGER NOT NULL,
  max_minutes INTEGER NOT NULL, max_tokens INTEGER NOT NULL, status TEXT NOT NULL,
  steps INTEGER NOT NULL DEFAULT 0, requests INTEGER NOT NULL DEFAULT 0, blocked INTEGER NOT NULL DEFAULT 0,
  tokens_in INTEGER NOT NULL DEFAULT 0, tokens_out INTEGER NOT NULL DEFAULT 0, cost REAL,
  plan TEXT NOT NULL DEFAULT '[]', summary TEXT, reason TEXT,
  created_at TEXT NOT NULL, started_at TEXT, ended_at TEXT);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, hunt_id INTEGER NOT NULL REFERENCES hunts(id), type TEXT NOT NULL,
  data TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS events_hunt ON events(hunt_id, id);
CREATE TABLE IF NOT EXISTS http_log (
  id INTEGER PRIMARY KEY, hunt_id INTEGER NOT NULL REFERENCES hunts(id), method TEXT NOT NULL, url TEXT NOT NULL,
  req_headers TEXT NOT NULL, req_body TEXT, status INTEGER, res_headers TEXT, res_body TEXT,
  duration_ms INTEGER, error TEXT, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS http_hunt ON http_log(hunt_id, id);
CREATE TABLE IF NOT EXISTS findings (
  id INTEGER PRIMARY KEY, hunt_id INTEGER NOT NULL REFERENCES hunts(id), program_id INTEGER NOT NULL,
  title TEXT NOT NULL, severity TEXT NOT NULL, cvss REAL NOT NULL, weakness TEXT NOT NULL, endpoint TEXT NOT NULL,
  description TEXT NOT NULL, impact TEXT NOT NULL, reproduction TEXT NOT NULL, evidence TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unverified', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS approvals (
  id INTEGER PRIMARY KEY, hunt_id INTEGER NOT NULL REFERENCES hunts(id), request TEXT NOT NULL,
  why TEXT NOT NULL, purpose TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL, decided_at TEXT);
CREATE TABLE IF NOT EXISTS providers (
  id TEXT PRIMARY KEY, base_url TEXT, key_enc TEXT, model TEXT NOT NULL DEFAULT '',
  price_in REAL, price_out REAL);
`

/** Each entry runs once, in order. Add new ones at the end and never change one that has shipped. */
const MIGRATIONS = [
  `ALTER TABLE hunts ADD COLUMN kind TEXT NOT NULL DEFAULT 'hunt';
   ALTER TABLE hunts ADD COLUMN finding_id INTEGER;
   ALTER TABLE hunts ADD COLUMN auto_verify INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE hunts ADD COLUMN mcp TEXT NOT NULL DEFAULT '[]';
   ALTER TABLE findings ADD COLUMN verdict TEXT;
   ALTER TABLE findings ADD COLUMN verdict_note TEXT;
   ALTER TABLE findings ADD COLUMN verdict_hunt_id INTEGER;
   ALTER TABLE programs ADD COLUMN asset_hosts TEXT NOT NULL DEFAULT '';
   ALTER TABLE http_log ADD COLUMN source TEXT NOT NULL DEFAULT 'agent';
   CREATE TABLE skills (name TEXT PRIMARY KEY, enabled INTEGER NOT NULL);
   CREATE TABLE mcp_servers (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, command TEXT NOT NULL,
     args TEXT NOT NULL, url TEXT NOT NULL, secrets_enc TEXT, auto_tools TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL);
   CREATE TABLE shots (id INTEGER PRIMARY KEY, hunt_id INTEGER NOT NULL REFERENCES hunts(id), url TEXT NOT NULL, created_at TEXT NOT NULL);
   CREATE TABLE repeats (id INTEGER PRIMARY KEY, program_id INTEGER NOT NULL REFERENCES programs(id), method TEXT NOT NULL, url TEXT NOT NULL,
     req_headers TEXT NOT NULL, req_body TEXT, status INTEGER, res_headers TEXT, res_body TEXT, duration_ms INTEGER, error TEXT, created_at TEXT NOT NULL);`,
  `ALTER TABLE hunts ADD COLUMN parent_id INTEGER;
   ALTER TABLE hunts ADD COLUMN role TEXT NOT NULL DEFAULT '';
   ALTER TABLE hunts ADD COLUMN helpers INTEGER NOT NULL DEFAULT 0;
   CREATE TABLE memories (id INTEGER PRIMARY KEY, program_id INTEGER NOT NULL, hunt_id INTEGER NOT NULL, kind TEXT NOT NULL,
     subject TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(program_id, kind, subject));
   CREATE TABLE schedules (id INTEGER PRIMARY KEY, name TEXT NOT NULL, hunt TEXT NOT NULL, weekday INTEGER, time TEXT NOT NULL,
     enabled INTEGER NOT NULL DEFAULT 1, next_run TEXT NOT NULL, last_hunt_id INTEGER, last_note TEXT, created_at TEXT NOT NULL);
   CREATE TABLE telegram (id INTEGER PRIMARY KEY CHECK (id = 1), token_enc TEXT NOT NULL, bot TEXT NOT NULL, code TEXT, code_until TEXT,
     chat_id INTEGER, chat_name TEXT, error TEXT);`,
  `ALTER TABLE programs ADD COLUMN accounts_allowed INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE programs ADD COLUMN account_email TEXT NOT NULL DEFAULT '';
   ALTER TABLE http_log ADD COLUMN auto INTEGER NOT NULL DEFAULT 0;
   CREATE TABLE accounts (id INTEGER PRIMARY KEY, program_id INTEGER NOT NULL, hunt_id INTEGER, label TEXT NOT NULL, username TEXT NOT NULL,
     email TEXT NOT NULL, secret_enc TEXT NOT NULL, status TEXT NOT NULL, note TEXT NOT NULL, created_at TEXT NOT NULL);`,
  `ALTER TABLE hunts ADD COLUMN allowance TEXT;`,
  `ALTER TABLE hunts ADD COLUMN keep_until TEXT;
   ALTER TABLE hunts ADD COLUMN keep_next TEXT;
   ALTER TABLE hunts ADD COLUMN keep_per_day INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE hunts ADD COLUMN keep_round INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE hunts ADD COLUMN keep_quiet INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE hunts ADD COLUMN keep_fails INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE hunts ADD COLUMN keep_note TEXT;`,
  `ALTER TABLE accounts ADD COLUMN session_enc TEXT;
   ALTER TABLE accounts ADD COLUMN session_at TEXT;
   CREATE TABLE coverage (id INTEGER PRIMARY KEY, program_id INTEGER NOT NULL, hunt_id INTEGER NOT NULL, origin TEXT NOT NULL, path TEXT NOT NULL,
     method TEXT NOT NULL, check_id TEXT NOT NULL, result TEXT NOT NULL, note TEXT NOT NULL, evidence TEXT NOT NULL, first_at TEXT NOT NULL, created_at TEXT NOT NULL,
     UNIQUE(program_id, origin, path, method, check_id));
   CREATE TABLE scripts (id INTEGER PRIMARY KEY, program_id INTEGER NOT NULL, key TEXT NOT NULL, hash TEXT NOT NULL, routes TEXT NOT NULL, seen_at TEXT NOT NULL, UNIQUE(program_id, key));
   CREATE TABLE changes (id INTEGER PRIMARY KEY, program_id INTEGER NOT NULL, script TEXT NOT NULL, routes TEXT NOT NULL, created_at TEXT NOT NULL, handled_at TEXT);`,
]

export const dataDir = () => path.resolve(/* turbopackIgnore: true */ process.env.MARSAD_DATA_DIR ?? 'data')

const g = globalThis as { __marsadDb?: DatabaseSync }

export function db(): DatabaseSync {
  if (g.__marsadDb) return g.__marsadDb
  fs.mkdirSync(dataDir(), { recursive: true })
  const d = new DatabaseSync(path.join(dataDir(), 'marsad.db'))
  d.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
  d.exec(SCHEMA)
  const { user_version: version } = d.prepare('PRAGMA user_version').get() as { user_version: number }
  MIGRATIONS.slice(version).forEach((sql, i) => d.exec(`BEGIN; ${sql} PRAGMA user_version = ${version + i + 1}; COMMIT;`))
  // Hunts live in this process. Whatever was active when it last ended cannot be running now.
  const now = new Date().toISOString()
  d.prepare(`UPDATE hunts SET status = 'stopped', reason = 'The app was closed during the hunt', ended_at = ?
    WHERE status IN ('queued', 'running', 'waiting')`).run(now)
  d.prepare(`UPDATE approvals SET status = 'expired', decided_at = ? WHERE status = 'pending'`).run(now)
  return (g.__marsadDb = d)
}

type Param = string | number | null
export const all = <T>(sql: string, ...p: Param[]) => db().prepare(sql).all(...p).map((r) => ({ ...r })) as T[]
export const get = <T>(sql: string, ...p: Param[]) => all<T>(sql, ...p)[0] as T | undefined
export const run = (sql: string, ...p: Param[]) => db().prepare(sql).run(...p)
export function insert(table: string, row: Record<string, Param>): number {
  const keys = Object.keys(row)
  const r = run(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...Object.values(row))
  return Number(r.lastInsertRowid)
}
export const now = () => new Date().toISOString()
