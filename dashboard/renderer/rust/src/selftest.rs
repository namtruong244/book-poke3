use crate::config::{Config, SECTION_IDS, merge_config};
use crate::lambda::check_http_auth;
use crate::render::render_svg_to_png;
use crate::sample_data::sample_data;
use crate::svg::build_dashboard_svg;
use crate::weather::{met_symbol_to_wmo, parse_met_no_response};
use crate::weather_source::{CacheParams, WeatherCache, is_cache_usable};
use chrono::{DateTime, Duration, TimeZone, Utc};
use serde_json::{Map, Value, json};

pub fn svg_test_cases() -> Vec<(&'static str, Value)> {
    let def = Config::default();
    let disabled_metrics: Vec<Value> = def
        .metrics
        .iter()
        .map(|m| json!({ "id": m.id, "enabled": false }))
        .collect();
    let rev_sections: Vec<Value> = SECTION_IDS
        .iter()
        .rev()
        .map(|id| json!({ "id": id, "enabled": true }))
        .collect();
    let no_sections: Vec<Value> = SECTION_IDS
        .iter()
        .map(|id| json!({ "id": id, "enabled": false }))
        .collect();

    vec![
        ("default", json!({})),
        (
            "only-header",
            json!({ "sections": [{ "id": "header", "enabled": true }, { "id": "hero", "enabled": false }, { "id": "chart", "enabled": false }, { "id": "forecast", "enabled": false }] }),
        ),
        (
            "only-hero",
            json!({ "sections": [{ "id": "header", "enabled": false }, { "id": "hero", "enabled": true }, { "id": "chart", "enabled": false }, { "id": "forecast", "enabled": false }] }),
        ),
        (
            "only-chart",
            json!({ "sections": [{ "id": "header", "enabled": false }, { "id": "hero", "enabled": false }, { "id": "chart", "enabled": true }, { "id": "forecast", "enabled": false }] }),
        ),
        (
            "only-forecast",
            json!({ "sections": [{ "id": "header", "enabled": false }, { "id": "hero", "enabled": false }, { "id": "chart", "enabled": false }, { "id": "forecast", "enabled": true }] }),
        ),
        ("reversed-sections", json!({ "sections": rev_sections })),
        ("no-sections", json!({ "sections": no_sections })),
        ("rotate-90", json!({ "display": { "rotate": 90 } })),
        ("rotate-270", json!({ "display": { "rotate": 270 } })),
        (
            "locale-vi",
            json!({ "display": { "locale": "vi", "use24h": true } }),
        ),
        ("imperial", json!({ "display": { "units": "imperial" } })),
        ("days-3", json!({ "forecast": { "days": 3 } })),
        ("hours-12", json!({ "chart": { "hours": 12 } })),
        ("no-rain", json!({ "chart": { "showRain": false } })),
        (
            "all-metrics-disabled",
            json!({ "metrics": disabled_metrics }),
        ),
        (
            "no-metrics-no-icon",
            json!({ "hero": { "showIcon": false, "showMetrics": false, "showFeelsLike": false } }),
        ),
        (
            "huge-fonts",
            json!({ "fontSizes": { "place": 96, "temp": 220, "tempUnit": 72, "dayName": 48 } }),
        ),
        (
            "escaped-labels",
            json!({ "location": { "place": "Test <City> & \"Quote\"" }, "labels": { "sunrise": "<&\">", "feelsLike": "Feel <&\">" } }),
        ),
    ]
}

pub fn dump_svg_matrix_json() -> Result<String, String> {
    let data = sample_data();
    let mut map = Map::new();
    for (name, partial) in svg_test_cases() {
        let cfg = merge_config(&[&partial]);
        map.insert(name.into(), Value::String(build_dashboard_svg(&data, &cfg)));
    }
    serde_json::to_string(&Value::Object(map)).map_err(|e| e.to_string())
}

fn assert_valid_svg(svg: &str, label: &str) -> Result<(), String> {
    if !svg.starts_with("<svg") {
        return Err(format!("{label}: must start with <svg"));
    }
    if svg.contains("NaN") {
        return Err(format!("{label}: must not contain NaN"));
    }
    if svg.contains("undefined") {
        return Err(format!("{label}: must not contain undefined"));
    }
    Ok(())
}

