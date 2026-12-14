<div align="center">

<img src="docs/images/hero.png" alt="Koel Desktop 2.0 — Votre musique. Votre bureau." width="100%" />

[![Version 0.8.0](https://img.shields.io/badge/version-0.8.0-c98bde?style=for-the-badge)](#installation)
[![Windows x64](https://img.shields.io/badge/Windows-x64-c98bde?style=for-the-badge)](#installation)
[![Debian 13 amd64](https://img.shields.io/badge/Debian_13-amd64-c98bde?style=for-the-badge&logo=debian&logoColor=white)](#installation)
[![Licence MIT](https://img.shields.io/badge/licence-MIT-c98bde?style=for-the-badge)](LICENSE)

# Koel Desktop 2.0 · v0.8.0

**Écoutez votre bibliothèque Koel sur Windows et Debian.**  
Explorez vos albums, préparez vos playlists et gardez le mini-lecteur à portée de main.

[Télécharger](https://github.com/MakeInLab/Koel-Desktop-2.0/releases) · [Aperçu](#aperçu) · [Installation](#installation) · [Compilation](#compilation) · [GitHub Actions](#github-actions) · [Contribuer](CONTRIBUTING.md)

</div>

## Nouveautés de la v0.8.0

Cette édition, nommée **Koel Desktop Native**, passe d’Electron à **Tauri 2**. L’interface reste en Vue 3 et le moteur audio tourne désormais en Rust. Symphonia décode les morceaux, puis Rodio et CPAL les envoient vers la sortie audio par défaut du système.

- **Koel 9.15.0 et 10.0.0** — Le client utilise le jeton audio dédié de Koel 9.15 ou l’URL signée fournie par Koel 10.
- **Reprise dans Koel Web 10** — Desktop envoie le titre et sa position au démarrage de la lecture, puis toutes les cinq secondes de progression et à la pause si la position a changé. Rechargez Koel Web avec le même compte pour retrouver le titre en pause. La file Web reste indépendante. En cas de lectures simultanées, le dernier appareil qui envoie sa position peut remplacer celle de l’autre.
- **Statistiques d’écoute** — Le lecteur signale une écoute à Koel après 25 % du morceau réellement écouté. Les sauts dans la piste sont exclus.
- **Discord Rich Presence** — Partagez le morceau en cours sur votre profil Discord depuis les paramètres. Cette option est désactivée par défaut.
- **Reconnexion automatique** — La session est sauvegardée dans un fichier local chiffré si vous cochez **Rester connecté sur cet appareil**.
- **Mises à jour du client** — Au démarrage, l’application recherche la dernière version stable publiée sur GitHub. Vous pouvez aussi lancer la vérification dans **Paramètres → Mises à jour de Koel Desktop 2.0**.

> **Version de test.** Le paquet Debian 13 amd64 a été compilé. La compilation Windows et les essais sur un serveur Koel réel restent à valider. Si vous utilisez déjà l’édition Electron, vous pouvez la conserver pendant les essais.

## Aperçu

<div align="center">
  <img src="docs/images/app-overview.png" alt="Fenêtre principale avec navigation, bibliothèque et barre de lecture" width="100%" />
  <br />
  <sub>Fenêtre principale sous Windows</sub>
  <br /><br />
  <img src="docs/images/player-controls.png" alt="Mini-lecteur avec volume, commandes de lecture et barre de progression" width="481" />
  <br />
  <sub>Mini-lecteur flottant</sub>
</div>

Ces captures proviennent de l’édition Electron. La version native reprend cette interface avec les icônes Papicons. L’apparence varie selon le thème et le système.

## Fonctionnalités

| Dans l’application | Ce que vous pouvez faire |
| --- | --- |
| Bibliothèque | Rechercher des titres, parcourir les albums et les artistes, retrouver un album par son artiste. |
| Playlists | Créer une playlist, ajouter des morceaux ou en retirer selon vos droits sur le serveur. |
| File de lecture | Choisir le prochain titre, déplacer les morceaux, activer la lecture aléatoire ou la répétition. |
| Mini-lecteur | Garder les commandes au premier plan et redimensionner la fenêtre de **380 × 190** à **600 × 300 px**. |
| Apparence | Choisir **Nuit**, **Graphite** ou **Océan**, modifier la couleur d’accentuation, la densité et les animations. |

Le client conserve vos préférences, la file, le volume et les modes de lecture entre les sessions. La lecture ne démarre pas automatiquement à la réouverture. Le mini-lecteur garde ses dimensions jusqu’à la fermeture de l’application.

## Installation

Consultez les [versions publiées sur GitHub](https://github.com/MakeInLab/Koel-Desktop-2.0/releases). Pour essayer une compilation avant sa publication, téléchargez les [fichiers produits par GitHub Actions](#github-actions).

| Plateforme | Fichier à choisir | Utilisation |
| --- | --- | --- |
| Windows x64 | `Koel-Desktop-Native-0.8.0-x64-setup.exe` | Lancez l’installateur NSIS et suivez les étapes. |
| Windows x64 | `Koel-Desktop-Native-0.8.0-x64.exe` | Lancez directement l’exécutable avec WebView2 installé. |
| Debian 13 amd64 | `koel-desktop-native_0.8.0_amd64.deb` | Installez le paquet avec APT. |

Les fichiers produits par le workflow ne sont pas signés numériquement. Chaque archive contient les empreintes des fichiers dans `SHA256SUMS.txt`.

### Windows

L’application utilise [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). Si le composant est absent, installez-le avant de lancer l’exécutable seul. Les outils de développement sont nécessaires uniquement pour compiler le projet.

### Debian

Ouvrez un terminal dans le dossier du paquet téléchargé. Adaptez le nom du fichier si nécessaire.

```bash
sudo apt install ./koel-desktop-native_0.8.0_amd64.deb
```

Ouvrez **Koel Desktop Native** depuis le menu des applications avec votre compte utilisateur habituel.

## Première connexion

1. Ouvrez **Paramètres → Serveur Koel**.
2. Saisissez l’adresse HTTPS finale de votre instance Koel, par exemple `https://musique.exemple.fr`. Le client ne suit pas les redirections HTTP. Les adresses locales comme `http://localhost:8000` sont acceptées.
3. Saisissez votre adresse e-mail et votre mot de passe. Sur un appareil partagé, décochez **Rester connecté sur cet appareil**.
4. Cliquez sur **Se connecter**. Si votre serveur demande un code de double authentification, saisissez-le puis validez.

**Vous venez d’Electron ?** Connectez-vous une première fois dans l’application native. L’ancien fichier de session reste intact. La file et les préférences d’Electron ne sont pas importées.

**Vous utilisiez déjà la version Rust ?** Si vos jetons se trouvent dans le coffre système, le client les convertit au démarrage en fichier chiffré et remplace l’ancienne entrée du coffre par la clé.

<details>
<summary><strong>Où ma session est-elle enregistrée ?</strong></summary>

Le fichier `koel-session.enc` contient l’adresse du serveur, les jetons Koel et, pour les nouvelles connexions, votre adresse e-mail. Rust le chiffre avec AES-256-GCM. Le mot de passe et le code de vérification ne sont pas enregistrés.

| Système | Fichier de session | Emplacement de la clé |
| --- | --- | --- |
| Windows | `%LOCALAPPDATA%\fr.makeinlab.koeldesktop.native\koel-session.enc` | Gestionnaire d’identifiants Windows |
| Debian | `~/.local/share/fr.makeinlab.koeldesktop.native/koel-session.enc` | Trousseau Secret Service, par exemple GNOME Keyring |

Sous Debian, si `XDG_DATA_HOME` est défini, il remplace `~/.local/share`. Copier le fichier seul ne transfère pas la connexion.

Fermer l’application conserve la session mémorisée. **Se déconnecter** supprime le fichier et la clé et demande au serveur de révoquer le jeton.

</details>

<details>
<summary><strong>Que faire si la reconnexion échoue ?</strong></summary>

- **Serveur indisponible** — La session est conservée. Une fois le serveur accessible, ouvrez **Paramètres → Réessayer la session mémorisée**.
- **Session expirée** — Une réponse HTTP 401 pendant la restauration entraîne la suppression de la session. Connectez-vous à nouveau.
- **Coffre verrouillé ou dossier inaccessible** — Vérifiez les droits sur le dossier de données et déverrouillez le trousseau. La connexion peut rester temporaire. Aucun fichier de secours en clair n’est créé.
- **Échec de suppression** — Avant de partager l’appareil, vérifiez le fichier local et l’entrée `fr.makeinlab.koeldesktop.native` dans le coffre.

</details>

## Lecture et statistiques

Le lecteur télécharge progressivement les données audio. Les essais de décodage ont couvert **MP3, FLAC, WAV, Ogg Vorbis et M4A/AAC** sur une sortie virtuelle avec des serveurs simulés. Le moteur utilise la sortie par défaut du système sans lecteur HTML de secours.

Pour un morceau de **quatre minutes**, l’écoute est déclarée après **une minute** de passages distincts. Avancer de deux minutes dans la piste ne suffit pas. Rejouer le même passage pendant une lecture ne le comptabilise pas deux fois.

Une fois le seuil atteint, le client envoie une seule requête `POST /api/interaction/play` pour cette lecture. Si la réponse se perd, il ne réessaie pas automatiquement afin d’éviter un double comptage.

### Discord Rich Presence

1. Lancez l’application de bureau Discord sur le même ordinateur.
2. Ouvrez **Paramètres → Discord Rich Presence** dans Koel Desktop et cochez **Afficher ma musique sur Discord**.
3. Lancez un morceau. La rubrique indique si Discord a reçu la demande. Si votre profil ne montre aucune activité, vérifiez les paramètres de confidentialité des activités dans Discord.

Le lecteur indique le titre, l’artiste et l’album en mode « Écoute ». Lorsque la durée est connue, il envoie aussi les horaires de début et de fin pour afficher la progression. Une pause, la fin de la lecture, la déconnexion de Koel ou la désactivation du partage retire l’activité. La reprise et les changements de position actualisent la progression.

Le choix est mémorisé sur cet appareil, y compris si vous changez de compte Koel. Sur un ordinateur partagé, désactivez cette option après utilisation. Les pochettes, les URL de diffusion et les identifiants Koel ne sont pas inclus dans les données de présence. Le client utilise l’identifiant Discord intégré à Koel Desktop. Aucun jeton Discord n’est demandé.

Si Discord est fermé, la musique continue. Pendant la lecture, le client réessaie de joindre Discord après 15 secondes en cas d’échec. La connexion passe par le canal local de Discord Desktop.

### Limites actuelles

- Le tampon peut conserver jusqu’à **128 Mio** de données compressées par morceau. Le téléchargement est limité à **180 secondes**. Avancer au-delà des données disponibles peut entraîner une attente.
- Si vous changez de périphérique audio, relancez le morceau. Le choix de la sortie dans l’application, le fondu enchaîné, la lecture sans interruption et le mode hors connexion restent à développer.
- Les touches multimédias globales, les notifications système et l’icône de la zone de notification de l’édition Electron ne sont pas encore disponibles dans cette édition.

## Compilation

L’interface utilise **Vue 3, TypeScript, Pinia, Vue Router et Vite**. [Tauri 2](src-tauri/) relie l’interface au [moteur Rust](engine/), qui gère les requêtes vers Koel, les sessions et l’audio.

Installez **Node.js 24.11 ou supérieur**, npm et [Rust avec Cargo](https://rustup.rs/). Le workflow utilise Rust **1.90.0**.

<details>
<summary><strong>Prérequis Windows x64</strong></summary>

Installez les [outils de compilation de Visual Studio](https://visualstudio.microsoft.com/visual-cpp-build-tools/) et sélectionnez **Développement Desktop en C++** avec MSVC et le SDK Windows. Installez également WebView2 et utilisez la chaîne Rust MSVC. Rouvrez PowerShell après l’installation.

</details>

<details>
<summary><strong>Prérequis Debian 13 amd64</strong></summary>

```bash
sudo apt update
sudo apt install build-essential pkg-config libwebkit2gtk-4.1-dev libgtk-3-dev \
  libasound2-dev libdbus-1-dev librsvg2-dev libxdo-dev libssl-dev \
  libayatana-appindicator3-dev ca-certificates curl file git xz-utils
```

</details>

Si vous avez téléchargé l’archive des sources, ouvrez le dossier contenant `package.json`. Pour récupérer le dépôt avec Git, utilisez les commandes suivantes.

```bash
git clone https://github.com/MakeInLab/Koel-Desktop-2.0.git
cd Koel-Desktop-2.0
```

Vérifiez que le dossier `src-tauri` est présent, puis lancez les commandes depuis la racine du projet.

```bash
npm ci
npm run verify
npm run dev
```

| Commande | Résultat |
| --- | --- |
| `npm run dev` | Construit l’interface et lance Tauri. Relancez la commande après une modification de Vue. |
| `npm run typecheck` | Vérifie les types de l’interface. |
| `npm test` | Exécute les tests JavaScript et Rust avec un serveur Koel simulé. |
| `npm run web` | Construit uniquement l’interface dans `dist/`. |
| `npm run verify` | Vérifie les types, lance les tests, construit l’interface et contrôle la compilation Rust. |
| `npm run build` | Produit le binaire seul dans `src-tauri/target/release/`. |
| `npm run dist:win` | Sur Windows, produit l’installateur dans `src-tauri/target/release/bundle/nsis/`. |
| `npm run dist:linux` | Sur Debian, produit le paquet dans `src-tauri/target/release/bundle/deb/`. |

<details>
<summary><strong>Tester la sortie audio et le compteur d’écoutes</strong></summary>

Le test audio est exclu de la suite ordinaire pour éviter de déclencher du son par surprise. Placez un court extrait de deux secondes nommé `extrait.flac` à la racine du projet. Le test le joue à faible volume avec Koel 9.15 puis Koel 10 simulés.

**PowerShell**

```powershell
$env:KOEL_AUDIO_FIXTURE = (Resolve-Path .\extrait.flac).Path
cargo test --manifest-path engine/Cargo.toml --test koel output -- --ignored --nocapture
```

**Bash**

```bash
KOEL_AUDIO_FIXTURE="$PWD/extrait.flac" cargo test --manifest-path engine/Cargo.toml --test koel output -- --ignored --nocapture
```

Sur un serveur réel, notez le compteur d’un morceau de quatre minutes. Avancez de deux minutes dès le départ. Vérifiez que le compteur reste inchangé après 30 secondes d’écoute, puis augmente d’une unité après un peu plus d’une minute d’écoute effective.

</details>

## GitHub Actions

Le [workflow Koel Desktop Native](.github/workflows/build.yml) lance les compilations **Windows x64** et **Debian 13 amd64** en parallèle. Le dossier `.github` doit être à la racine du dépôt, avec le workflow et [l’action de compilation](.github/actions/build/action.yml).

- **Automatiquement** à chaque push sur `main` ou à l’envoi d’un tag commençant par `v`.
- **Manuellement** depuis [Actions → Koel Desktop Native](https://github.com/MakeInLab/Koel-Desktop-2.0/actions/workflows/build.yml) → **Run workflow**. Le workflow doit être présent sur la branche par défaut.

Chaque tâche exécute `npm ci` et `npm run verify` avant la compilation. Ouvrez l’exécution terminée et téléchargez les archives dans **Artifacts**. La durée de conservation configurée est de **30 jours**.

### Préparer une nouvelle version

1. Modifiez `APP_VERSION` dans [src/shared/version.ts](src/shared/version.ts), sans préfixe `v`.
2. Lancez `npm run version:sync` pour synchroniser les manifestes et les fichiers de verrouillage. Actualisez le titre, le badge et les exemples du README.
3. Enregistrez les modifications dans Git et poussez le tag correspondant, par exemple `v0.8.0`. Un tag différent de la version du projet bloque la compilation.
4. Vérifiez les fichiers produits et publiez-les dans une **release stable** sur GitHub. Le workflow dispose uniquement d’un accès en lecture au dépôt. La publication reste manuelle.

Le client détecte les releases stables publiées. Un bouton ouvre la page de téléchargement lorsqu’une version plus récente est disponible.

## Participer

Pour proposer une amélioration ou signaler un problème, consultez le [guide de contribution](CONTRIBUTING.md). Précisez les versions du client, du serveur Koel et de votre système. Masquez vos identifiants et les URL de lecture dans les captures et les journaux.

Pour signaler une vulnérabilité, suivez les [consignes de sécurité](SECURITY.md).

## Licence et crédits

Koel Desktop 2.0 est un client communautaire indépendant, sans affiliation officielle avec le projet Koel. Les marques citées appartiennent à leurs détenteurs respectifs.

Le projet est distribué sous [licence MIT](LICENSE). Les [Papicons](https://icons.papillon.bzh/) de l’Association Papillon sont utilisées sous [licence MIT](src/renderer/public/papicons-LICENSE.txt).
