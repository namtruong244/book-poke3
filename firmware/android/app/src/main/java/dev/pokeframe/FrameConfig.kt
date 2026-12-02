package dev.pokeframe

import android.content.Context
import android.content.SharedPreferences
import android.content.pm.ApplicationInfo
import org.json.JSONArray
import org.json.JSONObject

/** Cấu hình lưu trong SharedPreferences, đọc/ghi được qua JSON từ giao diện web. */
class FrameConfig(ctx: Context) {
    private val p: SharedPreferences = ctx.getSharedPreferences("pokeframe", Context.MODE_PRIVATE)

    /** Bản debug cho phép chu kỳ 2 phút để chạy thử; bản release tối thiểu 15 phút khi chạy pin. */
    private val minSleepInterval =
        if ((ctx.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0) 2 else 15

    private fun int(k: String, d: Int) = p.getInt(k, d)
    private fun bool(k: String, d: Boolean) = p.getBoolean(k, d)
    private fun float(k: String, d: Float) = p.getFloat(k, d)
    private fun str(k: String, d: String) = p.getString(k, d) ?: d
    private fun dbl(k: String, d: Double) = p.getString(k, null)?.toDoubleOrNull() ?: d

    // ---------------------------------------------------------------- chế độ

    /** "dashboard" = tự vẽ thời tiết/lịch/ghi chú, "photo" = khung ảnh, "url" = tải ảnh dashboard từ URL. */
    var mode: String
        get() = str("mode", "dashboard")
        set(v) = p.edit().putString("mode", if (v in MODES) v else "dashboard").apply()

    /**
     * "dream"  = hiển thị qua màn chờ (DreamService) khi máy ngủ — tiết kiệm pin nhất, cần đặt
     *            PokeFrame làm màn chờ trong Cài đặt BOOX.
     * "always" = luôn thức (cắm điện).
     * "sleep"  = (cũ) tự hẹn giờ thức; trên Poke 3 không bật được panel khi ngủ sâu, giữ lại để thử nghiệm.
     */
    var powerMode: String
        get() = str("powerMode", "sleep")
        set(v) = p.edit().putString("powerMode", if (v in POWER_MODES) v else "sleep").apply()

    val sleepMode: Boolean get() = powerMode == "sleep"
    val dreamMode: Boolean get() = powerMode == "dream"

    /** Phút giữa 2 lần cập nhật. Chế độ ngủ: tối thiểu 15 phút. */
    var intervalMin: Int
        get() = int("intervalMin", 30)
        set(v) = p.edit().putInt("intervalMin", v.coerceIn(1, 7 * 24 * 60)).apply()

    val effectiveIntervalMin: Int get() = if (sleepMode || dreamMode) intervalMin.coerceAtLeast(minSleepInterval) else intervalMin

    /** Thời gian thức để cài đặt (web server bật) khi người dùng chạm/bấm nút nguồn. */
    var setupMinutes: Int
        get() = int("setupMinutes", 5)
        set(v) = p.edit().putInt("setupMinutes", v.coerceIn(1, 60)).apply()

    /** Tắt Wi-Fi khi ngủ, bật lại khi thức (tiết kiệm pin nhất). */
    var wifiOffWhenSleep: Boolean
        get() = bool("wifiOffWhenSleep", false)
        set(v) = p.edit().putBoolean("wifiOffWhenSleep", v).apply()

    // ---------------------------------------------------------------- dashboard

    /** "portrait" = dashboard dọc (thời tiết/lịch/ghi chú), "landscape" = ngang (trái thời tiết, phải việc cần làm). */
    var layout: String
        get() = str("layout", "portrait")
        set(v) = p.edit().putString("layout", if (v in LAYOUTS) v else "portrait").apply()

    /** Góc xoay ảnh ngang lên panel dọc: 90 hoặc 270, tuỳ đặt máy nghiêng sang bên nào. */
    var landscapeRotation: Int
        get() = int("landscapeRotation", 90)
        set(v) = p.edit().putInt("landscapeRotation", if (v == 270) 270 else 90).apply()

    /** Việc cần làm, lưu dạng JSON [{"t": "...", "d": false}]. */
    var todos: String
        get() = str("todos", "[]")
        set(v) = p.edit().putString("todos", v).apply()

    val todoList: List<Todo>
        get() = try {
            val a = JSONArray(todos)
            (0 until a.length()).mapNotNull { i ->
                val o = a.optJSONObject(i) ?: return@mapNotNull null
                val t = o.optString("t").trim()
                if (t.isEmpty()) null else Todo(t, o.optBoolean("d"))
            }
        } catch (_: Exception) { emptyList() }

    var place: String
        get() = str("place", "Hà Nội")
        set(v) = p.edit().putString("place", v.take(60)).apply()

    var lat: Double
        get() = dbl("lat", 21.0285)
        set(v) = p.edit().putString("lat", v.coerceIn(-90.0, 90.0).toString()).apply()

    var lon: Double
        get() = dbl("lon", 105.8542)
        set(v) = p.edit().putString("lon", v.coerceIn(-180.0, 180.0).toString()).apply()

    /** Các URL lịch iCal (.ics), mỗi dòng một URL. Google Calendar: "Địa chỉ bí mật ở định dạng iCal". */
    var icsUrls: String
        get() = str("icsUrls", "")
        set(v) = p.edit().putString("icsUrls", v.take(4000)).apply()

    val icsUrlList: List<String>
        get() = icsUrls.lines().map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("#") }

