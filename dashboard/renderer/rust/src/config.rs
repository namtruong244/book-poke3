use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};

pub const SECTION_IDS: [&str; 4] = ["header", "hero", "chart", "forecast"];
pub const METRIC_IDS: [&str; 8] = [
    "sunrise",
    "sunset",
    "wind",
    "humidity",
    "pressure",
    "uv",
    "visibility",
    "aqi",
];
pub const LABEL_IDS: [&str; 9] = [
    "feelsLike",
    "sunrise",
    "sunset",
    "wind",
    "humidity",
    "pressure",
    "uv",
    "visibility",
    "aqi",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ToggleItem {
    pub id: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocationConfig {
    pub place: String,
    pub lat: f64,
    pub lon: f64,
    pub timezone: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayConfig {
    pub units: String,
    pub locale: String,
    pub use24h: bool,
    pub rotate: i64,
    pub show_updated_time: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeroConfig {
    pub show_icon: bool,
    pub show_feels_like: bool,
    pub show_metrics: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartConfig {
    pub hours: usize,
    pub show_rain: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ForecastConfig {
    pub days: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FontSizesConfig {
    pub updated: i64,
    pub place: i64,
    pub date: i64,
    pub temp: i64,
    pub temp_unit: i64,
    pub feels_like: i64,
    pub metric_label: i64,
    pub metric_value: i64,
    pub metric_unit: i64,
    pub axis: i64,
    pub tick: i64,
    pub day_name: i64,
    pub day_temp: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeConfig {
    pub background: String,
    pub primary: String,
    pub secondary: String,
    pub tertiary: String,
    pub muted: String,
    pub border: String,
    pub divider: String,
    pub card_fill: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Config {
    pub version: u32,
    pub location: LocationConfig,
    pub display: DisplayConfig,
    pub sections: Vec<ToggleItem>,
    pub hero: HeroConfig,
    pub metrics: Vec<ToggleItem>,
    pub chart: ChartConfig,
    pub forecast: ForecastConfig,
    pub labels: HashMap<String, String>,
    pub font_sizes: FontSizesConfig,
    pub theme: ThemeConfig,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            version: 1,
            location: LocationConfig {
                place: "Hà Nội, Việt Nam".to_string(),
                lat: 21.0285,
                lon: 105.8542,
                timezone: "Asia/Ho_Chi_Minh".to_string(),
            },
            display: DisplayConfig {
                units: "metric".to_string(),
                locale: "en".to_string(),
                use24h: false,
                rotate: 0,
                show_updated_time: true,
            },
            sections: SECTION_IDS
                .iter()
                .map(|id| ToggleItem {
                    id: (*id).to_string(),
                    enabled: true,
                })
                .collect(),
            hero: HeroConfig {
                show_icon: true,
                show_feels_like: true,
                show_metrics: true,
            },
            metrics: METRIC_IDS
                .iter()
                .map(|id| ToggleItem {
                    id: (*id).to_string(),
                    enabled: true,
                })
                .collect(),
            chart: ChartConfig {
                hours: 24,
                show_rain: true,
            },
            forecast: ForecastConfig { days: 7 },
            labels: HashMap::new(),
            font_sizes: FontSizesConfig {
                updated: 20,
                place: 56,
                date: 31,
                temp: 146,
                temp_unit: 48,
                feels_like: 30,
                metric_label: 22,
                metric_value: 34,
                metric_unit: 21,
                axis: 22,
                tick: 20,
                day_name: 30,
                day_temp: 27,
            },
            theme: ThemeConfig {
                background: "#FFFFFF".to_string(),
                primary: "#000000".to_string(),
                secondary: "#444444".to_string(),
                tertiary: "#666666".to_string(),
                muted: "#777777".to_string(),
                border: "#222222".to_string(),
                divider: "#E0E0E0".to_string(),
                card_fill: "#FFFFFF".to_string(),
            },
        }
    }
}

pub fn math_round(x: f64) -> f64 {
    if !x.is_finite() || x == x.trunc() {
        return x;
    }
    let floor = x.floor();
    let r = if x - floor >= 0.5 { floor + 1.0 } else { floor };
    if r == 0.0 && x < 0.0 { -0.0 } else { r }
}

pub fn js_number_to_string(x: f64) -> String {
    if x.is_nan() {
        return "NaN".into();
    }
    if x.is_infinite() {
        return if x > 0.0 { "Infinity" } else { "-Infinity" }.into();
    }
    if x == 0.0 {
        return "0".into();
    }
    if x.fract() == 0.0 && x.abs() < 9_007_199_254_740_992.0 {
        return (x as i64).to_string();
    }
    format!("{x}")
}

pub fn to_fixed_1(x: f64) -> String {
    if !x.is_finite() || x.abs() >= 1e21 {
        return js_number_to_string(x);
    }
    let neg = x < 0.0;
    let abs = x.abs();
    if abs < 9_007_199_254_740_992.0 {
        let bits = abs.to_bits();
        let exp_bits = (bits >> 52) & 0x7ff;
        let units: u128 = if exp_bits == 0 {
            0
        } else {
            let m = u128::from((1_u64 << 52) | (bits & ((1_u64 << 52) - 1)));
            let e = (exp_bits as i32) - 1023 - 52;
            if e >= 0 {
                (m << (e as u32)) * 10
            } else {
                let shift = (-e) as u32;
                if shift >= 60 {
                    0
                } else {
                    (m * 10 + (1_u128 << (shift - 1))) >> shift
                }
            }
        };
        return format!(
            "{}{}.{}",
            if neg { "-" } else { "" },
            units / 10,
            units % 10
        );
    }
    let s = js_number_to_string(abs.trunc());
    format!("{}{s}.0", if neg { "-" } else { "" })
}

fn slice_utf16_80(s: &str) -> String {
    let units: Vec<u16> = s.trim().encode_utf16().take(80).collect();
    String::from_utf16_lossy(&units)
}

fn deep_merge(target: &mut Map<String, Value>, source: &Map<String, Value>) {
    for (key, val) in source {
        if key == "__proto__" || key == "constructor" || key == "prototype" {
            continue;
        }
        match val {
            Value::Array(_) => {
                target.insert(key.clone(), val.clone());
            }
            Value::Object(src_obj) => {
                if let Some(Value::Object(dst_obj)) = target.get_mut(key) {
                    deep_merge(dst_obj, src_obj);
                } else {
                    let mut fresh = Map::new();
                    deep_merge(&mut fresh, src_obj);
                    target.insert(key.clone(), Value::Object(fresh));
                }
            }
            other => {
                target.insert(key.clone(), other.clone());
            }
        }
    }
}

fn to_bool(v: Option<&Value>, fallback: bool) -> bool {
    match v {
        Some(Value::Bool(b)) => *b,
        Some(Value::String(s)) if s == "true" => true,
        Some(Value::String(s)) if s == "false" => false,
        _ => fallback,
    }
}

fn sanitize_number(v: Option<&Value>, def: f64, min: f64, max: f64, round: bool) -> f64 {
    let Some(val) = v else {
        return def;
    };
    let n = match val {
        Value::Number(num) => num.as_f64().unwrap_or(f64::NAN),
        Value::String(s) if !s.is_empty() => s.trim().parse::<f64>().unwrap_or(f64::NAN),
        _ => return def,
    };
    if !n.is_finite() {
        return def;
    }
    let clamped = n.clamp(min, max);
    if round { math_round(clamped) } else { clamped }
}

fn sanitize_string(v: Option<&Value>, fallback: &str) -> String {
    let Some(Value::String(s)) = v else {
        return fallback.to_string();
    };
    let sliced = slice_utf16_80(s);
    if sliced.is_empty() {
        fallback.to_string()
    } else {
        sliced
    }
}

fn sanitize_color(v: Option<&Value>, fallback: &str) -> String {
    let Some(Value::String(s)) = v else {
        return fallback.to_string();
    };
    let t = s.trim();
    if t.len() == 7 && t.starts_with('#') && t[1..].bytes().all(|b| b.is_ascii_hexdigit()) {
        t.to_ascii_uppercase()
    } else {
        fallback.to_string()
    }
}

fn sanitize_item_list(list: Option<&Value>, allowed_ids: &[&str]) -> Vec<ToggleItem> {
    let mut seen: HashSet<&str> = HashSet::new();
    let mut out = Vec::with_capacity(allowed_ids.len());
    if let Some(Value::Array(items)) = list {
        for item in items {
            let Some(obj) = item.as_object() else {
                continue;
            };
            let Some(Value::String(id_str)) = obj.get("id") else {
                continue;
            };
            let Some(&id_static) = allowed_ids.iter().find(|&&k| k == id_str) else {
                continue;
            };
            if !seen.insert(id_static) {
                continue;
            }
            let enabled = match obj.get("enabled") {
                None => true,
                Some(v) => to_bool(Some(v), false),
            };
            out.push(ToggleItem {
                id: id_static.to_string(),
                enabled,
            });
        }
    }
    for &id in allowed_ids {
        if !seen.contains(id) {
            out.push(ToggleItem {
                id: id.to_string(),
                enabled: true,
            });
        }
    }
    out
}

pub fn merge_config(partials: &[&Value]) -> Config {
    let def = Config::default();
    let mut merged = match serde_json::to_value(&def) {
        Ok(Value::Object(m)) => m,
        _ => Map::new(),
    };
    for part in partials {
        if let Value::Object(obj) = part {
            deep_merge(&mut merged, obj);
        }
    }

    let loc = merged.get("location").and_then(Value::as_object);
    let disp = merged.get("display").and_then(Value::as_object);
    let hero = merged.get("hero").and_then(Value::as_object);
    let chart = merged.get("chart").and_then(Value::as_object);
    let forecast = merged.get("forecast").and_then(Value::as_object);
    let labels_obj = merged.get("labels").and_then(Value::as_object);
    let fs_obj = merged.get("fontSizes").and_then(Value::as_object);
    let theme_obj = merged.get("theme").and_then(Value::as_object);

    let units = match disp.and_then(|o| o.get("units")).and_then(Value::as_str) {
        Some("imperial") => "imperial",
        _ => "metric",
    };
    let locale = match disp.and_then(|o| o.get("locale")).and_then(Value::as_str) {
        Some("vi") => "vi",
        _ => "en",
    };
    let raw_rotate = disp
        .and_then(|o| o.get("rotate"))
        .and_then(|v| match v {
            Value::Number(n) => n.as_f64(),
            Value::String(s) => s.trim().parse::<f64>().ok(),
            _ => None,
        })
        .unwrap_or(0.0);
    let rotate = if raw_rotate == 90.0 {
        90
    } else if raw_rotate == 270.0 {
        270
    } else {
        0
    };

    let raw_hours = chart
        .and_then(|o| o.get("hours"))
        .and_then(|v| match v {
            Value::Number(n) => n.as_f64(),
            Value::String(s) => s.trim().parse::<f64>().ok(),
            _ => None,
        })
        .unwrap_or(24.0);
    let chart_hours = if raw_hours == 12.0 { 12 } else { 24 };

    let mut labels = HashMap::new();
    if let Some(lo) = labels_obj {
        for &k in &LABEL_IDS {
            if let Some(Value::String(s)) = lo.get(k) {
                let sliced = slice_utf16_80(s);
                if !sliced.is_empty() {
                    labels.insert(k.to_string(), sliced);
                }
            }
        }
    }

    let font_num = |k: &str, d: i64| -> i64 {
        sanitize_number(fs_obj.and_then(|o| o.get(k)), d as f64, 8.0, 300.0, true) as i64
    };
    let theme_col =
        |k: &str, d: &str| -> String { sanitize_color(theme_obj.and_then(|o| o.get(k)), d) };

    Config {
        version: 1,
        location: LocationConfig {
            place: sanitize_string(loc.and_then(|o| o.get("place")), &def.location.place),
            lat: sanitize_number(
                loc.and_then(|o| o.get("lat")),
                def.location.lat,
                -90.0,
                90.0,
                false,
            ),
            lon: sanitize_number(
                loc.and_then(|o| o.get("lon")),
                def.location.lon,
                -180.0,
                180.0,
                false,
            ),
            timezone: sanitize_string(loc.and_then(|o| o.get("timezone")), &def.location.timezone),
        },
        display: DisplayConfig {
            units: units.to_string(),
            locale: locale.to_string(),
            use24h: to_bool(disp.and_then(|o| o.get("use24h")), def.display.use24h),
            rotate,
            show_updated_time: to_bool(
                disp.and_then(|o| o.get("showUpdatedTime")),
                def.display.show_updated_time,
            ),
        },
        sections: sanitize_item_list(merged.get("sections"), &SECTION_IDS),
        hero: HeroConfig {
            show_icon: to_bool(hero.and_then(|o| o.get("showIcon")), def.hero.show_icon),
            show_feels_like: to_bool(
                hero.and_then(|o| o.get("showFeelsLike")),
                def.hero.show_feels_like,
            ),
            show_metrics: to_bool(
                hero.and_then(|o| o.get("showMetrics")),
                def.hero.show_metrics,
            ),
        },
        metrics: sanitize_item_list(merged.get("metrics"), &METRIC_IDS),
        chart: ChartConfig {
            hours: chart_hours,
            show_rain: to_bool(chart.and_then(|o| o.get("showRain")), def.chart.show_rain),
        },
        forecast: ForecastConfig {
            days: sanitize_number(
                forecast.and_then(|o| o.get("days")),
                def.forecast.days as f64,
                1.0,
                7.0,
                true,
            ) as usize,
        },
        labels,
        font_sizes: FontSizesConfig {
            updated: font_num("updated", def.font_sizes.updated),
            place: font_num("place", def.font_sizes.place),
            date: font_num("date", def.font_sizes.date),
            temp: font_num("temp", def.font_sizes.temp),
            temp_unit: font_num("tempUnit", def.font_sizes.temp_unit),
            feels_like: font_num("feelsLike", def.font_sizes.feels_like),
            metric_label: font_num("metricLabel", def.font_sizes.metric_label),
            metric_value: font_num("metricValue", def.font_sizes.metric_value),
            metric_unit: font_num("metricUnit", def.font_sizes.metric_unit),
            axis: font_num("axis", def.font_sizes.axis),
            tick: font_num("tick", def.font_sizes.tick),
            day_name: font_num("dayName", def.font_sizes.day_name),
            day_temp: font_num("dayTemp", def.font_sizes.day_temp),
        },
        theme: ThemeConfig {
            background: theme_col("background", &def.theme.background),
            primary: theme_col("primary", &def.theme.primary),
            secondary: theme_col("secondary", &def.theme.secondary),
            tertiary: theme_col("tertiary", &def.theme.tertiary),
            muted: theme_col("muted", &def.theme.muted),
            border: theme_col("border", &def.theme.border),
            divider: theme_col("divider", &def.theme.divider),
            card_fill: theme_col("cardFill", &def.theme.card_fill),
        },
    }
}

pub fn config_from_env() -> Value {
    let mut part = Map::new();
    let mut loc = Map::new();
    if let Ok(v) = std::env::var("DASH_PLACE")
        && !v.is_empty()
    {
        loc.insert("place".into(), Value::String(v));
    }
    if let Ok(v) = std::env::var("DASH_LAT")
        && !v.is_empty()
        && let Ok(n) = v.trim().parse::<f64>()
        && n.is_finite()
        && let Some(num) = serde_json::Number::from_f64(n)
    {
        loc.insert("lat".into(), Value::Number(num));
    }
    if let Ok(v) = std::env::var("DASH_LON")
        && !v.is_empty()
        && let Ok(n) = v.trim().parse::<f64>()
        && n.is_finite()
        && let Some(num) = serde_json::Number::from_f64(n)
    {
        loc.insert("lon".into(), Value::Number(num));
    }
    if let Ok(v) = std::env::var("DASH_TIMEZONE")
        && !v.is_empty()
    {
        loc.insert("timezone".into(), Value::String(v));
    }
    if !loc.is_empty() {
        part.insert("location".into(), Value::Object(loc));
    }

    let mut disp = Map::new();
    if let Ok(v) = std::env::var("DASH_UNITS")
        && !v.is_empty()
    {
        disp.insert("units".into(), Value::String(v));
    }
    if let Ok(v) = std::env::var("DASH_LOCALE")
        && !v.is_empty()
    {
        disp.insert("locale".into(), Value::String(v));
    }
    if let Ok(v) = std::env::var("DASH_24H")
        && !v.is_empty()
    {
        disp.insert("use24h".into(), Value::Bool(v == "true"));
    }
    if let Ok(v) = std::env::var("DASH_ROTATE")
        && !v.is_empty()
        && let Ok(n) = v.trim().parse::<i64>()
    {
        disp.insert("rotate".into(), Value::Number(n.into()));
    }
    if !disp.is_empty() {
        part.insert("display".into(), Value::Object(disp));
    }

    Value::Object(part)
}

pub fn label_for(cfg: &Config, key: &str) -> String {
    if let Some(custom) = cfg.labels.get(key)
        && !custom.is_empty()
    {
        return custom.clone();
    }
    let vi = cfg.display.locale == "vi";
    match key {
        "feelsLike" => if vi { "Cảm giác như" } else { "Feels Like" }.into(),
        "sunrise" => if vi { "Bình minh" } else { "Sunrise" }.into(),
        "sunset" => if vi { "Hoàng hôn" } else { "Sunset" }.into(),
        "wind" => if vi { "Gió" } else { "Wind" }.into(),
        "humidity" => if vi { "Độ ẩm" } else { "Humidity" }.into(),
        "pressure" => if vi { "Áp suất" } else { "Pressure" }.into(),
        "uv" => if vi { "Chỉ số UV" } else { "UV Index" }.into(),
        "visibility" => if vi { "Tầm nhìn" } else { "Visibility" }.into(),
        "aqi" => if vi { "Không khí" } else { "Air Quality" }.into(),
        other => other.to_string(),
    }
}
