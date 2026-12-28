/**
 * Release artefact guard for the host's dependency tree.
 *
 * DSH profiles hoist dependencies of many plugins side by side. An unrelated
 * plugin once put `@earendil-works/pi-ai@0.82.1` in the profile root, and the
 * old peer-only packaging happily imported it: same export names, but M4
 * streams died with `PI_AI_ERROR` before a single byte was sent. The adapter's
 * pi-ai must therefore be bundled, and the emitted JS must not contain a bare
 * pi-ai import (static or dynamic) that the runtime could redirect elsewhere.
 *
 * `pnpm check` builds before running tests; files are read from the real `lib/`
 * output, not from a fixture.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const libDir = fileURLToPath(new URL('../lib/', import.meta.url))
const jsFiles = existsSync(libDir) ? readdirSync(libDir).filter((name) => name.endsWith('.js')) : []

function specifiers(source: string): string[] {
  const found: string[] = []
  const patterns = [
    /^\s*(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gm,
    /^\s*import\s*\(\s*['"]([^'"]+)['"]\s*\)/gm,
  ]
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) found.push(match[1]!)
  }
  return found
}

describe('built host bundle', () => {
  it('contains the host entry and its local chunks', () => {
    expect(jsFiles).toContain('index.js')
    expect(jsFiles.length).toBeGreaterThan(1)
  })

  it('never leaves @earendil-works/pi-ai as an external import', () => {
    for (const file of jsFiles) {
      const source = readFileSync(libDir + file, 'utf8')
      const external = specifiers(source).filter((s) => s.startsWith('@earendil-works/pi-ai'))
      expect(external, `${file} still imports pi-ai externally`).toEqual([])
    }
  })

  it('only imports Node built-ins, local chunks, or declared host peers', () => {
    for (const file of jsFiles) {
      const source = readFileSync(libDir + file, 'utf8')
      for (const specifier of specifiers(source)) {
        if (specifier.startsWith('node:') || specifier.startsWith('.')) continue
        expect(specifier.startsWith('@deepseek-ai/'), `${file} imports unexpected package ${specifier}`).toBe(true)
      }
    }
  })

  it('ships the pi-ai runtime inside the emitted chunks', () => {
    const combined = jsFiles.map((file) => readFileSync(libDir + file, 'utf8')).join('\n')
    expect(combined).toMatch(/node_modules\/\.pnpm\/@earendil-works\+pi-ai@1\./)
  })
})
