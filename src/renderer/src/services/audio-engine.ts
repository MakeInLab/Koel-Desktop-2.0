import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

export type Progress = {
  id: number
  position: number
  listened: number
  duration: number
  state: 'playing' | 'paused' | 'ended' | 'error'
  error: string | null
}

export const audioEngine = {
  subscribe: (fn: (value: Progress) => void) => listen<Progress>('progress', e => fn(e.payload)),
  send: (id: number, action: 'start'|'stop'|'resume'|'pause'|'seek'|'volume', value?: number, song?: string) =>
    invoke<void>('playback', {id, action, song, value})
}
