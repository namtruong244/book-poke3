use crate::config::Config;
use crate::r2::{download_json_from_r2, upload_json_to_r2};
use crate::weather::{WeatherData, fetch_weather_data};
use chrono::{DateTime, Utc};
use reqwest::Client;
use serde::{Deserialize, Serialize};

pub const MAX_CACHE_AGE_MS: i64 = 6 * 3600 * 1000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CacheParams {
    pub lat: f64,
    pub lon: f64,
    pub timezone: String,
    pub units: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeatherCache {
    pub saved_at: String,
    pub params: CacheParams,
    pub data: WeatherData,
}

pub fn weather_cache_key() -> String {
    std::env::var("R2_WEATHER_CACHE_KEY")
        .ok()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "weather-cache.json".into())
}

pub fn is_cache_usable(cache: Option<&WeatherCache>, req: &CacheParams, now_ms: i64) -> bool {
    let Some(c) = cache else {
        return false;
    };
    if !c.params.lat.is_finite()
        || !c.params.lon.is_finite()
        || !req.lat.is_finite()
        || !req.lon.is_finite()
    {
        return false;
    }
    if (c.params.lat - req.lat).abs() >= 1e-4 || (c.params.lon - req.lon).abs() >= 1e-4 {
        return false;
    }
    if c.params.units != req.units || c.params.timezone != req.timezone {
        return false;
    }
    let Ok(saved) = DateTime::parse_from_rfc3339(&c.saved_at) else {
        return false;
    };
    now_ms - saved.timestamp_millis() <= MAX_CACHE_AGE_MS
}

pub async fn get_weather(
    client: &Client,
    cfg: &Config,
    use_r2: bool,
) -> Result<(WeatherData, &'static str), String> {
    let params = CacheParams {
        lat: cfg.location.lat,
        lon: cfg.location.lon,
        timezone: cfg.location.timezone.clone(),
        units: cfg.display.units.clone(),
    };
    let cache_key = weather_cache_key();

    match fetch_weather_data(
        client,
        params.lat,
        params.lon,
        &params.timezone,
        &params.units,
        None,
    )
    .await
    {
        Ok(data) => {
            if use_r2 {
                let entry = WeatherCache {
                    saved_at: Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                    params,
                    data: data.clone(),
                };
                if let Err(err) = upload_json_to_r2(client, &cache_key, &entry).await {
                    eprintln!("Failed to save weather cache to R2: {err}");
                }
            }
            Ok((data, "live"))
        }
        Err(live_err) => {
            eprintln!("Open-Meteo fetch failed: {live_err}");
            if use_r2 {
                let cache = match download_json_from_r2::<WeatherCache>(client, &cache_key).await {
                    Ok(c) => c,
                    Err(err) => {
                        eprintln!("Failed to load weather cache from R2: {err}");
                        None
                    }
                };
                if let Some(c) = cache
                    .as_ref()
                    .filter(|c| is_cache_usable(Some(c), &params, Utc::now().timestamp_millis()))
                {
                    println!(
                        "::warning::Open-Meteo lỗi ({live_err}), dùng dữ liệu cache lúc {}",
                        c.saved_at
                    );
                    return Ok((c.data.clone(), "cache"));
                }
            }
            Err(live_err)
        }
    }
}
