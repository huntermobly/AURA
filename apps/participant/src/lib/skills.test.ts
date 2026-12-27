import { describe, expect, it } from 'vitest'
import { hasSkill, toggleSkill, uniqueSkills } from './skills'

describe('skills', () => {
  it('ignores upper and lower case', () => {
    expect(hasSkill(['ML'], 'ml')).toBe(true)
    expect(toggleSkill(['React', 'ML'], 'ml')).toEqual(['React'])
    expect(toggleSkill(['React'], 'ML')).toEqual(['React', 'ML'])
    expect(uniqueSkills(['ML', 'ml', 'Go', ' go '])).toEqual(['ML', 'Go'])
  })
})
