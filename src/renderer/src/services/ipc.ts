import { invoke } from '@tauri-apps/api/core'
export async function api<T>(op: string, args: unknown = {}): Promise<T> {
  try { return await invoke<T>('api', { op, args }) }
  catch (e) { throw new Error(String(e)) }
}
