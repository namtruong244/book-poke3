use crate::config::{Config, js_number_to_string, label_for, math_round, to_fixed_1};
use crate::icons::{metric_icon, weather_icon};
use crate::weather::WeatherData;
use std::fmt::Write as _;

fn esc(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            _ => out.push(ch),
        }
    }
    out
}

fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = y - if m <= 2 { 1 } else { 0 };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = mp + if mp < 10 { 3 } else { -9 };
    (y + if m <= 2 { 1 } else { 0 }, m, d)
}

fn utc_weekday_month(y: i64, m: i64, d: i64) -> (usize, usize) {
    let mut yi = y;
    if (0..=99).contains(&yi) {
        yi += 1900;
    }
    let mi = m - 1;
    let adj_y = yi + mi.div_euclid(12);
    let adj_m = mi.rem_euclid(12) + 1;
    let days = days_from_civil(adj_y, adj_m, 1) + (d - 1);
    let (_, cm, _) = civil_from_days(days);
    let wday = (days + 4).rem_euclid(7) as usize;
    (wday, (cm - 1) as usize)
}

fn slice_utf16(s: &str, start: usize, end: usize) -> String {
    let units: Vec<u16> = s.encode_utf16().collect();
    let a = start.min(units.len());
    let b = end.min(units.len()).max(a);
    String::from_utf16_lossy(&units[a..b])
}

fn format_date_header(iso_local: &str, locale: &str) -> String {
    let sliced = slice_utf16(iso_local, 0, 10);
    let mut parts = sliced.split('-');
    let y = parts
        .next()
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(1970);
    let m = parts
        .next()
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(1);
    let d = parts
        .next()
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(1);
    let (wday, month_idx) = utc_weekday_month(y, m, d);

    if locale == "vi" {
        const DAYS_VI: [&str; 7] = [
            "Chủ nhật",
            "Thứ Hai",
            "Thứ Ba",
            "Thứ Tư",
            "Thứ Năm",
            "Thứ Sáu",
            "Thứ Bảy",
        ];
        return format!("{}, {d:02}/{m:02}/{y}", DAYS_VI[wday]);
    }
    const DAYS_EN: [&str; 7] = [
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
    ];
    const MONTHS_EN: [&str; 12] = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ];
    format!("{}, {} {d:02}", DAYS_EN[wday], MONTHS_EN[month_idx])
}

fn format_day_short(iso_date: &str, locale: &str) -> String {
    let mut parts = iso_date.split('-');
    let y = parts
        .next()
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(1970);
    let m = parts
        .next()
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(1);
    let d = parts
        .next()
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(1);
    let (wday, _) = utc_weekday_month(y, m, d);
    if locale == "vi" {
        const DAYS_VI: [&str; 7] = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
        DAYS_VI[wday].to_string()
    } else {
        const DAYS_EN: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
        DAYS_EN[wday].to_string()
    }
}

fn format_time(iso_local: Option<&str>, use_24h: bool) -> String {
    let Some(iso) = iso_local.filter(|s| !s.is_empty()) else {
        return "—".to_string();
    };
    let hh = slice_utf16(iso, 11, 13).parse::<i64>().unwrap_or(0);
    let mm = slice_utf16(iso, 14, 16);
    if use_24h {
        format!("{hh:02}:{mm}")
    } else {
        let h12 = if hh % 12 == 0 { 12 } else { hh % 12 };
        format!("{h12}:{mm}")
    }
}

fn time_suffix(iso_local: Option<&str>, use_24h: bool) -> &'static str {
    if use_24h {
        return "";
    }
    let Some(iso) = iso_local.filter(|s| !s.is_empty()) else {
        return "";
    };
    let hh = slice_utf16(iso, 11, 13).parse::<i64>().unwrap_or(0);
    if hh >= 12 { "PM" } else { "AM" }
}

