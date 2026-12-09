import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { AppUpdateResult } from '../../../shared/desktop'

export const useAppUpdatesStore = defineStore('app-updates', () => {
  const result = ref<AppUpdateResult | null>(null)
  const checking = ref(false)
  const error = ref('')

  async function check(): Promise<void> {
    if (checking.value) return
    checking.value = true
    error.value = ''
    try {
      result.value = await window.desktop.checkAppUpdate()
    } catch {
      error.value = 'Impossible de vérifier les mises à jour. Réessayez dans quelques instants.'
    } finally {
      checking.value = false
    }
  }

  async function openRelease(): Promise<void> {
    try {
      await window.desktop.openLatestAppRelease()
    } catch {
      error.value = 'Impossible d’ouvrir la page des versions dans votre navigateur.'
    }
  }

  return { result, checking, error, check, openRelease }
})
