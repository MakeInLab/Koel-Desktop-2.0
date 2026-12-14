<script setup lang="ts">
import AppIcon from '../components/AppIcon.vue'
import { ref, onMounted, onUnmounted } from 'vue'
import { useDiscordStore } from '../stores/discord'
import { usePreferencesStore, accents, surfaces } from '../stores/preferences'
import type { AccentColor, SurfaceStyle } from '../stores/preferences'
import { useKoelStore } from '../stores/koel'
import { usePlayerStore } from '../stores/player'
import { useAppUpdatesStore } from '../stores/app-updates'
import { APP_NAME, APP_VERSION } from '../../../shared/version'
const preferences = usePreferencesStore(), koel = useKoelStore(), player = usePlayerStore()
const appUpdates = useAppUpdatesStore()
const discord = useDiscordStore()
let discordTimer: number | undefined
onMounted(() => {
  void discord.refresh()
  discordTimer = window.setInterval(() => { void discord.refresh() }, 3000)
})
onUnmounted(() => window.clearInterval(discordTimer))
const accentOptions = Object.keys(accents) as AccentColor[]
const surfaceOptions = Object.keys(surfaces) as SurfaceStyle[]
const url = ref('https://'), email = ref(''), password = ref(''), remember = ref(true), otp = ref('')
function openMini(): void { window.desktop.native.openMini() }
async function connect(): Promise<void> { if (await koel.login({ url: url.value, email: email.value, password: password.value, remember: remember.value }) || koel.awaiting2FA) password.value = '' }
async function verify(): Promise<void> { if (await koel.verify(otp.value)) { password.value = ''; otp.value = '' } }
async function disconnect(): Promise<void> { player.detachServer(); await koel.logout() }
</script>
<template>
  <div class="page-title"><span class="eyebrow">PERSONNALISATION</span><h1>Paramètres</h1><p>Configurez votre expérience Koel Desktop.</p></div>
  <section class="settings-card">
    <div>
      <h2>Mises à jour de {{ APP_NAME }}</h2>
      <p>Version installée v{{ APP_VERSION }}</p>
    </div>
    <div role="status">
      <p v-if="appUpdates.checking">Vérification en cours…</p>
      <p v-else-if="appUpdates.result?.status === 'available'">
        La version <b>v{{ appUpdates.result.latestVersion }}</b> est disponible.
      </p>
      <p v-else-if="!appUpdates.error && appUpdates.result?.status === 'up-to-date'">Koel Desktop est à jour.</p>
      <p v-else-if="!appUpdates.error && appUpdates.result?.status === 'ahead'">
        Votre version est plus récente que la dernière version stable publiée (v{{ appUpdates.result.latestVersion }}).
      </p>
    </div>
    <p v-if="appUpdates.error" class="notice" role="alert">{{ appUpdates.error }}</p>
    <div class="update-actions">
      <button type="button" class="secondary-btn" :disabled="appUpdates.checking" @click="appUpdates.check()">
        Vérifier les mises à jour
      </button>
      <button v-if="appUpdates.result?.status === 'available'" type="button" class="secondary-btn" @click="appUpdates.openRelease()">
        Ouvrir la page de téléchargement
      </button>
    </div>
  </section>
  <section class="settings-card"><div><h2>Serveur Koel</h2><p>Connexion directe à votre instance Koel via HTTPS.</p></div>
    <div v-if="koel.connected" class="connection-status"><strong><AppIcon name="check" :size="16" /> Connecté : {{koel.session?.user.name}}</strong><small>{{koel.session?.email}} · {{koel.session?.url}} · {{koel.session?.version ?? 'Version inconnue'}}</small>
      <p v-if="koel.session?.storageWarning" class="notice" role="alert">{{koel.session.storageWarning}}</p>
      <small v-else>{{koel.session?.remembered ? 'Reconnexion automatique activée sur cet appareil.' : 'Session temporaire, jusqu’à la fermeture de l’application.'}}</small>
      <button class="secondary-btn" :disabled="koel.busy" @click="disconnect">Se déconnecter</button></div>
    <form v-else-if="!koel.awaiting2FA" class="connection-form" @submit.prevent="connect"><label>URL du serveur <input v-model.trim="url" type="url" required placeholder="https://music.exemple.fr" autocomplete="url" /></label><label>Email <input v-model.trim="email" type="email" required autocomplete="username" /></label><label>Mot de passe <input v-model="password" type="password" required autocomplete="current-password" /></label><label class="remember"><input v-model="remember" type="checkbox" :disabled="koel.busy" /> Rester connecté sur cet appareil</label><button class="primary-btn" type="submit" :disabled="koel.busy">{{koel.busy ? 'Connexion…' : 'Se connecter'}}</button></form>
    <form v-else class="connection-form" @submit.prevent="verify"><p>Vérification à deux facteurs demandée par Koel.</p><label>Code de vérification <input v-model.trim="otp" required autocomplete="one-time-code" /></label><button class="primary-btn" type="submit" :disabled="koel.busy">{{koel.busy ? 'Vérification…' : 'Valider le code'}}</button><button class="secondary-btn" type="button" @click="koel.awaiting2FA=false">Retour</button></form>
    <button v-if="koel.canRetryRestore && !koel.awaiting2FA" type="button" class="secondary-btn" :disabled="koel.busy" @click="koel.restore()">Réessayer la session mémorisée</button>
    <p class="muted">HTTP n'est accepté que sur localhost. Koel 9.15 utilise un jeton audio limité et Koel 10 fournit une URL de lecture signée. Aucun mot de passe n'est conservé.</p>
  </section>
  <section class="settings-card appearance-settings">
    <div><h2>Personnalisation</h2><p>Choisissez le style de Koel Desktop. Les changements sont instantanés et restent enregistrés sur cet appareil.</p></div>
    <div class="appearance-group">
      <strong>Couleur d'accentuation</strong>
      <p class="muted">Utilisée pour les boutons, les liens, le lecteur et les sélections.</p>
      <div class="appearance-swatches" role="group" aria-label="Couleur d'accentuation">
        <button v-for="key in accentOptions" :key="key" type="button" class="appearance-swatch" :class="{ 'is-selected': preferences.accent === key }" :aria-pressed="preferences.accent === key" :title="accents[key].label" @click="preferences.accent = key">
          <span class="appearance-swatch-dot" :style="{ background: accents[key].main }"><AppIcon v-if="preferences.accent === key" name="check" /></span>
          <span>{{ accents[key].label }}</span>
        </button>
      </div>
    </div>
    <div class="appearance-group">
      <strong>Ambiance</strong>
      <p class="muted">Modifie le fond, la barre latérale et les panneaux.</p>
      <div class="appearance-themes" role="group" aria-label="Ambiance de l'interface">
        <button v-for="key in surfaceOptions" :key="key" type="button" class="appearance-theme" :class="{ 'is-selected': preferences.surface === key }" :aria-pressed="preferences.surface === key" @click="preferences.surface = key">
          <span class="appearance-theme-preview" :style="{ background: surfaces[key].base, borderColor: surfaces[key].border }"><i :style="{ background: surfaces[key].sidebar }"></i><b :style="{ background: surfaces[key].panel }"></b></span>
          <span>{{ surfaces[key].label }}</span><AppIcon v-if="preferences.surface === key" name="check" class="appearance-theme-check" />
        </button>
      </div>
    </div>
    <div class="appearance-group appearance-options">
      <label class="setting-option"><div><strong>Affichage compact</strong><small>Réduit l'espacement des morceaux et des listes</small></div><input type="checkbox" v-model="preferences.compact" /></label>
      <label class="setting-option"><div><strong>Coins arrondis</strong><small>Arrondis des fenêtres, cartes et boutons</small></div><input type="checkbox" :checked="preferences.corners === 'rounded'" @change="preferences.corners = ($event.target as HTMLInputElement).checked ? 'rounded' : 'square'" /></label>
      <label class="setting-option"><div><strong>Texte agrandi</strong><small>Améliore la lisibilité des listes et des informations</small></div><input type="checkbox" :checked="preferences.fontSize === 'large'" @change="preferences.fontSize = ($event.target as HTMLInputElement).checked ? 'large' : 'normal'" /></label>
      <label class="setting-option"><div><strong>Réduire les animations</strong><small>Limite les transitions et les effets de mouvement</small></div><input type="checkbox" v-model="preferences.reducedMotion" /></label>
    </div>
    <div class="appearance-footer"><span class="muted">Préférences enregistrées automatiquement.</span><button type="button" class="secondary-btn" @click="preferences.resetAppearance()">Rétablir l'apparence par défaut</button></div>
  </section>
  <section class="settings-card">
    <div><h2>Discord Rich Presence</h2>
      <p>Ouvrez Discord sur cet ordinateur pour partager votre écoute. En pause, l’activité disparaît.</p>
    </div>
    <label class="setting-option">
      <div><strong>Afficher ma musique sur Discord</strong>
        <small>Partage le titre, l’artiste, l’album et la progression sur votre profil. Les pochettes et les liens Koel restent privés.</small>
      </div>
      <input type="checkbox" :checked="discord.enabled" :disabled="discord.busy"
        @change="discord.setEnabled(($event.target as HTMLInputElement).checked)" />
    </label>
    <p class="muted" role="status">{{ discord.message }}</p>
    <p v-if="discord.error" class="notice" role="alert">{{ discord.error }}</p>
  </section>
  <section class="settings-card"><div><h2>Audio natif Rust</h2>
    <p>Décodage Symphonia et sortie système par Rodio et CPAL. Limite de 128 Mio par morceau pour cette version de test.</p></div>
    <button class="secondary-btn" @click="openMini()">Activer le mode mini-lecteur</button>
  </section>
</template>

<style scoped>
.update-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0 12px;
}
</style>
