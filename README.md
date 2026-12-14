# Koel Desktop 2.0 • 0.8.0

Cette branche expérimentale remplace Electron par Tauri 2. Le lecteur Vue 3 et Pinia commande un moteur Rust. Le son passe par Symphonia, Rodio et CPAL. Il n'y a pas de lecteur HTML de secours.

## Essayer la version Debian

Sur Debian 13 amd64, dans le dossier contenant le paquet téléchargé, exécuter `sudo apt install ./koel-desktop-native_0.8.0_amd64.deb`. Lancer ensuite Koel Desktop Native depuis le menu d'applications, avec le compte utilisateur habituel. Le paquet de test est non signé.

Dans Paramètres, saisir l'adresse HTTPS du serveur, puis se connecter. Une URL HTTP est acceptée uniquement sur localhost. Les redirections HTTP ne sont pas suivies. Utiliser l'adresse finale du serveur.

## Compiler les sources

Installer Node.js 24.11 ou supérieur, npm et Rust stable avec Cargo. Les fichiers de verrouillage ont été testés avec Rust 1.90. Sur Debian 13, installer les dépendances natives.

```bash
sudo apt update
sudo apt install build-essential pkg-config libwebkit2gtk-4.1-dev libgtk-3-dev libasound2-dev libdbus-1-dev librsvg2-dev libxdo-dev libssl-dev libayatana-appindicator3-dev curl file
npm ci
npm run verify
npm run dev
```

- `npm run build` produit le binaire seul.
- `npm run dist:linux` génère un paquet dans `src-tauri/target/release/bundle/deb/`.
- `npm run dist:win` cible NSIS depuis Windows avec Visual Studio Build Tools C++, WebView2 et Rust MSVC. Ce chemin reste à tester.
- `npm run web` reconstruit uniquement l'interface. Relancer le mode développement après modification de Vue.
- Modifier `src/shared/version.ts` puis lancer `npm run version:sync` pour synchroniser les manifestes et les fichiers de verrouillage.

## Rester connecté

Dans Paramètres, laisser **Rester connecté sur cet appareil** coché à la connexion. Le choix reste valable après la double authentification. La fermeture de la fenêtre conserve la session. Le bouton **Se déconnecter** supprime le fichier et la clé et demande au serveur de révoquer le jeton. Pour un appareil partagé, décocher l’option avant la connexion.

Rust chiffre le fichier `koel-session.enc` avec AES-256-GCM. Il contient l’adresse du serveur, les jetons Koel et, pour les nouvelles connexions, l’adresse e-mail. Le mot de passe et le code de vérification ne sont jamais enregistrés. La clé aléatoire reste dans le Gestionnaire d’identifiants Windows ou le trousseau Secret Service de la session Linux. Copier le fichier seul ne transfère pas la connexion.

| Système | Emplacement par défaut |
| --- | --- |
| Windows | `%LOCALAPPDATA%\fr.makeinlab.koeldesktop.native\koel-session.enc` |
| Debian | `~/.local/share/fr.makeinlab.koeldesktop.native/koel-session.enc` ou sous `$XDG_DATA_HOME` |

La version Rust précédente conservait les jetons dans le coffre système. Au premier lancement, le client convertit cette entrée en fichier chiffré, puis la remplace par la clé. Cette conversion concerne uniquement la version Rust. Le fichier Electron est laissé intact. Pour passer directement d’Electron à cette version, se reconnecter une fois.

Sous Debian, utiliser un trousseau compatible et déverrouillé, par exemple GNOME Keyring. Si le coffre ou le dossier de données est inaccessible, la connexion peut être utilisée temporairement et un avertissement apparaît dans Paramètres. Aucun fichier de secours en clair n'est créé. En cas d’échec de suppression, vérifier le fichier local et l’entrée `fr.makeinlab.koeldesktop.native` avant de partager l’appareil.

Au démarrage, le client vérifie la session auprès de Koel. Si le serveur est indisponible, utiliser **Réessayer la session mémorisée** dans Paramètres. Une réponse HTTP 401 pendant la restauration supprime la session expirée et impose une nouvelle connexion.

## Fonctionnement

