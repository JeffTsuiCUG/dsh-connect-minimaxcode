/**
 * The atomic write behind the plugin's own files.
 *
 * The plugin writes its state under the Harness home with a temp file and a
 * rename. Both halves of that used to be fragile on Windows, and the two
 * failures compounded:
 *
 * - The temp name was fixed, so two writers shared one file and the rename of
 *   one of them raced the other.
 * - The rename was attempted once. On Windows the target is briefly held open
 *   without delete sharing (an antivirus scanner, the search indexer, a sync
 *   client, another reader), and the rename fails with EPERM for as long as
 *   that handle lives.
 *
 * A failed write reached the rotation bookkeeping, whose write is
 * fire-and-forget, so the rejection escaped as an unhandled rejection and the
 * host process exited — the desktop app reported that it could not start.
 */

import { mkdtemp, readdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pluginStatePath, readPluginState, writePluginState } from '../src/credentials.ts'

async function home(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'minimaxcode-atomic-'))
}

describe('the atomic write', () => {
  it('survives many writers racing for the same file', async () => {
    const env = { DSH_HOME: await home() } as NodeJS.ProcessEnv
    const writes = Array.from({ length: 40 }, (_, index) =>
      writePluginState({ schemaVersion: 1, autoCheckin: false, index } as never, env),
    )
    await expect(Promise.all(writes)).resolves.toBeDefined()
    const state = await readPluginState(env)
    expect(state).toBeDefined()
  })

  it('leaves no temp file behind', async () => {
    const env = { DSH_HOME: await home() } as NodeJS.ProcessEnv
    await writePluginState({ schemaVersion: 1, autoCheckin: false } as never, env)
    const files = await readdir(env.DSH_HOME!)
    expect(files.filter((name) => name.includes('.tmp'))).toEqual([])
  })

  it('leaves the target readable and complete', async () => {
    const env = { DSH_HOME: await home() } as NodeJS.ProcessEnv
    await writePluginState({ schemaVersion: 1, autoCheckin: false } as never, env)
    const text = await readFile(pluginStatePath(env), 'utf8')
    expect(() => JSON.parse(text)).not.toThrow()
  })
})
