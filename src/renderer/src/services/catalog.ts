import type { KoelCredentials, KoelSession, KoelLoginResult, KoelPage, KoelPageToken, KoelSong, KoelAlbum, KoelArtist, KoelPlaylist, KoelCatalogPage, KoelSearchResult } from '../../../shared/koel'
import { api } from './ipc'
type Auth = {baseUrl: string; version: string | null}
let current: Auth | null = null
function activate(session: KoelSession | null) {
  current = session && {baseUrl: session.url, version: session.version}
}
export async function restore() {
  const session = await api<KoelSession | null>('restore')
  activate(session)
  return session
}
export async function login(credentials: KoelCredentials) {
  const result = await api<KoelLoginResult>('login', credentials)
  if (result.kind === 'connected') activate(result.session)
  return result
}
export async function verifyTwoFactor(code: string) {
  const result = await api<KoelLoginResult>('login', { code })
  if (result.kind !== 'connected') throw new Error('Vérification incomplète.')
  activate(result.session)
  return result.session
}
export async function logout() {
  activate(null)
  await api('logout')
}
export async function savePlaybackStatus(song: string, position: number) {
  if (!current || /^v?9[.]/.test(current.version ?? '')) return
  await request<void>('queue/playback-status', 'PUT', { song, position })
}
export function registerPlay(song: string) { return api<void>('report', { song }) }
function request<T>(path: string, method = 'GET', body?: unknown) {
  return api<T>('catalog', {path, method, body})
}
function asObject(input: unknown): Record<string, unknown> {
  return input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {}
}
function toSong(input: unknown): KoelSong | null {
  const x = asObject(input)
  if (typeof x.id !== 'string' && typeof x.id !== 'number') return null
  return { id: String(x.id), title: typeof x.title === 'string' ? x.title : 'Sans titre',
    artist: typeof x.artist_name === 'string' ? x.artist_name : 'Artiste inconnu',
    album: typeof x.album_name === 'string' ? x.album_name : 'Album inconnu',
    duration: typeof x.length === 'number' && Number.isFinite(x.length) ? Math.max(0, Math.floor(x.length)) : 0,
    artistId: x.artist_id == null ? null : String(x.artist_id),
    albumId: x.album_id == null ? null : String(x.album_id),
    cover: safeArtwork(x.album_small_cover ?? x.album_cover), color: '#9068bf' }
}
/** Remote artwork is display-only. Never render javascript:, file:, or credential-bearing URLs. */
function safeArtwork(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  if (!current) return null
  try {
    const url = new URL(raw, current.baseUrl + '/')
    if (url.username || url.password || /[?#](?:.*(?:api_token|access_token|auth_token|password|bearer)=)/i.test(url.search)) return null
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) return null
    return url.href
  } catch { return null }
}
function parseAlbum(input: unknown): KoelAlbum | null {
  const x = asObject(input)
  if (typeof x.id !== 'string' && typeof x.id !== 'number') return null
  return { id: String(x.id), name: typeof x.name === 'string' ? x.name : 'Album sans titre',
    artist: typeof x.artist_name === 'string' ? x.artist_name
      : typeof x.artistName === 'string' ? x.artistName
      : typeof asObject(x.artist).name === 'string' ? asObject(x.artist).name as string : 'Artiste inconnu',
    artistId: x.artist_id == null ? null : String(x.artist_id),
    year: typeof x.year === 'number' && Number.isFinite(x.year) ? x.year : null,
    cover: safeArtwork(x.small_cover ?? x.cover) }
}
function parseArtist(input: unknown): KoelArtist | null {
  const x = asObject(input)
  if (typeof x.id !== 'string' && typeof x.id !== 'number') return null
  return { id: String(x.id), name: typeof x.name === 'string' ? x.name : 'Artiste inconnu',
    image: safeArtwork(x.image ?? x.album_cover) }
}
function parsePlaylist(input: unknown): KoelPlaylist | null {
  const x = asObject(input)
  if (typeof x.id !== 'string' && typeof x.id !== 'number') return null
  return { id: String(x.id), name: typeof x.name === 'string' ? x.name : 'Playlist',
    description: typeof x.description === 'string' ? x.description : '',
    cover: safeArtwork(x.cover), smart: x.is_smart === true,
    canEdit: asObject(x.permissions).edit !== false,
    canDelete: asObject(x.permissions).delete !== false,
    canAddSongs: x.is_smart !== true && (x.is_collaborative === true || asObject(x.permissions).edit !== false) }
}
/**
 * Koel's API uses both plain JSON and Laravel resources. Collection actions
 * can return a bare array, { data: [...] }, or a nested resource envelope.
 * A genuinely unrecognized response still raises an error rather than being
 * silently interpreted as an empty music library.
 */
function responseArray(raw: unknown, label: string, key?: string): unknown[] {
  if (Array.isArray(raw)) return raw
  let value: unknown = raw
  for (let depth = 0; depth < 3; depth++) {
    const obj = asObject(value)
    if (key && Array.isArray(obj[key])) return obj[key] as unknown[]
    if (Array.isArray(obj.data)) return obj.data
    if (Array.isArray(obj.items)) return obj.items
    if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
      value = obj.data
      continue
    }
    break
  }
  throw new Error(`Format des ${label} Koel non reconnu (réponse attendue : tableau).`)
}
function responseItem(raw: unknown, label: string): unknown {
  let value: unknown = raw
  for (let depth = 0; depth < 3; depth++) {
    const obj = asObject(value)
    if ((typeof obj.id === 'string' || typeof obj.id === 'number') && obj.id !== '') return obj
    if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
      value = obj.data
      continue
    }
    break
  }
  throw new Error(`${label} Koel introuvable ou réponse inattendue.`)
}
function auth(): Auth { if (!current) throw new Error('Connectez-vous au serveur Koel.'); return current }
function hasCursorPagination(version: string | null): boolean {
  return Number(/^v?(\d+)(?:\.|$)/i.exec(version?.trim() ?? '')?.[1]) >= 10
}

