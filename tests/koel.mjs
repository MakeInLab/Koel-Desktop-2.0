import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadSource } from './helpers/load-source.mjs'

const base = 'https://music.example.test/koel'
const songId = 'f447b13d-2c47-4699-9794-219ef0fc90e4'
const credentials = { url: base, email: 'listener@example.test', password: 'mock-password', remember: false }
function createService(version, handle) {
  const requests = []
  const service = loadSource('src/renderer/src/services/catalog.ts', {
    './ipc': {async api(op, args) {
      if (op === 'login') return {kind:'connected',session:{url:base,version}}
      assert.equal(op, 'catalog')
      const url = new URL(base+'/api/'+args.path)
      requests.push({url})
      return handle(url.pathname.slice('/koel/api/'.length), url)
    }}
  })
  return {service, requests}
}

test('Koel 9 uses numbered pages', async () => {
  const {service} = createService('9.15.0', (_,url) => {
    assert.equal(url.searchParams.get('page'),'1')
    return {data:[{id:songId}],links:{next:null}}
  })
  await service.login(credentials)
  assert.equal((await service.loadSongs(1)).songs[0].id,songId)
})

test('Koel 10 follows cursor pagination on the configured server for all three catalogs', async () => {
  const cursor = 'eyJpZCI6Mn0'
  const { service, requests } = createService('v10.0.0', (endpoint, url) => {
    if (!['songs', 'albums', 'artists'].includes(endpoint)) return
    assert.equal(url.searchParams.has('page'), false)
    if (url.searchParams.get('cursor') === '') {
      return { data: [{ id: 1 }], links: { next: 'https://different.example.test/' }, meta: { next_cursor: cursor } }
    }
    assert.equal(url.searchParams.get('cursor'), cursor)
    return { data: [{ id: 2 }], links: { next: null }, meta: { next_cursor: null } }
  })
  await service.login(credentials)
  for (const [load, key] of [[service.loadSongs, 'songs'], [service.loadAlbums, 'items'], [service.loadArtists, 'items']]) {
    const first = await load(1)
    assert.equal(first.nextPage, cursor)
    assert.equal(first[key][0].id, '1')
    const last = await load(first.nextPage)
    assert.equal(last.nextPage, null)
    assert.equal(last[key][0].id, '2')
  }
  assert.ok(requests.every(({ url }) => url.origin === new URL(base).origin))
})

test('Koel 10 search follows catalog cursors when searching albums by artist', async () => {
  const { service } = createService('10.0.0', (endpoint, url) => {
    if (endpoint === 'search/songs' || endpoint === 'search/albums') return []
    if (endpoint === 'search/artists') return [{ id: 'artist-id', name: 'Aster' }]
    if (endpoint !== 'albums') return
    if (url.searchParams.get('cursor') === '') {
      return { data: [{ id: 1, name: 'First album', artist_name: 'Another artist' }], meta: { next_cursor: 'next-page' } }
    }
    assert.equal(url.searchParams.get('cursor'), 'next-page')
    return { data: [{ id: 2, name: 'Second album', artist_name: 'Aster' }], meta: { next_cursor: null } }
  })
  await service.login(credentials)
  const result = await service.search('Aster')
  assert.deepEqual(result.albums.map(album => album.name), ['Second album'])
  assert.deepEqual(result.warnings, [])
})

test('resume sends only the Koel 10 playback status and leaves the queue untouched', async () => {
  for (const version of ['10.0.0','9.15.0']) {
    const calls = []
    const service = loadSource('src/renderer/src/services/catalog.ts', {
      './ipc': {async api(op, args) {
        if (op === 'login') return {kind:'connected',session:{url:base,version}}
        calls.push([op,args])
      }}
    })
    await service.login(credentials)
    await service.savePlaybackStatus(songId, 17)
    assert.deepEqual(calls, version === '9.15.0' ? [] : [
      ['catalog',{path:'queue/playback-status',method:'PUT',body:{song:songId,position:17}}]
    ])
  }
})
