import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as pinia from 'pinia'
import { loadSource } from './helpers/load-source.mjs'

const songs = [{id:'first', duration:100},{id:'second', duration:50}]
function setup(t) {
  const positions = [], reports = [], commands = []
  let progress
  globalThis.window = { desktop: { koel: { savePlaybackStatus: async (...args) => positions.push(args), registerPlay: async song => reports.push(song) } } }
  t.after(() => { delete globalThis.window })
  const {usePlayerStore} = loadSource('src/renderer/src/stores/player.ts', {
    pinia, '../services/audio-engine': {audioEngine:{
      async subscribe(fn) { progress = fn },
      async send(...args) { commands.push(args) }
    }}
  })
  const player = usePlayerStore(pinia.createPinia())
  return {player, commands, reports, positions, emit(id, listened, state='playing', position=80) {
    progress({id, listened, state, position, duration:0})
  }}
}
test('native seeks and pauses do not trigger duplicate reports',async t=>{
  const {player, reports, emit, commands} = setup(t)
  await player.playQueue(songs)
  emit(1,5)
  player.seek(80)
  await player.toggle()
  emit(1,5,'paused')
  await player.toggle()
  assert.deepEqual(commands.slice(-3).map(c=>c[1]),['seek','pause','resume'])
  emit(1,24)
  assert.deepEqual(reports,[])
  emit(1,25)
  emit(1,27)
  emit(1,28,'ended')
  await Promise.resolve()
  assert.equal(player.currentSong.id,'second')
  emit(1,35,'ended')
  emit(2,13)
  assert.deepEqual(reports,['first','second'])
})
test('clearing while starting invalidates late events',async t=>{
  const {player, commands, emit, reports}=setup(t)
  const pending=player.playQueue(songs)
  player.removeAt(0)
  await pending
  emit(1,45)
  assert.equal(player.loading,false)
  assert.equal(player.playing,false)
  assert.deepEqual(reports,[])
  assert.ok(commands.every(c=>c[1]==='stop'))
})
test('repeat one gets a fresh playback generation',async t=>{
  const {player, emit, reports}=setup(t)
  await player.playQueue(songs)
  player.repeat='one'
  emit(1,100,'ended')
  await Promise.resolve()
  emit(2,26)
  assert.deepEqual(reports,['first','first'])
})

test('playback passes only display metadata to the native presence service',async t=>{
  const {player,commands}=setup(t)
  const song={id:'song',title:'Title',artist:'Artist',album:'Album',duration:42,cover:'https://private.example/artwork'}
  await player.playQueue([song])
  assert.deepEqual(commands.find(c=>c[1]==='start')[4],{
    title:'Title',artist:'Artist',album:'Album',duration:42
  })
})

test('Web resume is independent of play counts and ignores stale events', async t => {
  const {player, positions, reports, emit} = setup(t)
  await player.playQueue(songs)
  emit(1,0,'playing',0.2)
  await Promise.resolve()
  emit(1,3,'playing',3)
  emit(1,5,'playing',5.9)
  await Promise.resolve()
  emit(1,6,'paused',6.3)
  emit(1,6,'paused',6.3)
  await player.next()
  emit(1,7,'playing',12)
  emit(2,0,'playing',0)
  assert.deepEqual(positions,[['first',0],['first',5],['first',6],['second',0]])
  assert.deepEqual(reports,[])
})
