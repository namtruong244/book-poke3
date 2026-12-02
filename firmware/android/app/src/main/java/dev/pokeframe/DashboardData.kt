package dev.pokeframe

import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

// =====================================================================================
// HTTP
// =====================================================================================

object Http {
    fun get(url: String, timeoutMs: Int = 15_000, maxBytes: Int = 8 * 1024 * 1024): ByteArray {
        var lastErr: Exception? = null
        // Sau khi thức, Wi-Fi/DNS cần vài giây -> thử lại tối đa 4 lần
        for (attempt in 0 until 4) {
            try {
                return getOnce(url, timeoutMs, maxBytes)
            } catch (e: java.net.UnknownHostException) {
                lastErr = e; try { Thread.sleep(2500) } catch (_: InterruptedException) { break }
            } catch (e: java.net.SocketTimeoutException) {
                lastErr = e; try { Thread.sleep(1500) } catch (_: InterruptedException) { break }
            }
        }
        throw lastErr ?: IOException("get failed")
    }

    private fun getOnce(url: String, timeoutMs: Int, maxBytes: Int): ByteArray {
        val u = if (url.startsWith("webcal://")) "https://" + url.removePrefix("webcal://") else url
        val c = URL(u).openConnection() as HttpURLConnection
        c.connectTimeout = timeoutMs
        c.readTimeout = timeoutMs
        c.instanceFollowRedirects = true
        c.setRequestProperty("User-Agent", "PokeFrame/1.0 (e-ink dashboard)")
        try {
            val code = c.responseCode
            if (code !in 200..299) throw IOException("HTTP $code")
            return c.inputStream.use { ins ->
                val out = java.io.ByteArrayOutputStream()
                val buf = ByteArray(16 * 1024)
                while (true) {
                    val n = ins.read(buf)
                    if (n < 0) break
                    out.write(buf, 0, n)
                    if (out.size() > maxBytes) throw IOException("Phản hồi quá lớn")
                }
                out.toByteArray()
            }
        } finally {
            c.disconnect()
        }
    }

    /** Tải về, lưu cache; lỗi mạng thì dùng bản cache nếu còn mới hơn [maxAgeMs]. */
    /** offline=true & có cache: dùng cache ngay, không thử mạng (tránh treo vài phút khi mất mạng). */
    fun getCached(url: String, cache: File, maxAgeMs: Long, offline: Boolean = false): Pair<ByteArray, String?> =
        if (offline && cache.exists()) cache.readBytes() to "offline"
        else try {
        val b = get(url)
        cache.parentFile?.mkdirs()
        cache.writeBytes(b)
        b to null
    } catch (e: Exception) {
        if (cache.exists() && System.currentTimeMillis() - cache.lastModified() < maxAgeMs) {
            cache.readBytes() to "offline (${e.message})"
        } else throw e
    }
}

// =====================================================================================
// Thời tiết – Open-Meteo (miễn phí, không cần API key)
// =====================================================================================

data class Weather(
    val temp: Double, val code: Int, val humidity: Int, val windKmh: Double,
    val hourly: List<HourW>, val daily: List<DayW>,
)

data class HourW(val time: LocalDateTime, val temp: Double, val code: Int, val rainPct: Int)
data class DayW(val date: LocalDate, val max: Double, val min: Double, val code: Int, val rainPct: Int)

object WeatherClient {
    fun url(lat: Double, lon: Double) = String.format(
        Locale.US,
        "https://api.open-meteo.com/v1/forecast?latitude=%.4f&longitude=%.4f" +
            "&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m" +
            "&hourly=temperature_2m,weather_code,precipitation_probability" +
            "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
            "&timezone=auto&forecast_days=6",
        lat, lon
    )

    fun fetch(lat: Double, lon: Double, cacheDir: File, offline: Boolean = false): Pair<Weather, String?> {
        val (bytes, warn) = Http.getCached(url(lat, lon), File(cacheDir, "weather.json"), 12 * 3600_000L, offline)
        return parse(String(bytes, Charsets.UTF_8)) to warn
    }

    fun parse(json: String): Weather {
        val j = JSONObject(json)
        val cur = j.getJSONObject("current")
        val h = j.getJSONObject("hourly")
        val ht = h.getJSONArray("time")
        val hourly = (0 until ht.length()).map { i ->
            HourW(
                LocalDateTime.parse(ht.getString(i)),
                h.getJSONArray("temperature_2m").optDouble(i, Double.NaN),
                h.getJSONArray("weather_code").optInt(i, -1),
                h.getJSONArray("precipitation_probability").optInt(i, 0),
            )
        }
        val d = j.getJSONObject("daily")
        val dt = d.getJSONArray("time")
        val daily = (0 until dt.length()).map { i ->
            DayW(
                LocalDate.parse(dt.getString(i)),
                d.getJSONArray("temperature_2m_max").optDouble(i, Double.NaN),
                d.getJSONArray("temperature_2m_min").optDouble(i, Double.NaN),
                d.getJSONArray("weather_code").optInt(i, -1),
                d.getJSONArray("precipitation_probability_max").optInt(i, 0),
            )
        }
        return Weather(
            cur.optDouble("temperature_2m", Double.NaN),
            cur.optInt("weather_code", -1),
            cur.optInt("relative_humidity_2m", -1),
            cur.optDouble("wind_speed_10m", Double.NaN),
            hourly, daily
        )
    }

