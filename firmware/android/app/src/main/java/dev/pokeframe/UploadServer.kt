package dev.pokeframe

import android.graphics.BitmapFactory
import fi.iki.elonen.NanoHTTPD
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream

/**
 * Web server nhỏ trong mạng LAN (mặc định cổng 8080):
 *   GET  /                       giao diện web (assets/index.html)
 *   GET  /api/status             trạng thái khung
 *   GET  /api/photos             danh sách ảnh
 *   GET  /api/photos/{name}      tải ảnh gốc
 *   PUT  /api/photos/{name}      tải ảnh lên (body = nội dung file)  -> hiển thị ngay
 *   DELETE /api/photos/{name}    xoá ảnh
 *   GET/POST /api/config         đọc/ghi cấu hình (JSON)
 *   POST /api/show/{name}        hiển thị ngay ảnh này
 *   POST /api/next | /api/prev | /api/refresh | /api/update
 *   GET  /api/preview.png        ảnh vừa hiển thị gần nhất
 * Nếu đặt PIN: gửi header "X-Pin: <pin>" hoặc tham số ?pin=<pin>.
 */
class UploadServer(private val app: PokeFrameApp, port: Int) : NanoHTTPD(port) {

    init {
        System.setProperty("java.io.tmpdir", app.cacheDir.absolutePath)
    }

    override fun serve(s: IHTTPSession): Response = try {
        route(s)
    } catch (e: Exception) {
        json(Response.Status.INTERNAL_ERROR, err(e.message ?: e.javaClass.simpleName))
    }

    private fun route(s: IHTTPSession): Response {
        val uri = s.uri
        val m = s.method
        if (uri == "/" || uri == "/index.html") {
            val html = app.assets.open("index.html").use { it.readBytes().toString(Charsets.UTF_8) }
            return newFixedLengthResponse(Response.Status.OK, "text/html; charset=utf-8", html)
        }
        if (!uri.startsWith("/api/")) return json(Response.Status.NOT_FOUND, err("Không tìm thấy"))
        if (!authorized(s)) return json(Response.Status.UNAUTHORIZED, err("Sai mã PIN"))
        val ctl = app.controller
        // chỉ thao tác thật (không phải GET tự làm mới của trang web) mới gia hạn thời gian thức,
        // để một tab trình duyệt bỏ quên không giữ máy thức mãi
        if (m != Method.GET) ctl?.keepAwake()

        return when {
            uri == "/api/preview.png" -> {
                val f = File(app.filesDir, "last.png")
                if (!f.exists()) json(Response.Status.NOT_FOUND, err("Chưa có bản xem trước"))
                else newFixedLengthResponse(Response.Status.OK, "image/png", FileInputStream(f), f.length())
                    .apply { addHeader("Cache-Control", "no-store") }
            }
            uri == "/api/update" && m == Method.POST -> { ctl?.update(); ok() }
            uri == "/api/status" -> json(Response.Status.OK, (ctl?.status() ?: JSONObject().put("running", false))
                .put("server", true).put("ip", PokeFrameApp.ipAddress()))

            uri == "/api/photos" && m == Method.GET -> {
                val arr = JSONArray()
                app.store.list().forEach {
                    arr.put(JSONObject().put("name", it.name).put("size", it.length()).put("mtime", it.lastModified()))
                }
                json(Response.Status.OK, JSONObject().put("photos", arr))
            }

            uri.startsWith("/api/photos/") -> photo(s, uri.removePrefix("/api/photos/"), m)

            uri == "/api/config" && m == Method.GET -> json(Response.Status.OK, app.config.toJson())
            uri == "/api/config" && m == Method.POST -> {
                val body = readPostBody(s)
                val oldPort = app.config.port
                val oldServer = app.config.serverEnabled
                app.config.applyJson(JSONObject(body))
                ctl?.configChanged()
                if (app.config.port != oldPort || app.config.serverEnabled != oldServer) app.applyServerLater()
                json(Response.Status.OK, app.config.toJson())
            }

            uri.startsWith("/api/show/") && m == Method.POST -> {
                val f = app.store.file(uri.removePrefix("/api/show/"))?.takeIf { it.exists() }
                    ?: return json(Response.Status.NOT_FOUND, err("Không có ảnh"))
                ctl?.show(f.name); ok()
            }
            uri == "/api/next" && m == Method.POST -> { ctl?.next(); ok() }
            uri == "/api/prev" && m == Method.POST -> { ctl?.prev(); ok() }
            uri == "/api/refresh" && m == Method.POST -> { ctl?.refresh(); ok() }
            else -> json(Response.Status.METHOD_NOT_ALLOWED, err("$m $uri không hỗ trợ"))
        }
    }

