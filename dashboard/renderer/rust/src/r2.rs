use chrono::{DateTime, Utc};
use hmac::{Hmac, Mac};
use reqwest::Client;
use serde::Serialize;
use serde::de::DeserializeOwned;
use sha2::{Digest, Sha256};

type HmacSha256 = Hmac<Sha256>;

#[derive(Debug, Clone)]
pub struct R2Config {
    pub account_id: String,
    pub access_key_id: String,
    pub secret_access_key: String,
    pub bucket: String,
}

impl R2Config {
    pub fn from_env() -> Result<Self, String> {
        let account_id = std::env::var("R2_ACCOUNT_ID").unwrap_or_default();
        let access_key_id = std::env::var("R2_ACCESS_KEY_ID").unwrap_or_default();
        let secret_access_key = std::env::var("R2_SECRET_ACCESS_KEY").unwrap_or_default();
        if account_id.is_empty() || access_key_id.is_empty() || secret_access_key.is_empty() {
            return Err(
                "Missing R2 credentials (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY)"
                    .into(),
            );
        }
        let bucket = std::env::var("R2_BUCKET")
            .ok()
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "pokeframe-dashboard".into());
        Ok(Self {
            account_id,
            access_key_id,
            secret_access_key,
            bucket,
        })
    }

    pub fn has_credentials() -> bool {
        Self::from_env().is_ok()
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct UploadResult {
    pub bucket: String,
    pub key: String,
    pub bytes: usize,
}

fn sha256_hex(data: &[u8]) -> String {
    hex::encode(Sha256::digest(data))
}

fn hmac_sha256(key: &[u8], msg: &[u8]) -> Result<Vec<u8>, String> {
    let mut mac = HmacSha256::new_from_slice(key).map_err(|e| format!("HMAC init error: {e}"))?;
    mac.update(msg);
    Ok(mac.finalize().into_bytes().to_vec())
}

fn uri_encode_path(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for b in path.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~' | b'/') {
            out.push(b as char);
        } else {
            out.push('%');
            out.push_str(&format!("{b:02X}"));
        }
    }
    out
}

pub fn sign_s3_headers(
    method: &str,
    host: &str,
    canonical_uri: &str,
    extra_headers: &[(&str, &str)],
    payload: &[u8],
    cfg: &R2Config,
    now: DateTime<Utc>,
) -> Result<(String, String, String), String> {
    let amz_date = now.format("%Y%m%dT%H%M%SZ").to_string();
    let date_stamp = now.format("%Y%m%d").to_string();
    let payload_hash = sha256_hex(payload);

    let mut headers: Vec<(&str, String)> = Vec::with_capacity(extra_headers.len() + 3);
    headers.push(("host", host.to_string()));
    headers.push(("x-amz-content-sha256", payload_hash.clone()));
    headers.push(("x-amz-date", amz_date.clone()));
    for &(k, v) in extra_headers {
        headers.push((k, v.trim().to_string()));
    }
    headers.sort_by(|a, b| a.0.cmp(b.0));

    let mut canonical_headers = String::new();
    let mut signed_headers_list = Vec::with_capacity(headers.len());
    for (k, v) in &headers {
        canonical_headers.push_str(k);
        canonical_headers.push(':');
        canonical_headers.push_str(v);
        canonical_headers.push('\n');
        signed_headers_list.push(*k);
    }
    let signed_headers = signed_headers_list.join(";");

    let canonical_request = format!(
        "{method}\n{canonical_uri}\n\n{canonical_headers}\n{signed_headers}\n{payload_hash}"
    );
    let credential_scope = format!("{date_stamp}/auto/s3/aws4_request");
    let string_to_sign = format!(
        "AWS4-HMAC-SHA256\n{amz_date}\n{credential_scope}\n{}",
        sha256_hex(canonical_request.as_bytes())
    );

    let k_date = hmac_sha256(
        format!("AWS4{}", cfg.secret_access_key).as_bytes(),
        date_stamp.as_bytes(),
    )?;
    let k_region = hmac_sha256(&k_date, b"auto")?;
    let k_service = hmac_sha256(&k_region, b"s3")?;
    let k_signing = hmac_sha256(&k_service, b"aws4_request")?;
    let signature = hex::encode(hmac_sha256(&k_signing, string_to_sign.as_bytes())?);

    let authorization = format!(
        "AWS4-HMAC-SHA256 Credential={}/{credential_scope}, SignedHeaders={signed_headers}, Signature={signature}",
        cfg.access_key_id
    );
    Ok((amz_date, payload_hash, authorization))
}