function validCursor(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,16384}$/.test(value)
}

async function loadPage<T>(
  a: Auth, endpoint: 'songs' | 'albums' | 'artists', page: KoelPageToken, perPage: number,
  parse: (value: unknown) => T | null
): Promise<KoelCatalogPage<T>> {
  if (!Number.isInteger(perPage) || perPage < 1 || perPage > 100) throw new Error('Taille de page invalide.')
  const query = new URLSearchParams()
  if (validCursor(page)) {
    query.set('cursor', page)
  } else if (typeof page === 'number' && Number.isInteger(page) && page >= 1 && page <= 10000) {
    if (page === 1 && hasCursorPagination(a.version)) query.set('cursor', '')
    else {
      query.set('per_page', String(perPage))
      query.set('page', String(page))
    }
  } else {
    throw new Error('Page Koel invalide.')
  }
  const raw = await request<unknown>(`${endpoint}?${query}`)
  const object = asObject(raw)
  if (!Array.isArray(object.data)) throw new Error('Format de réponse Koel non reconnu.')
  const items = object.data.map(parse).filter((item): item is T => item !== null)
  const links = asObject(object.links), meta = asObject(object.meta)
  let nextPage: KoelPageToken | null = null
  if (query.has('cursor') || 'next_cursor' in meta) {
    if (meta.next_cursor !== null && !validCursor(meta.next_cursor)) throw new Error('Curseur de pagination Koel invalide.')
    if (meta.next_cursor !== page) nextPage = meta.next_cursor
  } else if (typeof page === 'number' && typeof links.next === 'string' && links.next) {
    nextPage = page + 1
  }
  return { items, nextPage, total: typeof meta.total === 'number' ? meta.total : null }
}
export async function loadAlbums(page: KoelPageToken, perPage = 10): Promise<KoelCatalogPage<KoelAlbum>> {
  return loadPage(auth(), 'albums', page, perPage, parseAlbum)
}
export async function loadArtists(page: KoelPageToken, perPage = 10): Promise<KoelCatalogPage<KoelArtist>> {
  return loadPage(auth(), 'artists', page, perPage, parseArtist)
}
export async function loadPlaylists(): Promise<KoelPlaylist[]> {
  const raw = await request<unknown>('playlists')
  return responseArray(raw, 'playlists', 'playlists').map(parsePlaylist).filter((item): item is KoelPlaylist => item !== null)
}
/** Koel v9.15.0 playlist mutation endpoints. Credentials remain in Rust. */
function playlistId(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(value)) throw new Error('Identifiant de playlist invalide.')
  return encodeURIComponent(value)
}
function songIds(value: unknown): string[] {
  if (!Array.isArray(value) || !value.length || value.length > 300 || !value.every(id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id))) throw new Error('Sélection de morceaux invalide.')
  return [...new Set(value)]
}
export async function createPlaylist(name: string, description: string): Promise<KoelPlaylist> {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 191) throw new Error('Le nom doit contenir entre 1 et 191 caractères.')
  if (typeof description !== 'string' || description.length > 2000) throw new Error('Description trop longue.')
  const result = await request<unknown>('playlists', 'POST', { name: name.trim(), description: description.trim(), songs: [] })
  const playlist = parsePlaylist(responseItem(result, 'Playlist'))
  if (!playlist) throw new Error('Réponse de création de playlist non reconnue.')
  return playlist
}
export async function addPlaylistSongs(id: string, ids: string[]): Promise<void> {
  await request<unknown>(`playlists/${playlistId(id)}/songs`, 'POST', { songs: songIds(ids) })
}
export async function removePlaylistSongs(id: string, ids: string[]): Promise<void> {
  await request<unknown>(`playlists/${playlistId(id)}/songs`, 'DELETE', { songs: songIds(ids) })
}
export async function loadCollectionDetails(type: 'albums' | 'artists', id: string): Promise<KoelAlbum | KoelArtist> {
  if (type !== 'albums' && type !== 'artists') throw new Error('Type de collection invalide.')
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw new Error('Identifiant de collection invalide.')
  const raw = await request<unknown>(`${type}/${encodeURIComponent(id)}`)
  const resource = responseItem(raw, type === 'albums' ? 'Album' : 'Artiste')
  const item = type === 'albums' ? parseAlbum(resource) : parseArtist(resource)
  if (!item) throw new Error('Collection Koel introuvable.')
  return item
}
export async function loadCollectionSongs(type: 'albums' | 'artists' | 'playlists', id: string): Promise<KoelSong[]> {
  if (!['albums', 'artists', 'playlists'].includes(type)) throw new Error('Collection invalide.')
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw new Error('Identifiant de collection invalide.')
  const raw = await request<unknown>(`${type}/${encodeURIComponent(id)}/songs`)
  return responseArray(raw, 'titres', 'songs').map(toSong).filter((item): item is KoelSong => item !== null)
}
/**
 * Koel installations can expose different response envelopes for the three
 * instant-search resources. Keep missing endpoints distinct from true empty
 * results, and use the paginated library as a bounded fallback.
 */
