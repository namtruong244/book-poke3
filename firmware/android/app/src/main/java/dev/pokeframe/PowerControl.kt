package dev.pokeframe

import android.app.AlarmManager
import android.app.PendingIntent
import android.app.admin.DeviceAdminReceiver
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.util.Log
import java.time.ZonedDateTime

/** Quyền "quản trị thiết bị" chỉ dùng chính sách force-lock để tắt màn hình (lockNow). */
class AdminReceiver : DeviceAdminReceiver()

/**
 * Chu kỳ thức–ngủ:
 *   AlarmManager (đánh thức cả khi Doze) -> mở FrameActivity (ACTION_WAKE, bật màn)
 *   -> cập nhật & vẽ -> lockNow() tắt màn -> BOOX giữ nguyên hình (màn chờ "Transparent")
 *   -> SoC ngủ sâu tới lần hẹn kế tiếp.
 */
object PowerControl {
    /**
     * Firmware BOOX (đã kiểm chứng trên Poke 3, FW 3.5) sửa AlarmManager: báo thức wakeup của app
     * bên thứ ba bị chặn ("***** Do not allow ...") và bị xoá khi máy ngủ, trừ khi action thoả:
     *  - lúc thức  (android.onyx.pm.AlarmRunSchema): action bắt đầu bằng "onyx_"
     *  - lúc ngủ   (android.onyx.pm.AlarmMemSchema): action kết thúc bằng "OnyxAlarmReceiver"
     * => đặt tên action thoả cả hai. Trên Android thường tên này không có ý nghĩa gì đặc biệt.
     */
    const val ACTION_WAKE = "onyx_pokeframe.WAKE.OnyxAlarmReceiver"

    private fun dpm(c: Context) = c.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
    fun admin(c: Context) = ComponentName(c, AdminReceiver::class.java)
    fun isAdmin(c: Context) = dpm(c).isAdminActive(admin(c))

    fun requestAdminIntent(c: Context): Intent = Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN)
        .putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, admin(c))
        .putExtra(
            DevicePolicyManager.EXTRA_ADD_EXPLANATION,
            "PokeFrame chỉ dùng quyền này để tắt màn hình ngay sau khi cập nhật, giúp máy ngủ sâu và tiết kiệm pin."
        )

    /** Lớp dự phòng: yêu cầu hệ thống ONYX thêm app vào danh sách được đặt báo thức (vô hại nơi khác). */
    fun requestOnyxAlarmAllow(c: Context) {
        try {
            c.sendBroadcast(Intent("com.onyx.action.disable_restriction").putExtra("package", c.packageName))
        } catch (e: Exception) {
            Log.w(PokeFrameApp.TAG, "disable_restriction lỗi", e)
        }
    }

    /** Tắt màn hình ngay (cần quyền quản trị). Trả false nếu chưa được cấp. */
    fun sleepNow(c: Context): Boolean = try {
        if (isAdmin(c)) { dpm(c).lockNow(); true } else false
    } catch (e: SecurityException) {
        Log.w(PokeFrameApp.TAG, "lockNow bị từ chối", e); false
    }

    /** Lần thức kế tiếp: canh theo mốc chu kỳ trong ngày (vd. :00, :30), né giờ yên lặng. */
    fun nextWake(cfg: FrameConfig, now: ZonedDateTime): ZonedDateTime {
        val iv = cfg.effectiveIntervalMin.toLong()
        val midnight = now.toLocalDate().atStartOfDay(now.zone)
        val mins = java.time.Duration.between(midnight, now).toMinutes()
        var t = midnight.plusMinutes((mins / iv + 1) * iv)
        if (java.time.Duration.between(now, t).seconds < 60) t = t.plusMinutes(iv)
        var guard = 0
        while (cfg.inQuietHours(t.hour) && guard++ < 48) {
            t = t.withMinute(0).withSecond(0).withNano(0).plusHours(1)
        }
        return t
    }

    /** Báo thức -> WakeReceiver -> full-screen notification -> FrameActivity. */
    private fun wakeIntent(c: Context): PendingIntent = PendingIntent.getBroadcast(
        c, 1,
        Intent(c, WakeReceiver::class.java).setAction(ACTION_WAKE),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    /**
     * setAlarmClock: chính xác và đánh thức cả khi Doze (cơ chế của app báo thức).
     */
    fun schedule(c: Context, at: ZonedDateTime) {
        val am = c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = wakeIntent(c)
        am.setAlarmClock(AlarmManager.AlarmClockInfo(at.toInstant().toEpochMilli(), pi), pi)
        Log.i(PokeFrameApp.TAG, "Hẹn thức lúc $at")
    }

    fun cancel(c: Context) {
        val am = c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        am.cancel(wakeIntent(c))
    }
}