pub fn run_selftest() -> Result<String, String> {
    let data = sample_data();
    let cases = svg_test_cases();
    for (name, partial) in &cases {
        let cfg = merge_config(&[partial]);
        let svg = build_dashboard_svg(&data, &cfg);
        assert_valid_svg(&svg, name)?;
        if *name == "escaped-labels" {
            if !svg.contains("&lt;&amp;&quot;&gt;") {
                return Err("escaped-labels: must escape <&\">".into());
            }
            if !svg.contains("Test &lt;City&gt; &amp; &quot;Quote&quot;") {
                return Err("escaped-labels: must escape place".into());
            }
        }
    }

    // 2. merge_config sanitization
    let def = Config::default();
    let c1_in = json!({ "theme": { "primary": "not-a-color", "background": "#12345" } });
    let c1 = merge_config(&[&c1_in]);
    assert_eq!(c1.theme.primary, def.theme.primary);
    assert_eq!(c1.theme.background, def.theme.background);

    let c2_in = json!({ "forecast": { "days": 99 } });
    assert_eq!(merge_config(&[&c2_in]).forecast.days, 7);

    let c3_in = json!({
        "sections": [
            { "id": "bogus", "enabled": true },
            { "id": "forecast", "enabled": true },
            { "id": "forecast", "enabled": false },
            { "id": "header", "enabled": false }
        ]
    });
    let c3 = merge_config(&[&c3_in]);
    let ids: Vec<&str> = c3.sections.iter().map(|s| s.id.as_str()).collect();
    assert_eq!(ids, vec!["forecast", "header", "hero", "chart"]);
    assert!(c3.sections[0].enabled);
    assert!(!c3.sections[1].enabled);

    let c4_in = json!({ "chart": { "hours": 13 } });
    assert_eq!(merge_config(&[&c4_in]).chart.hours, 24);

    // 2b. isCacheUsable
    let now_ms = DateTime::parse_from_rfc3339("2026-12-03T06:00:00Z")
        .map_err(|e| e.to_string())?
        .timestamp_millis();
    let req = CacheParams {
        lat: 21.0285,
        lon: 105.8542,
        units: "metric".into(),
        timezone: "Asia/Ho_Chi_Minh".into(),
    };
    let valid_cache = WeatherCache {
        saved_at: "2026-12-03T05:00:00Z".into(),
        params: req.clone(),
        data: data.clone(),
    };
    assert!(is_cache_usable(Some(&valid_cache), &req, now_ms));
    let mut old_cache = valid_cache.clone();
    old_cache.saved_at = "2026-12-02T23:00:00Z".into();
    assert!(!is_cache_usable(Some(&old_cache), &req, now_ms));
    let mut lat_cache = valid_cache.clone();
    lat_cache.params.lat = 16.0678;
    assert!(!is_cache_usable(Some(&lat_cache), &req, now_ms));
    let mut imp_cache = valid_cache;
    imp_cache.params.units = "imperial".into();
    assert!(!is_cache_usable(Some(&imp_cache), &req, now_ms));
    assert!(!is_cache_usable(None, &req, now_ms));

    // 2c. MET Norway parser
    assert_eq!(met_symbol_to_wmo("clearsky_day"), 0);
    assert_eq!(met_symbol_to_wmo("partlycloudy_night"), 2);
    assert_eq!(met_symbol_to_wmo("heavyrainshowers_day"), 65);
    assert_eq!(met_symbol_to_wmo("rainandthunder"), 95);
    assert_eq!(met_symbol_to_wmo("lightsnow"), 71);
    assert_eq!(met_symbol_to_wmo("fog"), 45);

    let base_dt = Utc.with_ymd_and_hms(2026, 12, 3, 6, 0, 0).unwrap();
    let mut timeseries = Vec::new();
    for i in 0..26_i64 {
        let t = (base_dt + Duration::hours(i)).to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        timeseries.push(json!({
            "time": t,
            "data": {
                "instant": {
                    "details": {
                        "air_temperature": 26 + (i % 5),
                        "apparent_air_temperature": 28 + (i % 5),
                        "relative_humidity": 75,
                        "air_pressure_at_sea_level": 1015,
                        "wind_speed": 4.5,
                        "ultraviolet_index_clear_sky": 5.2
                    }
                },
                "next_1_hours": {
                    "summary": { "symbol_code": if i % 3 == 0 { "lightrain_day" } else { "partlycloudy_day" } },
                    "details": { "precipitation_amount": if i % 3 == 0 { 0.6 } else { 0.0 } }
                },
                "next_6_hours": {
                    "summary": { "symbol_code": "partlycloudy_day" },
                    "details": { "air_temperature_max": 30, "air_temperature_min": 22, "precipitation_amount": 0.6 }
                }
            }
        }));
    }
    for h in (30..=186_i64).step_by(6) {
        let t = (base_dt + Duration::hours(h)).to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        timeseries.push(json!({
            "time": t,
            "data": {
                "instant": {
                    "details": {
                        "air_temperature": 24 + (h % 4),
                        "relative_humidity": 78,
                        "air_pressure_at_sea_level": 1014,
                        "wind_speed": 3.2
                    }
                },
                "next_6_hours": {
                    "summary": { "symbol_code": if h % 12 == 0 { "fair_day" } else { "rain_day" } },
                    "details": { "air_temperature_max": 29, "air_temperature_min": 21, "precipitation_amount": 1.2 }
                }
            }
        }));
    }
    let met_fixture = json!({ "properties": { "timeseries": timeseries } });
    let sun_fixture = json!({
        "properties": {
            "sunrise": { "time": "2026-12-03T05:59+07:00" },
            "sunset": { "time": "2026-12-03T17:13+07:00" }
        }
    });
    let aqi_fixture = json!({ "current": { "us_aqi": 42 } });
    let now_dt = Utc.with_ymd_and_hms(2026, 12, 3, 6, 15, 0).unwrap();

    let met_metric = parse_met_no_response(
        &met_fixture,
        "Asia/Ho_Chi_Minh",
        "metric",
        Some(&aqi_fixture),
        Some(&sun_fixture),
        now_dt,
    )?;
    assert_eq!(met_metric.provider.as_deref(), Some("met-no"));
    assert_eq!(met_metric.hourly.len(), 25);
    assert_eq!(met_metric.daily.len(), 7);
    assert_eq!(
        met_metric.current.sunrise.as_deref(),
        Some("2026-12-03T05:59")
    );
    assert_eq!(
        met_metric.current.sunset.as_deref(),
        Some("2026-12-03T17:13")
    );
    assert_eq!(met_metric.current.aqi.value, "42");
    assert_valid_svg(&build_dashboard_svg(&met_metric, &def), "met-no-metric")?;

    let met_imp = parse_met_no_response(
        &met_fixture,
        "Asia/Ho_Chi_Minh",
        "imperial",
        Some(&aqi_fixture),
        Some(&sun_fixture),
        now_dt,
    )?;
    assert_eq!(met_imp.units, "imperial");
    assert_eq!(met_imp.current.temp_unit, "°F");
    assert_eq!(met_imp.current.wind_unit, "mph");
    let imp_in = json!({ "display": { "units": "imperial" } });
    assert_valid_svg(
        &build_dashboard_svg(&met_imp, &merge_config(&[&imp_in])),
        "met-no-imperial",
    )?;

    // 2d. Lambda HTTP Function URL auth tests
    let get_res = check_http_auth(
        &json!({ "requestContext": { "http": { "method": "GET" } } }),
        "test-secret",
    );
    assert_eq!(
        get_res.and_then(|v| v.get("statusCode").and_then(Value::as_u64)),
        Some(405)
    );
    let no_cfg = check_http_auth(
        &json!({ "requestContext": { "http": { "method": "POST" } }, "headers": {} }),
        "",
    );
    assert_eq!(
        no_cfg.and_then(|v| v.get("statusCode").and_then(Value::as_u64)),
        Some(503)
    );
    let missing_auth = check_http_auth(
        &json!({ "requestContext": { "http": { "method": "POST" } }, "headers": {} }),
        "test-secret",
    );
    assert_eq!(
        missing_auth.and_then(|v| v.get("statusCode").and_then(Value::as_u64)),
        Some(401)
    );
    let bad_auth = check_http_auth(
        &json!({ "requestContext": { "http": { "method": "POST" } }, "headers": { "Authorization": "Bearer wrong-secret" } }),
        "test-secret",
    );
    assert_eq!(
        bad_auth.and_then(|v| v.get("statusCode").and_then(Value::as_u64)),
        Some(401)
    );

    // 3. Render PNG with native resvg
    let default_svg = build_dashboard_svg(&data, &def);
    let png = render_svg_to_png(&default_svg)?;
    if png.len() <= 10_000 || &png[..8] != b"\x89PNG\r\n\x1a\n" {
        return Err(format!("Invalid PNG output: {} bytes", png.len()));
    }
    Ok(format!(
        "selftest passed ({} SVG variants + mergeConfig + isCacheUsable + metNo + lambdaAuth + native resvg PNG {} bytes)",
        cases.len(),
        png.len()
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn full_selftest_passes() {
        let msg = run_selftest().expect("selftest must pass");
        assert!(msg.contains("selftest passed"));
    }
}
