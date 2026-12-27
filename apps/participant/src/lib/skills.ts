// Skills are compared without upper/lower case, so "ml" and "ML" are the same one.
export const SKILLS = ['React', 'TypeScript', 'Python', 'ML', 'UI design', 'Figma', 'SQL', 'Node', 'Go', 'Flutter', 'Android', 'DevOps', 'Data', 'Hardware', 'Pitching']

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export const hasSkill = (list: string[], skill: string) => list.some((s) => same(s, skill))

export const toggleSkill = (list: string[], skill: string) => (hasSkill(list, skill) ? list.filter((s) => !same(s, skill)) : [...list, skill])

export const uniqueSkills = (list: string[]) => list.filter((s, i) => list.findIndex((x) => same(x, s)) === i)
