import { listSkills } from '@/lib/skills.ts'
import { SkillList } from './list.tsx'

export const metadata = { title: 'Skills' }
export const dynamic = 'force-dynamic'
export default function Skills() {
  return (
    <>
      <div><h1>Skills</h1><p className="muted">Notes the agent can open while it works. They come from Marsad itself, your Claude Code skills folder, and <span className="mono">data/skills</span>. Marsad reads them and does not change them. Skills never widen the scope or skip an approval.</p></div>
      <SkillList skills={listSkills().sort((a, b) => Number(b.enabled) - Number(a.enabled)).map(({ name, description, enabled }) => ({ name, description, enabled }))} />
    </>
  )
}
