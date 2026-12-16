// Crée les paquets macOS (.zip avec MaTube.app) et Linux (.deb amd64/arm64/armhf + .tar.gz).
// Nécessite : zip, tar et dpkg-deb (Linux ou WSL).
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const root = path.join(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));
const V = pkg.version;
const dist = path.join(root, 'dist');
const work = path.join(dist, '_work');
const res = path.join(dist, 'MaTube', 'resources.neu');
const bin = n => path.join(root, 'bin', n);
const sh = (c, cwd) => execSync(c, { cwd, stdio: 'inherit' });
fs.rmSync(work, { recursive: true, force: true });

// ---------- macOS (Intel + Apple Silicon)
const app = path.join(work, 'mac', 'MaTube.app', 'Contents');
fs.mkdirSync(path.join(app, 'MacOS'), { recursive: true });
fs.mkdirSync(path.join(app, 'Resources'), { recursive: true });
fs.copyFileSync(bin('neutralino-mac_universal'), path.join(app, 'MacOS', 'MaTube'));
fs.chmodSync(path.join(app, 'MacOS', 'MaTube'), 0o755);
fs.copyFileSync(res, path.join(app, 'MacOS', 'resources.neu'));
fs.copyFileSync(path.join(root, 'build', 'icon.icns'), path.join(app, 'Resources', 'icon.icns'));
fs.writeFileSync(path.join(app, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>MaTube</string><key>CFBundleDisplayName</key><string>MaTube</string>
<key>CFBundleIdentifier</key><string>fr.marius.matube</string><key>CFBundleVersion</key><string>${V}</string><key>CFBundleShortVersionString</key><string>${V}</string>
<key>CFBundleExecutable</key><string>MaTube</string><key>CFBundleIconFile</key><string>icon</string><key>CFBundlePackageType</key><string>APPL</string>
<key>LSMinimumSystemVersion</key><string>10.15</string><key>NSHighResolutionCapable</key><true/><key>LSApplicationCategoryType</key><string>public.app-category.utilities</string>
</dict></plist>
`);
fs.writeFileSync(path.join(work, 'mac', 'LISEZ-MOI.txt'),
`MaTube pour macOS (10.15 Catalina et plus, Intel et Apple Silicon)

1. Glisse MaTube.app dans le dossier Applications.
2. Premier lancement : clic droit sur MaTube.app → Ouvrir → Ouvrir (app non signée).
3. Au premier lancement, MaTube télécharge son moteur (yt-dlp et ffmpeg), il faut Internet.
`);
const macZip = path.join(dist, 'MaTube-macOS.zip');
fs.rmSync(macZip, { force: true });
sh(`zip -qry "${macZip}" MaTube.app LISEZ-MOI.txt`, path.join(work, 'mac'));

const WRAP = (dir) => `#!/bin/sh
# Corrige l'écran noir de WebKitGTK sur beaucoup d'ordinateurs Linux
export WEBKIT_DISABLE_DMABUF_RENDERER=1
export WEBKIT_DISABLE_COMPOSITING_MODE=1
export GDK_BACKEND="\${GDK_BACKEND:-x11}"
cd ${dir}
exec ${dir === '"$(dirname "$(readlink -f "$0")")"' ? './' : dir + '/'}MaTube.bin "$@"
`;
// ---------- Linux .deb
const desktop = `[Desktop Entry]
Name=MaTube
Comment=Convertisseur vidéo en MP3 / MP4
Exec=/opt/matube/MaTube
Icon=matube
Terminal=false
Type=Application
Categories=AudioVideo;Network;
`;
for (const [arch, nb] of [['amd64', 'linux_x64'], ['arm64', 'linux_arm64'], ['armhf', 'linux_armhf']]) {
  const d = path.join(work, 'deb-' + arch);
  fs.mkdirSync(path.join(d, 'DEBIAN'), { recursive: true });
  fs.mkdirSync(path.join(d, 'opt', 'matube'), { recursive: true });
  fs.mkdirSync(path.join(d, 'usr', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(d, 'usr', 'share', 'applications'), { recursive: true });
  fs.mkdirSync(path.join(d, 'usr', 'share', 'icons', 'hicolor', '256x256', 'apps'), { recursive: true });
  fs.copyFileSync(bin('neutralino-' + nb), path.join(d, 'opt', 'matube', 'MaTube.bin'));
  fs.chmodSync(path.join(d, 'opt', 'matube', 'MaTube.bin'), 0o755);
  fs.writeFileSync(path.join(d, 'opt', 'matube', 'MaTube'), WRAP('/opt/matube'), { mode: 0o755 });
  fs.copyFileSync(res, path.join(d, 'opt', 'matube', 'resources.neu'));
  fs.symlinkSync('/opt/matube/MaTube', path.join(d, 'usr', 'bin', 'matube'));
  fs.writeFileSync(path.join(d, 'usr', 'share', 'applications', 'matube.desktop'), desktop);
  fs.copyFileSync(path.join(root, 'build', 'icon.png'), path.join(d, 'usr', 'share', 'icons', 'hicolor', '256x256', 'apps', 'matube.png'));
  fs.writeFileSync(path.join(d, 'DEBIAN', 'control'),
`Package: matube
Version: ${V}
Section: video
Priority: optional
Architecture: ${arch}
Depends: libwebkit2gtk-4.1-0 | libwebkit2gtk-4.0-37, ffmpeg, curl | wget
Maintainer: Marius
Description: MaTube
 Convertisseur gratuit de vidéos en MP3 / MP4 (YouTube, Vimeo, SoundCloud...).
`);
  sh(`dpkg-deb --root-owner-group -Zxz --build "${d}" "${path.join(dist, `MaTube-${V}-linux-${arch}.deb`)}"`);
}

// ---------- Linux .tar.gz (autres distributions)
const t = path.join(work, 'tar', 'MaTube');
fs.mkdirSync(t, { recursive: true });
fs.copyFileSync(bin('neutralino-linux_x64'), path.join(t, 'MaTube.bin'));
fs.chmodSync(path.join(t, 'MaTube.bin'), 0o755);
fs.writeFileSync(path.join(t, 'MaTube'), WRAP('"$(dirname "$(readlink -f "$0")")"'), { mode: 0o755 });
fs.copyFileSync(res, path.join(t, 'resources.neu'));
fs.copyFileSync(path.join(root, 'build', 'icon.png'), path.join(t, 'icon.png'));
fs.writeFileSync(path.join(t, 'install.sh'), `#!/bin/sh
# Installe MaTube dans ~/.local (sans droits administrateur)
set -e
DIR="$HOME/.local/share/matube-app"
mkdir -p "$DIR" "$HOME/.local/share/applications"
cp MaTube MaTube.bin resources.neu icon.png "$DIR/"
cat > "$HOME/.local/share/applications/matube.desktop" <<EOD
[Desktop Entry]
Name=MaTube
Comment=Convertisseur vidéo en MP3 / MP4
Exec=$DIR/MaTube
Icon=$DIR/icon.png
Terminal=false
Type=Application
Categories=AudioVideo;Network;
EOD
echo "MaTube est installé (menu des applications). Il faut aussi : ffmpeg et libwebkit2gtk."
`, { mode: 0o755 });
sh(`tar -czf "${path.join(dist, `MaTube-${V}-linux-x64.tar.gz`)}" MaTube`, path.join(work, 'tar'));

fs.rmSync(work, { recursive: true, force: true });
console.log('Paquets macOS et Linux créés dans dist/');