async fn put_object(
    client: &Client,
    cfg: &R2Config,
    key: &str,
    body: Vec<u8>,
    content_type: &str,
) -> Result<(), String> {
    let host = format!("{}.r2.cloudflarestorage.com", cfg.account_id);
    let canonical_uri =
        uri_encode_path(&format!("/{}/{}", cfg.bucket, key.trim_start_matches('/')));
    let url = format!("https://{host}{canonical_uri}");
    let (amz_date, payload_hash, auth) = sign_s3_headers(
        "PUT",
        &host,
        &canonical_uri,
        &[
            ("cache-control", "no-store"),
            ("content-type", content_type),
        ],
        &body,
        cfg,
        Utc::now(),
    )?;

    let resp = client
        .put(&url)
        .header("Host", &host)
        .header("Content-Type", content_type)
        .header("Cache-Control", "no-store")
        .header("x-amz-date", &amz_date)
        .header("x-amz-content-sha256", &payload_hash)
        .header("Authorization", &auth)
        .body(body)
        .send()
        .await
        .map_err(|e| format!("R2 PUT {key} request failed: {e}"))?;

    let status = resp.status();
    if !status.is_success() {
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("R2 PUT {key} HTTP {}: {text}", status.as_u16()));
    }
    Ok(())
}

pub async fn upload_to_r2(client: &Client, png_bytes: Vec<u8>) -> Result<UploadResult, String> {
    let cfg = R2Config::from_env()?;
    let key = std::env::var("R2_OBJECT_KEY")
        .ok()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "dashboard.png".into());
    let len = png_bytes.len();
    put_object(client, &cfg, &key, png_bytes, "image/png").await?;
    Ok(UploadResult {
        bucket: cfg.bucket,
        key,
        bytes: len,
    })
}

pub async fn upload_json_to_r2<T: Serialize>(
    client: &Client,
    key: &str,
    obj: &T,
) -> Result<(), String> {
    let cfg = R2Config::from_env()?;
    let body = serde_json::to_vec(obj).map_err(|e| format!("JSON serialize error: {e}"))?;
    put_object(client, &cfg, key, body, "application/json").await
}

pub async fn download_json_from_r2<T: DeserializeOwned>(
    client: &Client,
    key: &str,
) -> Result<Option<T>, String> {
    let cfg = R2Config::from_env()?;
    let host = format!("{}.r2.cloudflarestorage.com", cfg.account_id);
    let canonical_uri =
        uri_encode_path(&format!("/{}/{}", cfg.bucket, key.trim_start_matches('/')));
    let url = format!("https://{host}{canonical_uri}");
    let (amz_date, payload_hash, auth) =
        sign_s3_headers("GET", &host, &canonical_uri, &[], &[], &cfg, Utc::now())?;

    let resp = client
        .get(&url)
        .header("Host", &host)
        .header("x-amz-date", &amz_date)
        .header("x-amz-content-sha256", &payload_hash)
        .header("Authorization", &auth)
        .send()
        .await
        .map_err(|e| format!("R2 GET {key} request failed: {e}"))?;

    let status = resp.status();
    if status.as_u16() == 404 {
        return Ok(None);
    }
    if !status.is_success() {
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("R2 GET {key} HTTP {}: {text}", status.as_u16()));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("R2 GET {key} body error: {e}"))?;
    let parsed = serde_json::from_slice::<T>(&bytes)
        .map_err(|e| format!("R2 GET {key} JSON parse error: {e}"))?;
    Ok(Some(parsed))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn sigv4_signing_is_deterministic_and_well_formed() {
        let cfg = R2Config {
            account_id: "acct123".into(),
            access_key_id: "AKIDEXAMPLE".into(),
            secret_access_key: "SECRETEXAMPLE".into(),
            bucket: "pokeframe-dashboard".into(),
        };
        let dt = Utc.with_ymd_and_hms(2026, 12, 5, 1, 2, 3).unwrap();
        let (date, hash, auth) = sign_s3_headers(
            "PUT",
            "acct123.r2.cloudflarestorage.com",
            "/pokeframe-dashboard/dashboard.png",
            &[("cache-control", "no-store"), ("content-type", "image/png")],
            b"png-bytes",
            &cfg,
            dt,
        )
        .expect("sigv4 ok");

        assert_eq!(date, "20261205T010203Z");
        assert_eq!(hash.len(), 64);
        assert!(
            auth.starts_with(
                "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20261205/auto/s3/aws4_request"
            )
        );
        assert!(auth.contains(
            "SignedHeaders=cache-control;content-type;host;x-amz-content-sha256;x-amz-date"
        ));
    }
}