    /** Mã thời tiết WMO -> (ký hiệu, mô tả tiếng Việt). */
    fun describe(code: Int): Pair<String, String> = when (code) {
        0 -> "☀" to "Clear"
        1 -> "☀" to "Mostly sunny"
        2 -> "⛅" to "Partly cloudy"
        3 -> "☁" to "Cloudy"
        45, 48 -> "≡" to "Fog"
        51, 53, 55, 56, 57 -> "☂" to "Drizzle"
        61, 63, 66 -> "☂" to "Rain"
        65, 67 -> "☔" to "Heavy rain"
        71, 73, 75, 77, 85, 86 -> "❄" to "Snow"
        80, 81 -> "☂" to "Showers"
        82 -> "☔" to "Heavy showers"
        95 -> "⚡" to "Thunderstorm"
        96, 99 -> "⚡" to "Storm, hail"
        else -> "?" to "—"
    }
}

// =====================================================================================
// Lịch – iCal (.ics): Google Calendar, iCloud, Outlook… (chỉ đọc)
// =====================================================================================

data class CalEvent(val start: ZonedDateTime, val end: ZonedDateTime, val allDay: Boolean, val title: String)

object IcsClient {
    fun fetchAll(urls: List<String>, from: ZonedDateTime, to: ZonedDateTime, cacheDir: File, offline: Boolean = false): Pair<List<CalEvent>, String?> {
        val all = ArrayList<CalEvent>()
        val warns = ArrayList<String>()
        for (u in urls) {
            try {
                val cache = File(cacheDir, "ics_" + Integer.toHexString(u.hashCode()) + ".ics")
                val (bytes, warn) = Http.getCached(u, cache, 3 * 24 * 3600_000L, offline)
                if (warn != null) warns += warn
                all += parse(String(bytes, Charsets.UTF_8), from, to, from.zone)
            } catch (e: Exception) {
                warns += "calendar error: ${e.message}"
            }
        }
        all.sortWith(compareBy<CalEvent>({ it.start }, { !it.allDay }, { it.title }))
        return all.distinctBy { Triple(it.start, it.end, it.title) } to warns.firstOrNull()
    }

    private class Prop(val params: Map<String, String>, val value: String)

    fun parse(text: String, from: ZonedDateTime, to: ZonedDateTime, zone: ZoneId): List<CalEvent> {
        val lines = text.replace("\r\n", "\n").replace("\r", "\n").replace(Regex("\n[ \t]"), "").split("\n")
        val events = ArrayList<MutableMap<String, MutableList<Prop>>>()
        var cur: MutableMap<String, MutableList<Prop>>? = null
        for (line in lines) {
            when {
                line == "BEGIN:VEVENT" -> cur = HashMap()
                line == "END:VEVENT" -> { cur?.let { events += it }; cur = null }
                else -> {
                    val c = cur ?: continue
                    val (name, prop) = parseLine(line) ?: continue
                    c.getOrPut(name) { ArrayList() }.add(prop)
                }
            }
        }

        // các lần lặp đã bị sửa (RECURRENCE-ID) -> bỏ lần lặp gốc tương ứng
        val overridden = HashSet<String>()
        for (e in events) {
            val rid = e["RECURRENCE-ID"]?.firstOrNull() ?: continue
            val uid = e["UID"]?.firstOrNull()?.value ?: continue
            parseDate(rid, zone)?.let { overridden += uid + "@" + it.first.toEpochSecond() }
        }

        val out = ArrayList<CalEvent>()
        for (e in events) {
            if (e["STATUS"]?.firstOrNull()?.value.equals("CANCELLED", true)) continue
            val (start, allDay) = e["DTSTART"]?.firstOrNull()?.let { parseDate(it, zone) } ?: continue
            val end = e["DTEND"]?.firstOrNull()?.let { parseDate(it, zone)?.first }
                ?: e["DURATION"]?.firstOrNull()?.let { start.plus(parseDuration(it.value)) }
                ?: if (allDay) start.plusDays(1) else start
            val dur = Duration.between(start, end)
            val title = unescape(e["SUMMARY"]?.firstOrNull()?.value ?: "(untitled)")
            val uid = e["UID"]?.firstOrNull()?.value ?: ""
            val exdates = HashSet<Long>()
            e["EXDATE"]?.forEach { p ->
                p.value.split(",").forEach { v -> parseDate(Prop(p.params, v), zone)?.let { exdates += it.first.toEpochSecond() } }
            }
            val rrule = e["RRULE"]?.firstOrNull()?.value
            val isOverride = e.containsKey("RECURRENCE-ID")

            val occurrences = if (rrule == null || isOverride) sequenceOf(start)
            else expand(start, rrule, to, zone)
            for (s in occurrences) {
                val ep = s.toEpochSecond()
                if (ep in exdates) continue
                if (!isOverride && rrule != null && (uid + "@" + ep) in overridden) continue
                val en = s.plus(dur)
                if (en.isAfter(from) && s.isBefore(to) || (en == s && !s.isBefore(from) && s.isBefore(to))) {
                    out += CalEvent(s, en, allDay, title)
                }
            }
        }
        return out
    }

