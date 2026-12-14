import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import type { KoelSong } from '../../../shared/koel'
import { audioEngine } from '../services/audio-engine'

const errorMessage = (error: unknown): string => error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': Error: /, '') : 'Lecture impossible.'
type RepeatMode = 'off' | 'all' | 'one'
type SavedQueue = { queue: KoelSong[]; currentId: string | null; volume: number; shuffle: boolean; repeat: RepeatMode }

export const usePlayerStore = defineStore('player', () => {
  const queue = ref<KoelSong[]>([])
  const index = ref(-1)
  const playing = ref(false)
  const loading = ref(false)
  const currentTime = ref(0)
  const duration = ref(0)
  const volume = ref(72)
  const shuffle = ref(false)
  const repeat = ref<RepeatMode>('off')
  const error = ref('')
  const currentSong = computed(() => queue.value[index.value] ?? null)
  const hasNext = computed(() => index.value >= 0 && queue.value.length > 1 && (repeat.value === 'all' || shuffle.value || index.value + 1 < queue.value.length))
  const upcoming = computed(() => queue.value.slice(Math.max(0, index.value + 1)))
  let generation = 0
  let bag: number[] = []
  let history: number[] = []
  let priority: number[] = []
  let restoring = false
  let activeStorageKey = ''

  let active = false
  let reported = false
  let lastPosition = -1
  let sending = false
  let pending: { song: string; position: number; id: number } | null = null
  async function sendLatestPosition() {
    if (sending) return
    sending = true
    try {
      while (pending) {
        const update = pending
        pending = null
        if (update.id !== generation) continue
        try {
          await window.desktop.koel.savePlaybackStatus(update.song, update.position)
        } catch {
          console.warn('Impossible de synchroniser la position avec Koel.')
        }
      }
    } finally { sending = false }
  }
  const ready = audioEngine.subscribe(progress => {
    if (progress.id !== generation || !currentSong.value || !active) return
    loading.value = false
    currentTime.value = progress.position
    if (progress.duration > 0) duration.value = progress.duration
    playing.value = progress.state === 'playing'
    if (progress.state === 'error') {
      active = false
      error.value = progress.error || 'Lecture impossible.'
      return
    }
    if (progress.state === 'playing' || progress.state === 'paused') {
      const second = Math.max(0, Math.floor(progress.position))
      if (Number.isFinite(second) && second !== lastPosition &&
          (lastPosition < 0 || !playing.value || second < lastPosition || second - lastPosition >= 5)) {
        lastPosition = second
        pending = { song: currentSong.value.id, position: second, id: generation }
        void sendLatestPosition()
      }
    }
    // Rust merges overlapping decoded ranges. Seeking never adds the skipped interval.
    if (!reported && duration.value > 0 && progress.listened >= duration.value / 4) {
      reported = true
      void window.desktop.koel.registerPlay(currentSong.value.id).catch(() => {
        console.warn('Impossible de confirmer cette écoute auprès de Koel.')
      })
    }
    if (progress.state === 'ended') {
      active = false
      void onEnded()
    }
  })
  function control(action: 'stop'|'pause'|'resume'|'seek'|'volume', value?: number) {
    const id = generation
    void audioEngine.send(id, action, value).catch(() => {
      if (id === generation) error.value = 'Commande audio indisponible.'
    })
  }
  function stop() {
    active = false
    control('stop')
  }
  watch(volume, value => { if (active) control('volume', value / 100) })
  watch(shuffle, () => resetShuffle())

  function resetShuffle(): void {
    bag = queue.value.map((_, i) => i).filter(i => i !== index.value)
    priority = []
  }
  async function startAt(nextIndex: number, recordHistory = true): Promise<void> {
    if (nextIndex < 0 || nextIndex >= queue.value.length) return
    const requestId = ++generation
    if (recordHistory && index.value >= 0 && index.value !== nextIndex) history.push(index.value)
    stop()
    index.value = nextIndex
    bag = bag.filter(i => i !== nextIndex)
    priority = priority.filter(i => i !== nextIndex)
    currentTime.value = 0
    duration.value = currentSong.value?.duration ?? 0
    playing.value = false
    loading.value = true
    error.value = ''

    try {
      const song = currentSong.value
      if (!song) return
      await ready
      if (requestId !== generation) return
      active = true
      lastPosition = -1
      reported = false
      await audioEngine.send(requestId, 'start', volume.value / 100, song.id, {
        title: song.title, artist: song.artist, album: song.album, duration: song.duration
      })
    } catch (e) {
      if (requestId === generation) {
        active = playing.value = loading.value = false
        error.value = errorMessage(e)
      }
    }
  }
  function playQueue(songs: KoelSong[], songIndex = 0): Promise<void> {
    if (!songs.length) { clear(); return Promise.resolve() }
    queue.value = [...songs]
    index.value = -1
    history = []
    resetShuffle()
    return startAt(songIndex)
  }
  async function select(song: KoelSong): Promise<void> {
    const existing = queue.value.findIndex(s => s.id === song.id)
    if (existing !== -1) return startAt(existing)
    queue.value.push(song)
    resetShuffle()
    return startAt(queue.value.length - 1)
  }
  function enqueue(song: KoelSong): void {
    queue.value.push(song)
    if (shuffle.value) bag.push(queue.value.length - 1)
  }
  function enqueueMany(songs: KoelSong[]): void { songs.forEach(enqueue) }
  function playNext(song: KoelSong): void {
    if (index.value < 0) { queue.value = [song]; resetShuffle(); void startAt(0); return }
    const target = index.value + 1
    queue.value.splice(target, 0, song)
    history = history.map(i => i >= target ? i + 1 : i)
    bag = bag.map(i => i >= target ? i + 1 : i)
    priority = priority.map(i => i >= target ? i + 1 : i)
    priority.unshift(target)
  }
  function removeAt(target: number): void {
    if (target < 0 || target >= queue.value.length) return
    if (target === index.value) {
      const wasPlaying = playing.value
      ++generation
      stop()
      queue.value.splice(target, 1)
      index.value = -1
      playing.value = false
      loading.value = false
      error.value = ''
      currentTime.value = 0; duration.value = 0
      history = []; resetShuffle()
      if (wasPlaying && queue.value.length) void startAt(Math.min(target, queue.value.length - 1))

      return
    }
    queue.value.splice(target, 1)
    if (target < index.value) index.value--
    const reindex = (items: number[]) => items.filter(i => i !== target).map(i => i > target ? i - 1 : i)
    history = reindex(history); bag = reindex(bag); priority = reindex(priority)
  }
  function move(from: number, to: number): void {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= queue.value.length || to >= queue.value.length || from === to) return
    const song = currentSong.value
    const [item] = queue.value.splice(from, 1)
    queue.value.splice(to, 0, item)
    // Preserve the *same* playing song and audio stream when moving another row.
    if (song) index.value = queue.value.indexOf(song)
    history = []; resetShuffle()
  }
  function clearUpcoming(): void {
    if (index.value < 0) return
    queue.value.splice(index.value + 1)
    history = []; resetShuffle()
  }
  async function toggle(): Promise<void> {
    if (!currentSong.value || loading.value) return
    if (!active) await startAt(index.value, false)
    else control(playing.value ? 'pause' : 'resume')
  }
  function nextIndex(): number {
    if (!queue.value.length) return -1
    while (priority.length) {
      const forced = priority.shift()!
      if (forced >= 0 && forced < queue.value.length && forced !== index.value) return forced
    }
    if (shuffle.value) {
      if (!bag.length && repeat.value === 'all') resetShuffle()
      if (!bag.length) return -1
      const pick = Math.floor(Math.random() * bag.length)
      return bag.splice(pick, 1)[0]
    }
    if (index.value + 1 < queue.value.length) return index.value + 1
    return repeat.value === 'all' ? 0 : -1
  }
  async function next(): Promise<void> {
    const chosen = nextIndex()
    if (chosen === -1) { control('pause'); return }
    await startAt(chosen)
  }
  async function previous(): Promise<void> {
    if (currentTime.value > 3) { seek(0); return }
    if (history.length) { await startAt(history.pop()!, false); return }
    if (!shuffle.value && index.value > 0) await startAt(index.value - 1)
    else seek(0)
  }
  async function onEnded(): Promise<void> {
    if (repeat.value === 'one') { await startAt(index.value, false); return }
    const chosen = nextIndex()
    if (chosen !== -1) await startAt(chosen)
    else playing.value = false
  }
  function seek(value: number): void {
    if (active && Number.isFinite(value)) control('seek', Math.max(0, Math.min(value, duration.value || value)))
  }
  function cycleRepeat(): void { repeat.value = repeat.value === 'off' ? 'all' : repeat.value === 'all' ? 'one' : 'off' }
  function clear(): void {
    ++generation
    stop()
    queue.value = []; index.value = -1; playing.value = false; loading.value = false
    currentTime.value = 0; duration.value = 0; error.value = ''; history = []; resetShuffle()
  }

  function persist(): void {
    if (!activeStorageKey || restoring) return
    try {
      const value: SavedQueue = { queue: queue.value, currentId: currentSong.value?.id ?? null, volume: volume.value, shuffle: shuffle.value, repeat: repeat.value }
      // Personal music metadata stored locally, no API credentials or stream URLs.
      localStorage.setItem(activeStorageKey, JSON.stringify(value))
    } catch { /* storage disabled or full */ }
  }
  function restoreForServer(url: string, userId: string | number): void {
    const key = `koel:queue:v5:${encodeURIComponent(url)}:${encodeURIComponent(String(userId))}`
    if (key === activeStorageKey) return
    restoring = true
    clear()
    activeStorageKey = key
    try {
      const raw = JSON.parse(localStorage.getItem(key) || 'null') as SavedQueue | null
      if (raw && Array.isArray(raw.queue)) {
        queue.value = raw.queue.filter((s): s is KoelSong => !!s && typeof s.id === 'string' && typeof s.title === 'string' && typeof s.artist === 'string' && typeof s.album === 'string').slice(0, 5000)
        index.value = raw.currentId ? queue.value.findIndex(s => s.id === raw.currentId) : -1
        volume.value = typeof raw.volume === 'number' ? Math.max(0, Math.min(100, raw.volume)) : 72
        shuffle.value = raw.shuffle === true
        repeat.value = ['off', 'all', 'one'].includes(raw.repeat) ? raw.repeat : 'off'
        // Intentionally do not autoplay after restart; metadata only is restored.
        duration.value = currentSong.value?.duration ?? 0
      }
    } catch { /* unreadable queue */ }
    history = []; resetShuffle()
    restoring = false
  }
  function detachServer(): void { persist(); activeStorageKey = ''; clear() }
  watch([queue, index, volume, shuffle, repeat], persist, { deep: true })

  return { queue, index, currentSong, playing, loading, currentTime, duration, volume, shuffle, repeat, error, hasNext, upcoming,
    select, playQueue, enqueue, enqueueMany, playNext, removeAt, move, clearUpcoming, toggle, next, previous, seek, cycleRepeat, clear, restoreForServer, detachServer }
})
