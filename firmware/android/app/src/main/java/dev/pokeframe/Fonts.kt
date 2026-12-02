package dev.pokeframe

import android.content.Context
import android.graphics.Typeface

/**
 * Font Inter (SIL OFL, assets/fonts) cho dashboard: nét rõ trên e-ink, số đều,
 * hỗ trợ đầy đủ dấu tiếng Việt (tên địa điểm, việc cần làm). Ký hiệu thời tiết
 * không có trong Inter sẽ tự rơi về font hệ thống.
 */
object Fonts {
    var regular: Typeface = Typeface.create("sans-serif", Typeface.NORMAL); private set
    var semi: Typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL); private set
    var bold: Typeface = Typeface.create("sans-serif", Typeface.BOLD); private set

    fun init(ctx: Context) {
        fun load(name: String, fb: Typeface) =
            try { Typeface.createFromAsset(ctx.assets, "fonts/$name") } catch (_: Exception) { fb }
        regular = load("Inter-Regular.ttf", regular)
        semi = load("Inter-SemiBold.ttf", semi)
        bold = load("Inter-Bold.ttf", bold)
    }
}