function searchResponseItems(raw: unknown, kind: 'songs' | 'albums' | 'artists'): unknown[] {
  if (Array.isArray(raw)) return raw
  let value: unknown = raw
  for (let depth = 0; depth < 4; depth++) {
    const o = asObject(value)
    if (Array.isArray(o[kind])) return o[kind] as unknown[]
    if (Array.isArray(o.data)) return o.data
    if (Array.isArray(o.items)) return o.items
    if (o.data && typeof o.data === 'object') { value = o.data; continue }
    break
  }
  throw new Error(`Format de recherche ${kind} non reconnu.`)
}

/** Search the actual catalogue when a server's instant-search endpoint is missing or incomplete. */
async function searchCatalogFallback<T extends {id: string}>(
  a: Auth, kind: 'albums' | 'artists', query: string, parse: (raw: unknown) => T | null,
  matches: (item: T, query: string) => boolean
): Promise<{ items: T[]; complete: boolean }> {
  const items: T[] = []
  const ids = new Set<string>()
  // Avoid unbounded requests on very large libraries. Warn rather than silently
  // claiming zero results if the scan did not reach the last page.
  const MAX_SEARCH_PAGES = 30
  let page: KoelPageToken = 1
  for (let scanned = 0; scanned < MAX_SEARCH_PAGES; scanned++) {
    const parsed: KoelCatalogPage<T> = await loadPage(a, kind, page, 100, parse)
    for (const item of parsed.items) {
      if (matches(item, query) && !ids.has(item.id)) { ids.add(item.id); items.push(item) }
    }
    if (parsed.nextPage === null) return { items, complete: true }
    page = parsed.nextPage
  }
  return { items, complete: false }
}

