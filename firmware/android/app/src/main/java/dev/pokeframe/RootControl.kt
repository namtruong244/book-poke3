package dev.pokeframe

import android.util.Log
import java.io.DataOutputStream

/**
 * Điều khiển qua root (Magisk). Trên BOOX Poke 3 đã root, đây là cách DUY NHẤT bật được panel
 * e-ink từ lúc ngủ sâu: `input keyevent WAKEUP` (tương đương bấm nút nguồn) do root chạy.
 * Quyền su đã được cấp sẵn cho app trong magisk.db nên không hiện hộp hỏi.
 *
 * Mọi hàm ở đây CHẶN luồng gọi (spawn tiến trình su) — luôn gọi trên luồng nền.
 */
object RootControl {
    const val KEYCODE_WAKEUP = 224
    const val KEYCODE_SLEEP = 223

    @Volatile var rooted: Boolean = false
        private set

    /** Chạy nhiều lệnh trong một phiên su. Trả true nếu exit code = 0. */
    fun exec(vararg cmds: String): Boolean = try {
        val p = ProcessBuilder("su").redirectErrorStream(true).start()
        DataOutputStream(p.outputStream).use { os ->
            for (c in cmds) { os.writeBytes(c); os.writeBytes("\n") }
            os.writeBytes("exit\n"); os.flush()
        }
        p.inputStream.readBytes()   // vét output để tiến trình không nghẽn
        val ok = p.waitFor() == 0
        if (ok) rooted = true
        ok
    } catch (e: Exception) {
        Log.w(PokeFrameApp.TAG, "su lỗi", e); false
    }

    fun check(): Boolean = exec("id").also { Log.i(PokeFrameApp.TAG, "root=$it") }

    fun wakeScreen(): Boolean = exec("input keyevent $KEYCODE_WAKEUP")

    fun sleepScreen(): Boolean = exec("input keyevent $KEYCODE_SLEEP")

    /** Bật màn + mở Activity cập nhật (am start do root chạy, không bị chặn mở-từ-nền -88). */
    fun wakeAndLaunch(pkg: String, activity: String, action: String): Boolean = exec(
        "input keyevent $KEYCODE_WAKEUP",
        "am start -n $pkg/$activity -a $action -f 0x14000000"
    )
}
