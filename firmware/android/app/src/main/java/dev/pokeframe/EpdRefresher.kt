package dev.pokeframe

import android.util.Log
import android.view.View
import java.lang.reflect.Method

/**
 * Full refresh kiểu GC (xoá bóng mờ / lưu hình) trên màn BOOX.
 *
 * Thứ tự thử:
 *  1. Onyx SDK (com.onyx.android.sdk.api.device.epd.EpdController) nếu được đóng gói vào APK.
 *  2. API ẩn có sẵn trong framework ONYX (FW 3.5): `View.applyGCOnce()` (static, frame vẽ kế tiếp
 *     dùng waveform GC) và `android.onyx.ViewUpdateHelper.fullRefreshScreen(View)`.
 *     Tìm được bằng dexdump /system/framework/framework.jar.
 *  3. Không có gì: trả false để FrameActivity dùng cách "nháy đen -> trắng -> ảnh".
 */
object EpdRefresher {
    private var probed = false
    private var sdkInvalidate: Method? = null
    private var sdkGc: Any? = null
    private var fwApplyGcOnce: Method? = null
    private var fwFullRefresh: Method? = null

    @Synchronized
    private fun probe() {
        if (probed) return
        probed = true
        try {
            val modeCls = Class.forName("com.onyx.android.sdk.api.device.epd.UpdateMode")
            sdkGc = modeCls.enumConstants?.firstOrNull { (it as Enum<*>).name == "GC" }
            sdkInvalidate = Class.forName("com.onyx.android.sdk.api.device.epd.EpdController")
                .getMethod("invalidate", View::class.java, modeCls)
        } catch (_: Throwable) { sdkInvalidate = null }
        try { fwApplyGcOnce = View::class.java.getMethod("applyGCOnce") } catch (_: Throwable) {}
        try {
            fwFullRefresh = Class.forName("android.onyx.ViewUpdateHelper")
                .getMethod("fullRefreshScreen", View::class.java)
        } catch (_: Throwable) {}
        Log.i(PokeFrameApp.TAG, "EPD: sdk=${sdkInvalidate != null} applyGCOnce=${fwApplyGcOnce != null} fullRefreshScreen=${fwFullRefresh != null}")
    }

    /** Có cách full refresh GC thật (không phải nháy giả lập)? */
    val onyxAvailable: Boolean
        get() { probe(); return (sdkInvalidate != null && sdkGc != null) || fwApplyGcOnce != null || fwFullRefresh != null }

    /** Gọi TRƯỚC khi đổi nội dung view: frame vẽ kế tiếp dùng GC. */
    fun prepareGc(): Boolean {
        probe()
        val m = fwApplyGcOnce ?: return false
        return try { m.invoke(null); true } catch (t: Throwable) { Log.w(PokeFrameApp.TAG, "applyGCOnce lỗi", t); false }
    }

    /** Full refresh toàn màn bằng GC sau khi view đã vẽ nội dung mới. */
    fun gcRefresh(v: View): Boolean {
        probe()
        sdkInvalidate?.let { m ->
            try { m.invoke(null, v, sdkGc); return true } catch (_: Throwable) {}
        }
        fwFullRefresh?.let { m ->
            try { m.invoke(null, v); return true } catch (t: Throwable) { Log.w(PokeFrameApp.TAG, "fullRefreshScreen lỗi", t) }
        }
        return false
    }
}
