export type KoelConnection = { url: string; email: string; remember: boolean }
export type KoelCredentials = KoelConnection & { password: string }
export type KoelUser = { id: string | number; name: string; email: string }
export type KoelSong = { id: string; title: string; artist: string; album: string; artistId: string | null; albumId: string | null; duration: number; cover: string | null; color: string }
export type KoelAlbum = { id: string; name: string; artist: string; artistId: string | null; year: number | null; cover: string | null }
export type KoelArtist = { id: string; name: string; image: string | null }
export type KoelPlaylist = { id: string; name: string; description: string; cover: string | null; smart: boolean; canEdit: boolean; canDelete: boolean; canAddSongs: boolean }
export type KoelSession = { remembered?: boolean; storageWarning?: string; url: string; email: string; user: KoelUser; version: string | null }
export type KoelLoginResult = { kind: 'connected'; session: KoelSession } | { kind: 'two-factor'; message: string }
export type KoelPageToken = number | string
export type KoelPage = { songs: KoelSong[]; nextPage: KoelPageToken | null; total: number | null }
export type KoelCatalogPage<T> = { items: T[]; nextPage: KoelPageToken | null; total: number | null }
export type KoelSearchResult = { songs: KoelSong[]; albums: KoelAlbum[]; artists: KoelArtist[]; warnings?: string[] }
export interface KoelDesktopAPI {
  restore(): Promise<KoelSession | null>
  login(credentials: KoelCredentials): Promise<KoelLoginResult>
  verifyTwoFactor(code: string): Promise<KoelSession>
  loadSongs(page: KoelPageToken): Promise<KoelPage>
  loadAlbums(page: KoelPageToken, perPage?: number): Promise<KoelCatalogPage<KoelAlbum>>
  loadArtists(page: KoelPageToken, perPage?: number): Promise<KoelCatalogPage<KoelArtist>>
  loadPlaylists(): Promise<KoelPlaylist[]>
  createPlaylist(name: string, description: string): Promise<KoelPlaylist>
  addPlaylistSongs(playlistId: string, songIds: string[]): Promise<void>
  removePlaylistSongs(playlistId: string, songIds: string[]): Promise<void>
  loadCollectionDetails(type: 'albums' | 'artists', id: string): Promise<KoelAlbum | KoelArtist>
  loadCollectionSongs(type: 'albums' | 'artists' | 'playlists', id: string): Promise<KoelSong[]>
  search(query: string): Promise<KoelSearchResult>
  savePlaybackStatus(song: string, position: number): Promise<void>
  registerPlay(songId: string): Promise<void>
  logout(): Promise<void>
}