    var calendarDays: Int
        get() = int("calendarDays", 7)
        set(v) = p.edit().putInt("calendarDays", v.coerceIn(1, 31)).apply()

    var notes: String
        get() = str("notes", "")
        set(v) = p.edit().putString("notes", v.take(2000)).apply()

    /** Chế độ "url": ảnh PNG/JPEG do máy khác vẽ sẵn (Home Assistant, server riêng…). */
    var imageUrl: String
        get() = str("imageUrl", "")
        set(v) = p.edit().putString("imageUrl", v.trim().take(1000)).apply()

    // ---------------------------------------------------------------- ảnh

    /** "fill" = phủ kín & cắt mép, "fit" = vừa khung & chừa viền trắng. */
    var fitMode: String
        get() = str("fitMode", "fill")
        set(v) = p.edit().putString("fitMode", if (v == "fit") "fit" else "fill").apply()

    var rotateLandscape: Boolean
        get() = bool("rotateLandscape", false)
        set(v) = p.edit().putBoolean("rotateLandscape", v).apply()

    var shuffle: Boolean
        get() = bool("shuffle", true)
        set(v) = p.edit().putBoolean("shuffle", v).apply()

    var dither: Boolean
        get() = bool("dither", true)
        set(v) = p.edit().putBoolean("dither", v).apply()

    var levels: Int
        get() = int("levels", 16)
        set(v) = p.edit().putInt("levels", v.coerceIn(2, 256)).apply()

    var contrast: Float
        get() = float("contrast", 1.15f)
        set(v) = p.edit().putFloat("contrast", v.coerceIn(0.5f, 2.5f)).apply()

    var gamma: Float
        get() = float("gamma", 0.85f)
        set(v) = p.edit().putFloat("gamma", v.coerceIn(0.3f, 3f)).apply()

    // ---------------------------------------------------------------- chung

    /** Giờ yên lặng: không cập nhật (chế độ ngủ: ngủ thẳng tới giờ kết thúc). -1 = tắt. */
    var quietStart: Int
        get() = int("quietStart", 23)
        set(v) = p.edit().putInt("quietStart", v.coerceIn(-1, 23)).apply()

    var quietEnd: Int
        get() = int("quietEnd", 6)
        set(v) = p.edit().putInt("quietEnd", v.coerceIn(-1, 23)).apply()

    /** "auto" | "onyx" | "flash" | "none" – cách xoá bóng mờ (ghosting) khi cập nhật. */
    var refreshMode: String
        get() = str("refreshMode", "auto")
        set(v) = p.edit().putString("refreshMode", if (v in REFRESH_MODES) v else "auto").apply()

    var frontlightOff: Boolean
        get() = bool("frontlightOff", true)
        set(v) = p.edit().putBoolean("frontlightOff", v).apply()

    var serverEnabled: Boolean
        get() = bool("serverEnabled", true)
        set(v) = p.edit().putBoolean("serverEnabled", v).apply()

    var port: Int
        get() = int("port", 8080)
        set(v) = p.edit().putInt("port", v.coerceIn(1024, 65535)).apply()

    var pin: String
        get() = str("pin", "")
        set(v) = p.edit().putString("pin", v.take(32)).apply()

    var currentName: String
        get() = str("currentName", "")
        set(v) = p.edit().putString("currentName", v).apply()

