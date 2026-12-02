package dev.pokeframe

import android.app.Application
import android.content.Context
import android.net.wifi.WifiManager
import android.os.Handler
import android.os.Looper
import android.util.Log
import fi.iki.elonen.NanoHTTPD
import org.json.JSONObject
import java.io.IOException
import java.net.Inet4Address
import java.net.NetworkInterface

/** Điều khiển khung ảnh – do FrameActivity hiện thực, được gọi từ web server. */
interface FrameController {
    fun next()
    fun prev()
    fun refresh()
    fun reload()
    fun show(name: String)
    fun update()
    fun configChanged()
    fun keepAwake()
    fun status(): JSONObject
}

class PokeFrameApp : Application() {
    lateinit var config: FrameConfig
        private set
    lateinit var store: PhotoStore
        private set

    @Volatile
    var controller: FrameController? = null

    private var server: UploadServer? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private val main = Handler(Looper.getMainLooper())

    override fun onCreate() {
        super.onCreate()
        config = FrameConfig(this)
        Fonts.init(this)
        store = PhotoStore(this)
        exemptHiddenApis()
        PowerControl.requestOnyxAlarmAllow(this)
        Thread { RootControl.check() }.start()
        applyServer()
    }

    /** Bật/tắt/đổi cổng web server theo cấu hình. Gọi trên main thread. */
    fun applyServer() {
        val want = config.serverEnabled
        server?.let { s ->
            if (!want || s.listeningPort != config.port) {
                s.stop(); server = null; releaseWifi()
            }
        }
        if (want && server == null) {
            try {
                server = UploadServer(this, config.port).also {
                    it.start(NanoHTTPD.SOCKET_READ_TIMEOUT, true)
                }
                Log.i(TAG, "Web server: http://${ipAddress()}:${config.port}")
            } catch (e: IOException) {
                Log.e(TAG, "Không mở được cổng ${config.port}", e)
            }
        }
    }

    fun applyServerLater() = main.postDelayed({ applyServer() }, 600)

    val serverRunning: Boolean get() = server?.isAlive == true

    /**
     * Thức (cập nhật / cài đặt): bật Wi-Fi + giữ Wi-Fi hiệu năng cao.
     * Ngủ: nhả khoá, và nếu cấu hình cho phép thì tắt hẳn Wi-Fi (targetSdk 28 mới được phép).
     * Lưu ý: trên BOOX FW 3.5, khi máy ngủ hệ thống tự bật chế độ máy bay -> Wi-Fi luôn tắt khi ngủ
     * bất kể cấu hình; lúc thức hệ thống tự kết nối lại (thường 0,5–4 s).
     */
    fun setNetworkActive(active: Boolean) {
        val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        try {
            @Suppress("DEPRECATION")
            if (active) {
                // BOOX tự bật chế độ máy bay khi ngủ và tự bật lại Wi-Fi lúc thức (uid system);
                // lúc đó app không được phép bật Wi-Fi, cứ để hệ thống làm.
                val airplane = android.provider.Settings.Global.getInt(
                    contentResolver, android.provider.Settings.Global.AIRPLANE_MODE_ON, 0) == 1
                if (!airplane && !wm.isWifiEnabled) wm.isWifiEnabled = true
                acquireWifi()
            } else {
                releaseWifi()
                // KHÔNG tự tắt Wi-Fi: BOOX đã bật chế độ máy bay khi ngủ. Nếu app tắt Wi-Fi (wifi_on=0)
                // thì lúc thức BOOX không bật lại -> mất mạng cả ngày (lỗi 2026-12-02).
            }
        } catch (e: SecurityException) {
            Log.w(TAG, "Không điều khiển được Wi-Fi", e)
        }
    }

    private fun acquireWifi() {
        if (wifiLock != null) return
        val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        @Suppress("DEPRECATION")
        wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "pokeframe:server").apply {
            setReferenceCounted(false); acquire()
        }
    }

    private fun releaseWifi() {
        wifiLock?.let { if (it.isHeld) it.release() }
        wifiLock = null
    }

    /** Onyx SDK (nếu được đóng gói) cần mở khoá hidden API trên Android 9+. Dò bằng reflection. */
    private fun exemptHiddenApis() {
        try {
            val c = Class.forName("org.lsposed.hiddenapibypass.HiddenApiBypass")
            c.getMethod("addHiddenApiExemptions", Array<String>::class.java)
                .invoke(null, arrayOf("") as Any)
            return
        } catch (_: Throwable) {
            // không có thư viện -> dùng meta-reflection (chạy được tới Android 10)
        }
        try {
            val forName = Class::class.java.getDeclaredMethod("forName", String::class.java)
            val getDeclared = Class::class.java.getDeclaredMethod(
                "getDeclaredMethod", String::class.java, arrayOf<Class<*>>()::class.java)
            val vmRuntime = forName.invoke(null, "dalvik.system.VMRuntime") as Class<*>
            val getRuntime = getDeclared.invoke(vmRuntime, "getRuntime", null) as java.lang.reflect.Method
            val setExempt = getDeclared.invoke(vmRuntime, "setHiddenApiExemptions",
                arrayOf<Class<*>>(Array<String>::class.java)) as java.lang.reflect.Method
            setExempt.invoke(getRuntime.invoke(null), arrayOf("L") as Any)
            Log.i(TAG, "hidden API: đã mở khoá")
        } catch (t: Throwable) {
            Log.w(TAG, "hidden API: không mở khoá được", t)
        }
    }

    companion object {
        const val TAG = "PokeFrame"

        fun ipAddress(): String {
            try {
                for (ni in NetworkInterface.getNetworkInterfaces()) {
                    if (!ni.isUp || ni.isLoopback) continue
                    for (a in ni.inetAddresses) {
                        if (a is Inet4Address && !a.isLoopbackAddress) return a.hostAddress ?: continue
                    }
                }
            } catch (_: Exception) {
            }
            return "0.0.0.0"
        }
    }
}
