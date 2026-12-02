package dev.pokeframe

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Typeface
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import java.time.format.DateTimeFormatter
import kotlin.math.roundToInt

/** Một việc trong danh sách việc cần làm. */
data class Todo(val text: String, val done: Boolean)

/**
 * Dashboard NẰM NGANG 1448x1072: trái = thời tiết, phải = việc cần làm.
 * Vẽ theo khung ngang rồi DashboardProducer xoay 90° để đưa lên panel dọc.
 * Toạ độ thiết kế theo chiều cao 1072, nhân tỉ lệ [k] nếu màn khác.
 */
class LandscapeRenderer(private val w: Int, private val h: Int) {
    private val k = h / 1072f
    private val m = 48 * k
    private val gray = Color.rgb(85, 85, 85)
    private val split = w * 0.535f              // ranh giới trái/phải

    private val sans = Fonts.regular
    private val semi = Fonts.semi
    private val bold = Fonts.bold

    private fun p(size: Float, tf: Typeface = sans, color: Int = Color.BLACK, align: Paint.Align = Paint.Align.LEFT) =
        TextPaint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
            textSize = size * k; typeface = tf; this.color = color; textAlign = align
        }

    private val line = Paint().apply { color = Color.BLACK; strokeWidth = 4 * k }
    private val thin = Paint().apply { color = gray; strokeWidth = 2 * k }

    fun render(d: DashboardModel, todos: List<Todo>): Bitmap {
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        c.drawColor(Color.WHITE)

        val footerTop = h - 64 * k
        left(c, d, m, split - 28 * k, footerTop)
        c.drawLine(split, m, split, footerTop - 20 * k, line)
        right(c, todos, split + 32 * k, w - m, footerTop)
        footer(c, d, footerTop)
        return bmp
    }

    // ================================================================== trái: ngày + thời tiết

    private fun left(c: Canvas, d: DashboardModel, x0: Float, x1: Float, bottom: Float) {
        val width = x1 - x0
        // ngày
        val day = d.now.dayOfMonth.toString()
        val big = p(150f, bold)
        c.drawText(day, x0, 168 * k, big)
        val dx = x0 + big.measureText(day) + 26 * k
        c.drawText(DashboardRenderer.weekdayLong(d.now.dayOfWeek), dx, 100 * k, p(54f, bold))
        c.drawText("${DashboardRenderer.monthLong(d.now.monthValue)} ${d.now.year}", dx, 156 * k, p(38f))
        var y = 200 * k
        c.drawLine(x0, y, x1, y, line)

        val wx = d.weather
        if (wx == null) {
            c.drawText("No weather data", x0, y + 80 * k, p(40f, bold))
            d.weatherNote?.let { c.drawText(ell(it, p(28f, sans, gray), width), x0, y + 130 * k, p(28f, sans, gray)) }
            return
        }

        // hiện tại
        val (sym, desc) = WeatherClient.describe(wx.code)
        c.drawText(sym, x0, y + 178 * k, p(130f))
        val tp = p(150f, bold)
        val temp = "${t(wx.temp)}°"
        c.drawText(temp, x0 + 160 * k, y + 182 * k, tp)
        val ix = maxOf(x0 + 160 * k + tp.measureText(temp) + 30 * k, x0 + width * 0.56f)
        val iw = x1 - ix
        c.drawText(ell(d.place, p(28f, sans, gray), iw), ix, y + 50 * k, p(28f, sans, gray))
        c.drawText(ell(desc, p(40f, semi), iw), ix, y + 98 * k, p(40f, semi))
        val today = wx.daily.firstOrNull { it.date == d.now.toLocalDate() }
        if (today != null) c.drawText(ell("High ${t(today.max)}°  Low ${t(today.min)}°", p(30f), iw), ix, y + 140 * k, p(30f))
        c.drawText(ell("Humidity ${wx.humidity}%", p(27f, sans, gray), iw), ix, y + 176 * k, p(27f, sans, gray))
        if (!wx.windKmh.isNaN())
            c.drawText(ell("Wind ${wx.windKmh.roundToInt()} km/h", p(27f, sans, gray), iw), ix, y + 210 * k, p(27f, sans, gray))
        d.weatherNote?.let { c.drawText(ell(it, p(22f, sans, gray), ix - x0 - 20 * k), x0, y + 222 * k, p(22f, sans, gray)) }

        // theo giờ: 6 mốc cách 2 giờ
        y += 236 * k
        c.drawLine(x0, y, x1, y, thin)
        val nowH = d.now.toLocalDateTime().withMinute(0).withSecond(0).withNano(0).plusHours(1)
        val hours = wx.hourly.filter { !it.time.isBefore(nowH) }.filterIndexed { i, _ -> i % 2 == 0 }.take(6)
        val colW = width / 6f
        hours.forEachIndexed { i, hw ->
            val cx = x0 + colW * i + colW / 2
            c.drawText("%02d:00".format(hw.time.hour), cx, y + 40 * k, p(28f, sans, gray, Paint.Align.CENTER))
            c.drawText(WeatherClient.describe(hw.code).first, cx, y + 100 * k, p(50f, sans, Color.BLACK, Paint.Align.CENTER))
            c.drawText("${t(hw.temp)}°", cx, y + 146 * k, p(34f, bold, Color.BLACK, Paint.Align.CENTER))
            if (hw.rainPct >= 20) c.drawText("${hw.rainPct}%", cx, y + 178 * k, p(24f, sans, gray, Paint.Align.CENTER))
        }

        // các ngày tới: mỗi ngày một hàng
        y += 196 * k
        c.drawLine(x0, y, x1, y, thin)
        val avail = bottom - 20 * k - y
        val n = (avail / (62 * k)).toInt().coerceIn(0, 5)
        val days = wx.daily.filter { it.date.isAfter(d.now.toLocalDate()) }.take(n)
        val rowH = if (days.isEmpty()) 0f else minOf(avail / days.size, 84 * k)   // giãn đều cho kín cột
        days.forEachIndexed { i, dw ->
            val by = y + rowH * i + rowH / 2 + 12 * k
            c.drawText("${DashboardRenderer.weekdayShort(dw.date.dayOfWeek)} ${dw.date.format(DM)}", x0, by, p(32f, sans, gray))
            c.drawText(WeatherClient.describe(dw.code).first, x0 + width * 0.34f, by + 4 * k, p(44f))
            c.drawText("${t(dw.max)}° / ${t(dw.min)}°", x0 + width * 0.50f, by, p(34f, bold))
            if (dw.rainPct >= 20) c.drawText("☂ ${dw.rainPct}%", x1, by, p(28f, sans, gray, Paint.Align.RIGHT))
        }
    }

    // ================================================================== phải: việc cần làm

    private fun right(c: Canvas, todos: List<Todo>, x0: Float, x1: Float, bottom: Float) {
        val width = x1 - x0
        c.drawText("To-do", x0, 100 * k, p(54f, bold))
        val done = todos.count { it.done }
        if (todos.isNotEmpty()) c.drawText("$done of ${todos.size} done", x1, 100 * k, p(30f, sans, gray, Paint.Align.RIGHT))
        var y = 200 * k
        c.drawLine(x0, y, x1, y, line)

        if (todos.isEmpty()) {
            val lay = layout("Nothing to do.\nPress the power button, then open the frame's web page to add tasks.", p(32f, sans, gray), width, 4)
            c.save(); c.translate(x0, y + 40 * k); lay.draw(c); c.restore()
            return
        }

        // việc chưa xong lên trước, việc đã xong xuống cuối (giữ thứ tự nhập)
        val ordered = todos.filter { !it.done } + todos.filter { it.done }
        val box = 38 * k
        val textX = x0 + box + 24 * k
        val textW = x1 - textX
        y += 30 * k
        var shown = 0
        for (td in ordered) {
            val tp = if (td.done) p(34f, sans, gray).apply { isStrikeThruText = true } else p(38f)
            val lay = layout(td.text, tp, textW, 2)
            val rowH = maxOf(lay.height.toFloat(), box) + 26 * k
            val reserve = if (shown < ordered.size - 1) 44 * k else 0f   // chỗ cho dòng "+N việc nữa"
            if (y + rowH + reserve > bottom - 10 * k) break
            val firstLine = lay.getLineBaseline(0).toFloat()
            checkbox(c, x0, y + firstLine - box + 6 * k, box, td.done)
            c.save(); c.translate(textX, y); lay.draw(c); c.restore()
            y += rowH
            shown++
        }
        val more = ordered.size - shown
        if (more > 0) c.drawText("+ $more more", textX, y + 30 * k, p(28f, sans, gray))
    }

    private fun checkbox(c: Canvas, x: Float, y: Float, s: Float, checked: Boolean) {
        if (checked) {
            c.drawRect(x, y, x + s, y + s, Paint().apply { color = gray })
            val path = Path().apply {
                moveTo(x + s * 0.22f, y + s * 0.52f); lineTo(x + s * 0.43f, y + s * 0.73f); lineTo(x + s * 0.80f, y + s * 0.30f)
            }
            c.drawPath(path, Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.WHITE; style = Paint.Style.STROKE; strokeWidth = 5 * k
                strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND
            })
        } else {
            c.drawRect(x, y, x + s, y + s, Paint().apply { color = Color.BLACK; style = Paint.Style.STROKE; strokeWidth = 4 * k })
        }
    }

    // ================================================================== chân trang

    private fun footer(c: Canvas, d: DashboardModel, top: Float) {
        c.drawLine(m, top, w - m, top, thin)
        val y = top + 42 * k
        val parts = ArrayList<String>()
        parts += "Updated ${d.now.format(HM)}"
        d.nextUpdate?.let { parts += "next ${it.format(if (it.toLocalDate() == d.now.toLocalDate()) HM else DHM)}" }
        if (d.battery >= 0) parts += "Battery ${d.battery}%${if (d.charging) " ⚡" else ""}"
        val low = d.battery in 0..15 && !d.charging
        c.drawText(parts.joinToString(" · "), m, y, if (low) p(26f, bold) else p(26f, sans, gray))
        c.drawText("Press power button for settings", w - m, y, p(26f, sans, gray, Paint.Align.RIGHT))
    }

    // ================================================================== tiện ích

    private fun layout(text: String, paint: TextPaint, width: Float, maxLines: Int): StaticLayout =
        StaticLayout.Builder.obtain(text, 0, text.length, paint, width.toInt().coerceAtLeast(1))
            .setAlignment(Layout.Alignment.ALIGN_NORMAL)
            .setMaxLines(maxLines).setEllipsize(TextUtils.TruncateAt.END)
            .build()

    private fun t(v: Double) = if (v.isNaN()) "–" else v.roundToInt().toString()

    private fun ell(s: String, paint: TextPaint, avail: Float) =
        TextUtils.ellipsize(s, paint, avail, TextUtils.TruncateAt.END).toString()

    companion object {
        private val HM = DateTimeFormatter.ofPattern("HH:mm")
        private val DM = DateTimeFormatter.ofPattern("MMM d", java.util.Locale.ENGLISH)
        private val DHM = DateTimeFormatter.ofPattern("MMM d HH:mm", java.util.Locale.ENGLISH)
    }
}
