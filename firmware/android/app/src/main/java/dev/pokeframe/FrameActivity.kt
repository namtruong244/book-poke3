package dev.pokeframe

import android.app.Activity
import android.app.AlertDialog
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.BatteryManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.util.DisplayMetrics
import android.util.Log
import android.view.GestureDetector
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.concurrent.Executors
import kotlin.concurrent.thread
import kotlin.random.Random

/**
 * Màn hình duy nhất của PokeFrame.
 *
 * Chế độ ngủ (mặc định):  thức (alarm) -> [cycle] lấy dữ liệu + vẽ -> full refresh -> chờ mực ổn định
 *                          -> hẹn lần thức tới -> lockNow() -> BOOX giữ hình ("Transparent" screensaver).
 * Bấm nút nguồn / chạm   :  [setup] thức N phút, bật web server + Wi-Fi, hiện IP; hết giờ thì ngủ lại.
 * Chế độ luôn thức       :  giữ màn hình bật, cập nhật bằng Handler (khi cắm điện).
 */
class FrameActivity : Activity(), FrameController {

    private lateinit var app: PokeFrameApp
    private lateinit var root: FrameLayout
    private lateinit var image: ImageView
    private lateinit var info: TextView

    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()

    // playlist (chế độ ảnh)
    private var playlist: List<File> = emptyList()
    private var order: IntArray = IntArray(0)
    private var pos = -1

    @Volatile private var currentName = ""
    @Volatile private var batteryPct = -1
    @Volatile private var charging = false
    @Volatile private var lastError = ""
    @Volatile private var lastUpdate: ZonedDateTime? = null
    @Volatile private var nextWakeAt: ZonedDateTime? = null
    private var screenW = EinkProcessor.W
    private var screenH = EinkProcessor.H

    private var cycleGen = 0
    private var cycleRunning = false
    private var setupUntil = 0L          // uptimeMillis; > now = đang ở chế độ cài đặt
    private var wakeIntentPending = false

    private val alwaysTick = Runnable {
        if (app.config.inQuietHours(ZonedDateTime.now().hour)) scheduleAlways() else runCycle(0)
    }
    private val endSetup = Runnable { onSetupEnd() }
    private val watchdog = Runnable { Log.w(PokeFrameApp.TAG, "watchdog"); finishCycle(cycleGen) }