fn format_hour_tick(hour: i64, use_24h: bool) -> String {
    if use_24h {
        return format!("{hour:02}:00");
    }
    let ampm = if hour >= 12 { "PM" } else { "AM" };
    let h12 = if hour % 12 == 0 { 12 } else { hour % 12 };
    format!("{h12} {ampm}")
}

fn format_visibility(meters: Option<f64>, is_imperial: bool) -> (String, &'static str) {
    let Some(m) = meters.filter(|v| !v.is_nan()) else {
        return ("—".into(), "");
    };
    if is_imperial {
        let mi = m / 1609.344;
        if mi >= 10.0 {
            (">10.0".into(), "mi")
        } else {
            (to_fixed_1(mi), "mi")
        }
    } else {
        let km = m / 1000.0;
        if km >= 10.0 {
            (">10.0".into(), "km")
        } else {
            (to_fixed_1(km), "km")
        }
    }
}

fn smooth_line_path(pts: &[(f64, f64)]) -> String {
    if pts.is_empty() {
        return String::new();
    }
    if pts.len() == 1 {
        return format!("M {} {}", to_fixed_1(pts[0].0), to_fixed_1(pts[0].1));
    }
    let mut d = format!("M {} {}", to_fixed_1(pts[0].0), to_fixed_1(pts[0].1));
    for i in 0..pts.len() - 1 {
        let p0 = pts[i.saturating_sub(1)];
        let p1 = pts[i];
        let p2 = pts[i + 1];
        let p3 = pts[(i + 2).min(pts.len() - 1)];
        let cp1x = p1.0 + (p2.0 - p0.0) / 6.0;
        let cp1y = p1.1 + (p2.1 - p0.1) / 6.0;
        let cp2x = p2.0 - (p3.0 - p1.0) / 6.0;
        let cp2y = p2.1 - (p3.1 - p1.1) / 6.0;
        let _ = write!(
            d,
            " C {} {}, {} {}, {} {}",
            to_fixed_1(cp1x),
            to_fixed_1(cp1y),
            to_fixed_1(cp2x),
            to_fixed_1(cp2y),
            to_fixed_1(p2.0),
            to_fixed_1(p2.1)
        );
    }
    d
}

fn build_header_section(data: &WeatherData, cfg: &Config, w: i64) -> String {
    let current = &data.current;
    let fs = &cfg.font_sizes;
    let theme = &cfg.theme;
    let updated_str = format_time(Some(&current.time), true);
    let updated_svg = if cfg.display.show_updated_time {
        format!(
            "<text x=\"{}\" y=\"52\" text-anchor=\"end\" font-family=\"Inter\" font-weight=\"400\" font-size=\"{}\" fill=\"{}\">{}</text>",
            w - 62,
            fs.updated,
            esc(&theme.muted),
            esc(&updated_str)
        )
    } else {
        String::new()
    };
    format!(
        "\n    {updated_svg}\n    <text x=\"{}\" y=\"106\" text-anchor=\"middle\" font-family=\"Inter\" font-weight=\"700\" font-size=\"{}\" fill=\"{}\">{}</text>\n    <text x=\"{}\" y=\"152\" text-anchor=\"middle\" font-family=\"Inter\" font-weight=\"400\" font-size=\"{}\" fill=\"{}\">{}</text>\n  ",
        w / 2,
        fs.place,
        esc(&theme.primary),
        esc(&cfg.location.place),
        w / 2,
        fs.date,
        esc(&theme.secondary),
        esc(&format_date_header(&current.time, &cfg.display.locale))
    )
}

struct MetricInfo {
    icon: String,
    aqi_ratio: f64,
    val: String,
    unit: String,
}

