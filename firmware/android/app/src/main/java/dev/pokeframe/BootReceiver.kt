package dev.pokeframe

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * Tự mở khung ảnh sau khi bật máy. Android 10 chặn mở Activity từ nền, trừ khi app có
 * quyền "Hiển thị trên ứng dụng khác" (SYSTEM_ALERT_WINDOW) – cấp trong menu nhấn giữ.
 * Cách chắc chắn hơn: đặt PokeFrame làm màn hình chính (HomeAlias).
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Log.i(PokeFrameApp.TAG, "Boot/replace: ${intent.action}")
        try {
            context.startActivity(
                Intent(context, FrameActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
        } catch (e: Exception) {
            Log.w(PokeFrameApp.TAG, "Không tự mở được Activity", e)
        }
    }
}
