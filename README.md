# MaTube

Convertisseur gratuit de vidéos en MP3 / MP4, sans pub et sans version payante.

- **Colle un lien** (YouTube, Vimeo, Dailymotion, SoundCloud, X, TikTok, Facebook… plus de 1 000 sites) ou **tape une recherche** : MaTube affiche les vidéos correspondantes, avec des boutons MP3 / MP4 / Autre format.
- Formats : MP3, MP3 HD 320k, M4A, WAV, FLAC, MP4 360p, 720p, 1080p, meilleure qualité (jusqu'à 4K), WEBM.
- Playlist entière en une fois (case « Toute la playlist »).
- Plusieurs conversions en même temps, avec barre de progression, bouton Annuler, et « Ouvrir » / « Afficher » quand c'est fini.
- Les fichiers vont dans **Téléchargements\MaTube** (modifiable avec « Changer »).
- MP3 et M4A : pochette et titre intégrés au fichier.

Au premier lancement, MaTube télécharge son moteur (yt-dlp, ffmpeg et Deno, environ 150 Mo sous Windows) dans `%APPDATA%\MaTube\bin`. Il met yt-dlp à jour tout seul à chaque lancement (YouTube change souvent ; bouton « Mettre à jour le moteur » en bas de la page).

Télécharge seulement des contenus dont tu as le droit (tes vidéos, contenus libres…). Les conditions d'utilisation de YouTube interdisent de télécharger leurs vidéos sans autorisation.

## Installer (tout est dans `dist/`)

| Système | Fichier |
|---|---|
| Windows 10 / 11 | `dist/MaTube-Setup-1.0.0.exe` (ou portable : `dist/app/MaTube.exe` + `resources.neu`) |
| macOS 10.15 et plus (Intel / Apple Silicon) | `dist/MaTube-macOS.zip` |
| Linux Debian/Ubuntu | `dist/MaTube-1.0.0-linux-amd64.deb` (`arm64`, `armhf` pour Raspberry Pi) |
| Linux (autres) | `dist/MaTube-1.0.0-linux-x64.tar.gz` puis `./install.sh` |

Windows peut afficher « Windows a protégé votre ordinateur » (installateur non signé) : **Informations complémentaires** puis **Exécuter quand même**.
macOS : app non signée, clic droit sur l'app → Ouvrir → Ouvrir. macOS 10.14 Mojave n'est pas pris en charge (yt-dlp demande 10.15 ou plus).
Linux : `sudo apt install ./MaTube-1.0.0-linux-amd64.deb` (installe aussi ffmpeg et libwebkit2gtk).

## Structure du projet

| Fichier | Rôle |
|---|---|
| `resources/index.html` | Interface (barre de lien / recherche, formats, liste des conversions) |
| `resources/styles.css` | Styles (thème clair et sombre automatique) |
| `resources/app.js` | Tout le code : installation du moteur, recherche, aperçu, conversion, progression |
| `resources/icon.png` | Icône de la fenêtre |
| `neutralino.config.json` | Fenêtre de l'application et autorisations |
| `installer.nsi` | Installateur Windows (NSIS, en français) |
| `scripts/set-icon.js` | Prépare `dist/app/` (exécutable Windows + resources.neu) |
| `scripts/package-all.js` | Crée les paquets macOS et Linux |
| `build/icon.ico`, `icon.icns`, `icon.png` | Icônes |

## Reconstruire

Prérequis : [Node.js](https://nodejs.org), [NSIS](https://nsis.sourceforge.io) (`makensis`) et, pour les paquets mac/Linux, `zip`, `tar`, `dpkg-deb` (Linux ou WSL).

```
npm install
npx neu update      # télécharge les exécutables Neutralino dans bin/
npm run dist        # dist/app/, dist/MaTube-Setup-1.0.0.exe, paquets macOS et Linux
```

`npm start` lance MaTube directement pour le tester.