fn build_metric_value(
    id: &str,
    data: &WeatherData,
    use_24h: bool,
    is_imperial: bool,
) -> MetricInfo {
    let current = &data.current;
    let (vis_val, vis_unit) = format_visibility(current.visibility_m, is_imperial);
    match id {
        "sunrise" => MetricInfo {
            icon: "sunrise".into(),
            aqi_ratio: 0.3,
            val: format_time(current.sunrise.as_deref(), use_24h),
            unit: time_suffix(current.sunrise.as_deref(), use_24h).into(),
        },
        "sunset" => MetricInfo {
            icon: "sunset".into(),
            aqi_ratio: 0.3,
            val: format_time(current.sunset.as_deref(), use_24h),
            unit: time_suffix(current.sunset.as_deref(), use_24h).into(),
        },
        "wind" => MetricInfo {
            icon: "wind".into(),
            aqi_ratio: 0.3,
            val: current.wind.map(to_fixed_1).unwrap_or_else(|| "—".into()),
            unit: current.wind_unit.clone(),
        },
        "humidity" => MetricInfo {
            icon: "humidity".into(),
            aqi_ratio: 0.3,
            val: current
                .humidity
                .map(|v| js_number_to_string(math_round(v)))
                .unwrap_or_else(|| "—".into()),
            unit: "%".into(),
        },
        "pressure" => MetricInfo {
            icon: "pressure".into(),
            aqi_ratio: 0.3,
            val: current
                .pressure
                .map(|v| js_number_to_string(math_round(v)))
                .unwrap_or_else(|| "—".into()),
            unit: "hPa".into(),
        },
        "uv" => MetricInfo {
            icon: "uv".into(),
            aqi_ratio: 0.3,
            val: current.uv.map(to_fixed_1).unwrap_or_else(|| "—".into()),
            unit: String::new(),
        },
        "visibility" => MetricInfo {
            icon: "visibility".into(),
            aqi_ratio: 0.3,
            val: vis_val,
            unit: vis_unit.into(),
        },
        "aqi" => MetricInfo {
            icon: "aqi".into(),
            aqi_ratio: current.aqi.ratio,
            val: current.aqi.value.clone(),
            unit: current.aqi.label.clone(),
        },
        other => MetricInfo {
            icon: other.to_string(),
            aqi_ratio: 0.3,
            val: "—".into(),
            unit: String::new(),
        },
    }
}

