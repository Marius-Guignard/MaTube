# MaTube pour Android

Même MaTube que sur ordinateur : colle un lien ou tape le titre d'une musique, choisis MP3 ou MP4, et le fichier arrive dans **Téléchargements/MaTube** sur le téléphone.
Astuce : dans l'appli YouTube, bouton **Partager** → **MaTube**, le lien arrive tout seul.

Télécharge seulement des contenus dont tu as le droit.

## Fabriquer l'APK avec Android Studio

1. Installe **Android Studio** (gratuit) : https://developer.android.com/studio
2. Ouvre Android Studio → **Open** → choisis ce dossier (`Android`).
3. Attends la fin de la barre en bas (« Gradle sync », quelques minutes la première fois).
4. Menu **Build** → **Generate App Bundles or APKs** → **Generate APKs**.
5. Clique sur **locate** dans la bulle qui apparaît : l'APK est dans
   `app/build/outputs/apk/release/` ou `debug/` → prends **app-universal-…apk** (marche sur tous les téléphones).

## Installer sur le téléphone

1. Copie l'APK sur le téléphone (câble USB, Google Drive, mail…).
2. Ouvre-le : Android demande d'autoriser « Installer des applis inconnues » → **Autoriser**.
3. Installe, puis ouvre MaTube. Le premier lancement prend une minute (préparation du moteur).

## Structure

| Fichier | Rôle |
|---|---|
| `app/src/main/assets/index.html` | Interface (recherche, formats, liste des conversions) |
| `app/src/main/java/fr/marius/matube/MainActivity.kt` | Moteur : recherche, téléchargement, conversion (yt-dlp + ffmpeg), enregistrement dans Téléchargements |
| `app/src/main/AndroidManifest.xml` | Nom, icône, autorisations, « Partager vers MaTube » |
| `app/build.gradle.kts` | Réglages de l'appli (Android 10 et plus) |
