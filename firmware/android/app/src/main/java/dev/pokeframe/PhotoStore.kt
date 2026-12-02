package dev.pokeframe

import android.content.Context
import java.io.File

/**
 * Ảnh gốc nằm ở  /sdcard/Android/data/dev.pokeframe/files/photos/
 * (chép bằng cáp USB/MTP được, không cần quyền bộ nhớ). Ảnh đã xử lý cho e-ink được cache.
 */
class PhotoStore(ctx: Context) {
    val dir: File = File(ctx.getExternalFilesDir(null) ?: ctx.filesDir, "photos").apply { mkdirs() }
    private val renderDir = File(ctx.cacheDir, "render").apply { mkdirs() }

    fun list(): List<File> =
        dir.listFiles { f -> f.isFile && f.extension.lowercase() in EXT }
            ?.sortedBy { it.name.lowercase() }
            ?: emptyList()

    fun file(name: String): File? = sanitize(name)?.let { File(dir, it) }

    fun save(name: String, src: File): File? {
        val dst = file(name) ?: return null
        src.copyTo(dst, overwrite = true)
        return dst
    }

    fun delete(name: String): Boolean = file(name)?.let { it.exists() && it.delete() } ?: false

    fun renderCache(src: File, optsKey: String, w: Int, h: Int): File {
        val key = "${src.name}|${src.lastModified()}|${src.length()}|$optsKey|${w}x$h"
        return File(renderDir, Integer.toHexString(key.hashCode()) + "_" + key.length + ".png")
    }

    /** Giữ tối đa [keep] ảnh đã xử lý gần nhất. */
    fun trimCache(keep: Int = 60) {
        val files = renderDir.listFiles()?.sortedByDescending { it.lastModified() } ?: return
        files.drop(keep).forEach { it.delete() }
    }

    companion object {
        val EXT = setOf("jpg", "jpeg", "png", "webp", "bmp", "gif")

        /** Chỉ giữ tên file (không cho "../"), ký tự an toàn, phần mở rộng ảnh hợp lệ. */
        fun sanitize(name: String): String? {
            val base = name.substringAfterLast('/').substringAfterLast('\\')
                .replace(Regex("[^\\p{L}\\p{N}._ ()-]"), "_")
                .trim()
            if (base.isEmpty() || base.startsWith(".")) return null
            if (base.substringAfterLast('.', "").lowercase() !in EXT) return null
            return if (base.length <= 120) base else base.take(110) + "." + base.substringAfterLast('.')
        }
    }
}
