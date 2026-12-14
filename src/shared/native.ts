export type NativeAPI = {
  getMiniMode(): Promise<boolean>
  onMiniMode(callback: (active: boolean) => void): () => void
  openMini(): void
  closeMini(): void
}