- Rust résout le lien signé de Koel 10 ou le jeton audio limité de Koel 9.15 et télécharge progressivement les données.
- Le lecteur conserve le volume, la file, la répétition et la lecture aléatoire dans le stockage local de la WebView. Les préférences et la file de la version Electron ne sont pas importées.
- Le moteur calcule la durée des intervalles lus, fusionne les chevauchements et exclut les sauts. À 25 % du morceau, le client envoie une fois `POST /api/interaction/play`. Une erreur réseau ne déclenche pas de nouvelle tentative pour éviter un double comptage.
- La vérification des versions interroge la dernière publication stable de MakeInLab/Koel-Desktop-2.0 sur GitHub au lancement et dans les paramètres. Elle ouvre la page de téléchargement à la demande.

## Limites de cette version de test

- Le tampon en mémoire conserve les données compressées du morceau, dans une limite de 128 Mio. Le téléchargement est limité à 180 secondes. Une avance au-delà de la zone disponible peut attendre le réseau. La précision du déplacement dépend du format et des en-têtes HTTP.
- Seule la sortie audio par défaut est utilisée. En cas de changement de périphérique, relancer le morceau. Le fondu, la lecture sans coupure et le mode hors connexion restent à développer.
- Discord, les touches multimédias globales, les notifications système et l'icône de zone de notification ne sont pas portés. Le mini-lecteur conserve sa taille pendant la session.
- La fenêtre native et la lecture sur un vrai serveur doivent être validées sur chaque plateforme. Conserver la version Electron 0.8.0 pour l'usage quotidien pendant les essais.

## Contrôles de lecture

`npm test` lance les tests de l'interface et du moteur avec un serveur HTTP local simulé. Le test de sortie audio, séparé pour éviter de démarrer du son par surprise, accepte un échantillon de deux secondes. Il joue deux fois le fichier à faible volume, une fois pour chaque version de Koel simulée.

```bash
KOEL_AUDIO_FIXTURE="$PWD/extrait.flac" cargo test --manifest-path engine/Cargo.toml --test koel output -- --ignored --nocapture
```

Pour un essai réel, choisir un morceau de quatre minutes et noter son compteur avant lecture. Avancer de deux minutes, écouter 30 secondes et vérifier que le compteur reste inchangé. Continuer jusqu'à dépasser 60 secondes effectivement lues et vérifier une seule nouvelle écoute. Tester ensuite pause, reprise, morceau suivant, mini-lecteur et répétition.

## Crédits

Les [Papicons](https://icons.papillon.bzh/) de l'Association Papillon sont distribuées sous [licence MIT](src/renderer/public/papicons-LICENSE.txt).

## Compilation automatique sur GitHub

Placer le contenu du projet à la racine du dépôt. Les dossiers `.github/workflows` et `.github/actions` doivent être suivis par Git, au même niveau que `package.json`.

Le workflow **Koel Desktop Native** compile les deux plateformes en parallèle après un push sur `main`, après un push de tag commençant par `v`, ou depuis **Actions → Koel Desktop Native → Run workflow** sur la branche choisie. Pour le lancement manuel, le workflow doit déjà se trouver sur la branche par défaut du dépôt.

1. Définir la version dans `src/shared/version.ts`, puis exécuter `npm run version:sync` et enregistrer les changements dans Git.
2. Pour une compilation de version, pousser un tag identique à la version préfixée par `v`, par exemple `v0.8.0`. Un tag différent fait échouer le contrôle avant compilation.
3. Ouvrir l'exécution dans **Actions** puis télécharger les archives sous **Artifacts**. Elles sont conservées 30 jours.

L'archive Windows x64 contient le programme d'installation NSIS et l'exécutable seul, qui nécessite WebView2. L'archive Linux x64 contient le paquet Debian 13 amd64. Chaque archive inclut les empreintes SHA-256 dans `SHA256SUMS.txt`.

Les tâches exécutent `npm ci` et `npm run verify` avant la compilation. Elles disposent uniquement d'un accès en lecture au contenu du dépôt. Les fichiers ne sont ni signés ni publiés automatiquement dans GitHub Releases. Pour que le client détecte une nouvelle version, publier une release stable avec les fichiers vérifiés.
