use crate::config::{js_number_to_string, to_fixed_1};
use std::fmt::Write as _;

fn sun_shape(cx: f64, cy: f64, r: f64, ray_inner: f64, ray_outer: f64, sw: f64) -> String {
    let mut rays = String::new();
    for i in 0..8 {
        let rad = (i as f64) * std::f64::consts::PI / 4.0;
        let x1 = to_fixed_1(cx + rad.cos() * ray_inner);
        let y1 = to_fixed_1(cy + rad.sin() * ray_inner);
        let x2 = to_fixed_1(cx + rad.cos() * ray_outer);
        let y2 = to_fixed_1(cy + rad.sin() * ray_outer);
        let _ = write!(
            rays,
            "<line x1=\"{x1}\" y1=\"{y1}\" x2=\"{x2}\" y2=\"{y2}\" stroke=\"#111\" stroke-width=\"{}\" stroke-linecap=\"round\"/>",
            js_number_to_string(sw)
        );
    }
    let cx_s = js_number_to_string(cx);
    let cy_s = js_number_to_string(cy);
    let r_s = js_number_to_string(r);
    let sw_s = js_number_to_string(sw);
    let r_in = to_fixed_1(r * 0.62);
    format!(
        "\n    {rays}\n    <circle cx=\"{cx_s}\" cy=\"{cy_s}\" r=\"{r_s}\" fill=\"#D8D8D8\" stroke=\"#111\" stroke-width=\"{sw_s}\"/>\n    <circle cx=\"{cx_s}\" cy=\"{cy_s}\" r=\"{r_in}\" fill=\"#F2F2F2\"/>\n  "
    )
}

fn moon_shape(cx: f64, cy: f64, r: f64) -> String {
    let x0 = js_number_to_string(cx + 6.0);
    let y0 = js_number_to_string(cy - r);
    let r_s = js_number_to_string(r);
    let x1 = js_number_to_string(cx + r);
    let y1 = js_number_to_string(cy + 10.0);
    let r2 = js_number_to_string(r * 0.78);
    let c1x = js_number_to_string(cx + r * 0.55);
    let c1y = js_number_to_string(cy - r * 0.45);
    let c2x = js_number_to_string(cx + r * 0.9);
    let c2y = js_number_to_string(cy - r * 0.05);
    format!(
        "\n    <path d=\"M {x0} {y0} A {r_s} {r_s} 0 1 0 {x1} {y1} A {r2} {r2} 0 1 1 {x0} {y0} Z\"\n      fill=\"#C8C8C8\" stroke=\"#111\" stroke-width=\"3.5\" stroke-linejoin=\"round\"/>\n    <circle cx=\"{c1x}\" cy=\"{c1y}\" r=\"2.8\" fill=\"#111\"/>\n    <circle cx=\"{c2x}\" cy=\"{c2y}\" r=\"2.2\" fill=\"#444\"/>\n  "
    )
}

fn cloud_path(fill: &str, stroke: &str, sw: f64, tx: f64, ty: f64, scale: f64) -> String {
    format!(
        "\n    <g transform=\"translate({},{}) scale({})\">\n      <path d=\"M 32 72 H 86 C 98 72 106 64 106 53 C 106 43 99 35 89 34 C 86 18 72 8 56 10 C 42 12 31 22 29 36 C 19 37 12 45 12 54 C 12 64 20 72 32 72 Z\"\n        fill=\"{fill}\" stroke=\"{stroke}\" stroke-width=\"{}\" stroke-linejoin=\"round\"/>\n    </g>\n  ",
        js_number_to_string(tx),
        js_number_to_string(ty),
        js_number_to_string(scale),
        js_number_to_string(sw)
    )
}

fn raindrops(positions: &[(i32, i32)], heavy: bool) -> String {
    let len = if heavy { 16 } else { 12 };
    let sw = if heavy { "4.2" } else { "3.4" };
    let mut out = String::new();
    for &(x, y) in positions {
        let _ = write!(
            out,
            "<line x1=\"{x}\" y1=\"{y}\" x2=\"{}\" y2=\"{}\" stroke=\"#111\" stroke-width=\"{sw}\" stroke-linecap=\"round\"/>",
            x - 4,
            y + len
        );
    }
    out
}

