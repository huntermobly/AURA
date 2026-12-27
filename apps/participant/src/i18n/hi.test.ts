import { describe, expect, it } from 'vitest'
import hi from './hi.ts?raw'

// Every text the app shows with tr("…") needs a Hindi version.
const files = import.meta.glob<string>(['../**/*.{ts,tsx}', '!./hi.ts', '!../**/*.test.ts'], { query: '?raw', import: 'default', eager: true })
const keys = new Set([...hi.matchAll(/^ {2}("(?:[^"\\]|\\.)*"):/gm)].map((m) => JSON.parse(m[1]!) as string))

describe('Hindi', () => {
  it('has every text', () => {
    const missing = new Set<string>()
    for (const source of Object.values(files)) {
      for (const m of source.matchAll(/\btr\((?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')\)/g)) {
        const text = m[1] === undefined ? m[2]!.replaceAll("\\'", "'") : (JSON.parse(`"${m[1]}"`) as string)
        if (!keys.has(text)) missing.add(text)
      }
    }
    expect(keys.size).toBeGreaterThan(400)
    expect([...missing]).toEqual([])
  })
})
