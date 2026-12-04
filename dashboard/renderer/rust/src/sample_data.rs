use crate::config::math_round;
use crate::weather::{AqiInfo, CurrentWeather, DailyForecast, HourlyPoint, WeatherData};

pub fn sample_data() -> WeatherData {
    let mut hourly = Vec::with_capacity(25);
    for i in 0..25_i64 {
        let hour = (9 + i) % 24;
        let raw_temp =
            22.0 + (((hour as f64 - 6.0) / 24.0) * std::f64::consts::PI * 2.0).sin() * 4.5;
        let temp = math_round(raw_temp * 10.0) / 10.0;
        let raw_rain = 15.0
            + ((i as f64 / 24.0) * std::f64::consts::PI * 2.0).cos() * 25.0
            + ((i % 5) * 6) as f64;
        let rain_pct = math_round(raw_rain.clamp(0.0, 90.0));
        let day = if hour < 9 || i >= 15 { "04" } else { "03" };
        hourly.push(HourlyPoint {
            time: format!("2026-12-{day}T{hour:02}:00"),
            hour,
            temp: Some(temp),
            rain_pct,
        });
    }

    WeatherData {
        fetched_at: None,
        provider: None,
        timezone: "Asia/Ho_Chi_Minh".into(),
        units: "metric".into(),
        current: CurrentWeather {
            time: "2026-12-03T09:30".into(),
            temp: Some(24.0),
            feels_like: Some(25.0),
            code: 2,
            is_day: true,
            humidity: Some(72.0),
            wind: Some(11.4),
            wind_unit: "km/h".into(),
            temp_unit: "°C".into(),
            pressure: Some(1016.0),
            visibility_m: Some(9200.0),
            uv: Some(4.5),
            sunrise: Some("2026-12-03T06:18".into()),
            sunset: Some("2026-12-03T17:16".into()),
            aqi: AqiInfo {
                value: "42".into(),
                label: "Good".into(),
                ratio: 0.17,
            },
        },
        hourly,
        daily: vec![
            DailyForecast {
                date: "2026-12-04".into(),
                code: 1,
                max: Some(27.0),
                min: Some(19.0),
            },
            DailyForecast {
                date: "2026-12-05".into(),
                code: 2,
                max: Some(26.0),
                min: Some(18.0),
            },
            DailyForecast {
                date: "2026-12-06".into(),
                code: 61,
                max: Some(23.0),
                min: Some(18.0),
            },
            DailyForecast {
                date: "2026-12-07".into(),
                code: 3,
                max: Some(22.0),
                min: Some(17.0),
            },
            DailyForecast {
                date: "2026-12-08".into(),
                code: 0,
                max: Some(25.0),
                min: Some(17.0),
            },
            DailyForecast {
                date: "2026-12-09".into(),
                code: 2,
                max: Some(26.0),
                min: Some(19.0),
            },
            DailyForecast {
                date: "2026-12-10".into(),
                code: 80,
                max: Some(24.0),
                min: Some(18.0),
            },
        ],
    }
}