fn snowflakes(positions: &[(i32, i32)]) -> String {
    let mut out = String::new();
    for &(x, y) in positions {
        let _ = write!(
            out,
            "\n      <g transform=\"translate({x},{y})\" stroke=\"#111\" stroke-width=\"2.6\" stroke-linecap=\"round\">\n        <line x1=\"-6\" y1=\"0\" x2=\"6\" y2=\"0\"/>\n        <line x1=\"-3\" y1=\"-5.2\" x2=\"3\" y2=\"5.2\"/>\n        <line x1=\"-3\" y1=\"5.2\" x2=\"3\" y2=\"-5.2\"/>\n      </g>"
        );
    }
    out
}

pub fn weather_icon(code: i64, is_day: bool) -> String {
    if code == 0 {
        return if is_day {
            sun_shape(60.0, 50.0, 22.0, 29.0, 39.0, 4.0)
        } else {
            moon_shape(58.0, 50.0, 26.0)
        };
    }
    if code == 1 || code == 2 {
        let backdrop = if is_day {
            sun_shape(78.0, 34.0, 16.0, 22.0, 29.0, 3.2)
        } else {
            moon_shape(78.0, 34.0, 18.0)
        };
        return format!(
            "\n      {backdrop}\n      {}\n    ",
            cloud_path("#E2E2E2", "#111", 3.5, -2.0, 16.0, 0.94)
        );
    }
    if code == 3 {
        return format!(
            "\n      {}\n      {}\n    ",
            cloud_path("#8C8C8C", "#222", 3.2, -1.0, 4.0, 0.86),
            cloud_path("#DCDCDC", "#111", 3.6, 12.0, 18.0, 0.90)
        );
    }
    if code == 45 || code == 48 {
        return format!(
            "\n      {}\n      <line x1=\"18\" y1=\"74\" x2=\"102\" y2=\"74\" stroke=\"#222\" stroke-width=\"4\" stroke-linecap=\"round\"/>\n      <line x1=\"26\" y1=\"84\" x2=\"94\" y2=\"84\" stroke=\"#555\" stroke-width=\"4\" stroke-linecap=\"round\"/>\n      <line x1=\"36\" y1=\"94\" x2=\"84\" y2=\"94\" stroke=\"#777\" stroke-width=\"4\" stroke-linecap=\"round\"/>\n    ",
            cloud_path("#D8D8D8", "#111", 3.4, 2.0, -2.0, 0.9)
        );
    }
    if (51..=57).contains(&code) {
        return format!(
            "\n      {}\n      {}\n    ",
            cloud_path("#D4D4D4", "#111", 3.4, 2.0, -2.0, 0.9),
            raindrops(&[(38, 74), (58, 76), (78, 74)], false)
        );
    }
    if matches!(code, 61 | 63 | 66 | 80 | 81) {
        return format!(
            "\n      {}\n      {}\n    ",
            cloud_path("#C2C2C2", "#111", 3.5, 2.0, -4.0, 0.9),
            raindrops(&[(32, 72), (50, 76), (68, 72), (86, 76)], false)
        );
    }
    if matches!(code, 65 | 67 | 82) {
        return format!(
            "\n      {}\n      {}\n    ",
            cloud_path("#9A9A9A", "#111", 3.6, 2.0, -4.0, 0.9),
            raindrops(&[(28, 70), (44, 74), (60, 70), (76, 74), (90, 70)], true)
        );
    }
    if (71..=77).contains(&code) || code == 85 || code == 86 {
        return format!(
            "\n      {}\n      {}\n    ",
            cloud_path("#DCDCDC", "#111", 3.4, 2.0, -4.0, 0.9),
            snowflakes(&[(36, 79), (60, 84), (84, 79)])
        );
    }
    if code >= 95 {
        return format!(
            "\n      {}\n      <polygon points=\"62,62 46,82 58,82 52,98 76,75 63,75 70,62\" fill=\"#111\" stroke=\"#FFF\" stroke-width=\"1.5\" stroke-linejoin=\"round\"/>\n      {}\n    ",
            cloud_path("#989898", "#111", 3.6, 2.0, -6.0, 0.9),
            raindrops(&[(32, 72), (86, 72)], false)
        );
    }
    cloud_path("#D8D8D8", "#111", 3.5, 4.0, 12.0, 0.92)
}

