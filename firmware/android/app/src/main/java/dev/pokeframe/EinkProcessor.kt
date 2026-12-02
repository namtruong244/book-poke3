package dev.pokeframe

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import androidx.exifinterface.media.ExifInterface
import java.io.File
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

data class RenderOpts(
    val fit: Boolean,
    val rotateLandscape: Boolean,
    val dither: Boolean,
    val levels: Int,
    val contrast: Float,
    val gamma: Float,
) {
    val key: String get() = "f$fit r$rotateLandscape d$dither l$levels c$contrast g$gamma"
}

/**
 * Chuyển ảnh màu bất kỳ thành ảnh xám tối ưu cho e-ink 1072x1448 (Carta, 16 mức xám):
 * xoay theo EXIF -> co/cắt -> tăng tương phản + gamma -> dithering Floyd–Steinberg.
 */
object EinkProcessor {
    const val W = 1072
    const val H = 1448

    fun render(src: File, o: RenderOpts, outW: Int = W, outH: Int = H): Bitmap {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(src.path, bounds)
        require(bounds.outWidth > 0 && bounds.outHeight > 0) { "Không đọc được ảnh ${src.name}" }

        val orientation = try {
            ExifInterface(src.path).getAttributeInt(
                ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL
            )
        } catch (_: Exception) {
            ExifInterface.ORIENTATION_NORMAL
        }
        val exifSwap = orientation in setOf(
            ExifInterface.ORIENTATION_ROTATE_90, ExifInterface.ORIENTATION_ROTATE_270,
            ExifInterface.ORIENTATION_TRANSPOSE, ExifInterface.ORIENTATION_TRANSVERSE
        )
        var iw = if (exifSwap) bounds.outHeight else bounds.outWidth
        var ih = if (exifSwap) bounds.outWidth else bounds.outHeight
        val rotLand = o.rotateLandscape && iw > ih
        if (rotLand) iw = ih.also { ih = iw }

        // inSampleSize: lũy thừa 2 lớn nhất mà ảnh vẫn >= kích thước đích
        var sample = 1
        while (iw / (sample * 2) >= outW && ih / (sample * 2) >= outH) sample *= 2

        val decoded = BitmapFactory.decodeFile(src.path, BitmapFactory.Options().apply {
            inSampleSize = sample
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }) ?: error("Giải mã ảnh thất bại: ${src.name}")

        val m = exifMatrix(orientation)
        if (rotLand) m.postRotate(90f)
        val oriented = if (m.isIdentity) decoded
        else Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, m, true)
            .also { if (it !== decoded) decoded.recycle() }

        val out = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888)
        val c = Canvas(out)
        c.drawColor(Color.WHITE)
        val ow = oriented.width.toFloat()
        val oh = oriented.height.toFloat()
        val s = if (o.fit) min(outW / ow, outH / oh) else max(outW / ow, outH / oh)
        val dw = ow * s
        val dh = oh * s
        val dst = RectF((outW - dw) / 2f, (outH - dh) / 2f, (outW + dw) / 2f, (outH + dh) / 2f)
        c.drawBitmap(oriented, null, dst, Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG))
        oriented.recycle()

        toEinkGray(out, o)
        return out
    }

    private fun exifMatrix(orientation: Int) = Matrix().apply {
        when (orientation) {
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> postScale(-1f, 1f)
            ExifInterface.ORIENTATION_ROTATE_180 -> postRotate(180f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> postScale(1f, -1f)
            ExifInterface.ORIENTATION_TRANSPOSE -> { postRotate(90f); postScale(-1f, 1f) }
            ExifInterface.ORIENTATION_ROTATE_90 -> postRotate(90f)
            ExifInterface.ORIENTATION_TRANSVERSE -> { postRotate(-90f); postScale(-1f, 1f) }
            ExifInterface.ORIENTATION_ROTATE_270 -> postRotate(-90f)
        }
    }

    /** Ảnh xám + lượng tử hoá có dithering (serpentine Floyd–Steinberg). Sửa bitmap tại chỗ. */
    fun toEinkGray(bmp: Bitmap, o: RenderOpts) {
        val w = bmp.width
        val h = bmp.height
        val px = IntArray(w * h)
        bmp.getPixels(px, 0, w, 0, 0, w, h)

        val lut = FloatArray(256) { i ->
            var v = i / 255f
            v = ((v - 0.5f) * o.contrast + 0.5f).coerceIn(0f, 1f)
            v = v.pow(o.gamma)
            v * 255f
        }
        val lum = FloatArray(w * h)
        for (i in px.indices) {
            val p = px[i]
            val y = 0.299f * ((p shr 16) and 0xFF) + 0.587f * ((p shr 8) and 0xFF) + 0.114f * (p and 0xFF)
            lum[i] = lut[(y + 0.5f).toInt().coerceIn(0, 255)]
        }

        val levels = o.levels.coerceIn(2, 256)
        val step = 255f / (levels - 1)
        fun quant(v: Float) = ((v / step).roundToInt() * step).coerceIn(0f, 255f)

        if (o.dither) {
            for (y in 0 until h) {
                val ltr = (y and 1) == 0
                val dir = if (ltr) 1 else -1
                var x = if (ltr) 0 else w - 1
                val row = y * w
                val hasNext = y + 1 < h
                repeat(w) {
                    val i = row + x
                    val old = lum[i]
                    val q = quant(old)
                    lum[i] = q
                    val err = old - q
                    val xn = x + dir
                    val xp = x - dir
                    if (xn in 0 until w) lum[i + dir] += err * (7f / 16f)
                    if (hasNext) {
                        val j = i + w
                        if (xp in 0 until w) lum[j - dir] += err * (3f / 16f)
                        lum[j] += err * (5f / 16f)
                        if (xn in 0 until w) lum[j + dir] += err * (1f / 16f)
                    }
                    x += dir
                }
            }
        } else {
            for (i in lum.indices) lum[i] = quant(lum[i])
        }

        for (i in px.indices) {
            val g = lum[i].roundToInt().coerceIn(0, 255)
            px[i] = (0xFF shl 24) or (g shl 16) or (g shl 8) or g
        }
        bmp.setPixels(px, 0, w, 0, 0, w, h)
    }
}
