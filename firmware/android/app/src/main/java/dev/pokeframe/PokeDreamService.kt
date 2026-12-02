package dev.pokeframe

import android.graphics.Bitmap
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.service.dreams.DreamService
import android.util.DisplayMetrics
import android.util.Log
import android.widget.FrameLayout
import android.widget.ImageView
import java.time.ZonedDateTime
import java.util.concurrent.Executors

/**
 * Dashboard dưới dạng SCREENSAVER (DreamService) – đây là cơ chế mà màn chờ đồng hồ của BOOX dùng
 * để cập nhật panel trong lúc máy ngủ. Người dùng chọn PokeFrame làm màn chờ; khi máy ngủ, dream
 * này vẽ dashboard và tự cập nhật theo chu kỳ. Mục tiêu: panel cập nhật được khi ngủ, tốn ít pin.
 *
 * Đây là bản THỬ NGHIỆM: ghi log kỹ (canDoze, dreaming) để biết firmware cho phép tới đâu.
 */
class PokeDreamService : DreamService() {

    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private lateinit var image: ImageView
    @Volatile private var gen = 0
    private var screenW = EinkProcessor.W
    private var screenH = EinkProcessor.H

    private val redraw = Runnable { update() }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        isInteractive = false          // không nhận chạm -> chạm/bấm nguồn thoát screensaver
        isFullscreen = true
        isScreenBright = false         // e-ink: không cần đèn nền
        readScreenSize()
        val root = FrameLayout(this).apply { setBackgroundColor(Color.WHITE) }
        image = ImageView(this).apply { scaleType = ImageView.ScaleType.FIT_CENTER; setBackgroundColor(Color.WHITE) }
        root.addView(image, FrameLayout.LayoutParams(-1, -1))
        setContentView(root)
        Log.i(PokeFrameApp.TAG, "Dream: attached")
    }

    override fun onDreamingStarted() {
        super.onDreamingStarted()
        Log.i(PokeFrameApp.TAG, "Dream: started")
        update()
    }

    override fun onDreamingStopped() {
        Log.i(PokeFrameApp.TAG, "Dream: stopped")
        main.removeCallbacks(redraw)
        gen++
        super.onDreamingStopped()
    }

    override fun onDetachedFromWindow() {
        main.removeCallbacks(redraw)
        worker.shutdownNow()
        super.onDetachedFromWindow()
    }

    private fun readScreenSize() {
        val dm = DisplayMetrics()
        @Suppress("DEPRECATION")
        windowManager?.defaultDisplay?.getRealMetrics(dm)
        if (dm.widthPixels > 0 && dm.heightPixels > 0) {
            screenW = minOf(dm.widthPixels, dm.heightPixels)
            screenH = maxOf(dm.widthPixels, dm.heightPixels)
        }
    }

    private fun update() {
        val app = applicationContext as PokeFrameApp
        val cfg = app.config
        val my = ++gen
        val intervalMs = cfg.effectiveIntervalMin * 60_000L
        val next = ZonedDateTime.now().plusMinutes(cfg.effectiveIntervalMin.toLong())
        app.setNetworkActive(true)
        Log.i(PokeFrameApp.TAG, "Dream: update#$my bắt đầu")
        worker.execute {
            val bmp: Bitmap? = try {
                DashboardProducer.produce(this, cfg, screenW, screenH, next)
            } catch (t: Throwable) {
                Log.e(PokeFrameApp.TAG, "Dream: lỗi tạo ảnh", t); null
            }
            main.post {
                if (my != gen) return@post
                if (bmp != null) {
                    image.setImageBitmap(bmp)
                    if (app.config.refreshMode != "none") image.post { EpdRefresher.gcRefresh(image) }
                    Log.i(PokeFrameApp.TAG, "Dream: update#$my vẽ xong, hẹn lại sau ${cfg.effectiveIntervalMin} phút")
                }
                app.setNetworkActive(false)
                main.removeCallbacks(redraw)
                main.postDelayed(redraw, intervalMs)
            }
        }
    }
}