pub fn metric_icon(kind: &str, aqi_ratio: f64) -> String {
    match kind {
        "sunrise" => "\n        <path d=\"M 14 31 A 10 10 0 0 1 34 31\" fill=\"#D4D4D4\" stroke=\"#111\" stroke-width=\"2.6\"/>\n        <line x1=\"6\" y1=\"31\" x2=\"42\" y2=\"31\" stroke=\"#111\" stroke-width=\"2.8\" stroke-linecap=\"round\"/>\n        <line x1=\"12\" y1=\"37\" x2=\"36\" y2=\"37\" stroke=\"#555\" stroke-width=\"2.2\" stroke-linecap=\"round\"/>\n        <line x1=\"24\" y1=\"16\" x2=\"24\" y2=\"7\" stroke=\"#111\" stroke-width=\"2.6\" stroke-linecap=\"round\"/>\n        <polyline points=\"19,12 24,7 29,12\" fill=\"none\" stroke=\"#111\" stroke-width=\"2.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n        <line x1=\"11\" y1=\"21\" x2=\"8\" y2=\"18\" stroke=\"#333\" stroke-width=\"2.4\" stroke-linecap=\"round\"/>\n        <line x1=\"37\" y1=\"21\" x2=\"40\" y2=\"18\" stroke=\"#333\" stroke-width=\"2.4\" stroke-linecap=\"round\"/>\n      ".into(),
        "sunset" => "\n        <path d=\"M 14 31 A 10 10 0 0 1 34 31\" fill=\"#B8B8B8\" stroke=\"#111\" stroke-width=\"2.6\"/>\n        <line x1=\"6\" y1=\"31\" x2=\"42\" y2=\"31\" stroke=\"#111\" stroke-width=\"2.8\" stroke-linecap=\"round\"/>\n        <line x1=\"12\" y1=\"37\" x2=\"36\" y2=\"37\" stroke=\"#555\" stroke-width=\"2.2\" stroke-linecap=\"round\"/>\n        <line x1=\"24\" y1=\"7\" x2=\"24\" y2=\"16\" stroke=\"#111\" stroke-width=\"2.6\" stroke-linecap=\"round\"/>\n        <polyline points=\"19,12 24,17 29,12\" fill=\"none\" stroke=\"#111\" stroke-width=\"2.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n        <line x1=\"11\" y1=\"21\" x2=\"8\" y2=\"18\" stroke=\"#333\" stroke-width=\"2.4\" stroke-linecap=\"round\"/>\n        <line x1=\"37\" y1=\"21\" x2=\"40\" y2=\"18\" stroke=\"#333\" stroke-width=\"2.4\" stroke-linecap=\"round\"/>\n      ".into(),
        "wind" => "\n        <path d=\"M 7 18 H 30 C 34 18 36 15 36 12 C 36 9 33 7 30 7 C 27 7 25 9 25 11\" fill=\"none\" stroke=\"#111\" stroke-width=\"2.8\" stroke-linecap=\"round\"/>\n        <path d=\"M 7 25 H 37 C 40 25 42 27 42 30 C 42 33 40 35 37 35 C 34 35 32 33 32 31\" fill=\"none\" stroke=\"#111\" stroke-width=\"2.8\" stroke-linecap=\"round\"/>\n        <path d=\"M 10 32 H 23 C 25 32 27 34 27 36.5 C 27 39 25 41 22.5 41 C 20.5 41 19 39.5 19 38\" fill=\"none\" stroke=\"#444\" stroke-width=\"2.6\" stroke-linecap=\"round\"/>\n      ".into(),
        "humidity" => "\n        <path d=\"M 24 6 C 24 6 10 21 10 30 A 14 14 0 0 0 38 30 C 38 21 24 6 24 6 Z\" fill=\"#D4D4D4\" stroke=\"#111\" stroke-width=\"2.8\" stroke-linejoin=\"round\"/>\n        <circle cx=\"19.5\" cy=\"26.5\" r=\"2.3\" fill=\"none\" stroke=\"#111\" stroke-width=\"2\"/>\n        <circle cx=\"28.5\" cy=\"34.5\" r=\"2.3\" fill=\"none\" stroke=\"#111\" stroke-width=\"2\"/>\n        <line x1=\"29\" y1=\"25\" x2=\"19\" y2=\"36\" stroke=\"#111\" stroke-width=\"2.2\" stroke-linecap=\"round\"/>\n      ".into(),
        "pressure" => "\n        <circle cx=\"24\" cy=\"24\" r=\"17\" fill=\"#E8E8E8\" stroke=\"#111\" stroke-width=\"2.8\"/>\n        <circle cx=\"24\" cy=\"24\" r=\"13\" fill=\"#FFF\" stroke=\"#888\" stroke-width=\"1.2\"/>\n        <line x1=\"24\" y1=\"11\" x2=\"24\" y2=\"14.5\" stroke=\"#111\" stroke-width=\"2.2\"/>\n        <line x1=\"37\" y1=\"24\" x2=\"33.5\" y2=\"24\" stroke=\"#111\" stroke-width=\"2.2\"/>\n        <line x1=\"11\" y1=\"24\" x2=\"14.5\" y2=\"24\" stroke=\"#111\" stroke-width=\"2.2\"/>\n        <line x1=\"24\" y1=\"24\" x2=\"31.5\" y2=\"17\" stroke=\"#111\" stroke-width=\"2.8\" stroke-linecap=\"round\"/>\n        <circle cx=\"24\" cy=\"24\" r=\"2.8\" fill=\"#111\"/>\n      ".into(),
        "uv" => {
            let mut spikes = String::new();
            for i in 0..8 {
                let rad = (i as f64) * std::f64::consts::PI / 4.0;
                let x1 = to_fixed_1(24.0 + rad.cos() * 14.0);
                let y1 = to_fixed_1(24.0 + rad.sin() * 14.0);
                let x2 = to_fixed_1(24.0 + rad.cos() * 19.5);
                let y2 = to_fixed_1(24.0 + rad.sin() * 19.5);
                let _ = write!(
                    spikes,
                    "<line x1=\"{x1}\" y1=\"{y1}\" x2=\"{x2}\" y2=\"{y2}\" stroke=\"#111\" stroke-width=\"2.6\" stroke-linecap=\"round\"/>"
                );
            }
            format!(
                "\n        {spikes}\n        <circle cx=\"24\" cy=\"24\" r=\"12\" fill=\"#D8D8D8\" stroke=\"#111\" stroke-width=\"2.5\"/>\n        <text x=\"24\" y=\"28\" text-anchor=\"middle\" font-family=\"Inter\" font-weight=\"700\" font-size=\"11\" fill=\"#111\">UV</text>\n      "
            )
        }
        "visibility" => "\n        <path d=\"M 6 24 C 11 15 17 12 24 12 C 31 12 37 15 42 24 C 37 33 31 36 24 36 C 17 36 11 33 6 24 Z\" fill=\"#F0F0F0\" stroke=\"#111\" stroke-width=\"2.8\" stroke-linejoin=\"round\"/>\n        <circle cx=\"24\" cy=\"24\" r=\"7\" fill=\"#C4C4C4\" stroke=\"#111\" stroke-width=\"2.5\"/>\n        <circle cx=\"24\" cy=\"24\" r=\"3\" fill=\"#111\"/>\n      ".into(),
        "aqi" => {
            let ratio = if aqi_ratio.is_nan() {
                f64::NAN
            } else {
                aqi_ratio.clamp(0.05, 0.95)
            };
            let angle = std::f64::consts::PI + ratio * std::f64::consts::PI;
            let nx = to_fixed_1(24.0 + angle.cos() * 12.5);
            let ny = to_fixed_1(33.0 + angle.sin() * 12.5);
            format!(
                "\n        <path d=\"M 8 33 A 16 16 0 0 1 18.5 18\" fill=\"none\" stroke=\"#CCCCCC\" stroke-width=\"6\" stroke-linecap=\"butt\"/>\n        <path d=\"M 19 17.8 A 16 16 0 0 1 29 17.8\" fill=\"none\" stroke=\"#888888\" stroke-width=\"6\" stroke-linecap=\"butt\"/>\n        <path d=\"M 29.5 18 A 16 16 0 0 1 40 33\" fill=\"none\" stroke=\"#222222\" stroke-width=\"6\" stroke-linecap=\"butt\"/>\n        <path d=\"M 6 33 A 18 18 0 0 1 42 33\" fill=\"none\" stroke=\"#111\" stroke-width=\"1.6\"/>\n        <line x1=\"24\" y1=\"33\" x2=\"{nx}\" y2=\"{ny}\" stroke=\"#111\" stroke-width=\"3\" stroke-linecap=\"round\"/>\n        <circle cx=\"24\" cy=\"33\" r=\"3.4\" fill=\"#111\"/>\n      "
            )
        }
        _ => String::new(),
    }
}
