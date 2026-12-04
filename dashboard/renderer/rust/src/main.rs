mod config;
mod icons;
mod lambda;
mod r2;
mod render;
mod sample_data;
mod selftest;
mod svg;
mod weather;
mod weather_source;

use crate::config::Config;
use crate::lambda::{load_config, run_lambda_runtime};
use crate::r2::upload_to_r2;
use crate::render::render_svg_to_png;
use crate::sample_data::sample_data;
use crate::selftest::{dump_svg_matrix_json, run_selftest};
use crate::svg::build_dashboard_svg;
use crate::weather_source::get_weather;
use reqwest::Client;
use std::path::PathBuf;
use std::time::Instant;

fn resolve_out_dir(args: &[String]) -> PathBuf {
    for i in 0..args.len() {
        if args[i] == "--out-dir"
            && let Some(dir) = args.get(i + 1)
        {
            return PathBuf::from(dir);
        }
    }
    if PathBuf::from("../package.json").exists() && PathBuf::from("../fonts").exists() {
        PathBuf::from("..")
    } else {
        PathBuf::from(".")
    }
}

fn run_bench() -> Result<(), String> {
    let data = sample_data();
    let cfg = Config::default();
    // Warm up font cache
    let warmup_svg = build_dashboard_svg(&data, &cfg);
    let _ = render_svg_to_png(&warmup_svg)?;

    let runs = 20u32;
    let mut svg_us = Vec::with_capacity(runs as usize);
    let mut png_ms = Vec::with_capacity(runs as usize);
    let mut png_len = 0usize;
    for _ in 0..runs {
        let t0 = Instant::now();
        let svg = build_dashboard_svg(&data, &cfg);
        let t1 = Instant::now();
        let png = render_svg_to_png(&svg)?;
        let t2 = Instant::now();
        svg_us.push((t1 - t0).as_secs_f64() * 1_000_000.0);
        png_ms.push((t2 - t1).as_secs_f64() * 1000.0);
        png_len = png.len();
    }
    let avg_svg_us = svg_us.iter().sum::<f64>() / f64::from(runs);
    let avg_png_ms = png_ms.iter().sum::<f64>() / f64::from(runs);
    let min_png_ms = png_ms.iter().copied().fold(f64::INFINITY, f64::min);
    println!(
        "Native Rust bench ({runs} runs, {png_len} bytes): svg={avg_svg_us:.1} us, resvg_png avg={avg_png_ms:.2} ms (min={min_png_ms:.2} ms), total avg={:.2} ms",
        avg_svg_us / 1000.0 + avg_png_ms
    );
    Ok(())
}

async fn async_main() -> Result<(), String> {
    let client = Client::builder()
        .pool_idle_timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| format!("HTTP client init failed: {e}"))?;

    if let Ok(runtime_api) = std::env::var("AWS_LAMBDA_RUNTIME_API")
        && !runtime_api.is_empty()
    {
        return run_lambda_runtime(&runtime_api, &client).await;
    }

    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "--check") {
        let msg = run_selftest()?;
        println!("{msg}");
        return Ok(());
    }
    if args.iter().any(|a| a == "--dump-svg-matrix") {
        let json = dump_svg_matrix_json()?;
        println!("{json}");
        return Ok(());
    }
    if args.iter().any(|a| a == "--bench") {
        return run_bench();
    }

    let should_upload = args.iter().any(|a| a == "--upload");
    let use_sample = args.iter().any(|a| a == "--sample");
    let out_dir = resolve_out_dir(&args);

    let cfg = load_config(&client).await;
    let t0 = Instant::now();
    let (data, source) = if use_sample {
        (sample_data(), "sample")
    } else {
        println!(
            "Fetching weather for {} ({}, {})...",
            cfg.location.place, cfg.location.lat, cfg.location.lon
        );
        let use_r2 = should_upload && r2::R2Config::has_credentials();
        get_weather(&client, &cfg, use_r2).await?
    };

    let t1 = Instant::now();
    let svg = build_dashboard_svg(&data, &cfg);
    let t2 = Instant::now();
    let png = render_svg_to_png(&svg)?;
    let t3 = Instant::now();

    let svg_path = out_dir.join("preview.svg");
    let png_path = out_dir.join("preview.png");
    std::fs::write(&svg_path, svg.as_bytes()).map_err(|e| format!("Write svg failed: {e}"))?;
    std::fs::write(&png_path, &png).map_err(|e| format!("Write png failed: {e}"))?;

    println!(
        "Rendered preview.png ({:.1} KB) — fetch: {}ms, svg: {:.2}ms, png: {}ms, source: {source}{}",
        png.len() as f64 / 1024.0,
        (t1 - t0).as_millis(),
        (t2 - t1).as_secs_f64() * 1000.0,
        (t3 - t2).as_millis(),
        data.provider
            .as_deref()
            .map(|p| format!(" ({p})"))
            .unwrap_or_default()
    );

    if should_upload {
        let res = upload_to_r2(&client, png).await?;
        println!(
            "Uploaded to R2 bucket={} key={} ({} bytes)",
            res.bucket, res.key, res.bytes
        );
    }

    Ok(())
}

#[tokio::main]
async fn main() {
    if let Err(err) = async_main().await {
        eprintln!("Error: {err}");
        std::process::exit(1);
    }
}