fn build_hero_section(data: &WeatherData, cfg: &Config) -> String {
    let current = &data.current;
    let use_24h = cfg.display.use24h;
    let is_imperial = data.units == "imperial";
    let fs = &cfg.font_sizes;
    let theme = &cfg.theme;

    let temp_str = current
        .temp
        .map(|v| js_number_to_string(math_round(v)))
        .unwrap_or_else(|| "--".into());
    let feels_str = current
        .feels_like
        .map(|v| format!("{}°", js_number_to_string(math_round(v))))
        .unwrap_or_else(|| "--".into());
    let temp_scale = (fs.temp as f64) / 146.0;
    let base_unit_x = if temp_str.len() == 1 {
        48.0
    } else if temp_str.len() >= 3 {
        124.0
    } else {
        86.0
    };
    let unit_x = to_fixed_1(base_unit_x * temp_scale);
    let unit_y = to_fixed_1(-66.0 * temp_scale);

    let icon_svg = if cfg.hero.show_icon {
        format!(
            "<g transform=\"translate(88, 70) scale(2.15)\">\n            {}\n          </g>",
            weather_icon(current.code, current.is_day)
        )
    } else {
        String::new()
    };
    let temp_unit = if current.temp_unit.is_empty() {
        "°C"
    } else {
        &current.temp_unit
    };
    let feels_svg = if cfg.hero.show_feels_like {
        format!(
            "<text x=\"16\" y=\"48\" text-anchor=\"middle\" font-family=\"Inter\" font-weight=\"400\" font-size=\"{}\" fill=\"{}\">{} {}</text>",
            fs.feels_like,
            esc(&theme.secondary),
            esc(&label_for(cfg, "feelsLike")),
            esc(&feels_str)
        )
    } else {
        String::new()
    };

    let left_hero_inner = format!(
        "\n    {icon_svg}\n    <g transform=\"translate(508, 226)\">\n      <text x=\"0\" y=\"0\" text-anchor=\"middle\" font-family=\"Inter\" font-weight=\"400\" font-size=\"{}\" fill=\"{}\">{}</text>\n      <text x=\"{unit_x}\" y=\"{unit_y}\" text-anchor=\"start\" font-family=\"Inter\" font-weight=\"400\" font-size=\"{}\" fill=\"{}\">{}</text>\n      {feels_svg}\n    </g>\n  ",
        fs.temp,
        esc(&theme.primary),
        esc(&temp_str),
        fs.temp_unit,
        esc(&theme.primary),
        esc(temp_unit)
    );

    if !cfg.hero.show_metrics {
        return format!("<g transform=\"translate(377, 0)\">{left_hero_inner}</g>");
    }

    let enabled_metrics: Vec<_> = cfg.metrics.iter().filter(|m| m.enabled).collect();
    let mut metrics_svg = String::new();
    for (idx, m) in enabled_metrics.iter().enumerate() {
        let info = build_metric_value(&m.id, data, use_24h, is_imperial);
        let label = label_for(cfg, &m.id);
        let col = (idx % 2) as i64;
        let row = (idx / 2) as i64;
        let x = 736 + col * 330;
        let y = 38 + row * 82;
        let unit_sep = if info.unit == "%" { "" } else { " " };
        let unit_tspan = if info.unit.is_empty() {
            String::new()
        } else {
            format!(
                "<tspan font-weight=\"400\" font-size=\"{}\" fill=\"{}\">{unit_sep}{}</tspan>",
                fs.metric_unit,
                esc(&theme.secondary),
                esc(&info.unit)
            )
        };
        let _ = write!(
            metrics_svg,
            "\n        <g transform=\"translate({x}, {y})\">\n          <g transform=\"translate(0, 6) scale(1.12)\">\n            {}\n          </g>\n          <text x=\"160\" y=\"22\" text-anchor=\"middle\" font-family=\"Inter\" font-weight=\"400\" font-size=\"{}\" fill=\"{}\">{}</text>\n          <text x=\"160\" y=\"58\" text-anchor=\"middle\" font-family=\"Inter\" fill=\"{}\">\n            <tspan font-weight=\"700\" font-size=\"{}\">{}</tspan>{unit_tspan}\n          </text>\n        </g>\n      ",
            metric_icon(&info.icon, info.aqi_ratio),
            fs.metric_label,
            esc(&theme.secondary),
            esc(&label),
            esc(&theme.primary),
            fs.metric_value,
            esc(&info.val)
        );
    }

    format!(
        "\n    {left_hero_inner}\n    <line x1=\"694\" y1=\"44\" x2=\"694\" y2=\"350\" stroke=\"{}\" stroke-width=\"2\"/>\n    {metrics_svg}\n  ",
        esc(&theme.divider)
    )
}

