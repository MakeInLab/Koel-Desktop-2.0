import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as pinia from 'pinia'
import { loadSource } from './helpers/load-source.mjs'

test('Discord is opt-in and its preference survives a restart', async t => {
  const values = new Map()
  globalThis.localStorage = {
    getItem: key => values.get(key),
    setItem: (key, val) => values.set(key, val),
    removeItem: key => values.delete(key)
  }
  t.after(() => { delete globalThis.localStorage })
  const commands = []
  const { useDiscordStore } = loadSource('src/renderer/src/stores/discord.ts', {
    pinia, '../services/ipc': { api: async (op, args) => {
      assert.equal(op, 'discord')
      commands.push(args.enabled)
      return args.enabled ? 'idle' : 'disabled'
    }}
  })
  const first = useDiscordStore(pinia.createPinia())
  await first.restore()
  assert.equal(first.enabled, false)
  await first.setEnabled(true)
  const next = useDiscordStore(pinia.createPinia())
  await next.restore()
  assert.equal(next.enabled, true)
  await next.setEnabled(false)
  assert.equal(values.size, 0)
  assert.deepEqual(commands, [false,true,true,false])
})
