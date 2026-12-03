export const SAMPLE_DATA = {
  timezone: "Asia/Ho_Chi_Minh",
  units: "metric",
  current: {
    time: "2026-12-03T09:30",
    temp: 24,
    feelsLike: 25,
    code: 2,
    isDay: true,
    humidity: 72,
    wind: 11.4,
    windUnit: "km/h",
    tempUnit: "°C",
    pressure: 1016,
    visibilityM: 9200,
    uv: 4.5,
    sunrise: "2026-12-03T06:18",
    sunset: "2026-12-03T17:16",
    aqi: { value: "42", label: "Good", ratio: 0.17 },
  },
  hourly: Array.from({ length: 25 }, (_, i) => {
    const hour = (9 + i) % 24;
    const temp = Number((22 + Math.sin(((hour - 6) / 24) * Math.PI * 2) * 4.5).toFixed(1));
    const rainPct = Math.round(Math.max(0, Math.min(90, 15 + Math.cos((i / 24) * Math.PI * 2) * 25 + (i % 5) * 6)));
    return {
      time: `2026-12-${hour < 9 || i >= 15 ? "04" : "03"}T${String(hour).padStart(2, "0")}:00`,
      hour,
      temp,
      rainPct,
    };
  }),
  daily: [
    { date: "2026-12-04", code: 1, max: 27, min: 19 },
    { date: "2026-12-05", code: 2, max: 26, min: 18 },
    { date: "2026-12-06", code: 61, max: 23, min: 18 },
    { date: "2026-12-07", code: 3, max: 22, min: 17 },
    { date: "2026-12-08", code: 0, max: 25, min: 17 },
    { date: "2026-12-09", code: 2, max: 26, min: 19 },
    { date: "2026-12-10", code: 80, max: 24, min: 18 },
  ],
};
