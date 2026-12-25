import { all } from '@/lib/db.ts'
import { PROVIDERS, type McpServer, type ProviderRow } from '@/lib/types.ts'
import { ProviderForm } from './provider.tsx'
import { McpSettings } from './mcp.tsx'
import { telegramRow } from '@/lib/telegram.ts'
import { TelegramSettings } from './telegram.tsx'
import { PlanForm } from './plan.tsx'

export const metadata = { title: 'Settings' }
export default function Settings() {
  const rows = all<ProviderRow>('SELECT * FROM providers')
  const t = telegramRow()
  return (
    <>
      <div><h1>AI providers</h1><p className="muted">Keys are encrypted on this computer and are not shown again after saving.</p></div>
      {PROVIDERS.map((p) => {
        const r = rows.find((x) => x.id === p.id)
        if (p.id === 'claude-code') return <PlanForm key={p.id} label={p.label} on={Boolean(r)} model={r?.model || p.defaultModel} />
        return <ProviderForm key={p.id} id={p.id} label={p.label} hasKey={Boolean(r?.key_enc)} baseUrl={r?.base_url ?? ''} model={r?.model || p.defaultModel} priceIn={r?.price_in ?? null} priceOut={r?.price_out ?? null} />
      })}
      <McpSettings servers={all<McpServer>('SELECT * FROM mcp_servers ORDER BY name').map((s) => ({ id: s.id, name: s.name, kind: s.kind, auto: JSON.parse(s.auto_tools), where: s.kind === 'http' ? s.url : [s.command, ...JSON.parse(s.args)].join(' ') }))} />
      <TelegramSettings row={t ? { bot: t.bot, code: t.code, paired: t.chat_id !== null, name: t.chat_name ?? '', error: t.error } : null} />
    </>
  )
}