export async function search(query: string): Promise<KoelSearchResult> {
  if (typeof query !== 'string' || query.length > 150) throw new Error('Recherche trop longue.')
  const q = query.trim()
  if (q.length < 2) return { songs: [], albums: [], artists: [] }
  const a = auth(), arg = `q=${encodeURIComponent(q)}`
  const kinds = ['songs', 'albums', 'artists'] as const
  const results = await Promise.allSettled(kinds.map(kind => request<unknown>(`search/${kind}?${arg}`)))
  const warnings: string[] = []
  const parsed: unknown[][] = [[], [], []]
  for (let i = 0; i < results.length; i++) {
    const result = results[i]
    if (result.status === 'fulfilled') {
      try { parsed[i] = searchResponseItems(result.value, kinds[i]) }
      catch { warnings.push(`Réponse de recherche ${kinds[i]} non reconnue.`) }
    } else { warnings.push(`Recherche directe ${kinds[i]} indisponible.`) }
  }
  const songs = parsed[0].map(toSong).filter((x): x is KoelSong => x !== null)
  let albums = parsed[1].map(parseAlbum).filter((x): x is KoelAlbum => x !== null)
  let artists = parsed[2].map(parseArtist).filter((x): x is KoelArtist => x !== null)
  // Albums can match through their artist name, even when the album title does not.
  // Some Koel servers return empty arrays instead of an error on these endpoints.
  const needle = q.toLocaleLowerCase()
  const fallbackTasks: Promise<void>[] = []
  if (!albums.length) fallbackTasks.push((async () => {
    try {
      const fallback = await searchCatalogFallback(a, 'albums', needle, parseAlbum,
        (item, term) => item.name.toLocaleLowerCase().includes(term) || item.artist.toLocaleLowerCase().includes(term))
      albums = fallback.items
      if (!fallback.complete) warnings.push('Recherche d’albums partielle : la bibliothèque est trop grande.')
    } catch { warnings.push('Impossible de compléter la recherche des albums depuis la bibliothèque.') }
  })())
  if (!artists.length) fallbackTasks.push((async () => {
    try {
      const fallback = await searchCatalogFallback(a, 'artists', needle, parseArtist,
        (item, term) => item.name.toLocaleLowerCase().includes(term))
      artists = fallback.items
      if (!fallback.complete) warnings.push('Recherche d’artistes partielle : la bibliothèque est trop grande.')
    } catch { warnings.push('Impossible de compléter la recherche des artistes depuis la bibliothèque.') }
  })())
  await Promise.all(fallbackTasks)
  if (!songs.length && !albums.length && !artists.length && warnings.length)
    throw new Error(`Recherche Koel incomplète : ${warnings.join(' ')}`)
  return { songs, albums, artists, warnings }
}

export async function loadSongs(page: KoelPageToken): Promise<KoelPage> {
  const { items: songs, nextPage, total } = await loadPage(auth(), 'songs', page, 50, toSong)
  return { songs, nextPage, total }
}
