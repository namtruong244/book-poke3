package dev.pokeframe

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import kotlin.concurrent.thread

/**
 * Nhận báo thức khi BOOX đang ngủ sâu (chế độ chạy pin đã root).
 * Báo thức chỉ đánh thức CPU; để bật PANEL e-ink phải dùng root `input keyevent WAKEUP`.
 * WakeReceiver giữ CPU bằng wake lock, bật màn + mở Activity qua root, rồi Activity tự vẽ và ngủ lại.
 */
class WakeReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        Log.i(PokeFrameApp.TAG, "WakeReceiver: báo thức, interactive=${pm.isInteractive}")
        acquire(context)
        // Đánh dấu TRƯỚC khi bật màn: onResume có thể chạy trước khi intent WAKE tới,
        // nhờ cờ này Activity biết lần sáng màn này do báo thức chứ không phải người bấm nút.
        alarmWakeAt = SystemClock.elapsedRealtime()
        val pr = goAsync()
        thread(name = "pf-wake") {
            try {
                val ok = RootControl.wakeAndLaunch(
                    context.packageName, "dev.pokeframe.FrameActivity", PowerControl.ACTION_WAKE
                )
                Log.i(PokeFrameApp.TAG, "WakeReceiver: root wake+launch=$ok")
                if (!ok) {
                    // dự phòng không-root: full-screen intent (ít khi cần vì đã root)
                    context.startActivity(
                        Intent(context, FrameActivity::class.java).setAction(PowerControl.ACTION_WAKE)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                    )
                }
            } catch (e: Exception) {
                Log.e(PokeFrameApp.TAG, "WakeReceiver lỗi", e)
            } finally {
                pr.finish()
            }
        }
    }

    companion object {
        /** elapsedRealtime lúc báo thức bắt đầu bật màn; 0 = không có. */
        @Volatile var alarmWakeAt: Long = 0L

        /** Màn vừa sáng do báo thức (trong 30 s gần nhất)? */
        fun recentAlarmWake(): Boolean =
            alarmWakeAt != 0L && SystemClock.elapsedRealtime() - alarmWakeAt < 30_000

        private var wakeLock: PowerManager.WakeLock? = null

        @Suppress("DEPRECATION")
        @Synchronized
        fun acquire(c: Context, timeoutMs: Long = 90_000) {
            val pm = c.getSystemService(Context.POWER_SERVICE) as PowerManager
            val wl = wakeLock ?: pm.newWakeLock(
                PowerManager.FULL_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP or PowerManager.ON_AFTER_RELEASE,
                "pokeframe:update"
            ).also { it.setReferenceCounted(false); wakeLock = it }
            try { wl.acquire(timeoutMs) } catch (_: Exception) {}
        }

        @Synchronized
        fun release() {
            wakeLock?.let { if (it.isHeld) it.release() }
        }
    }
}
