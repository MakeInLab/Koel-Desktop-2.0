import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadSource } from './helpers/load-source.mjs'

const base = 'https://music.example.test/koel'
const songId = 'f447b13d-2c47-4699-9794-219ef0fc90e4'
const credentials = { url: base, email: 'listener@example.test', password: 'mock-password', remember: false }
const apiToken = 'mock-api-token'
const audioToken = 'mock-audio-token'
const profile = { id: 'user-id', email: credentials.email, name: 'Listener' }

function createService(version, handle, savedSession) {
  const requests = []
  const storage = { deleted: 0, written: 0 }
  const service = loadSource('src/main/services/koel.ts', {
    electron: {
      app: { getPath: () => '/virtual' },
      safeStorage: { isEncryptionAvailable: () => true, decryptString: bytes => bytes.toString() },
      net: {
        async fetch(url, options) {
          const parsed = new URL(url)
          const endpoint = parsed.pathname.slice('/koel/api/'.length)
          const { method, headers } = options
          requests.push({ url: parsed, method, headers })
          const response = await handle?.(endpoint, parsed, options)
          if (response instanceof Response) return response
          if (response !== undefined) return Response.json(response)
          if (endpoint === 'me' && method === 'POST') return Response.json({ token: apiToken, 'audio-token': audioToken })
          if (endpoint === 'me' && method === 'GET') return Response.json(profile)
          if (endpoint === 'data') return Response.json({ current_version: version })
          throw new Error(`Unexpected request: ${method} ${endpoint}`)
        }
      }
    },
    'node:fs/promises': {
      async readFile() {
        if (savedSession === undefined || storage.deleted) throw Object.assign(new Error('Missing file'), { code: 'ENOENT' })
        return Buffer.from(savedSession)
      },
      async unlink() { storage.deleted++ },
      async writeFile() { storage.written++ }
    }
  })
  return { service, requests, storage }
}

const saved = JSON.stringify({ url: base, email: credentials.email, token: apiToken, audioToken })

test('play registration posts the song ID to the authenticated Koel server', async () => {
  for (const version of ['9.15.0', '10.0.0']) {
    const { service, requests } = createService(version, (endpoint, _url, options) => {
      if (endpoint !== 'interaction/play') return
      assert.deepEqual(JSON.parse(options.body), { song: songId })
      return { play_count: 1 }
    })
    await assert.rejects(service.registerPlay(songId), /Connectez-vous/)
    await service.login(credentials)
    await assert.rejects(service.registerPlay('invalid'), /Identifiant/)
    assert.equal(requests.some(({ url }) => url.pathname.endsWith('/interaction/play')), false)
    await service.registerPlay(songId)
    assert.equal(requests.at(-1).method, 'POST')
    assert.equal(requests.at(-1).url.href, base + '/api/interaction/play')
    assert.equal(requests.at(-1).headers.Authorization, `Bearer ${apiToken}`)
  }
})

test('session survives a failed startup and can be retried', async () => {
  let offline = true
  const { service, storage } = createService('10.0.0', () => {
    if (offline) throw new Error('Offline')
  }, saved)

  await assert.rejects(service.restoreSession(), /Impossible de restaurer/)
  assert.equal(storage.deleted, 0)
  offline = false
  assert.equal((await service.restoreSession()).version, '10.0.0')
  assert.equal(storage.written, 0)
  assert.equal(storage.deleted, 0)
})

test('session survives a temporary Koel HTTP error', async () => {
  const { service, storage } = createService('10.0.0', () => new Response(null, { status: 503 }), saved)
  await assert.rejects(service.restoreSession(), /Impossible de restaurer/)
  assert.equal(storage.deleted, 0)
})

test('an expired session is removed when Koel returns 401', async () => {
  const { service, storage } = createService('9.15.0', () => new Response(null, { status: 401 }), saved)
  assert.equal(await service.restoreSession(), null)
  assert.equal(storage.deleted, 1)
})

test('a corrupted local session is removed', async () => {
  const { service, requests, storage } = createService('9.15.0', undefined, 'invalid JSON')
  assert.equal(await service.restoreSession(), null)
  assert.equal(storage.deleted, 1)
  assert.equal(requests.length, 0)
})

test('Koel 9.15 uses numbered pages and the audio-only token', async () => {
  const { service, requests } = createService('9.15.0', (endpoint, url) => {
    if (endpoint !== 'songs') return
    assert.equal(url.searchParams.get('per_page'), '50')
    assert.equal(url.searchParams.get('page'), '1')
    assert.equal(url.searchParams.has('cursor'), false)
    return { data: [{ id: songId, title: 'Track' }], links: { next: base + '/api/songs?page=2' }, meta: { total: 2 } }
  })
  assert.equal((await service.login(credentials)).session.version, '9.15.0')
  const page = await service.loadSongs(1)
  assert.equal(page.nextPage, 2)
  assert.equal(page.total, 2)
  assert.equal(page.songs[0].id, songId)
  const requestCount = requests.length
  const playback = new URL(await service.getPlayUrl(songId))
  assert.equal(requests.length, requestCount)
  assert.equal(playback.pathname, `/koel/play/${songId}`)
  assert.equal(playback.searchParams.get('api_token'), audioToken)
  assert.equal(playback.href.includes(apiToken), false)
})

test('Koel 10 uses signed playback after two-factor login', async () => {
  const signed = `https://cdn.example.test/koel/play/${songId}?expires=123&user=user-id&signature=mock-signature`
  const { service, requests } = createService('10.0.0', (endpoint, url, options) => {
    if (endpoint === 'me' && options.method === 'POST') return { two_factor: true, login_token: 'mock-challenge' }
    if (endpoint === 'me/two-factor-challenge') {
      assert.deepEqual(JSON.parse(options.body), { login_token: 'mock-challenge', code: '123456' })
      return { token: apiToken, 'audio-token': audioToken }
    }
    if (endpoint === `songs/${songId}/play-url`) return { url: signed }
  })
  assert.equal((await service.login(credentials)).kind, 'two-factor')
  assert.equal((await service.verifyTwoFactor('123456')).version, '10.0.0')
  assert.equal(await service.getPlayUrl(songId), signed)
  assert.equal(requests.at(-1).headers.Authorization, `Bearer ${apiToken}`)
  assert.equal(requests.at(-1).url.searchParams.has('api_token'), false)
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