    private val batteryReceiver = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) = updateBattery(i)
    }

    // ================================================================== vòng đời

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        app = application as PokeFrameApp
        setShowWhenLocked(true)
        setTurnScreenOn(true)
        window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
        readScreenSize()
        buildViews()
        registerReceiver(batteryReceiver, IntentFilter(Intent.ACTION_BATTERY_CHANGED))?.let { updateBattery(it) }
        reloadPlaylist()
        handleIntent(intent, firstLaunch = true)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent, firstLaunch = false)
    }

    private fun handleIntent(i: Intent?, firstLaunch: Boolean) {
        Log.i(PokeFrameApp.TAG, "intent action=${i?.action} first=$firstLaunch")
        if (i?.action == PowerControl.ACTION_WAKE) WakeReceiver.acquire(this)
        wakeIntentPending = true
        if (i?.action == PowerControl.ACTION_WAKE) {
            WakeReceiver.alarmWakeAt = 0L
            // onResume có thể đã khởi động chu kỳ cho lần thức này -> không vẽ lần 2
            if (!cycleRunning) runCycle(0)                // thức theo lịch
        } else if (firstLaunch) {
            runCycle(0); enterSetup()                     // mở app / khởi động máy
        }
    }

    override fun onResume() {
        super.onResume()
        Log.i(PokeFrameApp.TAG, "onResume pendingWake=$wakeIntentPending cycle=$cycleRunning")
        app.controller = this
        hideSystemUi()
        applyFrontlight()
        // Thức dậy không do alarm (người dùng bấm nút nguồn) -> vào chế độ cài đặt
        if (!wakeIntentPending && !cycleRunning) {
            if (WakeReceiver.recentAlarmWake()) {
                // root WAKEUP bật màn trước khi intent WAKE tới: đây là lần thức theo lịch
                Log.i(PokeFrameApp.TAG, "onResume do báo thức -> chạy chu kỳ, không vào cài đặt")
                WakeReceiver.alarmWakeAt = 0L
                runCycle(0)
            } else enterSetup()
        }
        wakeIntentPending = false
    }

    override fun onPause() {
        super.onPause()
        Log.i(PokeFrameApp.TAG, "onPause")
    }

    override fun onDestroy() {
        if (app.controller === this) app.controller = null
        unregisterReceiver(batteryReceiver)
        main.removeCallbacksAndMessages(null)
        worker.shutdownNow()
        super.onDestroy()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemUi()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() { /* bỏ qua: thoát bằng menu nhấn giữ */ }

    // ================================================================== chu kỳ cập nhật

    /** Một lần cập nhật: tạo ảnh (nền) -> hiển thị -> chờ mực ổn định -> ngủ / hẹn lần sau. */
    private fun runCycle(stepDelta: Int) {
        val gen = ++cycleGen
        Log.i(PokeFrameApp.TAG, "cycle#$gen start mode=${app.config.mode} step=$stepDelta")
        cycleRunning = true
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        main.removeCallbacks(watchdog)
        main.postDelayed(watchdog, WATCHDOG_MS)
        main.removeCallbacks(alwaysTick)

        val cfg = app.config
        val now = ZonedDateTime.now()
        nextWakeAt = if (cfg.sleepMode) PowerControl.nextWake(cfg, now).also { PowerControl.schedule(this, it) }
        else now.plusMinutes(cfg.effectiveIntervalMin.toLong())
        app.setNetworkActive(true)

        val mode = cfg.mode
        val photo: File? = if (mode == "photo") pickPhoto(stepDelta) else null
        val w = screenW
        val h = screenH
        val next = nextWakeAt
        worker.execute {
            val result: Result<Bitmap> = runCatching {
                DashboardProducer.produce(this, app.config, w, h, next, photo)
            }
            main.post {
                if (gen != cycleGen || isDestroyed) return@post
                result.onSuccess { bmp ->
                    lastError = ""
                    lastUpdate = ZonedDateTime.now()
                    if (photo != null) { currentName = photo.name; app.config.currentName = photo.name }
                    present(bmp)
                    savePreview(bmp)
                }.onFailure { t ->
                    Log.e(PokeFrameApp.TAG, "Lỗi cập nhật", t)
                    lastError = t.message ?: t.javaClass.simpleName
                    if (inSetup()) showInfo("Lỗi: $lastError")
                }
                main.postDelayed({ finishCycle(gen) }, SETTLE_MS)
            }
        }
    }

    private fun finishCycle(gen: Int) {
        if (gen != cycleGen || !cycleRunning) return
        Log.i(PokeFrameApp.TAG, "cycle#$gen done setup=${inSetup()} sleepMode=${app.config.sleepMode} err=$lastError")
        cycleRunning = false
        main.removeCallbacks(watchdog)
        when {
            app.config.dreamMode -> if (!inSetup()) goToDream()
            app.config.sleepMode -> if (!inSetup()) goToSleep()  // đang cài đặt: giữ thức
            else -> scheduleAlways()
        }
    }

    private fun goToSleep() {
        info.visibility = View.GONE
        nextWakeAt?.let { PowerControl.schedule(this, it) }
        app.setNetworkActive(false)
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        // đợi panel vẽ hẳn (và ổn định mực) rồi cho ngủ -> màn chờ trong suốt giữ nguyên dashboard
        main.postDelayed({
            if (inSetup() || cycleRunning) return@postDelayed
            // luồng riêng: worker có thể còn kẹt ở lần tải dữ liệu bị watchdog cắt -> không được chờ nó
            thread(name = "pf-sleep") {
                val ok = RootControl.sleepScreen() || PowerControl.sleepNow(this)
                Log.i(PokeFrameApp.TAG, "sleepScreen -> $ok")
                main.post { WakeReceiver.release() }
            }
        }, 1500)
    }

    private fun scheduleAlways() {
        PowerControl.cancel(this)
        main.removeCallbacks(alwaysTick)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        main.postDelayed(alwaysTick, app.config.effectiveIntervalMin * 60_000L)
    }

    // ------------------------------------------------------------------ chế độ cài đặt

    private fun inSetup() = SystemClock.uptimeMillis() < setupUntil

    private fun enterSetup() {
        Log.i(PokeFrameApp.TAG, "enterSetup ${app.config.setupMinutes} phút")
        setupUntil = SystemClock.uptimeMillis() + app.config.setupMinutes * 60_000L
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        app.setNetworkActive(true)
        main.removeCallbacks(endSetup)
        main.postDelayed(endSetup, app.config.setupMinutes * 60_000L)
        // Wi-Fi có thể mất vài giây để kết nối -> cập nhật lại dòng IP sau đó
        showSetupInfo()
        main.postDelayed({ if (inSetup() && info.visibility == View.VISIBLE) showSetupInfo() }, 8000)
    }

    private fun onSetupEnd() {
        Log.i(PokeFrameApp.TAG, "setup end")
        setupUntil = 0
        info.visibility = View.GONE
        if (app.config.dreamMode) goToDream() else runCycle(0)   // vẽ lại sạch rồi ngủ
    }

    /** Chế độ dream: Activity lui về nền, để hệ thống ngủ -> màn chờ (DreamService) hiển thị dashboard. */
    private fun goToDream() {
        Log.i(PokeFrameApp.TAG, "goToDream: nhường cho màn chờ")
        info.visibility = View.GONE
        PowerControl.cancel(this)
        main.removeCallbacks(alwaysTick)
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        app.setNetworkActive(false)
        WakeReceiver.release()
        moveTaskToBack(true)
    }

    private fun showSetupInfo() {
        val cfg = app.config
        val url = if (app.serverRunning) "http://${PokeFrameApp.ipAddress()}:${cfg.port}" else "(web server tắt)"
        val warn = ArrayList<String>()
        if (cfg.sleepMode && !PowerControl.isAdmin(this)) warn += "⚠ Chưa cấp quyền tắt màn hình (nhấn giữ → menu)"
        if (!Settings.canDrawOverlays(this)) warn += "⚠ Chưa cho phép tự khởi động (nhấn giữ → menu)"
        val pin = if (batteryPct >= 0) "$batteryPct%${if (charging) " (đang sạc)" else ""}" else "?"
        showInfo(
            "PokeFrame · chế độ cài đặt (${cfg.setupMinutes} phút)\n" +
                "Cài đặt qua trình duyệt: $url\n" +
                "Chế độ: ${modeName(cfg.mode)} · ${if (cfg.sleepMode) "ngủ giữa các lần" else "luôn thức"} · mỗi ${cfg.effectiveIntervalMin} phút\n" +
                "Pin: $pin" + (nextWakeAt?.let { " · lần tới ${it.format(HM)}" } ?: "") +
                (if (lastError.isNotEmpty()) "\nLỗi gần nhất: $lastError" else "") +
                (if (warn.isNotEmpty()) "\n" + warn.joinToString("\n") else "") +
                "\nChạm giữa: ẩn/hiện · trái/phải: trước/sau · nhấn giữ: menu",
            Long.MAX_VALUE / 4
        )
    }

    private fun modeName(m: String) = when (m) { "photo" -> "khung ảnh"; "url" -> "ảnh từ URL"; else -> "dashboard" }

    // ================================================================== tạo nội dung (chạy trên worker)

    private fun savePreview(bmp: Bitmap) {
        val f = File(filesDir, "last.png")
        worker.execute {
            runCatching { FileOutputStream(f).use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) } }
        }
    }

    // ================================================================== hiển thị e-ink

    /** Đưa ảnh lên màn e-ink kèm full refresh để không lưu bóng hình cũ. */
    private fun present(bmp: Bitmap) {
        if (!inSetup()) info.visibility = View.GONE
        val mode = app.config.refreshMode
        if (mode == "none") { image.setImageBitmap(bmp); return }
        if (mode == "onyx" || (mode == "auto" && EpdRefresher.onyxAvailable)) {
            // GC thật của panel: frame kế tiếp vẽ bằng waveform GC (nháy 1 lần, xoá sạch lưu hình),
            // rồi ép thêm full refresh toàn màn sau khi view đã vẽ xong.
            val pre = EpdRefresher.prepareGc()
            image.setImageBitmap(bmp)
            image.post {
                val full = EpdRefresher.gcRefresh(image)
                Log.i(PokeFrameApp.TAG, "present: GC applyGCOnce=$pre fullRefresh=$full")
            }
            return
        }
        // nháy đen -> trắng -> ảnh: buộc driver EPD xoá sạch
        image.visibility = View.INVISIBLE
        root.setBackgroundColor(Color.BLACK)
        main.postDelayed({
            root.setBackgroundColor(Color.WHITE)
            main.postDelayed({ image.setImageBitmap(bmp); image.visibility = View.VISIBLE }, FLASH_MS)
        }, FLASH_MS)
    }

    // ================================================================== giao diện

    private fun readScreenSize() {
        val dm = DisplayMetrics()
        @Suppress("DEPRECATION")
        windowManager.defaultDisplay.getRealMetrics(dm)
        if (dm.widthPixels > 0 && dm.heightPixels > 0) {
            screenW = minOf(dm.widthPixels, dm.heightPixels)
            screenH = maxOf(dm.widthPixels, dm.heightPixels)
        }
    }

    private fun buildViews() {
        root = FrameLayout(this).apply { setBackgroundColor(Color.WHITE) }
        image = ImageView(this).apply { scaleType = ImageView.ScaleType.FIT_CENTER; setBackgroundColor(Color.WHITE) }
        info = TextView(this).apply {
            setBackgroundColor(Color.WHITE); setTextColor(Color.BLACK); textSize = 17f
            setPadding(32, 24, 32, 24); visibility = View.GONE
        }
        root.addView(image, FrameLayout.LayoutParams(-1, -1))
        root.addView(info, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM))
        setContentView(root)

        val gd = GestureDetector(this, object : GestureDetector.SimpleOnGestureListener() {
            override fun onDown(e: MotionEvent) = true
            override fun onSingleTapUp(e: MotionEvent): Boolean {
                // Cảm ứng loạn: chạm đơn KHÔNG mở cài đặt (tránh chạm ma làm máy không ngủ).
                // Chỉ có tác dụng khi đang ở chế độ cài đặt; vào cài đặt phải NHẤN GIỮ.
                if (!inSetup()) return true
                enterSetup() // gia hạn
                if (app.config.mode == "photo") {
                    val w = root.width.coerceAtLeast(1)
                    when {
                        e.x < w / 3f -> prev()
                        e.x > 2 * w / 3f -> next()
                        else -> if (info.visibility == View.VISIBLE) info.visibility = View.GONE else showSetupInfo()
                    }
                } else {
                    if (info.visibility == View.VISIBLE) info.visibility = View.GONE else showSetupInfo()
                }
                return true
            }

            // Nhấn giữ = mở menu + bật cài đặt (web server). Hành động có chủ ý, chạm ma khó kích hoạt.
            override fun onLongPress(e: MotionEvent) { enterSetup(); showSetupInfo(); showMenu() }
        })
        root.setOnTouchListener { _, ev -> gd.onTouchEvent(ev) }
    }

    @Suppress("DEPRECATION")
    private fun hideSystemUi() {
        window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            or View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            or View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION)
    }

    private fun applyFrontlight() {
        val lp = window.attributes
        lp.screenBrightness = if (app.config.frontlightOff) 0f else WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
        window.attributes = lp
    }

    private fun showInfo(text: String, ms: Long = 15_000) {
        info.text = text
        info.visibility = View.VISIBLE
        main.postDelayed({ if (info.text.toString() == text) info.visibility = View.GONE }, ms)
    }

    private fun showMenu() {
        val homeOn = isHomeEnabled()
        val admin = PowerControl.isAdmin(this)
        val items = arrayOf(
            "Cập nhật ngay",
            if (admin) "✓ Đã cấp quyền tắt màn hình" else "Cấp quyền tắt màn hình (để ngủ sâu)",
            "Cho phép tự khởi động (hiển thị trên ứng dụng khác)",
            if (homeOn) "Tắt chế độ màn hình chính (kiosk)" else "Đặt làm màn hình chính (kiosk)",
            "Ngủ ngay",
            "Cài đặt Android",
            "Thoát",
        )
        AlertDialog.Builder(this).setTitle("PokeFrame").setItems(items) { _, which ->
            when (which) {
                0 -> runCycle(0)
                1 -> if (!admin) startActivity(PowerControl.requestAdminIntent(this))
                2 -> startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
                3 -> setHomeEnabled(!homeOn)
                4 -> { main.removeCallbacks(endSetup); onSetupEnd() }
                5 -> startActivity(Intent(Settings.ACTION_SETTINGS))
                6 -> { PowerControl.cancel(this); finishAffinity() }
            }
        }.show()
    }

    private fun homeAlias() = ComponentName(this, "$packageName.HomeAlias")
    private fun isHomeEnabled() =
        packageManager.getComponentEnabledSetting(homeAlias()) == PackageManager.COMPONENT_ENABLED_STATE_ENABLED

    private fun setHomeEnabled(on: Boolean) {
        packageManager.setComponentEnabledSetting(
            homeAlias(),
            if (on) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
            PackageManager.DONT_KILL_APP
        )
        if (on) startActivity(Intent(Settings.ACTION_HOME_SETTINGS))
    }

    private fun updateBattery(i: Intent) {
        val level = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = i.getIntExtra(BatteryManager.EXTRA_SCALE, 100)
        batteryPct = if (level >= 0 && scale > 0) level * 100 / scale else -1
        val st = i.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
        charging = st == BatteryManager.BATTERY_STATUS_CHARGING || st == BatteryManager.BATTERY_STATUS_FULL
    }

    // ================================================================== playlist (chế độ ảnh)

    private fun reloadPlaylist() {
        playlist = app.store.list()
        order = IntArray(playlist.size) { it }
        if (app.config.shuffle) {
            val rnd = Random(System.nanoTime())
            for (i in order.size - 1 downTo 1) {
                val j = rnd.nextInt(i + 1)
                val t = order[i]; order[i] = order[j]; order[j] = t
            }
        }
        val cur = currentName.ifEmpty { app.config.currentName }
        pos = playlist.indexOfFirst { it.name == cur }.let { if (it >= 0) order.indexOf(it) else -1 }
    }

    /** Chọn ảnh: delta 0 hoặc +1 = ảnh kế tiếp, -1 = ảnh trước. */
    private fun pickPhoto(delta: Int): File? {
        if (playlist.isEmpty() || playlist.any { !it.exists() }) reloadPlaylist()
        if (playlist.isEmpty()) return null
        var p = pos + (if (delta < 0) -1 else 1)
        if (p >= playlist.size) { reloadPlaylist(); p = 0 }
        if (p < 0) p = playlist.size - 1
        pos = p
        return playlist[order[p]]
    }

    // ================================================================== FrameController (gọi từ web server)

    private var lastUserAction = 0L
    /** Chống chạm dồn (cảm ứng loạn): bỏ qua lệnh người dùng nếu vừa có lệnh < 1.5s trước. */
    private fun debounced(): Boolean {
        val now = SystemClock.uptimeMillis()
        if (now - lastUserAction < 1500L) return true
        lastUserAction = now
        return false
    }

    override fun next() = runMain { if (!debounced()) runCycle(+1) }
    override fun prev() = runMain { if (!debounced()) runCycle(-1) }
    override fun update() = runMain { runCycle(0) }

    override fun refresh() = runMain {
        if (app.config.mode == "photo") pos -= 1     // vẽ lại đúng ảnh hiện tại
        runCycle(0)
    }

    override fun reload() = runMain { reloadPlaylist() }

    override fun show(name: String) = runMain {
        reloadPlaylist()
        val idx = playlist.indexOfFirst { it.name == name }
        if (idx >= 0 && app.config.mode == "photo") {
            pos = order.indexOf(idx) - 1
            runCycle(0)
        }
    }

    override fun configChanged() = runMain {
        applyFrontlight()
        reloadPlaylist()
        if (app.config.mode != "photo") runCycle(0) else refresh()
    }

    override fun keepAwake() = runMain { if (inSetup()) enterSetup() }

    override fun status(): JSONObject = JSONObject().apply {
        put("mode", app.config.mode)
        put("powerMode", app.config.powerMode)
        put("current", currentName)
        put("count", playlist.size)
        put("battery", batteryPct)
        put("charging", charging)
        put("lastUpdate", lastUpdate?.toString() ?: "")
        put("nextWake", nextWakeAt?.toString() ?: "")
        put("rooted", RootControl.rooted)
        put("adminGranted", PowerControl.isAdmin(this@FrameActivity))
        put("overlayGranted", Settings.canDrawOverlays(this@FrameActivity))
        put("onyxSdk", EpdRefresher.onyxAvailable)
        put("screen", "${screenW}x$screenH")
        put("photoDir", app.store.dir.absolutePath)
        put("lastError", lastError)
    }

    private fun runMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) block() else main.post { block() }
    }

    companion object {
        private const val FLASH_MS = 350L
        private const val SETTLE_MS = 3000L      // chờ EPD vẽ xong trước khi tắt màn
        private const val WATCHDOG_MS = 90_000L
        private val HM = DateTimeFormatter.ofPattern("HH:mm")
    }
}