fn build_chart_section(data: &WeatherData, cfg: &Config) -> String {
    let use_24h = cfg.display.use24h;
    let fs = &cfg.font_sizes;
    let theme = &cfg.theme;
    let limit = (cfg.chart.hours + 1).min(data.hourly.len());
    let hourly = &data.hourly[..limit];

    let chart_x0 = 128.0_f64;
    let chart_x1 = 1310.0_f64;
    let chart_y0 = 28.0_f64;
    let chart_y1 = 184.0_f64;
    let chart_w = chart_x1 - chart_x0;
    let chart_h = chart_y1 - chart_y0;

    let temps: Vec<f64> = hourly
        .iter()
        .filter_map(|h| h.temp.filter(|v| !v.is_nan()))
        .collect();
    let raw_min = temps.iter().copied().reduce(f64::min).unwrap_or(20.0);
    let raw_max = temps.iter().copied().reduce(f64::max).unwrap_or(30.0);
    let t_min = (raw_min - 1.0).floor();
    let t_max = (raw_max + 1.0).ceil();
    let t_span = (t_max - t_min).max(2.0);

    let n_pts = hourly.len().max(2);
    let step_x = chart_w / ((n_pts - 1) as f64);

    let temp_pts: Vec<(f64, f64)> = hourly
        .iter()
        .enumerate()
        .map(|(i, h)| {
            let val = h.temp.filter(|v| !v.is_nan()).unwrap_or(raw_min);
            (
                chart_x0 + (i as f64) * step_x,
                chart_y1 - ((val - t_min) / t_span) * chart_h,
            )
        })
        .collect();
    let temp_line_d = smooth_line_path(&temp_pts);
    let temp_area_d = if temp_pts.len() >= 2 {
        format!(
            "{temp_line_d} L {} 184 L {} 184 Z",
            to_fixed_1(temp_pts[temp_pts.len() - 1].0),
            to_fixed_1(temp_pts[0].0)
        )
    } else {
        String::new()
    };

    let mut rain_step_area_d = String::new();
    let mut rain_step_line_d = String::new();
    if cfg.chart.show_rain && hourly.len() >= 2 {
        let mut line_segs = Vec::with_capacity(hourly.len() - 1);
        let mut area_segs = Vec::with_capacity(hourly.len() - 1);
        for (i, item) in hourly.iter().enumerate().take(hourly.len() - 1) {
            let x_a = chart_x0 + (i as f64) * step_x;
            let x_b = chart_x0 + ((i + 1) as f64) * step_x;
            let pct = item.rain_pct.clamp(0.0, 100.0);
            let y_r = chart_y1 - (pct / 100.0) * chart_h;
            let xa_s = to_fixed_1(x_a);
            let xb_s = to_fixed_1(x_b);
            let yr_s = to_fixed_1(y_r);
            line_segs.push(format!(
                "{} {xa_s} {yr_s} L {xb_s} {yr_s}",
                if i == 0 { "M" } else { "L" }
            ));
            area_segs.push(format!("L {xa_s} {yr_s} L {xb_s} {yr_s}"));
        }
        rain_step_line_d = line_segs.join(" ");
        rain_step_area_d = format!("M 128 184 {} L 1310 184 Z", area_segs.join(" "));
    }

    let tick_step = if cfg.chart.hours == 12 { 1 } else { 2 };
    let mut x_ticks_svg = String::new();
    for (i, h) in hourly.iter().enumerate() {
        if i % tick_step != 0 {
            continue;
        }
        let x = to_fixed_1(chart_x0 + (i as f64) * step_x);
        let _ = write!(
            x_ticks_svg,
            "\n        <line x1=\"{x}\" y1=\"184\" x2=\"{x}\" y2=\"190\" stroke=\"{}\" stroke-width=\"1.5\"/>\n        <text x=\"{x}\" y=\"212\" text-anchor=\"middle\" font-family=\"Inter\" font-weight=\"400\" font-size=\"{}\" fill=\"{}\">{}</text>\n      ",
            esc(&theme.tertiary),
            fs.tick,
            esc(&theme.secondary),
            esc(&format_hour_tick(h.hour, use_24h))
        );
    }

    let rain_area_svg = if cfg.chart.show_rain && !rain_step_area_d.is_empty() {
        format!("<path d=\"{rain_step_area_d}\" fill=\"url(#rainHatch)\"/>")
    } else {
        String::new()
    };
    let rain_line_svg = if cfg.chart.show_rain && !rain_step_line_d.is_empty() {
        format!(
            "<path d=\"{rain_step_line_d}\" fill=\"none\" stroke=\"{}\" stroke-width=\"2\"/>",
            esc(&theme.tertiary)
        )
    } else {
        String::new()
    };
    let temp_area_svg = if !temp_area_d.is_empty() {
        format!("<path d=\"{temp_area_d}\" fill=\"url(#tempGrad)\"/>")
    } else {
        String::new()
    };
    let temp_line_svg = if !temp_line_d.is_empty() {
        format!(
            "<path d=\"{temp_line_d}\" fill=\"none\" stroke=\"{}\" stroke-width=\"4.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
            esc(&theme.primary)
        )
    } else {
        String::new()
    };
    let rain_axis_svg = if cfg.chart.show_rain {
        format!(
            "\n            <text x=\"1326\" y=\"36\" text-anchor=\"start\" font-family=\"Inter\" font-weight=\"400\" font-size=\"{}\" fill=\"{}\">100%</text>\n            <text x=\"1326\" y=\"190\" text-anchor=\"start\" font-family=\"Inter\" font-weight=\"400\" font-size=\"{}\" fill=\"{}\">0%</text>\n          ",
            fs.axis,
            esc(&theme.tertiary),
            fs.axis,
            esc(&theme.tertiary)
        )
    } else {
        String::new()
    };

    format!(
        "\n    <g>\n      <line x1=\"128\" y1=\"28\" x2=\"1310\" y2=\"28\" stroke=\"{}\" stroke-width=\"1.5\" stroke-dasharray=\"5,5\"/>\n      <line x1=\"128\" y1=\"{}\" x2=\"1310\" y2=\"{}\" stroke=\"{}\" stroke-width=\"1.5\" stroke-dasharray=\"5,5\"/>\n\n      {rain_area_svg}\n      {rain_line_svg}\n\n      {temp_area_svg}\n      {temp_line_svg}\n\n      <line x1=\"128\" y1=\"184\" x2=\"1310\" y2=\"184\" stroke=\"{}\" stroke-width=\"2\"/>\n\n      <text x=\"112\" y=\"36\" text-anchor=\"end\" font-family=\"Inter\" font-weight=\"600\" font-size=\"{}\" fill=\"{}\">{}°</text>\n      <text x=\"112\" y=\"190\" text-anchor=\"end\" font-family=\"Inter\" font-weight=\"600\" font-size=\"{}\" fill=\"{}\">{}°</text>\n\n      {rain_axis_svg}\n\n      {x_ticks_svg}\n    </g>\n  ",
        esc(&theme.divider),
        to_fixed_1((chart_y0 + chart_y1) / 2.0),
        to_fixed_1((chart_y0 + chart_y1) / 2.0),
        esc(&theme.divider),
        esc(&theme.border),
        fs.axis,
        esc(&theme.primary),
        js_number_to_string(t_max),
        fs.axis,
        esc(&theme.primary),
        js_number_to_string(t_min)
    )
}

