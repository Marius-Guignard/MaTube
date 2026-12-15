package fr.marius.matube

import android.annotation.SuppressLint
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * MaTube pour Android : l'interface est une page web (assets/index.html),
 * le travail (recherche, téléchargement, conversion) est fait par yt-dlp + ffmpeg.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var web: WebView
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    @Volatile private var engineReady = false
    private val savedFiles = mutableMapOf<String, Uri>()

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        setContentView(web)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.webViewClient = WebViewClient()
        web.addJavascriptInterface(Bridge(), "Android")
        web.loadUrl("file:///android_asset/index.html")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { moveTaskToBack(true) }
        })

        if (android.os.Build.VERSION.SDK_INT >= 33) {
            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 1)
        }
        startEngine()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        sharedLink()?.let { js("onShared(${JSONObject.quote(it)})") }
    }

    /** Lien reçu avec « Partager » depuis YouTube ou le navigateur. */
    private fun sharedLink(): String? {
        if (intent?.action != Intent.ACTION_SEND) return null
        val text = intent.getStringExtra(Intent.EXTRA_TEXT) ?: return null
        return Regex("https?://\\S+").find(text)?.value
    }

    private fun js(code: String) = runOnUiThread { web.evaluateJavascript(code, null) }

    // ------------------------------------------------------------ moteur
    private fun startEngine() = scope.launch {
        try {
            js("onSetup('Préparation de MaTube…')")
            YoutubeDL.getInstance().init(applicationContext)
            FFmpeg.getInstance().init(applicationContext)
            engineReady = true
            js("onReady(${JSONObject.quote(YoutubeDL.getInstance().version(applicationContext) ?: "")})")
            sharedLink()?.let { js("onShared(${JSONObject.quote(it)})") }
            // mise à jour de yt-dlp (YouTube change souvent)
            try {
                js("onSetup('Mise à jour du moteur…')")
                YoutubeDL.getInstance().updateYoutubeDL(applicationContext, YoutubeDL.UpdateChannel._STABLE)
            } catch (_: Exception) { }
            js("onReady(${JSONObject.quote(YoutubeDL.getInstance().version(applicationContext) ?: "")})")
        } catch (e: Exception) {
            js("onSetupError(${JSONObject.quote(e.message ?: e.toString())})")
        }
    }

    private fun cleanError(e: Exception): String {
        val msg = e.message ?: e.toString()
        return msg.lines().lastOrNull { it.contains("ERROR") }
            ?.replace(Regex("^.*?ERROR:\\s*(\\[[^]]+]\\s*)?"), "")
            ?: msg.lines().lastOrNull { it.isNotBlank() } ?: msg
    }

    // ------------------------------------------------------------ pont JavaScript
    inner class Bridge {

        @JavascriptInterface
        fun search(token: Int, query: String) {
            scope.launch {
                try {
                    val req = YoutubeDLRequest("ytsearch15:$query")
                    req.addOption("--flat-playlist")
                    req.addOption("--skip-download")
                    req.addOption("--no-warnings")
                    req.addOption("-O", "%(.{id,title,url,duration,channel,uploader,view_count,thumbnails})j")
                    val out = YoutubeDL.getInstance().execute(req).out
                    val arr = JSONArray()
                    out.lines().filter { it.startsWith("{") }.forEach { arr.put(JSONObject(it)) }
                    js("onSearch($token, ${arr}, null)")
                } catch (e: Exception) {
                    js("onSearch($token, [], ${JSONObject.quote(cleanError(e))})")
                }
            }
        }

        @JavascriptInterface
        fun info(token: Int, url: String) {
            scope.launch {
                try {
                    val req = YoutubeDLRequest(url)
                    req.addOption("--no-playlist")
                    req.addOption("--flat-playlist")
                    req.addOption("-I", "1")
                    req.addOption("--skip-download")
                    req.addOption("--no-warnings")
                    req.addOption("-O", "%(.{title,thumbnail,duration,uploader,channel,extractor_key})j")
                    val line = YoutubeDL.getInstance().execute(req).out.lines().last { it.startsWith("{") }
                    js("onInfo($token, $line, null)")
                } catch (e: Exception) {
                    js("onInfo($token, null, ${JSONObject.quote(cleanError(e))})")
                }
            }
        }

        @JavascriptInterface
        fun convert(jobId: String, url: String, format: String, playlist: Boolean) {
            scope.launch {
                val work = File(cacheDir, "jobs/$jobId").apply { deleteRecursively(); mkdirs() }
                try {
                    val req = YoutubeDLRequest(url)
                    req.addOption(if (playlist) "--yes-playlist" else "--no-playlist")
                    req.addOption("--no-mtime")
                    req.addOption("--no-warnings")
                    req.addOption("-P", work.absolutePath)
                    req.addOption("-o", if (playlist) "%(playlist_index)03d - %(title).120B.%(ext)s" else "%(title).150B.%(ext)s")
                    formatOptions(format).forEach { (k, v) -> if (v == null) req.addOption(k) else req.addOption(k, v) }

                    var stage = 0; var last = 0f
                    val streams = if (format.startsWith("mp4") || format == "webm") 2 else 1
                    YoutubeDL.getInstance().execute(req, jobId) { progress, eta, line ->
                        if (progress >= 0) {
                            if (progress + 30 < last) stage++
                            last = progress
                            val per = 90f / streams
                            val total = (stage % streams) * per + progress * per / 100f
                            js("onProgress(${JSONObject.quote(jobId)}, $total, ${JSONObject.quote("Téléchargement ${progress.toInt()} %" + if (eta > 0) " · reste ${eta}s" else "")})")
                        }
                        if (line.contains("[ExtractAudio]") || line.contains("[Merger]") || line.contains("[VideoConvertor]")) {
                            js("onProgress(${JSONObject.quote(jobId)}, 95, 'Conversion…')")
                        }
                    }

                    // copie dans Téléchargements/MaTube
                    val files = work.listFiles()?.filter { it.isFile && !it.name.endsWith(".part") && !it.name.endsWith(".ytdl") } ?: emptyList()
                    if (files.isEmpty()) throw Exception("Aucun fichier créé.")
                    var lastName = ""
                    for (f in files) {
                        val uri = saveToDownloads(f)
                        lastName = f.name
                        savedFiles[jobId] = uri
                    }
                    val label = if (files.size > 1) "✔ ${files.size} fichiers enregistrés" else "✔ $lastName"
                    js("onDone(${JSONObject.quote(jobId)}, ${JSONObject.quote(label)})")
                } catch (e: Exception) {
                    js("onError(${JSONObject.quote(jobId)}, ${JSONObject.quote(cleanError(e))})")
                } finally {
                    work.deleteRecursively()
                }
            }
        }

        @JavascriptInterface
        fun cancel(jobId: String) {
            try { YoutubeDL.getInstance().destroyProcessById(jobId) } catch (_: Exception) { }
        }

        @JavascriptInterface
        fun open(jobId: String) {
            val uri = savedFiles[jobId] ?: return
            val type = contentResolver.getType(uri) ?: "*/*"
            val i = Intent(Intent.ACTION_VIEW).setDataAndType(uri, type)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            try { startActivity(Intent.createChooser(i, "Ouvrir avec")) } catch (_: Exception) { }
        }

        @JavascriptInterface
        fun share(jobId: String) {
            val uri = savedFiles[jobId] ?: return
            val i = Intent(Intent.ACTION_SEND).setType(contentResolver.getType(uri) ?: "*/*")
                .putExtra(Intent.EXTRA_STREAM, uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            startActivity(Intent.createChooser(i, "Partager"))
        }

        @JavascriptInterface
        fun clipboard(): String {
            val cm = getSystemService(CLIPBOARD_SERVICE) as android.content.ClipboardManager
            return cm.primaryClip?.getItemAt(0)?.coerceToText(this@MainActivity)?.toString() ?: ""
        }

        @JavascriptInterface
        fun update() {
            scope.launch {
                val r = try {
                    val s = YoutubeDL.getInstance().updateYoutubeDL(applicationContext, YoutubeDL.UpdateChannel._STABLE)
                    if (s == YoutubeDL.UpdateStatus.ALREADY_UP_TO_DATE) "Le moteur est déjà à jour." else "Moteur mis à jour."
                } catch (e: Exception) { "Mise à jour impossible : " + cleanError(e) }
                js("onStatus(${JSONObject.quote(r)}); onReady(${JSONObject.quote(YoutubeDL.getInstance().version(applicationContext) ?: "")})")
            }
        }

        @JavascriptInterface
        fun ready(): Boolean = engineReady
    }

    private fun formatOptions(f: String): List<Pair<String, String?>> = when (f) {
        "mp3" -> listOf("-x" to null, "--audio-format" to "mp3", "--audio-quality" to "192K", "--embed-metadata" to null)
        "mp3hd" -> listOf("-x" to null, "--audio-format" to "mp3", "--audio-quality" to "320K", "--embed-metadata" to null)
        "m4a" -> listOf("-x" to null, "--audio-format" to "m4a", "--embed-metadata" to null)
        "wav" -> listOf("-x" to null, "--audio-format" to "wav")
        "flac" -> listOf("-x" to null, "--audio-format" to "flac", "--embed-metadata" to null)
        "mp4_360" -> video("res:360,vcodec:h264,acodec:aac", "mp4")
        "mp4_720" -> video("res:720,vcodec:h264,acodec:aac", "mp4")
        "mp4_1080" -> video("res:1080,vcodec:h264,acodec:aac", "mp4")
        "mp4_best" -> video("acodec:aac", "mp4")
        "webm" -> video("res:1080,vcodec:vp9,acodec:opus", "webm")
        else -> listOf("-x" to null, "--audio-format" to "mp3")
    }

    private fun video(sort: String, ext: String) =
        listOf("-f" to "bv*+ba/b", "-S" to sort, "--merge-output-format" to ext)

    /** Enregistre le fichier dans Téléchargements/MaTube (visible dans « Fichiers »). */
    private fun saveToDownloads(f: File): Uri {
        val mime = when (f.extension.lowercase()) {
            "mp3" -> "audio/mpeg"; "m4a" -> "audio/mp4"; "wav" -> "audio/wav"; "flac" -> "audio/flac"
            "mp4" -> "video/mp4"; "webm" -> "video/webm"; else -> "application/octet-stream"
        }
        val values = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, f.name)
            put(MediaStore.Downloads.MIME_TYPE, mime)
            put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/MaTube")
            put(MediaStore.Downloads.IS_PENDING, 1)
        }
        val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            ?: throw Exception("Impossible d'enregistrer dans Téléchargements.")
        contentResolver.openOutputStream(uri)!!.use { out -> f.inputStream().use { it.copyTo(out) } }
        values.clear(); values.put(MediaStore.Downloads.IS_PENDING, 0)
        contentResolver.update(uri, values, null, null)
        return uri
    }
}
