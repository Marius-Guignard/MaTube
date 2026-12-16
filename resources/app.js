// MaTube — convertisseur vidéo → MP3 / MP4, gratuit et sans pub.
// Moteur : yt-dlp + ffmpeg, téléchargés automatiquement au premier lancement
// dans le dossier de données de l'utilisateur (puis mis à jour à chaque lancement).
'use strict';
Neutralino.init();

const $ = id => document.getElementById(id);
const IS_WIN = NL_OS === 'Windows';
const IS_MAC = NL_OS === 'Darwin';
const IS_LINUX_ARMHF = () => !IS_WIN && !IS_MAC && ARCH !== 'x64' && ARCH !== 'arm64';
const ARCH = NL_ARCH; // x64 | arm64 | arm

let dataDir, binDir, YT, FF = '', DENO, outDir;
let enginePromise = Promise.resolve();

// ---------------------------------------------------------------- utilitaires
const native = p => IS_WIN ? p.replace(/\//g, '\\') : p;
function q(s) { // met un argument entre guillemets pour le shell
  s = String(s);
  // seuls les chemins de fichiers Windows (C:\...) sont convertis, jamais les liens ni les options
  if (IS_WIN && /^[A-Za-z]:[\\/]/.test(s)) s = native(s);
  return IS_WIN ? '"' + s.replace(/"/g, '') + '"' : "'" + s.replace(/'/g, `'\\''`) + "'";
}
async function exists(p) { try { await Neutralino.filesystem.getStats(p); return true; } catch { return false; } }
async function mkdir(p) {
  if (await exists(p)) return;
  try { await Neutralino.filesystem.createDirectory(p); }
  catch { await Neutralino.os.execCommand(IS_WIN ? `mkdir ${q(p)}` : `mkdir -p ${q(p)}`); }
}
async function rm(p) { try { await Neutralino.filesystem.remove(p); } catch {} }
const withTimeout = (pr, ms) => Promise.race([Promise.resolve(pr).catch(() => {}), new Promise(r => setTimeout(r, ms))]);
const exec = cmd => Neutralino.os.execCommand(cmd);
const fmtDur = s => {
  if (!s) return '';
  s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isUrl = s => /^(https?:\/\/|www\.)\S+$/i.test(s) || /^[\w-]+\.[a-z]{2,}\/\S*$/i.test(s);

// --- processus lancés en arrière-plan, avec lecture ligne par ligne
const procs = {}, early = {};
Neutralino.events.on('spawnedProcess', e => {
  const d = e.detail, h = procs[d.id];
  if (h) h(d); else (early[d.id] = early[d.id] || []).push(d);
});
async function spawn(cmd, onLine) {
  const bufs = { stdOut: '', stdErr: '' };
  let done;
  const finished = new Promise(r => done = r);
  const p = await Neutralino.os.spawnProcess(cmd);
  const handle = d => {
    if (d.action === 'exit') {
      for (const k in bufs) if (bufs[k]) onLine(k, bufs[k]);
      delete procs[p.id]; done(d.data);
      return;
    }
    bufs[d.action] += d.data;
    const parts = bufs[d.action].split(/\r\n|\r|\n/);
    bufs[d.action] = parts.pop();
    parts.forEach(l => l && onLine(d.action, l));
  };
  procs[p.id] = handle;
  (early[p.id] || []).forEach(handle); delete early[p.id];
  return { id: p.id, pid: p.pid, finished };
}
async function kill(p) {
  if (IS_WIN) await exec(`taskkill /PID ${p.pid} /T /F`);
  else { await exec(`pkill -TERM -P ${p.pid}`); }
  try { await Neutralino.os.updateSpawnedProcess(p.id, 'exit'); } catch {}
}

// ------------------------------------------------- installation du moteur
function setup(title, pct, status) {
  if (title) $('setupTitle').textContent = title;
  if (pct != null) $('setupFill').style.width = pct + '%';
  if (status != null) { $('setupStatus').textContent = status; $('setupStatus').className = 'status'; }
}
async function download(url, dest, label, from, to) {
  const attempts = IS_WIN ? [
    // 1) curl de Windows (--ssl-no-revoke : évite l'échec de vérification de révocation du certificat)
    `curl.exe -fL# --retry 3 --ssl-no-revoke -o ${q(dest)} ${q(url)}`,
    // 2) PowerShell : utilise le proxy et les réglages réseau de Windows
    `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "& { $ErrorActionPreference = 'Stop'; [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; [Net.WebRequest]::DefaultWebProxy.Credentials = [Net.CredentialCache]::DefaultNetworkCredentials; $ProgressPreference = 'SilentlyContinue'; Invoke-WebRequest -UseBasicParsing -Uri '${url}' -OutFile '${native(dest).replace(/'/g, "''")}' }"`,
    // 3) BITS (service de téléchargement de Windows)
    `bitsadmin /transfer MaTube /download /priority FOREGROUND ${q(url)} ${q(dest)}`,
  ] : [
    `if command -v curl >/dev/null 2>&1; then curl -fL# --retry 3 -o ${q(dest)} ${q(url)}; else wget --progress=bar:force -O ${q(dest)} ${q(url)}; fi`,
  ];
  const short = label.replace(/^Téléchargement (du |de )?/, '').replace(/…$/, '');
  const errors = [];
  for (const [n, cmd] of attempts.entries()) {
    await rm(dest);
    setup(label, from, n ? `Nouvel essai (méthode ${n + 1})…` : '');
    let gotPct = false;
    // suivi de la taille du fichier (pour les méthodes sans pourcentage)
    const timer = setInterval(async () => {
      if (gotPct) return;
      try { const st = await Neutralino.filesystem.getStats(dest); setup(null, null, `${label} ${(st.size / 1048576).toFixed(1)} Mo`); } catch {}
    }, 1000);
    const err = [];
    const p = await spawn(cmd, (s, l) => {
      const m = l.match(/(\d{1,3}(?:[.,]\d+)?)\s?%/);
      if (m && n === 0) { gotPct = true; const v = parseFloat(m[1].replace(',', '.')); setup(null, from + (to - from) * v / 100, `${label} ${Math.floor(v)} %`); }
      else if (s === 'stdErr' && l.trim() && !/^[#\s.%\d]+$/.test(l)) err.push(l.trim());
    });
    const code = await p.finished;
    clearInterval(timer);
    let size = 0; try { size = (await Neutralino.filesystem.getStats(dest)).size; } catch {}
    if (code === 0 && size > 100000) { setup(null, to, ''); return; }
    errors.push(`[${n + 1}] ` + (err.slice(-2).join(' ') || `code ${code}`));
  }
  await rm(dest);
  throw new Error(`Échec du téléchargement de ${short}. Vérifie ta connexion Internet (ou ton antivirus / pare-feu).\nDétail : ${errors.join(' | ')}`);
}
async function copyDirContents(src, dst) {
  for (const e of await Neutralino.filesystem.readDirectory(src)) {
    if (e.type !== 'FILE') continue;
    const target = `${dst}/${e.entry}`;
    await rm(target);
    await Neutralino.filesystem.copy(`${src}/${e.entry}`, target);
  }
}
async function findDirWith(root, file, depth = 3) {
  if (await exists(`${root}/${file}`)) return root;
  if (!depth) return null;
  for (const e of await Neutralino.filesystem.readDirectory(root)) {
    if (e.type === 'DIRECTORY') { const r = await findDirWith(`${root}/${e.entry}`, file, depth - 1); if (r) return r; }
  }
  return null;
}

async function installYtDlp() {
  const base = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/';
  let asset = IS_WIN ? 'yt-dlp.exe' : IS_MAC ? 'yt-dlp_macos'
    : ARCH === 'x64' ? 'yt-dlp_linux' : ARCH === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp';
  await download(base + asset, YT, 'Téléchargement du moteur (yt-dlp)…', 2, 25);
  if (!IS_WIN) await exec(`chmod 755 ${q(YT)}; xattr -c ${q(YT)} 2>/dev/null; true`);
}

async function findFfmpeg() {
  const exe = IS_WIN ? 'ffmpeg.exe' : 'ffmpeg';
  if (await exists(`${binDir}/${exe}`)) return binDir;
  if (!IS_WIN) {
    for (const d of ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/snap/bin'])
      if (await exists(`${d}/ffmpeg`)) return d;
  }
  return null;
}

async function installFfmpeg() {
  const tmp = `${dataDir}/tmp`;
  await rm(tmp); await mkdir(tmp);
  try {
    if (IS_WIN) {
      const zip = `${dataDir}/ffmpeg.zip`;
      await download('https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl-shared.zip',
        zip, 'Téléchargement du convertisseur (ffmpeg)…', 25, 90);
      setup('Installation du convertisseur…', 92, '');
      const r = await exec(`tar -xf ${q(zip)} -C ${q(tmp)}`);
      if (r.exitCode !== 0) throw new Error('Impossible de décompresser ffmpeg : ' + r.stdErr);
      const dir = await findDirWith(tmp, 'ffmpeg.exe');
      if (!dir) throw new Error('ffmpeg.exe introuvable dans l’archive.');
      await copyDirContents(dir, binDir);
      await rm(zip);
    } else if (IS_MAC) {
      const arch = ARCH === 'arm64' ? 'arm64' : 'amd64';
      for (const [i, tool] of ['ffmpeg', 'ffprobe'].entries()) {
        const zip = `${tmp}/${tool}.zip`;
        const from = 25 + i * 33, to = from + 33;
        try {
          await download(`https://ffmpeg.martin-riedl.de/redirect/latest/macos/${arch}/release/${tool}.zip`, zip, `Téléchargement de ${tool}…`, from, to);
        } catch {
          await download(`https://evermeet.cx/ffmpeg/getrelease/${tool === 'ffmpeg' ? '' : 'ffprobe/'}zip`, zip, `Téléchargement de ${tool}…`, from, to);
        }
        await exec(`unzip -o ${q(zip)} -d ${q(binDir)}`);
      }
      await exec(`chmod 755 ${q(binDir)}/ff*; xattr -c ${q(binDir)}/ff* 2>/dev/null; true`);
    } else {
      if (ARCH !== 'x64' && ARCH !== 'arm64')
        throw new Error('Installe ffmpeg avec : sudo apt install ffmpeg   puis relance MaTube.');
      const name = ARCH === 'x64' ? 'linux64' : 'linuxarm64';
      const tar = `${tmp}/ffmpeg.tar.xz`;
      await download(`https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-${name}-gpl.tar.xz`,
        tar, 'Téléchargement du convertisseur (ffmpeg)…', 25, 90);
      setup('Installation du convertisseur…', 92, '');
      const r = await exec(`tar -xJf ${q(tar)} -C ${q(tmp)}`);
      if (r.exitCode !== 0) throw new Error('Impossible de décompresser ffmpeg (paquet xz-utils manquant ?). Sinon : sudo apt install ffmpeg');
      const dir = await findDirWith(tmp, 'ffmpeg');
      await copyDirContents(dir, binDir);
      await exec(`chmod 755 ${q(binDir)}/ff*`);
    }
  } finally { await rm(tmp); }
}

// Deno : moteur JavaScript dont yt-dlp a besoin pour lire les vidéos YouTube
async function installDeno() {
  const tmp = `${dataDir}/tmp-deno`;
  await rm(tmp); await mkdir(tmp);
  try {
    const asset = IS_WIN ? 'deno-x86_64-pc-windows-msvc'
      : IS_MAC ? (ARCH === 'arm64' ? 'deno-aarch64-apple-darwin' : 'deno-x86_64-apple-darwin')
      : (ARCH === 'arm64' ? 'deno-aarch64-unknown-linux-gnu' : 'deno-x86_64-unknown-linux-gnu');
    const zip = `${tmp}/deno.zip`;
    await download(`https://github.com/denoland/deno/releases/latest/download/${asset}.zip`, zip, 'Téléchargement du lecteur YouTube (Deno)…', 0, 95);
    setup('Installation du lecteur YouTube…', 97, '');
    const r = await exec(IS_WIN ? `tar -xf ${q(zip)} -C ${q(binDir)}`
      : `unzip -o ${q(zip)} -d ${q(binDir)} || python3 -m zipfile -e ${q(zip)} ${q(binDir)}`);
    if (!(await exists(DENO))) throw new Error('Impossible d’installer Deno. ' + (r.stdErr || ''));
    if (!IS_WIN) await exec(`chmod 755 ${q(DENO)}; xattr -c ${q(DENO)} 2>/dev/null; true`);
  } finally { await rm(tmp); }
}

async function updateEngine(manual) {
  const r = await exec(`${q(YT)} -U`);
  if (manual) {
    const out = (r.stdOut + r.stdErr).trim().split(/\r?\n/).pop() || '';
    alertStatus(/up to date|à jour/i.test(out) ? 'Le moteur est déjà à jour.' : out.replace(/^ERROR:\s*/, ''), r.exitCode !== 0);
  }
  await showVersion();
}
async function showVersion() {
  const v = await exec(`${q(YT)} --version`);
  $('version').textContent = `MaTube ${NL_APPVERSION} · moteur yt-dlp ${v.stdOut.trim()}`;
}

async function start() {
  $('retry').classList.add('hidden');
  $('setup').classList.remove('hidden');
  $('converter').classList.add('hidden');
  try {
    dataDir = (await Neutralino.os.getPath('data')) + '/MaTube';
    binDir = dataDir + '/bin';
    YT = `${binDir}/${IS_WIN ? 'yt-dlp.exe' : IS_MAC ? 'yt-dlp_macos' : 'yt-dlp'}`;
    await mkdir(dataDir); await mkdir(binDir);

    let first = false;
    if (!(await exists(YT))) { first = true; await installYtDlp(); }
    FF = await findFfmpeg();
    if (!FF) { first = true; await installFfmpeg(); FF = await findFfmpeg(); }
    DENO = `${binDir}/${IS_WIN ? 'deno.exe' : 'deno'}`;
    if (!(await exists(DENO)) && !(IS_LINUX_ARMHF())) { first = true; await installDeno(); }
    setup('Prêt !', 100, '');

    try { outDir = await Neutralino.storage.getData('outdir'); } catch {}
    if (!outDir) outDir = (await Neutralino.os.getPath('downloads')) + '/MaTube';
    await mkdir(outDir);
    $('outdir').textContent = native(outDir);

    $('setup').classList.add('hidden');
    $('converter').classList.remove('hidden');
    $('url').focus();
    // mise à jour silencieuse du moteur (YouTube change souvent)
    enginePromise = withTimeout(first ? showVersion() : updateEngine(false), 20000);
  } catch (e) {
    setup('Installation impossible', null, '');
    $('setupStatus').textContent = e.message || String(e);
    $('setupStatus').className = 'status error';
    $('retry').classList.remove('hidden');
  }
}

// ----------------------------------------------- formats de conversion
const FORMATS = {
  mp3:      { label: 'MP3',  args: ['-x', '--audio-format', 'mp3', '--audio-quality', '192K', '--embed-thumbnail', '--embed-metadata'], streams: 1 },
  mp3hd:    { label: 'MP3 HD', args: ['-x', '--audio-format', 'mp3', '--audio-quality', '320K', '--embed-thumbnail', '--embed-metadata'], streams: 1 },
  m4a:      { label: 'M4A',  args: ['-x', '--audio-format', 'm4a', '--embed-thumbnail', '--embed-metadata'], streams: 1 },
  wav:      { label: 'WAV',  args: ['-x', '--audio-format', 'wav'], streams: 1 },
  flac:     { label: 'FLAC', args: ['-x', '--audio-format', 'flac', '--embed-metadata'], streams: 1 },
  mp4_360:  { label: 'MP4 360p',  args: ['-f', 'bv*+ba/b', '-S', 'res:360,vcodec:h264,acodec:aac', '--merge-output-format', 'mp4'], streams: 2 },
  mp4_720:  { label: 'MP4 720p',  args: ['-f', 'bv*+ba/b', '-S', 'res:720,vcodec:h264,acodec:aac', '--merge-output-format', 'mp4'], streams: 2 },
  mp4_1080: { label: 'MP4 1080p', args: ['-f', 'bv*+ba/b', '-S', 'res:1080,vcodec:h264,acodec:aac', '--merge-output-format', 'mp4'], streams: 2 },
  mp4_best: { label: 'MP4 max',   args: ['-f', 'bv*+ba/b', '-S', 'acodec:aac', '--merge-output-format', 'mp4'], streams: 2 },
  webm:     { label: 'WEBM',      args: ['-f', 'bv*+ba/b', '-S', 'res:1080,vcodec:vp9,acodec:opus', '--merge-output-format', 'webm'], streams: 2 },
};
const baseArgs = () => ['--no-warnings', '--encoding', 'utf-8', ...(FF ? ['--ffmpeg-location', native(FF)] : []),
  ...(DENO && !IS_LINUX_ARMHF() ? ['--js-runtimes', 'deno:' + native(DENO)] : [])];

// ------------------------------------------- aperçu d'un lien
let infoToken = 0;
async function loadInfo(url) {
  const t = ++infoToken;
  $('results').innerHTML = '';
  setStatus('Recherche de la vidéo…');
  await enginePromise;
  const r = await exec([q(YT), ...baseArgs().map(q), '--no-playlist', '--flat-playlist', '-I', '1', '--skip-download',
    '-O', q('%(.{title,thumbnail,thumbnails,duration,uploader,channel,extractor_key,playlist_title})j'), '--', q(url)].join(' '));
  if (t !== infoToken) return;
  const line = r.stdOut.trim().split(/\r?\n/).pop();
  try {
    const i = JSON.parse(line);
    $('thumb').src = i.thumbnail || bestThumb(i.thumbnails);
    $('title').textContent = i.title || i.playlist_title || url;
    $('meta').textContent = [i.uploader || i.channel, fmtDur(i.duration), i.extractor_key].filter(Boolean).join(' · ');
    $('preview').classList.remove('hidden');
    setStatus('');
  } catch {
    $('preview').classList.add('hidden');
    setStatus(cleanErr(r.stdErr) || 'Lien non reconnu.', true);
  }
}
const bestThumb = th => (th && th.length) ? (th.filter(x => x.url).sort((a, b) => (b.width || 0) - (a.width || 0))[0] || {}).url || '' : '';
const cleanErr = s => (s || '').split(/\r?\n/).filter(l => /ERROR/.test(l)).map(l => l.replace(/^ERROR:\s*(\[[^\]]+\]\s*)?/, '')).pop() || (s || '').trim().split(/\r?\n/).pop();

// ------------------------------------------- recherche par mots-clés
async function search(query) {
  const t = ++infoToken;
  $('preview').classList.add('hidden');
  $('results').innerHTML = '';
  setStatus(`Recherche « ${query} »…`);
  await enginePromise;
  const r = await exec([q(YT), ...baseArgs().map(q), '--flat-playlist', '--skip-download',
    '-O', q('%(.{id,title,url,duration,channel,uploader,view_count,thumbnails})j'), '--', q('ytsearch15:' + query)].join(' '));
  if (t !== infoToken) return;
  const items = r.stdOut.split(/\r?\n/).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  if (!items.length) { setStatus(cleanErr(r.stdErr) || 'Aucun résultat.', true); return; }
  setStatus(`${items.length} résultats — clique sur un format pour convertir :`);
  const fmtViews = n => n == null ? '' : n >= 1e6 ? (n / 1e6).toFixed(1).replace('.0', '') + ' M de vues' : n >= 1e3 ? Math.round(n / 1e3) + ' k vues' : n + ' vues';
  $('results').innerHTML = items.map((v, k) => {
    const url = v.url && v.url.startsWith('http') ? v.url : `https://www.youtube.com/watch?v=${v.id}`;
    const thumb = bestThumb(v.thumbnails) || `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`;
    return `<div class="res" data-k="${k}" data-url="${esc(url)}" data-title="${esc(v.title)}" data-thumb="${esc(thumb)}">
      <img src="${esc(thumb)}" alt="" loading="lazy">
      <div class="rinfo"><div class="name" title="${esc(v.title)}">${esc(v.title)}</div>
        <div class="st">${esc([v.channel || v.uploader, fmtDur(v.duration), fmtViews(v.view_count)].filter(Boolean).join(' · '))}</div></div>
      <div class="acts">
        <button class="small" data-f="mp3">MP3</button>
        <button class="small" data-f="mp4_720">MP4</button>
        <button class="small ghost" data-f="">Autre format</button>
      </div></div>`;
  }).join('');
}
$('results').addEventListener('click', e => {
  const b = e.target.closest('button'); const card = e.target.closest('.res');
  if (!card) return;
  if (!b) { // clic sur la vidéo : on la sélectionne
    $('url').value = card.dataset.url; return;
  }
  if (b.dataset.f === '') { $('url').value = card.dataset.url; $('fmt').focus(); setStatus('Choisis le format puis « Convertir ».'); return; }
  convert(card.dataset.url, b.dataset.f, false, { title: card.dataset.title, thumb: card.dataset.thumb });
});

// ------------------------------------------- conversion
function convert(url, fmtKey, playlist, meta = {}) {
  const fmt = FORMATS[fmtKey];
  const card = document.createElement('div');
  card.className = 'job';
  card.innerHTML = `<img alt=""><div><div class="name"></div><div class="st">En attente…</div><div class="bar"><div></div></div></div>
    <div class="acts"><button class="small ghost cancel">Annuler</button></div>`;
  const img = card.querySelector('img');
  img.src = meta.thumb || ($('preview').classList.contains('hidden') ? '' : $('thumb').getAttribute('src') || '');
  if (!img.getAttribute('src')) img.style.visibility = 'hidden';
  img.onerror = () => img.style.visibility = 'hidden';
  card.querySelector('.name').textContent = `[${fmt.label}] ` + (meta.title || (!$('preview').classList.contains('hidden') && $('title').textContent) || url);
  $('jobs').prepend(card);
  const st = card.querySelector('.st'), fill = card.querySelector('.bar div'), acts = card.querySelector('.acts');
  const setPct = p => fill.style.width = Math.max(0, Math.min(100, p)) + '%';

  (async () => {
    await enginePromise;
    const outtmpl = playlist ? '%(playlist_title).80B/%(playlist_index)03d - %(title).120B.%(ext)s' : '%(title).150B.%(ext)s';
    const args = [...baseArgs(), playlist ? '--yes-playlist' : '--no-playlist', '--newline', '--progress', '--no-mtime',
      '-P', native(outDir), '-o', outtmpl, ...fmt.args,
      '--progress-template', 'download:@@P %(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s|%(info.playlist_index)s|%(info.n_entries)s',
      '--progress-template', 'postprocess:@@C %(progress.postprocessor)s',
      '--print', 'after_move:@@F %(filepath)s', '--', url];
    const files = []; let errors = [], stage = 0, last = 0, item = '', cancelled = false;
    const p = await spawn([q(YT), ...args.map(q)].join(' '), (s, l) => {
      if (l.startsWith('@@P')) {
        const [pc, speed, eta, idx, n] = l.slice(4).split('|').map(x => x.trim());
        const v = parseFloat(pc) || 0;
        if (v + 30 < last) stage++;
        last = v;
        item = (n && n !== 'NA' && idx !== 'NA') ? ` — ${idx}/${n}` : '';
        const per = 90 / fmt.streams, sIdx = stage % fmt.streams;
        setPct(sIdx * per + v * per / 100);
        st.textContent = `Téléchargement ${Math.floor(v)} %${speed && speed !== 'Unknown B/s' ? ' · ' + speed : ''}${eta && eta !== 'Unknown' && eta !== 'NA' ? ' · reste ' + eta : ''}${item}`;
      } else if (l.startsWith('@@C')) {
        setPct(95); st.textContent = 'Conversion…' + item;
      } else if (l.startsWith('@@F')) {
        files.push(l.slice(4).trim());
      } else if (s === 'stdErr' && /ERROR/.test(l)) {
        errors.push(l);
      }
    });
    card.querySelector('.cancel').onclick = async () => { cancelled = true; st.textContent = 'Annulation…'; await kill(p); };
    const code = await p.finished;
    acts.innerHTML = '';
    if (cancelled) { card.classList.add('err'); st.textContent = 'Annulé.'; return; }
    if (files.length && (code === 0 || playlist)) {
      card.classList.add('done'); setPct(100);
      const f = files[files.length - 1];
      st.textContent = files.length > 1 ? `✔ ${files.length} fichiers enregistrés` : '✔ ' + f.split(/[\\/]/).pop();
      const open = document.createElement('button'); open.className = 'small'; open.textContent = files.length > 1 ? 'Dossier' : 'Ouvrir';
      open.onclick = () => files.length > 1 ? Neutralino.os.open(native(f.replace(/[\\/][^\\/]*$/, ''))) : Neutralino.os.open(native(f));
      const show = document.createElement('button'); show.className = 'small ghost'; show.textContent = 'Afficher';
      show.onclick = () => showInFolder(f);
      acts.append(open, show);
      Neutralino.os.showNotification('MaTube', 'Conversion terminée : ' + f.split(/[\\/]/).pop()).catch(() => {});
    } else {
      card.classList.add('err');
      st.textContent = '✖ ' + (cleanErr(errors.join('\n')) || 'Échec de la conversion.');
      const again = document.createElement('button'); again.className = 'small ghost'; again.textContent = 'Réessayer';
      again.onclick = () => { card.remove(); convert(url, fmtKey, playlist, meta); };
      acts.append(again);
    }
  })().catch(e => { card.classList.add('err'); st.textContent = '✖ ' + (e.message || e); acts.innerHTML = ''; });
}

function showInFolder(f) {
  if (IS_WIN) exec(`explorer.exe /select,${q(f)}`);
  else if (IS_MAC) exec(`open -R ${q(f)}`);
  else Neutralino.os.open(f.replace(/\/[^/]*$/, ''));
}

// ------------------------------------------- interface
function setStatus(t, err) { $('status').textContent = t; $('status').className = 'status' + (err ? ' error' : ''); }
function alertStatus(t, err) { setStatus(t, err); }

function submit() {
  const v = $('url').value.trim();
  if (!v) return setStatus('Colle un lien ou tape une recherche.', true);
  if (isUrl(v)) {
    convert(/^https?:/i.test(v) ? v : 'https://' + v, $('fmt').value, $('playlist').checked);
    setStatus('Conversion lancée ↓');
  } else search(v);
}
let typing;
$('url').addEventListener('input', () => {
  clearTimeout(typing);
  const v = $('url').value.trim();
  $('go').textContent = !v || isUrl(v) ? 'Convertir' : 'Rechercher';
  if (isUrl(v)) typing = setTimeout(() => loadInfo(/^https?:/i.test(v) ? v : 'https://' + v), 400);
  else $('preview').classList.add('hidden');
});
$('url').addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
$('go').onclick = submit;
$('paste').onclick = async () => {
  try { $('url').value = (await Neutralino.clipboard.readText()).trim(); $('url').dispatchEvent(new Event('input')); }
  catch { setStatus('Presse-papiers vide.', true); }
};
$('chooseDir').onclick = async () => {
  const d = await Neutralino.os.showFolderDialog('Dossier où enregistrer les fichiers', { defaultPath: outDir });
  if (d) { outDir = d; $('outdir').textContent = native(d); await Neutralino.storage.setData('outdir', d); }
};
$('openDir').onclick = () => Neutralino.os.open(native(outDir));
$('update').onclick = () => { setStatus('Mise à jour du moteur…'); enginePromise = withTimeout(updateEngine(true), 60000); };
$('retry').onclick = start;
Neutralino.events.on('windowClose', () => Neutralino.app.exit());


// ---------------------------------------------------------------- mise à jour de l'appli
// Au démarrage : regarde sur GitHub s'il existe une version plus récente de MaTube.
async function verifierMiseAJour() {
  try {
    const r = await fetch('https://api.github.com/repos/Marius-Guignard/MaTube/releases/latest');
    if (!r.ok) return;
    const rel = await r.json();
    const num = v => String(v || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const a = num(rel.tag_name), b = num(typeof NL_APPVERSION !== 'undefined' ? NL_APPVERSION : '0.0.0');
    let neuf = false;
    for (let i = 0; i < 3; i++) { if ((a[i] || 0) !== (b[i] || 0)) { neuf = (a[i] || 0) > (b[i] || 0); break; } }
    if (!neuf) return;
    const archDeb = ARCH === 'x64' ? 'amd64' : ARCH === 'arm64' ? 'arm64' : 'armhf';
    const re = IS_WIN ? /Setup.*\.exe$/i : IS_MAC ? /macOS\.zip$/i : new RegExp(archDeb + '\\.deb$', 'i');
    const f = (rel.assets || []).find(x => re.test(x.name));
    const lien = f ? f.browser_download_url : rel.html_url;
    const bar = document.createElement('div');
    bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99;background:#2e7d32;color:#fff;padding:12px 16px;display:flex;gap:12px;align-items:center;justify-content:center;font:15px sans-serif';
    bar.innerHTML = `<span>Nouvelle version de MaTube disponible (${esc(String(rel.tag_name).replace(/^v/i, ''))}).</span><button id="majGo" style="border:0;border-radius:8px;padding:8px 14px;font-weight:700;cursor:pointer">Télécharger la mise à jour</button><button id="majX" style="border:0;background:none;color:#fff;font-size:20px;cursor:pointer" title="Plus tard">×</button>`;
    document.body.appendChild(bar);
    $('majGo').onclick = () => Neutralino.os.open(lien);
    $('majX').onclick = () => bar.remove();
  } catch { }
}
setTimeout(verifierMiseAJour, 3000);

(async () => { try { await Neutralino.window.show(); await Neutralino.window.unminimize?.(); await Neutralino.window.center(); await Neutralino.window.focus(); } catch {} })();
start();