fn build_forecast_section(data: &WeatherData, cfg: &Config, w: i64) -> String {
    let limit = cfg.forecast.days.min(data.daily.len());
    let daily_slice = &data.daily[..limit];
    let cards_count = daily_slice.len();
    if cards_count == 0 {
        return String::new();
    }
    let card_margin_x = 62.0_f64;
    let card_gap = 16.0_f64;
    let card_w = ((w as f64) - card_margin_x * 2.0 - card_gap * ((cards_count - 1) as f64))
        / (cards_count as f64);
    let fs = &cfg.font_sizes;
    let theme = &cfg.theme;
    let mut out = String::new();
    for (i, d) in daily_slice.iter().enumerate() {
        let x = card_margin_x + (i as f64) * (card_w + card_gap);
        let cx = x + card_w / 2.0;
        let hi = d
            .max
            .map(|v| js_number_to_string(math_round(v)))
            .unwrap_or_else(|| "0".into());
        let lo = d
            .min
            .map(|v| js_number_to_string(math_round(v)))
            .unwrap_or_else(|| "0".into());
        let _ = write!(
            out,
            "\n        <g>\n          <rect x=\"{}\" y=\"26\" width=\"{}\" height=\"228\" rx=\"16\" fill=\"{}\" stroke=\"{}\" stroke-width=\"2.2\"/>\n          <text x=\"{}\" y=\"68\" text-anchor=\"middle\" font-family=\"Inter\" font-weight=\"600\" font-size=\"{}\" fill=\"{}\">{}</text>\n          <g transform=\"translate({}, 86) scale(0.84)\">\n            {}\n          </g>\n          <text x=\"{}\" y=\"224\" text-anchor=\"middle\" font-family=\"Inter\" font-size=\"{}\">\n            <tspan font-weight=\"700\" fill=\"{}\">{hi}°</tspan><tspan font-weight=\"400\" fill=\"{}\"> / {lo}°</tspan>\n          </text>\n        </g>\n      ",
            to_fixed_1(x),
            to_fixed_1(card_w),
            esc(&theme.card_fill),
            esc(&theme.border),
            to_fixed_1(cx),
            fs.day_name,
            esc(&theme.primary),
            esc(&format_day_short(&d.date, &cfg.display.locale)),
            to_fixed_1(cx - 50.0),
            weather_icon(d.code, true),
            to_fixed_1(cx),
            fs.day_temp,
            esc(&theme.primary),
            esc(&theme.tertiary)
        );
    }
    out
}

