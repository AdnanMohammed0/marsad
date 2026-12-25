export type HuntStatus = 'queued' | 'running' | 'waiting' | 'completed' | 'failed' | 'stopped'
export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info'
export type ProviderId = 'anthropic' | 'openai' | 'deepseek' | 'openrouter' | 'custom' | 'claude-code'

export type Program = {
  id: number; name: string; platform: string; policy_url: string; notes: string; in_scope: string; out_scope: string
  rps: number; ident_headers: string; asset_hosts: string; automation_confirmed_at: string | null; created_at: string
  accounts_allowed: number; account_email: string
}
/** Made for testing only. hunt_id is null when the user added it. */
export type Account = {
  id: number; program_id: number; hunt_id: number | null; label: string; username: string; email: string; secret_enc: string
  status: 'new' | 'working' | 'rejected'; note: string; created_at: string
  /** The browser's cookies and storage while signed in, encrypted. */
  session_enc: string | null; session_at: string | null
}
/** The result of one kind of check on one endpoint. */
export type Coverage = {
  id: number; program_id: number; hunt_id: number; origin: string; path: string; method: string
  check_id: 'access' | 'logic' | 'input' | 'session' | 'api' | 'client'; result: 'clean' | 'finding' | 'inconclusive'
  note: string; evidence: string; first_at: string; created_at: string
}
/** Addresses that appeared in a new version of a script. handled_at is set when a round starts on them. */
export type Change = { id: number; program_id: number; script: string; routes: string; created_at: string; handled_at: string | null }
export type Hunt = {
  id: number; program_id: number; target: string; objective: string; provider: ProviderId; model: string; effort: string
  /** 'turbo' sends everything that is in scope without asking. */
  approval_mode: 'writes' | 'all' | 'turbo'; max_steps: number; max_requests: number; max_minutes: number; max_tokens: number
  status: HuntStatus; steps: number; requests: number; blocked: number; tokens_in: number; tokens_out: number
  cost: number | null; plan: string; summary: string | null; reason: string | null
  kind: 'hunt' | 'verify' | 'sub'; parent_id: number | null; role: string; helpers: number; finding_id: number | null; auto_verify: number; mcp: string
  /** The limits the user first chose, as JSON. Each continuation adds them again. Null until the first one. */
  allowance: string | null
  /** Set while the hunt starts new rounds by itself. keep_next is null while a round runs or before the next one is planned. */
  keep_until: string | null; keep_next: string | null; keep_per_day: number; keep_round: number
  /** Rounds in a row that covered nothing new, and rounds in a row that failed. */
  keep_quiet: number; keep_fails: number
  /** Why it waits, or why it ended. */
  keep_note: string | null
  created_at: string; started_at: string | null; ended_at: string | null
}
export type HuntEvent = { id: number; hunt_id: number; type: string; data: string; created_at: string }
export type HttpLog = {
  id: number; hunt_id: number; method: string; url: string; req_headers: string; req_body: string | null
  status: number | null; res_headers: string | null; res_body: string | null; duration_ms: number | null
  error: string | null; source: 'agent' | 'browser'; auto: number; created_at: string
}
export type Finding = {
  id: number; hunt_id: number; program_id: number; title: string; severity: Severity; cvss: number; weakness: string
  endpoint: string; description: string; impact: string; reproduction: string; evidence: string
  status: 'unverified' | 'confirmed' | 'dismissed'; created_at: string
  verdict: Verdict | null; verdict_note: string | null; verdict_hunt_id: number | null
}
export type Verdict = 'reproduced' | 'not_reproduced' | 'inconclusive'
/** Written by agents for later hunts of the same program. */
export type Memory = { id: number; program_id: number; hunt_id: number; kind: 'fact' | 'tested' | 'lead'; subject: string; text: string; created_at: string }
/** weekday is null for a daily schedule. next_run is UTC; time is this computer's local time. */
export type Schedule = {
  id: number; name: string; hunt: string; weekday: number | null; time: string; enabled: number; next_run: string
  last_hunt_id: number | null; last_note: string | null; created_at: string
}
export type McpServer = {
  id: number; name: string; kind: 'stdio' | 'http'; command: string; args: string; url: string
  secrets_enc: string | null; auto_tools: string; created_at: string
}
export type Repeat = Omit<HttpLog, 'hunt_id' | 'source' | 'auto'> & { program_id: number }
export type Approval = {
  id: number; hunt_id: number; request: string; why: string; purpose: string
  status: 'pending' | 'approved' | 'denied' | 'expired'; created_at: string; decided_at: string | null
}
export type ProviderRow = {
  id: ProviderId; base_url: string | null; key_enc: string | null; model: string
  price_in: number | null; price_out: number | null
}

export const SEVERITIES: { id: Severity; label: string; range: string }[] = [
  { id: 'critical', label: 'Critical', range: '9.0–10' },
  { id: 'high', label: 'High', range: '7.0–8.9' },
  { id: 'medium', label: 'Medium', range: '4.0–6.9' },
  { id: 'low', label: 'Low', range: '0.1–3.9' },
  { id: 'info', label: 'Informational', range: '0' },
]
export const severityFor = (cvss: number): Severity =>
  cvss >= 9 ? 'critical' : cvss >= 7 ? 'high' : cvss >= 4 ? 'medium' : cvss > 0 ? 'low' : 'info'

export const PROVIDERS: { id: ProviderId; label: string; baseUrl?: string; defaultModel: string }[] = [
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', defaultModel: '' },
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', defaultModel: '' },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', defaultModel: '' },
  { id: 'anthropic', label: 'Claude', defaultModel: 'claude-opus-5-6' },
  { id: 'claude-code', label: 'Claude plan (via Claude Code)', defaultModel: 'opus' },
  { id: 'custom', label: 'Custom (OpenAI-compatible)', defaultModel: '' },
]