    private fun photo(s: IHTTPSession, rawName: String, m: Method): Response {
        val ctl = app.controller
        return when (m) {
            Method.GET -> {
                val f = app.store.file(rawName)?.takeIf { it.exists() }
                    ?: return json(Response.Status.NOT_FOUND, err("Không có ảnh"))
                newFixedLengthResponse(Response.Status.OK, mime(f), FileInputStream(f), f.length()).apply {
                    addHeader("Cache-Control", "max-age=3600")
                }
            }

            Method.PUT -> {
                val len = s.headers["content-length"]?.toLongOrNull() ?: -1
                if (len > MAX_UPLOAD) return json(Response.Status.BAD_REQUEST, err("Ảnh quá lớn (>30 MB)"))
                val files = HashMap<String, String>()
                s.parseBody(files)
                val tmp = files["content"]?.let { File(it) }
                    ?: return json(Response.Status.BAD_REQUEST, err("Thiếu nội dung"))
                val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeFile(tmp.path, opts)
                if (opts.outWidth <= 0) return json(Response.Status.BAD_REQUEST, err("Không phải ảnh hợp lệ"))
                val saved = app.store.save(rawName, tmp)
                    ?: return json(Response.Status.BAD_REQUEST, err("Tên file/định dạng không hợp lệ (jpg, png, webp, bmp, gif)"))
                ctl?.show(saved.name)
                json(Response.Status.OK, JSONObject().put("ok", true).put("name", saved.name)
                    .put("width", opts.outWidth).put("height", opts.outHeight))
            }

            Method.DELETE -> {
                val okDel = app.store.delete(rawName)
                ctl?.reload()
                json(if (okDel) Response.Status.OK else Response.Status.NOT_FOUND, JSONObject().put("ok", okDel))
            }

            else -> json(Response.Status.METHOD_NOT_ALLOWED, err("Không hỗ trợ"))
        }
    }

    private fun authorized(s: IHTTPSession): Boolean {
        val pin = app.config.pin
        if (pin.isEmpty()) return true
        return s.headers["x-pin"] == pin || s.parameters["pin"]?.firstOrNull() == pin
    }

    private fun readPostBody(s: IHTTPSession): String {
        val files = HashMap<String, String>()
        s.parseBody(files)
        return files["postData"] ?: "{}"
    }

    private fun mime(f: File) = when (f.extension.lowercase()) {
        "jpg", "jpeg" -> "image/jpeg"
        "png" -> "image/png"
        "webp" -> "image/webp"
        "gif" -> "image/gif"
        "bmp" -> "image/bmp"
        else -> "application/octet-stream"
    }

    private fun ok() = json(Response.Status.OK, JSONObject().put("ok", true))
    private fun err(msg: String) = JSONObject().put("ok", false).put("error", msg)
    private fun json(st: Response.Status, o: JSONObject): Response =
        newFixedLengthResponse(st, "application/json; charset=utf-8", o.toString()).apply {
            addHeader("Cache-Control", "no-store")
        }

    companion object {
        const val MAX_UPLOAD = 30L * 1024 * 1024
    }
}
