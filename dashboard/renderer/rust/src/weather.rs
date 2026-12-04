use crate::config::math_round;
use chrono::{DateTime, Datelike, Timelike, Utc};
use chrono_tz::Tz;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::time::Duration;

const MET_USER_AGENT: &str = "PokeFrame-Dashboard/1.0 (https://github.com/namtruong244/book-poke3)";
const WMO_SEVERITY_ORDER: [i64; 11] = [95, 65, 75, 63, 71, 61, 45, 3, 2, 1, 0];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AqiInfo {
    pub value: String,
    pub label: String,
    pub ratio: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CurrentWeather {
    pub time: String,
    pub temp: Option<f64>,
    pub feels_like: Option<f64>,
    pub code: i64,
    pub is_day: bool,
    pub humidity: Option<f64>,
    pub wind: Option<f64>,
    pub wind_unit: String,
    pub temp_unit: String,
    pub pressure: Option<f64>,
    pub visibility_m: Option<f64>,
    pub uv: Option<f64>,
    pub sunrise: Option<String>,
    pub sunset: Option<String>,
    pub aqi: AqiInfo,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HourlyPoint {
    pub time: String,
    pub hour: i64,
    pub temp: Option<f64>,
    pub rain_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyForecast {
    pub date: String,
    pub code: i64,
    pub max: Option<f64>,
    pub min: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeatherData {
    #[serde(default)]
    pub fetched_at: Option<String>,
    #[serde(default)]
    pub provider: Option<String>,
    pub timezone: String,
    pub units: String,
    pub current: CurrentWeather,
    pub hourly: Vec<HourlyPoint>,
    pub daily: Vec<DailyForecast>,
}

pub fn aqi_summary(us_aqi: Option<f64>) -> AqiInfo {
    let Some(raw) = us_aqi.filter(|v| !v.is_nan()) else {
        return AqiInfo {
            value: "—".into(),
            label: "N/A".into(),
            ratio: 0.1,
        };
    };
    let v = math_round(raw);
    let vi = v as i64;
    if v <= 50.0 {
        AqiInfo {
            value: vi.to_string(),
            label: "Good".into(),
            ratio: ((v / 50.0) * 0.2).max(0.08),
        }
    } else if v <= 100.0 {
        AqiInfo {
            value: vi.to_string(),
            label: "Moderate".into(),
            ratio: 0.2 + ((v - 50.0) / 50.0) * 0.25,
        }
    } else if v <= 150.0 {
        AqiInfo {
            value: vi.to_string(),
            label: "Sensitive".into(),
            ratio: 0.45 + ((v - 100.0) / 50.0) * 0.2,
        }
    } else if v <= 200.0 {
        AqiInfo {
            value: vi.to_string(),
            label: "Unhealthy".into(),
            ratio: 0.65 + ((v - 150.0) / 50.0) * 0.2,
        }
    } else {
        AqiInfo {
            value: vi.to_string(),
            label: "Very Poor".into(),
            ratio: (0.85 + ((v - 200.0) / 100.0) * 0.13).min(0.98),
        }
    }
}

pub fn met_symbol_to_wmo(symbol_code: &str) -> i64 {
    let base = symbol_code
        .strip_suffix("_day")
        .or_else(|| symbol_code.strip_suffix("_night"))
        .or_else(|| symbol_code.strip_suffix("_polartwilight"))
        .unwrap_or(symbol_code);
    match base {
        "clearsky" => 0,
        "fair" => 1,
        "partlycloudy" => 2,
        "cloudy" => 3,
        "fog" => 45,
        _ if base.contains("thunder") => 95,
        _ if base.contains("snow") || base.contains("sleet") => {
            if base.contains("heavy") {
                75
            } else {
                71
            }
        }
        _ if base.contains("heavyrain") => 65,
        _ if base.contains("lightrain") => 61,
        _ if base.contains("rain") => 63,
        _ => 3,
    }
}

struct LocalParts {
    hour: i64,
    date: String,
    iso_local: String,
    offset_seconds: i32,
}

fn format_local_parts(dt: DateTime<Utc>, timezone: &str) -> LocalParts {
    let tz: Tz = timezone.parse().unwrap_or(Tz::UTC);
    let local = dt.with_timezone(&tz);
    use chrono::Offset;
    let offset_seconds = local.offset().fix().local_minus_utc();
    let date = format!(
        "{:04}-{:02}-{:02}",
        local.year(),
        local.month(),
        local.day()
    );
    let iso_local = format!("{date}T{:02}:{:02}", local.hour(), local.minute());
    LocalParts {
        hour: i64::from(local.hour()),
        date,
        iso_local,
        offset_seconds,
    }
}

fn timezone_offset_string(offset_seconds: i32) -> String {
    let diff_min = offset_seconds / 60;
    let sign = if diff_min >= 0 { '+' } else { '-' };
    let abs_min = diff_min.abs();
    format!("{sign}{:02}:{:02}", abs_min / 60, abs_min % 60)
}

fn convert_temp(celsius: Option<f64>, is_imperial: bool) -> Option<f64> {
    let c = celsius.filter(|v| !v.is_nan())?;
    let val = if is_imperial {
        (c * 9.0) / 5.0 + 32.0
    } else {
        c
    };
    Some(math_round(val * 10.0) / 10.0)
}

fn convert_wind_ms(ms: Option<f64>, is_imperial: bool) -> Option<f64> {
    let s = ms.filter(|v| !v.is_nan())?;
    let val = if is_imperial { s * 2.236936 } else { s * 3.6 };
    Some(math_round(val * 10.0) / 10.0)
}

fn estimate_rain_pct(entry: &Value) -> f64 {
    let p1 = entry
        .pointer("/data/next_1_hours/details/probability_of_precipitation")
        .and_then(Value::as_f64);
    if let Some(p) = p1.filter(|v| !v.is_nan()) {
        return math_round(p);
    }
    let p6 = entry
        .pointer("/data/next_6_hours/details/probability_of_precipitation")
        .and_then(Value::as_f64);
    if let Some(p) = p6.filter(|v| !v.is_nan()) {
        return math_round(p);
    }

    let mm1 = entry
        .pointer("/data/next_1_hours/details/precipitation_amount")
        .and_then(Value::as_f64);
    let mm6 = entry
        .pointer("/data/next_6_hours/details/precipitation_amount")
        .and_then(Value::as_f64);
    let mm = mm1.or_else(|| mm6.map(|v| v / 6.0)).unwrap_or(0.0);
    if mm <= 0.0 || mm.is_nan() {
        return 0.0;
    }
    math_round(25.0 + 60.0 * (1.0 - (-mm * 1.6).exp())).min(95.0)
}

fn pick_most_severe_code(codes: &[i64]) -> i64 {
    let Some(&first) = codes.first() else {
        return 3;
    };
    let rank_of = |c: i64| -> usize {
        WMO_SEVERITY_ORDER
            .iter()
            .position(|&x| x == c)
            .unwrap_or(WMO_SEVERITY_ORDER.len())
    };
    let mut best = first;
    let mut best_rank = rank_of(best);
    for &code in codes {
        let rank = rank_of(code);
        if rank < best_rank {
            best = code;
            best_rank = rank;
        }
    }
    best
}

pub fn parse_met_no_response(
    met_json: &Value,
    timezone: &str,
    units: &str,
    aqi_json: Option<&Value>,
    sun_json: Option<&Value>,
    now: DateTime<Utc>,
) -> Result<WeatherData, String> {
    let series = met_json
        .pointer("/properties/timeseries")
        .and_then(Value::as_array)
        .filter(|a| !a.is_empty())
        .ok_or_else(|| "MET Norway empty timeseries".to_string())?;

    let is_imperial = units == "imperial";
    let mut cur_idx = 0usize;
    for (i, item) in series.iter().enumerate() {
        if let Some(t_str) = item.get("time").and_then(Value::as_str)
            && let Ok(t) = DateTime::parse_from_rfc3339(t_str)
            && t.with_timezone(&Utc) <= now
        {
            cur_idx = i;
        }
    }

    let now_local = format_local_parts(now, timezone);
    let sunrise = sun_json
        .and_then(|s| s.pointer("/properties/sunrise/time"))
        .and_then(Value::as_str)
        .map(|s| s.chars().take(16).collect::<String>());
    let sunset = sun_json
        .and_then(|s| s.pointer("/properties/sunset/time"))
        .and_then(Value::as_str)
        .map(|s| s.chars().take(16).collect::<String>());

    let cur = &series[cur_idx];
    let inst = cur.pointer("/data/instant/details");
    let cur_symbol = cur
        .pointer("/data/next_1_hours/summary/symbol_code")
        .or_else(|| cur.pointer("/data/next_6_hours/summary/symbol_code"))
        .or_else(|| cur.pointer("/data/next_12_hours/summary/symbol_code"))
        .and_then(Value::as_str)
        .unwrap_or("cloudy");

    let is_day = if cur_symbol.ends_with("_night") {
        false
    } else if cur_symbol.ends_with("_day") {
        true
    } else if let (Some(sr), Some(ss)) = (&sunrise, &sunset) {
        now_local.iso_local.as_str() >= sr.as_str() && now_local.iso_local.as_str() < ss.as_str()
    } else {
        now_local.hour >= 6 && now_local.hour < 18
    };

    let mut hourly = Vec::new();
    for item in series.iter().skip(cur_idx).take(25) {
        let Some(t_str) = item.get("time").and_then(Value::as_str) else {
            continue;
        };
        let Ok(t) = DateTime::parse_from_rfc3339(t_str) else {
            continue;
        };
        let p = format_local_parts(t.with_timezone(&Utc), timezone);
        let temp_c = item
            .pointer("/data/instant/details/air_temperature")
            .and_then(Value::as_f64);
        hourly.push(HourlyPoint {
            time: p.iso_local,
            hour: p.hour,
            temp: convert_temp(temp_c, is_imperial),
            rain_pct: estimate_rain_pct(item),
        });
    }

    #[derive(Default)]
    struct DayBucket {
        temps: Vec<f64>,
        daytime_codes: Vec<i64>,
        all_codes: Vec<i64>,
    }
    let mut by_date: BTreeMap<String, DayBucket> = BTreeMap::new();
    for item in series {
        let Some(t_str) = item.get("time").and_then(Value::as_str) else {
            continue;
        };
        let Ok(t) = DateTime::parse_from_rfc3339(t_str) else {
            continue;
        };
        let p = format_local_parts(t.with_timezone(&Utc), timezone);
        if p.date <= now_local.date {
            continue;
        }
        let bucket = by_date.entry(p.date).or_default();
        if let Some(temp) = item
            .pointer("/data/instant/details/air_temperature")
            .and_then(Value::as_f64)
            .filter(|v| !v.is_nan())
        {
            bucket.temps.push(temp);
        }
        if p.hour <= 18 {
            if let Some(tmax) = item
                .pointer("/data/next_6_hours/details/air_temperature_max")
                .and_then(Value::as_f64)
                .filter(|v| !v.is_nan())
            {
                bucket.temps.push(tmax);
            }
            if let Some(tmin) = item
                .pointer("/data/next_6_hours/details/air_temperature_min")
                .and_then(Value::as_f64)
                .filter(|v| !v.is_nan())
            {
                bucket.temps.push(tmin);
            }
        }
        let sym = item
            .pointer("/data/next_6_hours/summary/symbol_code")
            .or_else(|| item.pointer("/data/next_1_hours/summary/symbol_code"))
            .or_else(|| item.pointer("/data/next_12_hours/summary/symbol_code"))
            .and_then(Value::as_str);
        if let Some(s) = sym {
            let wmo = met_symbol_to_wmo(s);
            bucket.all_codes.push(wmo);
            if (9..=15).contains(&p.hour) {
                bucket.daytime_codes.push(wmo);
            }
        }
    }

    let mut daily = Vec::new();
    for (date, bucket) in by_date.into_iter().take(7) {
        if bucket.temps.is_empty() {
            continue;
        }
        let codes = if bucket.daytime_codes.is_empty() {
            &bucket.all_codes
        } else {
            &bucket.daytime_codes
        };
        let max_c = bucket.temps.iter().copied().reduce(f64::max);
        let min_c = bucket.temps.iter().copied().reduce(f64::min);
        daily.push(DailyForecast {
            date,
            code: pick_most_severe_code(codes),
            max: convert_temp(max_c, is_imperial),
            min: convert_temp(min_c, is_imperial),
        });
    }

    let temp_c = inst
        .and_then(|d| d.get("air_temperature"))
        .and_then(Value::as_f64);
    let feels_c = inst
        .and_then(|d| d.get("apparent_air_temperature"))
        .and_then(Value::as_f64)
        .or(temp_c);
    let us_aqi = aqi_json
        .and_then(|a| a.pointer("/current/us_aqi"))
        .and_then(Value::as_f64);

    Ok(WeatherData {
        fetched_at: Some(now.to_rfc3339_opts(chrono::SecondsFormat::Millis, true)),
        provider: Some("met-no".into()),
        timezone: timezone.to_string(),
        units: if is_imperial { "imperial" } else { "metric" }.into(),
        current: CurrentWeather {
            time: now_local.iso_local,
            temp: convert_temp(temp_c, is_imperial),
            feels_like: convert_temp(feels_c, is_imperial),
            code: met_symbol_to_wmo(cur_symbol),
            is_day,
            humidity: inst
                .and_then(|d| d.get("relative_humidity"))
                .and_then(Value::as_f64),
            wind: convert_wind_ms(
                inst.and_then(|d| d.get("wind_speed"))
                    .and_then(Value::as_f64),
                is_imperial,
            ),
            wind_unit: if is_imperial { "mph" } else { "km/h" }.into(),
            temp_unit: if is_imperial { "°F" } else { "°C" }.into(),
            pressure: inst
                .and_then(|d| d.get("air_pressure_at_sea_level"))
                .and_then(Value::as_f64),
            visibility_m: None,
            uv: inst
                .and_then(|d| d.get("ultraviolet_index_clear_sky"))
                .and_then(Value::as_f64),
            sunrise,
            sunset,
            aqi: aqi_summary(us_aqi),
        },
        hourly,
        daily,
    })
}

pub fn parse_open_meteo_response(
    f: &Value,
    a: Option<&Value>,
    timezone: &str,
    units: &str,
) -> Result<WeatherData, String> {
    let is_imperial = units == "imperial";
    let cur = f
        .get("current")
        .ok_or_else(|| "Open-Meteo missing current".to_string())?;
    let current_time = cur
        .get("time")
        .and_then(Value::as_str)
        .ok_or_else(|| "Open-Meteo missing current.time".to_string())?;
    let current_hour_prefix: String = current_time.chars().take(13).collect();

    let hourly_times = f
        .pointer("/hourly/time")
        .and_then(Value::as_array)
        .ok_or_else(|| "Open-Meteo missing hourly.time".to_string())?;
    let start_idx = hourly_times
        .iter()
        .position(|t| {
            t.as_str()
                .is_some_and(|s| s.starts_with(&current_hour_prefix))
        })
        .unwrap_or(0);

    let visibility_m = f
        .pointer("/hourly/visibility")
        .and_then(Value::as_array)
        .and_then(|arr| arr.get(start_idx))
        .and_then(Value::as_f64);
    let uv = f
        .pointer("/hourly/uv_index")
        .and_then(Value::as_array)
        .and_then(|arr| arr.get(start_idx))
        .and_then(Value::as_f64)
        .or_else(|| f.pointer("/daily/uv_index_max/0").and_then(Value::as_f64));

    let hourly_temps = f
        .pointer("/hourly/temperature_2m")
        .and_then(Value::as_array);
    let hourly_rain = f
        .pointer("/hourly/precipitation_probability")
        .and_then(Value::as_array);
    let mut hourly = Vec::new();
    for (i, t_val) in hourly_times
        .iter()
        .enumerate()
        .take((start_idx + 25).min(hourly_times.len()))
        .skip(start_idx)
    {
        let t_str = t_val.as_str().unwrap_or_default();
        let hour = t_str
            .get(11..13)
            .and_then(|s| s.parse::<i64>().ok())
            .unwrap_or(0);
        let temp = hourly_temps.and_then(|a| a.get(i)).and_then(Value::as_f64);
        let rain_pct = hourly_rain
            .and_then(|a| a.get(i))
            .and_then(Value::as_f64)
            .unwrap_or(0.0);
        hourly.push(HourlyPoint {
            time: t_str.to_string(),
            hour,
            temp,
            rain_pct,
        });
    }

    let daily_times = f
        .pointer("/daily/time")
        .and_then(Value::as_array)
        .ok_or_else(|| "Open-Meteo missing daily.time".to_string())?;
    let daily_codes = f.pointer("/daily/weather_code").and_then(Value::as_array);
    let daily_max = f
        .pointer("/daily/temperature_2m_max")
        .and_then(Value::as_array);
    let daily_min = f
        .pointer("/daily/temperature_2m_min")
        .and_then(Value::as_array);
    let mut daily = Vec::new();
    for (i, d_val) in daily_times
        .iter()
        .enumerate()
        .take(daily_times.len().min(8))
        .skip(1)
    {
        daily.push(DailyForecast {
            date: d_val.as_str().unwrap_or_default().to_string(),
            code: daily_codes
                .and_then(|c| c.get(i))
                .and_then(Value::as_i64)
                .unwrap_or(3),
            max: daily_max.and_then(|m| m.get(i)).and_then(Value::as_f64),
            min: daily_min.and_then(|m| m.get(i)).and_then(Value::as_f64),
        });
    }

    let us_aqi = a
        .and_then(|v| v.pointer("/current/us_aqi"))
        .and_then(Value::as_f64);

    Ok(WeatherData {
        fetched_at: Some(Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)),
        provider: Some("open-meteo".into()),
        timezone: f
            .get("timezone")
            .and_then(Value::as_str)
            .unwrap_or(timezone)
            .to_string(),
        units: if is_imperial { "imperial" } else { "metric" }.into(),
        current: CurrentWeather {
            time: current_time.to_string(),
            temp: cur.get("temperature_2m").and_then(Value::as_f64),
            feels_like: cur.get("apparent_temperature").and_then(Value::as_f64),
            code: cur.get("weather_code").and_then(Value::as_i64).unwrap_or(3),
            is_day: cur.get("is_day").and_then(Value::as_i64) == Some(1),
            humidity: cur.get("relative_humidity_2m").and_then(Value::as_f64),
            wind: cur.get("wind_speed_10m").and_then(Value::as_f64),
            wind_unit: if is_imperial { "mph" } else { "km/h" }.into(),
            temp_unit: if is_imperial { "°F" } else { "°C" }.into(),
            pressure: cur.get("surface_pressure").and_then(Value::as_f64),
            visibility_m,
            uv,
            sunrise: f
                .pointer("/daily/sunrise/0")
                .and_then(Value::as_str)
                .map(str::to_string),
            sunset: f
                .pointer("/daily/sunset/0")
                .and_then(Value::as_str)
                .map(str::to_string),
            aqi: aqi_summary(us_aqi),
        },
        hourly,
        daily,
    })
}

async fn fetch_json_with_retry(
    client: &Client,
    url: &str,
    attempts: usize,
    timeout_ms: u64,
    label: &str,
) -> Result<Value, String> {
    let mut last_err = String::new();
    for i in 0..attempts {
        let res = client
            .get(url)
            .header("User-Agent", MET_USER_AGENT)
            .timeout(Duration::from_millis(timeout_ms))
            .send()
            .await;
        match res {
            Ok(resp) => {
                let status = resp.status().as_u16();
                if (400..500).contains(&status) && status != 429 {
                    return Err(format!("{label} HTTP {status}"));
                }
                if !(200..300).contains(&status) {
                    last_err = format!("HTTP {status}");
                } else {
                    match resp.json::<Value>().await {
                        Ok(json) => return Ok(json),
                        Err(e) => last_err = format!("{label} JSON error: {e}"),
                    }
                }
            }
            Err(e) => {
                last_err = e.to_string();
            }
        }
        if i == attempts - 1 {
            return Err(last_err);
        }
        eprintln!("{label} retry {}/{}: {last_err}", i + 1, attempts - 1);
        let jitter_ms = u64::from(Utc::now().timestamp_subsec_millis()) % 1000;
        let backoff_ms = 1500_u64.saturating_mul(1_u64 << i) + jitter_ms;
        tokio::time::sleep(Duration::from_millis(backoff_ms)).await;
    }
    Err(last_err)
}

fn encode_query_component(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push('%');
            out.push_str(&format!("{b:02X}"));
        }
    }
    out
}

async fn fetch_met_no_weather(
    client: &Client,
    lat: f64,
    lon: f64,
    timezone: &str,
    units: &str,
    aqi_json: Option<Value>,
) -> Result<WeatherData, String> {
    let now = Utc::now();
    let now_local = format_local_parts(now, timezone);
    let offset = timezone_offset_string(now_local.offset_seconds);
    let lat4 = format!("{lat:.4}");
    let lon4 = format!("{lon:.4}");
    let forecast_url = format!(
        "https://api.met.no/weatherapi/locationforecast/2.0/complete?lat={lat4}&lon={lon4}"
    );
    let sun_url = format!(
        "https://api.met.no/weatherapi/sunrise/3.0/sun?lat={lat4}&lon={lon4}&date={}&offset={}",
        now_local.date,
        encode_query_component(&offset)
    );

    let (met_res, sun_res) = tokio::join!(
        fetch_json_with_retry(client, &forecast_url, 3, 15_000, "MET Norway forecast"),
        fetch_json_with_retry(client, &sun_url, 2, 10_000, "MET Norway sunrise"),
    );
    let met_json = met_res?;
    let sun_json = match sun_res {
        Ok(v) => Some(v),
        Err(e) => {
            eprintln!("MET Norway sunrise unavailable: {e}");
            None
        }
    };
    parse_met_no_response(
        &met_json,
        timezone,
        units,
        aqi_json.as_ref(),
        sun_json.as_ref(),
        now,
    )
}

pub async fn fetch_weather_data(
    client: &Client,
    lat: f64,
    lon: f64,
    timezone: &str,
    units: &str,
    provider: Option<&str>,
) -> Result<WeatherData, String> {
    let env_provider = std::env::var("WEATHER_PROVIDER").ok();
    let resolved = provider
        .or(env_provider.as_deref())
        .filter(|s| !s.is_empty())
        .unwrap_or("auto");

    let is_imperial = units == "imperial";
    let temp_unit = if is_imperial { "fahrenheit" } else { "celsius" };
    let wind_unit = if is_imperial { "mph" } else { "kmh" };
    let tz_enc = encode_query_component(timezone);

    let forecast_url = format!(
        "https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}&timezone={tz_enc}&temperature_unit={temp_unit}&wind_speed_unit={wind_unit}&forecast_days=8&current=temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,surface_pressure,wind_speed_10m&hourly=temperature_2m,precipitation_probability,visibility,uv_index&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max"
    );
    let aqi_url = format!(
        "https://air-quality-api.open-meteo.com/v1/air-quality?latitude={lat}&longitude={lon}&timezone={tz_enc}&current=us_aqi,european_aqi"
    );

    let aqi_fut = async {
        match fetch_json_with_retry(client, &aqi_url, 2, 10_000, "Open-Meteo AQI").await {
            Ok(v) => Some(v),
            Err(e) => {
                eprintln!("Open-Meteo AQI unavailable: {e}");
                None
            }
        }
    };

    if resolved == "met-no" {
        let aqi = aqi_fut.await;
        return fetch_met_no_weather(client, lat, lon, timezone, units, aqi).await;
    }

    if resolved == "open-meteo" {
        let (f_res, aqi) = tokio::join!(
            fetch_json_with_retry(client, &forecast_url, 4, 20_000, "Open-Meteo forecast"),
            aqi_fut
        );
        return parse_open_meteo_response(&f_res?, aqi.as_ref(), timezone, units);
    }

    let (f_res, aqi) = tokio::join!(
        fetch_json_with_retry(client, &forecast_url, 2, 7_000, "Open-Meteo forecast"),
        aqi_fut
    );
    match f_res {
        Ok(f) => parse_open_meteo_response(&f, aqi.as_ref(), timezone, units),
        Err(err) => {
            eprintln!("Open-Meteo forecast failed ({err}), falling back to MET Norway...");
            fetch_met_no_weather(client, lat, lon, timezone, units, aqi).await
        }
    }
}
