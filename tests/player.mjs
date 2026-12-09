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

test('only listened ranges count, with one registration per playback', async t => {
  const registered = []
  globalThis.window = { desktop: { koel: {
    getPlayUrl: async id => `https://music.example.test/${id}`,
    registerPlay: async id => { registered.push(id) }
  } } }
  t.after(() => { delete globalThis.window })
  const audio = Object.assign(new EventTarget(), { currentTime: 0, duration: 100, paused: true, ended: false })
  function setPlayed(ranges, position) {
    audio.played = {
      length: ranges.length,
      start: index => ranges[index][0],
      end: index => ranges[index][1]
    }
    audio.currentTime = position
    audio.dispatchEvent(new Event('timeupdate'))
  }
  const { usePlayerStore } = loadSource('src/renderer/src/stores/player.ts', {
    pinia,
    '../services/audio-engine': {
      audioEngine: {
        element: audio,
        setVolume() {},
        reset() { setPlayed([], 0); audio.ended = false },
        load(url) { audio.src = url },
        async play() { audio.paused = false },
        pause() { audio.paused = true }
      }
    }
  })
  audio.getAttribute = () => audio.src
  const player = usePlayerStore(pinia.createPinia())
  const song = { id: 'song-1', duration: 100 }

  await player.playQueue([song])
  setPlayed([[0, 5]], 80)
  await player.toggle()
  await player.toggle()
  setPlayed([[0, 5], [80, 99]], 99)
  assert.deepEqual(registered, [])
  setPlayed([[0, 5], [80, 100]], 100)
  setPlayed([[0, 5], [80, 100]], 100)
  audio.dispatchEvent(new Event('ended'))
  assert.deepEqual(registered, [song.id])

  audio.ended = true
  audio.paused = true
  await player.toggle()
  setPlayed([[0, 25]], 25)
  assert.deepEqual(registered, [song.id, song.id])
})
