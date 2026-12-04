use crate::config::{Config, config_from_env, merge_config};
use crate::r2::{R2Config, download_json_from_r2, upload_to_r2};
use crate::render::render_svg_to_png;
use crate::svg::build_dashboard_svg;
use crate::weather_source::get_weather;
use reqwest::Client;
use serde_json::{Value, json};
use std::time::Instant;
use subtle::ConstantTimeEq;

pub async fn load_config(client: &Client) -> Config {
    let env_part = config_from_env();

    let file_cfg: Value = match std::env::var("DASH_CONFIG_FILE") {
        Ok(path) if !path.is_empty() => match std::fs::read_to_string(&path) {
            Ok(txt) => serde_json::from_str(&txt).unwrap_or(Value::Null),
            Err(err) => {
                eprintln!("Failed to read DASH_CONFIG_FILE ({path}): {err}");
                Value::Null
            }
        },
        _ => Value::Null,
    };

    let r2_cfg: Value = if R2Config::has_credentials() {
        let key = std::env::var("R2_CONFIG_KEY")
            .ok()
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "config.json".into());
        match download_json_from_r2::<Value>(client, &key).await {
            Ok(Some(v)) => v,
            Ok(None) => Value::Null,
            Err(err) => {
                eprintln!("Failed to load config from R2: {err}");
                Value::Null
            }
        }
    } else {
        Value::Null
    };

    merge_config(&[&env_part, &file_cfg, &r2_cfg])
}

pub fn safe_equal(a: &str, b: &str) -> bool {
    let ba = a.as_bytes();
    let bb = b.as_bytes();
    ba.len() == bb.len() && bool::from(ba.ct_eq(bb))
}

fn json_http(status_code: u16, payload: Value) -> Value {
    json!({
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
        },
        "body": payload.to_string(),
    })
}

pub fn check_http_auth(event: &Value, expected_token: &str) -> Option<Value> {
    let http_method = event
        .pointer("/requestContext/http/method")
        .and_then(Value::as_str)?;
    if http_method != "POST" {
        return Some(json_http(
            405,
            json!({ "ok": false, "error": "Method Not Allowed" }),
        ));
    }
    if expected_token.is_empty() {
        return Some(json_http(
            503,
            json!({ "ok": false, "error": "RENDER_TOKEN is not configured" }),
        ));
    }
    let auth_header = event
        .get("headers")
        .and_then(Value::as_object)
        .and_then(|hdrs| {
            hdrs.iter()
                .find(|(k, _)| k.eq_ignore_ascii_case("authorization"))
                .and_then(|(_, v)| v.as_str())
        })
        .unwrap_or("");
    let provided = auth_header
        .split_once(' ')
        .filter(|(scheme, _)| scheme.eq_ignore_ascii_case("bearer"))
        .map(|(_, tok)| tok.trim_start())
        .unwrap_or("");
    if !safe_equal(provided, expected_token) {
        return Some(json_http(
            401,
            json!({ "ok": false, "error": "Unauthorized" }),
        ));
    }
    None
}

pub async fn handle_event(event: &Value, client: &Client) -> Result<Value, String> {
    let is_http = event
        .pointer("/requestContext/http/method")
        .and_then(Value::as_str)
        .is_some();
    let expected_token = std::env::var("RENDER_TOKEN").unwrap_or_default();
    if let Some(auth_err) = check_http_auth(event, &expected_token) {
        return Ok(auth_err);
    }

    let t0 = Instant::now();
    let res: Result<Value, String> = async {
        let cfg = load_config(client).await;
        let (data, source) = get_weather(client, &cfg, true).await?;
        let svg = build_dashboard_svg(&data, &cfg);
        let png = render_svg_to_png(&svg)?;
        let uploaded = upload_to_r2(client, png).await?;
        let elapsed_ms = t0.elapsed().as_millis() as u64;
        let summary = json!({
            "ok": true,
            "place": cfg.location.place,
            "temp": data.current.temp,
            "aqi": data.current.aqi.value,
            "rotate": cfg.display.rotate,
            "source": source,
            "provider": data.provider.as_deref().unwrap_or("unknown"),
            "bucket": uploaded.bucket,
            "key": uploaded.key,
            "bytes": uploaded.bytes,
            "elapsedMs": elapsed_ms,
        });
        println!("{summary}");
        Ok(json_http(200, summary))
    }
    .await;

    match res {
        Ok(resp) => Ok(resp),
        Err(err) => {
            eprintln!("{err}");
            if is_http {
                Ok(json_http(500, json!({ "ok": false, "error": err })))
            } else {
                Err(err)
            }
        }
    }
}

pub async fn run_lambda_runtime(runtime_api: &str, client: &Client) -> Result<(), String> {
    let base = format!("http://{runtime_api}/2018-06-01/runtime/invocation");
    loop {
        let next_resp = client
            .get(format!("{base}/next"))
            .send()
            .await
            .map_err(|e| format!("Lambda runtime /next failed: {e}"))?;
        let req_id = next_resp
            .headers()
            .get("lambda-runtime-aws-request-id")
            .and_then(|v| v.to_str().ok())
            .ok_or("Missing Lambda-Runtime-Aws-Request-Id header")?
            .to_string();
        let event_bytes = next_resp
            .bytes()
            .await
            .map_err(|e| format!("Lambda runtime read event failed: {e}"))?;
        let event: Value = serde_json::from_slice(&event_bytes)
            .map_err(|e| format!("Lambda runtime JSON event error: {e}"))?;

        match handle_event(&event, client).await {
            Ok(out) => {
                let _ = client
                    .post(format!("{base}/{req_id}/response"))
                    .json(&out)
                    .send()
                    .await;
            }
            Err(err) => {
                let _ = client
                    .post(format!("{base}/{req_id}/error"))
                    .json(&json!({ "errorMessage": err, "errorType": "Error" }))
                    .send()
                    .await;
            }
        }
    }
}