pub fn build_dashboard_svg(data: &WeatherData, cfg: &Config) -> String {
    let w = 1448_i64;
    let h = 1072_i64;
    let enabled: Vec<_> = cfg.sections.iter().filter(|s| s.enabled).collect();
    let n = enabled.len();
    let mut sections_svg = String::new();
    if n > 0 {
        let section_h = |id: &str| -> i64 {
            match id {
                "header" => 170,
                "hero" => 370,
                "chart" => 220,
                "forecast" => 312,
                _ => 0,
            }
        };
        let total_h: i64 = enabled.iter().map(|s| section_h(&s.id)).sum();
        let gap = ((h - total_h) as f64) / ((n + 1) as f64);
        let mut cur_y = 0.0_f64;
        for s in enabled {
            cur_y += gap;
            let body = match s.id.as_str() {
                "header" => build_header_section(data, cfg, w),
                "hero" => build_hero_section(data, cfg),
                "chart" => build_chart_section(data, cfg),
                "forecast" => build_forecast_section(data, cfg, w),
                _ => String::new(),
            };
            let y_str = if cur_y.abs() < 0.05 {
                "0".to_string()
            } else {
                to_fixed_1(cur_y)
            };
            cur_y += section_h(&s.id) as f64;
            let _ = write!(
                sections_svg,
                "<g transform=\"translate(0, {y_str})\">{body}</g>"
            );
        }
    }

    let bg = esc(&cfg.theme.background);
    let inner_content = format!(
        "\n    <rect x=\"0\" y=\"0\" width=\"{w}\" height=\"{h}\" fill=\"{bg}\"/>\n    {sections_svg}\n  "
    );
    let defs = format!(
        "\n    <defs>\n      <linearGradient id=\"tempGrad\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\">\n        <stop offset=\"0%\" stop-color=\"#888888\" stop-opacity=\"0.32\"/>\n        <stop offset=\"100%\" stop-color=\"{bg}\" stop-opacity=\"0.02\"/>\n      </linearGradient>\n      <pattern id=\"rainHatch\" width=\"10\" height=\"10\" patternUnits=\"userSpaceOnUse\" patternTransform=\"rotate(45)\">\n        <rect width=\"10\" height=\"10\" fill=\"#DEDEDE\" fill-opacity=\"0.55\"/>\n        <line x1=\"0\" y1=\"0\" x2=\"0\" y2=\"10\" stroke=\"#7A7A7A\" stroke-width=\"2.4\"/>\n      </pattern>\n    </defs>\n  "
    );

    match cfg.display.rotate {
        90 => format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{h}\" height=\"{w}\" viewBox=\"0 0 {h} {w}\">{defs}<g transform=\"translate({h}, 0) rotate(90)\">{inner_content}</g></svg>"
        ),
        270 => format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{h}\" height=\"{w}\" viewBox=\"0 0 {h} {w}\">{defs}<g transform=\"translate(0, {w}) rotate(270)\">{inner_content}</g></svg>"
        ),
        _ => format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{w}\" height=\"{h}\" viewBox=\"0 0 {w} {h}\">{defs}{inner_content}</svg>"
        ),
    }
}
