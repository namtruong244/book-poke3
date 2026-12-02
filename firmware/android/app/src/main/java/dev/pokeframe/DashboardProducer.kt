package dev.pokeframe

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.SystemClock
import java.io.File
import java.io.FileOutputStream
import java.time.ZonedDateTime

/**
 * Tạo ảnh hiển thị (dashboard / ảnh URL / ảnh khung) dùng chung cho FrameActivity và PokeDreamService.
 * Không phụ thuộc UI – chạy được trên luồng nền của Activity hay của DreamService.
 */
object DashboardProducer {

    fun produce(ctx: Context, cfg: FrameConfig, w: Int, h: Int, next: ZonedDateTime?, photo: File? = null): Bitmap =
        when (cfg.mode) {
            "photo" -> renderPhoto(ctx, cfg, photo, w, h)
            "url" -> renderUrl(ctx, cfg, w, h)
            else -> renderDashboard(ctx, cfg, w, h, next)
        }

    fun renderDashboard(ctx: Context, cfg: FrameConfig, w: Int, h: Int, next: ZonedDateTime?): Bitmap {
        ensureWifi(ctx)
        val online = waitForNetwork(ctx, NET_WAIT_MS)
        val now = ZonedDateTime.now()
        val cache = File(ctx.filesDir, "cache").apply { mkdirs() }

        var weather: Weather? = null
        var wNote: String? = if (online) null else "No network"
        try {
            val (wx, warn) = WeatherClient.fetch(cfg.lat, cfg.lon, cache, offline = !online)
            weather = wx
            if (warn != null) wNote = "Weather: $warn"
        } catch (e: Exception) {
            wNote = "Weather error: ${e.message}"
        }

        val (bat, charging) = battery(ctx)
        if (cfg.layout == "landscape") {
            val model = DashboardModel(now, cfg.place, weather, wNote, emptyList(), null, false, "", bat, charging, next)
            val land = LandscapeRenderer(maxOf(w, h), minOf(w, h)).render(model, cfg.todoList)
            if (w >= h) return land
            val m = android.graphics.Matrix().apply { postRotate(cfg.landscapeRotation.toFloat()) }
            return Bitmap.createBitmap(land, 0, 0, land.width, land.height, m, true).also { land.recycle() }
        }

        val urls = cfg.icsUrlList
        val from = now.toLocalDate().atStartOfDay(now.zone)
        val (events, cNote) = if (urls.isEmpty()) Pair(emptyList<CalEvent>(), null as String?)
        else IcsClient.fetchAll(urls, from, from.plusDays(cfg.calendarDays.toLong()), cache, offline = !online)

        return DashboardRenderer(w, h).render(
            DashboardModel(now, cfg.place, weather, wNote, events, cNote, urls.isNotEmpty(), cfg.notes, bat, charging, next)
        )
    }

    private fun renderUrl(ctx: Context, cfg: FrameConfig, w: Int, h: Int): Bitmap {
        val url = cfg.imageUrl
        require(url.isNotEmpty()) { "Chưa đặt URL ảnh" }
        ensureWifi(ctx)
        val online = waitForNetwork(ctx, NET_WAIT_MS)
        val f = File(ctx.cacheDir, "remote_image")
        Http.getCached(url, f, 24 * 3600_000L, offline = !online)
        return EinkProcessor.render(f, cfg.renderOpts().copy(fit = true), w, h)
    }

    private fun renderPhoto(ctx: Context, cfg: FrameConfig, f: File?, w: Int, h: Int): Bitmap {
        require(f != null) { "Chưa có ảnh – tải ảnh lên qua trang web" }
        val store = (ctx.applicationContext as PokeFrameApp).store
        val opts = cfg.renderOpts()
        val cache = store.renderCache(f, opts.key, w, h)
        return (if (cache.exists()) BitmapFactory.decodeFile(cache.path) else null)
            ?: EinkProcessor.render(f, opts, w, h).also { b ->
                FileOutputStream(cache).use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
                store.trimCache()
            }
    }

    fun battery(ctx: Context): Pair<Int, Boolean> {
        val i = ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)) ?: return -1 to false
        val level = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = i.getIntExtra(BatteryManager.EXTRA_SCALE, 100)
        val pct = if (level >= 0 && scale > 0) level * 100 / scale else -1
        val st = i.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
        val charging = st == BatteryManager.BATTERY_STATUS_CHARGING || st == BatteryManager.BATTERY_STATUS_FULL
        return pct to charging
    }

    /**
     * Wi-Fi tắt hẳn (wifi_on=0) thì BOOX không tự bật lại lúc thức. Chờ hệ thống vài giây,
     * vẫn tắt thì bật bằng root (`svc wifi enable` chạy được cả khi đang chế độ máy bay).
     */
    fun ensureWifi(ctx: Context) {
        val wm = ctx.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager ?: return
        val end = SystemClock.uptimeMillis() + 3_000
        while (!wm.isWifiEnabled && SystemClock.uptimeMillis() < end) {
            try { Thread.sleep(300) } catch (_: InterruptedException) { return }
        }
        if (!wm.isWifiEnabled) {
            val ok = RootControl.exec("svc wifi enable")
            android.util.Log.i(PokeFrameApp.TAG, "Wi-Fi đang tắt -> root svc wifi enable=$ok")
        }
    }

    fun waitForNetwork(ctx: Context, timeoutMs: Long): Boolean {
        val cm = ctx.getSystemService(ConnectivityManager::class.java) ?: return false
        val end = SystemClock.uptimeMillis() + timeoutMs
        while (SystemClock.uptimeMillis() < end) {
            val caps = cm.activeNetwork?.let { cm.getNetworkCapabilities(it) }
            if (caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
            ) return true
            try { Thread.sleep(500) } catch (_: InterruptedException) { return false }
        }
        return false
    }

    const val NET_WAIT_MS = 20_000L
}