    fun inQuietHours(hour: Int): Boolean {
        val s = quietStart
        val e = quietEnd
        if (s < 0 || e < 0 || s == e) return false
        return if (s < e) hour in s until e else hour >= s || hour < e
    }

    fun renderOpts() = RenderOpts(fitMode == "fit", rotateLandscape, dither, levels, contrast, gamma)

    fun toJson(): JSONObject = JSONObject().apply {
        put("mode", mode); put("powerMode", powerMode)
        put("intervalMin", intervalMin); put("setupMinutes", setupMinutes)
        put("wifiOffWhenSleep", wifiOffWhenSleep)
        put("place", place); put("lat", lat); put("lon", lon)
        put("icsUrls", icsUrls); put("calendarDays", calendarDays); put("notes", notes)
        put("imageUrl", imageUrl)
        put("layout", layout); put("landscapeRotation", landscapeRotation)
        put("todos", try { JSONArray(todos) } catch (_: Exception) { JSONArray() })
        put("fitMode", fitMode); put("rotateLandscape", rotateLandscape); put("shuffle", shuffle)
        put("dither", dither); put("levels", levels)
        put("contrast", contrast.toDouble()); put("gamma", gamma.toDouble())
        put("quietStart", quietStart); put("quietEnd", quietEnd)
        put("refreshMode", refreshMode); put("frontlightOff", frontlightOff)
        put("serverEnabled", serverEnabled); put("port", port)
        put("pinSet", pin.isNotEmpty())
    }

    fun applyJson(j: JSONObject) {
        if (j.has("mode")) mode = j.getString("mode")
        if (j.has("powerMode")) powerMode = j.getString("powerMode")
        if (j.has("intervalMin")) intervalMin = j.getInt("intervalMin")
        if (j.has("setupMinutes")) setupMinutes = j.getInt("setupMinutes")
        if (j.has("wifiOffWhenSleep")) wifiOffWhenSleep = j.getBoolean("wifiOffWhenSleep")
        if (j.has("place")) place = j.getString("place")
        if (j.has("lat")) lat = j.getDouble("lat")
        if (j.has("lon")) lon = j.getDouble("lon")
        if (j.has("icsUrls")) icsUrls = j.getString("icsUrls")
        if (j.has("calendarDays")) calendarDays = j.getInt("calendarDays")
        if (j.has("notes")) notes = j.getString("notes")
        if (j.has("imageUrl")) imageUrl = j.getString("imageUrl")
        if (j.has("layout")) layout = j.getString("layout")
        if (j.has("landscapeRotation")) landscapeRotation = j.getInt("landscapeRotation")
        j.optJSONArray("todos")?.let { a ->
            val clean = JSONArray()
            for (i in 0 until minOf(a.length(), 100)) {
                val o = a.optJSONObject(i) ?: continue
                val t = o.optString("t").trim().take(200)
                if (t.isNotEmpty()) clean.put(JSONObject().put("t", t).put("d", o.optBoolean("d")))
            }
            todos = clean.toString()
        }
        if (j.has("fitMode")) fitMode = j.getString("fitMode")
        if (j.has("rotateLandscape")) rotateLandscape = j.getBoolean("rotateLandscape")
        if (j.has("shuffle")) shuffle = j.getBoolean("shuffle")
        if (j.has("dither")) dither = j.getBoolean("dither")
        if (j.has("levels")) levels = j.getInt("levels")
        if (j.has("contrast")) contrast = j.getDouble("contrast").toFloat()
        if (j.has("gamma")) gamma = j.getDouble("gamma").toFloat()
        if (j.has("quietStart")) quietStart = j.getInt("quietStart")
        if (j.has("quietEnd")) quietEnd = j.getInt("quietEnd")
        if (j.has("refreshMode")) refreshMode = j.getString("refreshMode")
        if (j.has("frontlightOff")) frontlightOff = j.getBoolean("frontlightOff")
        if (j.has("serverEnabled")) serverEnabled = j.getBoolean("serverEnabled")
        if (j.has("port")) port = j.getInt("port")
        if (j.has("pin")) pin = j.getString("pin")
    }

    companion object {
        val MODES = setOf("dashboard", "photo", "url")
        val LAYOUTS = setOf("portrait", "landscape")
        val POWER_MODES = setOf("dream", "always", "sleep")
        val REFRESH_MODES = setOf("auto", "onyx", "flash", "none")
    }
}
