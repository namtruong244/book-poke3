use resvg::tiny_skia::{Pixmap, Transform};
use resvg::usvg::{self, fontdb};
use std::sync::{Arc, OnceLock};

const INTER_REGULAR: &[u8] = include_bytes!("../../fonts/Inter-Regular.ttf");
const INTER_SEMIBOLD: &[u8] = include_bytes!("../../fonts/Inter-SemiBold.ttf");
const INTER_BOLD: &[u8] = include_bytes!("../../fonts/Inter-Bold.ttf");

fn fontdb_cache() -> &'static Arc<fontdb::Database> {
    static DB: OnceLock<Arc<fontdb::Database>> = OnceLock::new();
    DB.get_or_init(|| {
        let mut db = fontdb::Database::new();
        db.load_font_data(INTER_REGULAR.to_vec());
        db.load_font_data(INTER_SEMIBOLD.to_vec());
        db.load_font_data(INTER_BOLD.to_vec());
        db.set_sans_serif_family("Inter");
        Arc::new(db)
    })
}

/// Renders an SVG string to PNG bytes using native `resvg` and bundled Inter fonts.
pub fn render_svg_to_png(svg: &str) -> Result<Vec<u8>, String> {
    let opt = usvg::Options {
        font_family: "Inter".to_string(),
        fontdb: Arc::clone(fontdb_cache()),
        ..usvg::Options::default()
    };
    let tree = usvg::Tree::from_str(svg, &opt).map_err(|e| format!("SVG parse error: {e}"))?;
    let size = tree.size().to_int_size();
    let mut pixmap =
        Pixmap::new(size.width(), size.height()).ok_or("Failed to allocate PNG pixmap")?;
    resvg::render(&tree, Transform::identity(), &mut pixmap.as_mut());
    pixmap
        .encode_png()
        .map_err(|e| format!("PNG encode error: {e}"))
}