    private fun parseLine(line: String): Pair<String, Prop>? {
        // NAME;P1=a;P2="x:y":VALUE  -> tìm dấu ':' đầu tiên ngoài ngoặc kép
        var inQ = false
        var idx = -1
        for (i in line.indices) {
            val ch = line[i]
            if (ch == '"') inQ = !inQ else if (ch == ':' && !inQ) { idx = i; break }
        }
        if (idx <= 0) return null
        val head = line.substring(0, idx).split(";")
        val params = head.drop(1).mapNotNull {
            val k = it.substringBefore('=', ""); if (k.isEmpty()) null else k.uppercase() to it.substringAfter('=').trim('"')
        }.toMap()
        return head[0].uppercase() to Prop(params, line.substring(idx + 1))
    }

    private val DT = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss")
    private val D = DateTimeFormatter.ofPattern("yyyyMMdd")

    /** -> (thời điểm theo [zone], cả ngày?) */
    private fun parseDate(p: Prop, zone: ZoneId): Pair<ZonedDateTime, Boolean>? = try {
        val v = p.value.trim()
        if (p.params["VALUE"] == "DATE" || v.length == 8) {
            LocalDate.parse(v.take(8), D).atStartOfDay(zone) to true
        } else if (v.endsWith("Z")) {
            LocalDateTime.parse(v.dropLast(1), DT).atZone(ZoneOffset.UTC).withZoneSameInstant(zone) to false
        } else {
            val tz = p.params["TZID"]?.let { runCatching { ZoneId.of(it) }.getOrNull() } ?: zone
            LocalDateTime.parse(v, DT).atZone(tz).withZoneSameInstant(zone) to false
        }
    } catch (_: Exception) {
        null
    }

    private fun parseDuration(v: String): Duration {
        val m = Regex("^([+-])?P(\\d+)W$").find(v.trim())
        if (m != null) return Duration.ofDays(7L * m.groupValues[2].toLong())
        return runCatching { Duration.parse(v.trim()) }.getOrDefault(Duration.ZERO)
    }

    private fun unescape(s: String) =
        s.replace("\\n", " ").replace("\\N", " ").replace("\\,", ",").replace("\\;", ";").replace("\\\\", "\\")

    private val DOW = mapOf("MO" to 1, "TU" to 2, "WE" to 3, "TH" to 4, "FR" to 5, "SA" to 6, "SU" to 7)

    /** Hỗ trợ RRULE thường gặp: FREQ=DAILY|WEEKLY(+BYDAY)|MONTHLY|YEARLY, INTERVAL, COUNT, UNTIL. */
    private fun expand(start: ZonedDateTime, rule: String, to: ZonedDateTime, zone: ZoneId): Sequence<ZonedDateTime> = sequence {
        val r = rule.split(";").associate { it.substringBefore('=').uppercase() to it.substringAfter('=') }
        val freq = r["FREQ"] ?: return@sequence
        val interval = r["INTERVAL"]?.toIntOrNull()?.coerceAtLeast(1) ?: 1
        val count = r["COUNT"]?.toIntOrNull()
        val until = r["UNTIL"]?.let { parseDate(Prop(emptyMap(), it), zone)?.first }
        val byDay = r["BYDAY"]?.split(",")?.mapNotNull { DOW[it.takeLast(2)] }?.sorted().orEmpty()
        val limit = if (until != null && until.isBefore(to)) until else to
        var n = 0
        var k = 0L
        while (k < 5000) {
            val batch: List<ZonedDateTime> = when (freq) {
                "DAILY" -> listOf(start.plusDays(k * interval))
                "WEEKLY" -> if (byDay.isEmpty()) listOf(start.plusWeeks(k * interval)) else {
                    val weekStart = start.plusWeeks(k * interval).minusDays((start.dayOfWeek.value - 1).toLong())
                    byDay.map { weekStart.plusDays((it - 1).toLong()) }.filter { !it.isBefore(start) }
                }
                "MONTHLY" -> listOf(start.plusMonths(k * interval))
                "YEARLY" -> listOf(start.plusYears(k * interval))
                else -> return@sequence
            }
            for (t in batch) {
                if (t.isAfter(limit)) return@sequence
                if (count != null && n >= count) return@sequence
                n++
                yield(t)
            }
            k++
        }
    }
}
