import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as pinia from 'pinia'
import { loadSource } from './helpers/load-source.mjs'

test('removing a song cancels pending playback and clears the loading indicator', async t => {
  let resolveStream
  let loadedUrl
  globalThis.window = { desktop: { koel: {
    getPlayUrl: () => new Promise(resolve => { resolveStream = resolve })
  } } }
  t.after(() => { delete globalThis.window })
  const { usePlayerStore } = loadSource('src/renderer/src/stores/player.ts', {
    pinia,
    '../services/audio-engine': {
      audioEngine: {
        element: new EventTarget(),
        reset() {},
        setVolume() {},
        load(url) { loadedUrl = url },
        async play() {}
      }
    }
  })
  const player = usePlayerStore(pinia.createPinia())
  const first = { id: 'song-1', duration: 55 }
  const second = { id: 'song-2', duration: 80 }
  const firstPlayback = player.playQueue([first, second])
  assert.equal(player.loading, true)
  const completeFirstRequest = resolveStream

  player.removeAt(0)
  assert.equal(player.loading, false)
  assert.equal(player.currentSong, null)
  assert.equal(player.queue.length, 1)
  const secondPlayback = player.select(second)
  assert.equal(player.loading, true)

  completeFirstRequest('https://music.example.test/stale')
  await firstPlayback
  assert.equal(loadedUrl, undefined)
  assert.equal(player.loading, true)

  resolveStream('https://music.example.test/current')
  await secondPlayback
  assert.equal(loadedUrl, 'https://music.example.test/current')
  assert.equal(player.loading, false)
  assert.equal(player.currentSong.id, second.id)
})
