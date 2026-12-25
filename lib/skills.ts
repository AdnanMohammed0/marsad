import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { all, dataDir } from './db.ts'

export type Skill = { name: string; description: string; enabled: boolean; file: string }

/** Skills that ship with Marsad, those the user has in Claude Code, and any put in data/skills. They are read where they are. */
const folders = () => (process.env.MARSAD_SKILLS_DIR ?? [path.join(/* turbopackIgnore: true */ process.cwd(), 'skills'), path.join(os.homedir(), '.claude', 'skills'), path.join(dataDir(), 'skills')].join(path.delimiter)).split(path.delimiter)

/** On at first: web testing, validation and reporting. The rest stays listed for the user to turn on. */
const onByDefault = (name: string) =>
  (name.startsWith('hunt-') && !OFF.has(name)) || name.startsWith('strix-') || ['triage-validation', 'report-writing', 'evidence-hygiene'].includes(name)
/** These describe things the agent is told not to do, or point at tools it does not have. */
const OFF = new Set(['hunt-captcha-bypass', 'hunt-brute-force', 'hunt-dispatch', 'hunt-ntlm-info', 'hunt-tls-network'])

export function listSkills(): Skill[] {
  const chosen = new Map(all<{ name: string; enabled: number }>('SELECT * FROM skills').map((r) => [r.name, r.enabled === 1]))
  const found = new Map<string, Skill>()
  for (const folder of folders()) {
    let names: string[]
    try {
      names = fs.readdirSync(/* turbopackIgnore: true */ folder)
    } catch {
      continue
    }
    for (const name of names) {
      const file = path.join(folder, name, 'SKILL.md')
      if (!/^[\w-]+$/.test(name) || !fs.existsSync(/* turbopackIgnore: true */ file)) continue
      const head = fs.readFileSync(/* turbopackIgnore: true */ file, 'utf8').slice(0, 4000)
      const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(head)?.[1] ?? ''
      const description = (/^description:\s*(?:[>|][-+]?\s*\r?\n)?([\s\S]*?)(?=\r?\n[\w-]+:|$(?![\s\S]))/m.exec(front)?.[1] ?? '').replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim()
      found.set(name, { name, description, file, enabled: chosen.get(name) ?? onByDefault(name) })
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export function readSkill(name: string): string | null {
  const skill = listSkills().find((s) => s.name === name && s.enabled)
  return skill ? fs.readFileSync(/* turbopackIgnore: true */ skill.file, 'utf8').replace(/^---[\s\S]*?\n---\r?\n/, '') : null
}
