import { handle } from '@/lib/api.ts'
import { run } from '@/lib/db.ts'
import { listSkills } from '@/lib/skills.ts'

export const PUT = (request: Request, ctx: RouteContext<'/api/skills/[name]'>) =>
  handle(async () => {
    const { name } = await ctx.params
    if (!listSkills().some((s) => s.name === name)) throw new Error('Skill not found')
    run('INSERT INTO skills (name, enabled) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET enabled = excluded.enabled', name, (await request.json()).enabled ? 1 : 0)
  })
