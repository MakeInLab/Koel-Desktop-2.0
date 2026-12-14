import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { api } from '../services/ipc'

const key = 'koel:discord:enabled'
const messages = {
  disabled: 'Partage désactivé.',
  idle: 'Partage activé. Lancez un morceau pour afficher votre écoute.',
  waiting: 'En attente de Discord Desktop. Le client réessaie automatiquement.',
  active: 'Activité envoyée à Discord. Sa visibilité dépend de vos paramètres de confidentialité.'
}
type Status = keyof typeof messages

export const useDiscordStore = defineStore('discord', () => {
  const enabled = ref(false)
  const busy = ref(false)
  const error = ref('')
  const status = ref<Status>('disabled')
  const message = computed(() => messages[status.value])
  let revision = 0

  async function setEnabled(value: boolean) {
    if (busy.value) return
    ++revision
    busy.value = true
    error.value = ''
    try {
      status.value = await api<Status>('discord', { enabled: value })
      enabled.value = value
      try {
        if (value) localStorage.setItem(key, 'true')
        else localStorage.removeItem(key)
      } catch {
        error.value = 'Impossible de mémoriser ce choix pour le prochain démarrage.'
      }
    } catch {
      error.value = 'Modification du partage impossible. Réessayez ou fermez le lecteur pour arrêter le partage.'
    } finally { busy.value = false }
  }
  async function restore() {
    try {
      await setEnabled(localStorage.getItem(key) === 'true')
    } catch { await setEnabled(false) }
  }
  async function refresh() {
    if (!enabled.value || busy.value) return
    const id = revision
    try {
      const current = await api<Status>('discord')
      if (id === revision) status.value = current
    } catch {
      if (id === revision) status.value = 'waiting'
    }
  }
  return { enabled, busy, error, message, restore, setEnabled, refresh }
})
