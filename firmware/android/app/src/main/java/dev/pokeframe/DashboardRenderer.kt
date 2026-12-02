package dev.pokeframe

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import kotlin.math.roundToInt

data class DashboardModel(
    val now: ZonedDateTime,
    val place: String,
    val weather: Weather?,
    val weatherNote: String?,
    val events: List<CalEvent>,
    val calNote: String?,
    val hasCalendar: Boolean,
    val notes: String,
    val battery: Int,
    val charging: Boolean,
    val nextUpdate: ZonedDateTime?,
)

/**
 * Vẽ dashboard đen-trắng, chữ lớn, tương phản cao cho e-ink dọc 1072x1448.
 * Toạ độ thiết kế theo chiều rộng 1072 rồi nhân tỉ lệ [k] nếu màn khác.
 */
class DashboardRenderer(private val w: Int, private val h: Int) {
    private val k = w / 1072f
    private val m = 56 * k
    private val gray = Color.rgb(85, 85, 85)

    private val sans = Fonts.regular
    private val bold = Fonts.bold
    private val cond = Fonts.semi

    private fun p(size: Float, tf: Typeface = sans, color: Int = Color.BLACK, align: Paint.Align = Paint.Align.LEFT) =
        TextPaint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
            textSize = size * k; typeface = tf; this.color = color; textAlign = align
        }

    private val line = Paint().apply { color = Color.BLACK; strokeWidth = 4 * k }
    private val thin = Paint().apply { color = gray; strokeWidth = 2 * k }

    fun render(d: DashboardModel): Bitmap {
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        c.drawColor(Color.WHITE)

        var y = header(c, d)
        c.drawLine(m, y, w - m, y, line)
        y = weather(c, d, y)
        c.drawLine(m, y, w - m, y, line)

        val footerTop = h - 72 * k
        val notesH = if (d.notes.isNotBlank()) notesHeight(d.notes) else 0f
        val calBottom = footerTop - notesH - (if (notesH > 0) 16 * k else 0f)
        calendar(c, d, y, calBottom)
        if (notesH > 0) notes(c, d.notes, calBottom + 16 * k, notesH)
        footer(c, d, footerTop)
        return bmp
    }

    // ------------------------------------------------------------------ header

    private fun header(c: Canvas, d: DashboardModel): Float {
        val day = d.now.dayOfMonth.toString()
        val big = p(180f, bold)
        c.drawText(day, m, 212 * k, big)
        val x = m + big.measureText(day) + 30 * k
        c.drawText(weekdayLong(d.now.dayOfWeek), x, 128 * k, p(60f, bold))
        c.drawText("${monthLong(d.now.monthValue)} ${d.now.year}", x, 192 * k, p(42f))

        val r = p(28f, sans, gray, Paint.Align.RIGHT)
        c.drawText("Updated ${d.now.format(HM)}", w - m, 84 * k, r)
        if (d.battery >= 0) {
            c.drawText("Battery ${d.battery}%${if (d.charging) " ⚡" else ""}", w - m, 122 * k,
                if (d.battery <= 15 && !d.charging) p(28f, bold, Color.BLACK, Paint.Align.RIGHT) else r)
        }
        return 250 * k
    }

    // ------------------------------------------------------------------ thời tiết

    private fun weather(c: Canvas, d: DashboardModel, top: Float): Float {
        val wx = d.weather
        if (wx == null) {
            c.drawText("No weather data", m, top + 80 * k, p(40f, bold))
            d.weatherNote?.let { c.drawText(ellipsize(it, p(30f, sans, gray), w - 2 * m), m, top + 130 * k, p(30f, sans, gray)) }
            return top + 170 * k
        }
        val (sym, desc) = WeatherClient.describe(wx.code)
        c.drawText(sym, m, top + 200 * k, p(150f, sans))
        val tp = p(170f, bold)
        c.drawText("${t(wx.temp)}°", m + 190 * k, top + 205 * k, tp)

        val rx = w / 2f + 90 * k
        val today = wx.daily.firstOrNull { it.date == d.now.toLocalDate() }
        c.drawText(ellipsize(d.place, p(30f, sans, gray), w - m - rx), rx, top + 70 * k, p(30f, sans, gray))
        c.drawText(desc, rx, top + 122 * k, p(46f, bold))
        if (today != null) c.drawText("High ${t(today.max)}° · Low ${t(today.min)}°", rx, top + 172 * k, p(36f))
        val wind = if (wx.windKmh.isNaN()) "" else " · Wind ${wx.windKmh.roundToInt()} km/h"
        c.drawText("Humidity ${wx.humidity}%$wind", rx, top + 216 * k, p(32f, sans, gray))
        d.weatherNote?.let { c.drawText(ellipsize(it, p(22f, sans, gray), w - 2 * m), m, top + 248 * k, p(22f, sans, gray)) }

        // dải theo giờ: 6 mốc, mỗi 2 giờ, bắt đầu từ giờ kế tiếp
        val nowH = d.now.toLocalDateTime().withMinute(0).withSecond(0).withNano(0).plusHours(1)
        val hours = wx.hourly.filter { !it.time.isBefore(nowH) }.filterIndexed { i, _ -> i % 2 == 0 }.take(6)
        val colW = (w - 2 * m) / 6f
        val hy = top + 268 * k
        hours.forEachIndexed { i, hw ->
            val cx = m + colW * i + colW / 2
            c.drawText("%02d:00".format(hw.time.hour), cx, hy + 34 * k, p(30f, sans, gray, Paint.Align.CENTER))
            c.drawText(WeatherClient.describe(hw.code).first, cx, hy + 96 * k, p(52f, sans, Color.BLACK, Paint.Align.CENTER))
            c.drawText("${t(hw.temp)}°", cx, hy + 142 * k, p(36f, bold, Color.BLACK, Paint.Align.CENTER))
            if (hw.rainPct >= 20) c.drawText("${hw.rainPct}%", cx, hy + 176 * k, p(26f, sans, gray, Paint.Align.CENTER))
        }

        // 3 ngày tới
        val dy = hy + 196 * k
        c.drawLine(m, dy, w - m, dy, thin)
        val days = wx.daily.filter { it.date.isAfter(d.now.toLocalDate()) }.take(3)
        val dW = (w - 2 * m) / 3f
        days.forEachIndexed { i, dw ->
            val x0 = m + dW * i
            c.drawText("${weekdayShort(dw.date.dayOfWeek)} ${dw.date.format(DM)}", x0, dy + 44 * k, p(30f, sans, gray))
            val sym2 = WeatherClient.describe(dw.code).first
            c.drawText(sym2, x0, dy + 100 * k, p(46f))
            val rain = if (dw.rainPct >= 20) "  ${dw.rainPct}%" else ""
            c.drawText("${t(dw.max)}°/${t(dw.min)}°", x0 + 62 * k, dy + 96 * k, p(34f, bold))
            if (rain.isNotEmpty()) c.drawText(rain.trim(), x0 + 62 * k, dy + 130 * k, p(24f, sans, gray))
        }
        return dy + 150 * k
    }

    // ------------------------------------------------------------------ lịch

    private fun calendar(c: Canvas, d: DashboardModel, top: Float, bottom: Float) {
        var y = top + 62 * k
        c.drawText("Calendar", m, y, p(42f, bold))
        d.calNote?.let { c.drawText(ellipsize(it, p(24f, sans, gray, Paint.Align.RIGHT), w / 2f), w - m, y, p(24f, sans, gray, Paint.Align.RIGHT)) }
        y += 20 * k

        if (!d.hasCalendar) {
            c.drawText("Add an iCal URL on the settings web page.", m, y + 50 * k, p(32f, sans, gray)); return
        }
        val upcoming = d.events.filter { it.end.isAfter(d.now) || (it.allDay && it.start.toLocalDate() == d.now.toLocalDate()) }
        if (upcoming.isEmpty()) {
            c.drawText("No upcoming events", m, y + 50 * k, p(34f, sans, gray)); return
        }
        val tP = p(34f, bold)
        val sP = p(34f)
        val gP = p(28f, cond, Color.WHITE)
        var lastDate: LocalDate? = null
        var shown = 0
        for (e in upcoming) {
            val date = maxOf(e.start.toLocalDate(), d.now.toLocalDate())
            if (date != lastDate) {
                if (y + 110 * k > bottom) break
                y += 18 * k
                val label = dayLabel(date, d.now.toLocalDate())
                val lw = gP.measureText(label) + 24 * k
                c.drawRect(m, y, m + lw, y + 40 * k, Paint().apply { color = Color.BLACK })
                c.drawText(label, m + 12 * k, y + 30 * k, gP)
                y += 40 * k
                lastDate = date
            }
            if (y + 54 * k > bottom) break
            y += 50 * k
            val time = if (e.allDay) "All day" else e.start.format(HM)
            c.drawText(time, m, y, tP)
            c.drawText(ellipsize(e.title, sP, w - m - (m + 150 * k)), m + 150 * k, y, sP)
            shown++
        }
        val more = upcoming.size - shown
        if (more > 0 && y + 40 * k <= bottom) c.drawText("+ $more more events", m, y + 40 * k, p(26f, sans, gray))
    }

    // ------------------------------------------------------------------ ghi chú

    private fun notesLayout(text: String, width: Int): StaticLayout =
        StaticLayout.Builder.obtain(text, 0, text.length, p(32f), width)
            .setAlignment(Layout.Alignment.ALIGN_NORMAL)
            .setMaxLines(6).setEllipsize(TextUtils.TruncateAt.END)
            .build()

    private fun notesHeight(text: String): Float =
        notesLayout(text.trim(), (w - 2 * m - 40 * k).toInt()).height + 40 * k

    private fun notes(c: Canvas, text: String, top: Float, height: Float) {
        val border = Paint().apply { color = Color.BLACK; style = Paint.Style.STROKE; strokeWidth = 3 * k }
        c.drawRect(m, top, w - m, top + height, border)
        val lay = notesLayout(text.trim(), (w - 2 * m - 40 * k).toInt())
        c.save()
        c.translate(m + 20 * k, top + 20 * k)
        lay.draw(c)
        c.restore()
    }

    // ------------------------------------------------------------------ chân trang

    private fun footer(c: Canvas, d: DashboardModel, top: Float) {
        c.drawLine(m, top, w - m, top, thin)
        val y = top + 44 * k
        val next = d.nextUpdate?.let { "Next update: ${it.format(if (it.toLocalDate() == d.now.toLocalDate()) HM else DHM)}" } ?: ""
        c.drawText(next, m, y, p(26f, sans, gray))
        c.drawText("Press power button for settings", w - m, y, p(26f, sans, gray, Paint.Align.RIGHT))
    }

    // ------------------------------------------------------------------ tiện ích

    private fun t(v: Double) = if (v.isNaN()) "–" else v.roundToInt().toString()

    private fun ellipsize(s: String, paint: TextPaint, avail: Float) =
        TextUtils.ellipsize(s, paint, avail, TextUtils.TruncateAt.END).toString()

    private fun dayLabel(date: LocalDate, today: LocalDate) = when (date) {
        today -> "TODAY"
        today.plusDays(1) -> "TOMORROW"
        else -> "${weekdayLong(date.dayOfWeek).uppercase()} ${date.format(DM)}"
    }

    companion object {
        private val HM = DateTimeFormatter.ofPattern("HH:mm")
        private val DM = DateTimeFormatter.ofPattern("MMM d", java.util.Locale.ENGLISH)
        private val DHM = DateTimeFormatter.ofPattern("MMM d HH:mm", java.util.Locale.ENGLISH)

        fun weekdayLong(d: DayOfWeek) = when (d) {
            DayOfWeek.MONDAY -> "Monday"; DayOfWeek.TUESDAY -> "Tuesday"; DayOfWeek.WEDNESDAY -> "Wednesday"
            DayOfWeek.THURSDAY -> "Thursday"; DayOfWeek.FRIDAY -> "Friday"; DayOfWeek.SATURDAY -> "Saturday"
            DayOfWeek.SUNDAY -> "Sunday"
        }

        fun monthLong(m: Int): String = java.time.Month.of(m).getDisplayName(java.time.format.TextStyle.FULL, java.util.Locale.ENGLISH)

        fun weekdayShort(d: DayOfWeek): String = d.getDisplayName(java.time.format.TextStyle.SHORT, java.util.Locale.ENGLISH)
    }
}
