import { DEFAULT_CONFIG, DEFAULT_LABELS, mergeConfig } from "/lib/config.mjs";
import { buildDashboardSvg } from "/lib/svg.mjs";
import { fetchWeatherData } from "/lib/weather.mjs";
import { SAMPLE_DATA } from "/lib/sample-data.mjs";

const TOKEN_STORAGE_KEY = "pf_admin_token";

const SECTION_NAMES = {
  header: "Tiêu đề (Địa điểm & Ngày)",
  hero: "Thời tiết hiện tại & Thông số",
  chart: "Biểu đồ theo giờ",
  forecast: "Dự báo nhiều ngày",
};

const METRIC_NAMES = {
  sunrise: "Bình minh",
  sunset: "Hoàng hôn",
  wind: "Gió",
  humidity: "Độ ẩm",
  pressure: "Áp suất",
  uv: "Chỉ số UV",
  visibility: "Tầm nhìn",
  aqi: "Chất lượng không khí",
};

const FONT_LABELS = {
  updated: "Giờ cập nhật",
  place: "Tên địa điểm",
  date: "Ngày tháng",
  temp: "Nhiệt độ chính",
  tempUnit: "Đơn vị °C/°F",
  feelsLike: "Cảm giác như",
  metricLabel: "Nhãn ô thông số",
  metricValue: "Giá trị ô thông số",
  metricUnit: "Đơn vị ô thông số",
  axis: "Trục biểu đồ",
  tick: "Giờ trục X",
  dayName: "Tên thứ (thẻ ngày)",
  dayTemp: "Nhiệt độ (thẻ ngày)",
};

const THEME_LABELS = {
  background: "Nền ảnh",
  primary: "Chữ chính & đường nhiệt độ",
  secondary: "Chữ phụ & nhãn",
  tertiary: "Chữ mờ & mưa",
  muted: "Giờ cập nhật",
  border: "Viền thẻ & trục đáy",
  divider: "Đường kẻ chia",
  cardFill: "Nền thẻ ngày",
};

// State
let token = localStorage.getItem(TOKEN_STORAGE_KEY) || "";
let cfg = mergeConfig(DEFAULT_CONFIG);
let savedSnapshot = JSON.stringify(cfg);
let weatherData = SAMPLE_DATA;
const weatherCache = new Map();
let previewTimer = null;
let weatherTimer = null;
let pollTimer = null;
let currentImageUrl = null;
let lastKnownUploaded = null;

// Elements
const loginView = document.getElementById("login-view");
const appView = document.getElementById("app-view");
const loginForm = document.getElementById("login-form");
const tokenInput = document.getElementById("token-input");
const loginError = document.getElementById("login-error");

const dirtyBadge = document.getElementById("dirty-badge");
const saveStatus = document.getElementById("save-status");
const btnDiscard = document.getElementById("btn-discard");
const btnReset = document.getElementById("btn-reset");
const btnSave = document.getElementById("btn-save");
const btnSaveRender = document.getElementById("btn-save-render");
const btnLogout = document.getElementById("btn-logout");

const citySearchInput = document.getElementById("city-search");
const btnCitySearch = document.getElementById("btn-city-search");
const cityResultsEl = document.getElementById("city-results");

const fPlace = document.getElementById("f-place");
const fTimezone = document.getElementById("f-timezone");
const fLat = document.getElementById("f-lat");
const fLon = document.getElementById("f-lon");

const fLocale = document.getElementById("f-locale");
const fUnits = document.getElementById("f-units");
const fUse24h = document.getElementById("f-use24h");
const fRotate = document.getElementById("f-rotate");
const fShowUpdatedTime = document.getElementById("f-showUpdatedTime");

const sectionsListEl = document.getElementById("sections-list");
const fHeroShowIcon = document.getElementById("f-hero-showIcon");
const fHeroShowFeelsLike = document.getElementById("f-hero-showFeelsLike");
const fHeroShowMetrics = document.getElementById("f-hero-showMetrics");
const fChartShowRain = document.getElementById("f-chart-showRain");
const fChartHours = document.getElementById("f-chart-hours");
const fForecastDays = document.getElementById("f-forecast-days");

const fLabelFeelsLike = document.getElementById("f-label-feelsLike");
const metricsListEl = document.getElementById("metrics-list");
const fontsGridEl = document.getElementById("fonts-grid");
const themeGridEl = document.getElementById("theme-grid");
const btnGrayscale = document.getElementById("btn-grayscale");

const svgPreviewEl = document.getElementById("svg-preview");
const weatherSourceNote = document.getElementById("weather-source-note");
const btnRefreshStatus = document.getElementById("btn-refresh-status");
const r2StatusText = document.getElementById("r2-status-text");
const r2ImageEl = document.getElementById("r2-image");
const r2ImageEmptyEl = document.getElementById("r2-image-empty");

function setStatus(msg, isError = false) {
  saveStatus.textContent = msg;
  saveStatus.classList.toggle("is-error", isError);
}

function isDirty() {
  return JSON.stringify(mergeConfig(cfg)) !== savedSnapshot;
}

function updateDirtyIndicator() {
  dirtyBadge.hidden = !isDirty();
}

function showLogin(errorMsg = "") {
  stopPolling();
  appView.hidden = true;
  loginView.hidden = false;
  if (errorMsg) {
    loginError.textContent = errorMsg;
    loginError.hidden = false;
  } else {
    loginError.hidden = true;
  }
}

function showApp() {
  loginView.hidden = true;
  appView.hidden = false;
  loginError.hidden = true;
}

async function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set("Authorization", `Bearer ${token}`);
  const res = await fetch(path, { ...options, headers });
  if (res.status === 401) {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    token = "";
    showLogin("Mật khẩu không đúng hoặc phiên đã hết hạn.");
    throw new Error("Unauthorized");
  }
  return res;
}

function renderPreviewNow() {
  const normalized = mergeConfig(cfg);
  svgPreviewEl.innerHTML = buildDashboardSvg(weatherData, normalized);
}

function schedulePreview() {
  updateDirtyIndicator();
  clearTimeout(previewTimer);
  previewTimer = setTimeout(renderPreviewNow, 150);
}

function weatherCacheKey(c) {
  return `${c.location.lat}|${c.location.lon}|${c.location.timezone}|${c.display.units}`;
}

async function refreshWeather(immediate = false) {
  const run = async () => {
    const normalized = mergeConfig(cfg);
    const key = weatherCacheKey(normalized);
    if (weatherCache.has(key)) {
      weatherData = weatherCache.get(key);
      weatherSourceNote.hidden = true;
      renderPreviewNow();
      return;
    }
    try {
      const fresh = await fetchWeatherData({
        lat: normalized.location.lat,
        lon: normalized.location.lon,
        timezone: normalized.location.timezone,
        units: normalized.display.units,
      });
      weatherCache.set(key, fresh);
      weatherData = fresh;
      weatherSourceNote.hidden = true;
    } catch {
      weatherData = SAMPLE_DATA;
      weatherSourceNote.hidden = false;
    }
    renderPreviewNow();
  };

  clearTimeout(weatherTimer);
  if (immediate) {
    await run();
  } else {
    weatherTimer = setTimeout(run, 800);
  }
}

function buildOrderRows(container, list, nameMap, withLabelInputs) {
  container.innerHTML = "";
  const locale = cfg.display.locale === "vi" ? "vi" : "en";
  list.forEach((item, idx) => {
    const row = document.createElement("div");
    row.className = "order-row";

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = item.enabled;
    cb.addEventListener("change", () => {
      item.enabled = cb.checked;
      schedulePreview();
    });

    const title = document.createElement("span");
    title.className = "row-title";
    title.textContent = nameMap[item.id] || item.id;

    row.append(cb, title);

    if (withLabelInputs) {
      const lblInput = document.createElement("input");
      lblInput.type = "text";
      lblInput.maxLength = 80;
      lblInput.className = "row-label-input";
      lblInput.placeholder = DEFAULT_LABELS[locale][item.id] || item.id;
      lblInput.value = cfg.labels[item.id] || "";
      lblInput.addEventListener("input", () => {
        const v = lblInput.value.trim();
        if (v) cfg.labels[item.id] = lblInput.value;
        else delete cfg.labels[item.id];
        schedulePreview();
      });
      row.append(lblInput);
    }

    const moves = document.createElement("div");
    moves.className = "move-btns";

    const upBtn = document.createElement("button");
    upBtn.type = "button";
    upBtn.className = "btn btn-sm";
    upBtn.textContent = "▲";
    upBtn.disabled = idx === 0;
    upBtn.addEventListener("click", () => {
      if (idx === 0) return;
      [list[idx - 1], list[idx]] = [list[idx], list[idx - 1]];
      buildOrderRows(container, list, nameMap, withLabelInputs);
      schedulePreview();
    });

    const downBtn = document.createElement("button");
    downBtn.type = "button";
    downBtn.className = "btn btn-sm";
    downBtn.textContent = "▼";
    downBtn.disabled = idx === list.length - 1;
    downBtn.addEventListener("click", () => {
      if (idx >= list.length - 1) return;
      [list[idx + 1], list[idx]] = [list[idx], list[idx + 1]];
      buildOrderRows(container, list, nameMap, withLabelInputs);
      schedulePreview();
    });

    moves.append(upBtn, downBtn);
    row.append(moves);
    container.append(row);
  });
}

function buildFontsGrid() {
  fontsGridEl.innerHTML = "";
  for (const key of Object.keys(DEFAULT_CONFIG.fontSizes)) {
    const field = document.createElement("div");
    field.className = "field";

    const label = document.createElement("label");
    label.htmlFor = `f-font-${key}`;
    label.textContent = FONT_LABELS[key] || key;

    const input = document.createElement("input");
    input.id = `f-font-${key}`;
    input.type = "number";
    input.min = "8";
    input.max = "300";
    input.step = "1";
    input.value = String(cfg.fontSizes[key]);
    input.addEventListener("input", () => {
      const n = Number(input.value);
      if (Number.isFinite(n)) {
        cfg.fontSizes[key] = n;
        schedulePreview();
      }
    });

    field.append(label, input);
    fontsGridEl.append(field);
  }
}

function buildThemeGrid() {
  themeGridEl.innerHTML = "";
  for (const key of Object.keys(DEFAULT_CONFIG.theme)) {
    const field = document.createElement("div");
    field.className = "field";

    const label = document.createElement("label");
    label.htmlFor = `f-theme-${key}`;
    label.textContent = THEME_LABELS[key] || key;

    const row = document.createElement("div");
    row.className = "color-row";

    const picker = document.createElement("input");
    picker.id = `f-theme-${key}`;
    picker.type = "color";
    picker.value = cfg.theme[key];

    const hexText = document.createElement("span");
    hexText.className = "color-hex";
    hexText.textContent = cfg.theme[key];

    picker.addEventListener("input", () => {
      cfg.theme[key] = picker.value.toUpperCase();
      hexText.textContent = cfg.theme[key];
      schedulePreview();
    });

    row.append(picker, hexText);
    field.append(label, row);
    themeGridEl.append(field);
  }
}

function populateFormFromState() {
  fPlace.value = cfg.location.place;
  fTimezone.value = cfg.location.timezone;
  fLat.value = String(cfg.location.lat);
  fLon.value = String(cfg.location.lon);

  fLocale.value = cfg.display.locale;
  fUnits.value = cfg.display.units;
  fUse24h.value = String(cfg.display.use24h);
  fRotate.value = String(cfg.display.rotate);
  fShowUpdatedTime.checked = cfg.display.showUpdatedTime;

  fHeroShowIcon.checked = cfg.hero.showIcon;
  fHeroShowFeelsLike.checked = cfg.hero.showFeelsLike;
  fHeroShowMetrics.checked = cfg.hero.showMetrics;
  fChartShowRain.checked = cfg.chart.showRain;
  fChartHours.value = String(cfg.chart.hours);
  fForecastDays.value = String(cfg.forecast.days);

  const locale = cfg.display.locale === "vi" ? "vi" : "en";
  fLabelFeelsLike.placeholder = DEFAULT_LABELS[locale].feelsLike;
  fLabelFeelsLike.value = cfg.labels.feelsLike || "";

  buildOrderRows(sectionsListEl, cfg.sections, SECTION_NAMES, false);
  buildOrderRows(metricsListEl, cfg.metrics, METRIC_NAMES, true);
  buildFontsGrid();
  buildThemeGrid();
  updateDirtyIndicator();
}

function bindStaticInputs() {
  fPlace.addEventListener("input", () => {
    cfg.location.place = fPlace.value;
    schedulePreview();
  });
  fTimezone.addEventListener("input", () => {
    cfg.location.timezone = fTimezone.value;
    schedulePreview();
    refreshWeather(false);
  });
  fLat.addEventListener("input", () => {
    const n = Number(fLat.value);
    if (Number.isFinite(n)) {
      cfg.location.lat = n;
      schedulePreview();
      refreshWeather(false);
    }
  });
  fLon.addEventListener("input", () => {
    const n = Number(fLon.value);
    if (Number.isFinite(n)) {
      cfg.location.lon = n;
      schedulePreview();
      refreshWeather(false);
    }
  });

  fLocale.addEventListener("change", () => {
    cfg.display.locale = fLocale.value === "vi" ? "vi" : "en";
    populateFormFromState();
    schedulePreview();
  });
  fUnits.addEventListener("change", () => {
    cfg.display.units = fUnits.value === "imperial" ? "imperial" : "metric";
    schedulePreview();
    refreshWeather(false);
  });
  fUse24h.addEventListener("change", () => {
    cfg.display.use24h = fUse24h.value === "true";
    schedulePreview();
  });
  fRotate.addEventListener("change", () => {
    cfg.display.rotate = Number(fRotate.value);
    schedulePreview();
  });
  fShowUpdatedTime.addEventListener("change", () => {
    cfg.display.showUpdatedTime = fShowUpdatedTime.checked;
    schedulePreview();
  });

  fHeroShowIcon.addEventListener("change", () => {
    cfg.hero.showIcon = fHeroShowIcon.checked;
    schedulePreview();
  });
  fHeroShowFeelsLike.addEventListener("change", () => {
    cfg.hero.showFeelsLike = fHeroShowFeelsLike.checked;
    schedulePreview();
  });
  fHeroShowMetrics.addEventListener("change", () => {
    cfg.hero.showMetrics = fHeroShowMetrics.checked;
    schedulePreview();
  });
  fChartShowRain.addEventListener("change", () => {
    cfg.chart.showRain = fChartShowRain.checked;
    schedulePreview();
  });
  fChartHours.addEventListener("change", () => {
    cfg.chart.hours = Number(fChartHours.value);
    schedulePreview();
  });
  fForecastDays.addEventListener("input", () => {
    const n = Number(fForecastDays.value);
    if (Number.isFinite(n)) {
      cfg.forecast.days = n;
      schedulePreview();
    }
  });

  fLabelFeelsLike.addEventListener("input", () => {
    const v = fLabelFeelsLike.value.trim();
    if (v) cfg.labels.feelsLike = fLabelFeelsLike.value;
    else delete cfg.labels.feelsLike;
    schedulePreview();
  });
}

function toGrayHex(hex) {
  const m = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(hex);
  if (!m) return hex;
  const r = parseInt(m[1], 16);
  const g = parseInt(m[2], 16);
  const b = parseInt(m[3], 16);
  const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  const h = Math.max(0, Math.min(255, lum)).toString(16).padStart(2, "0").toUpperCase();
  return `#${h}${h}${h}`;
}

btnGrayscale.addEventListener("click", () => {
  for (const key of Object.keys(cfg.theme)) {
    cfg.theme[key] = toGrayHex(cfg.theme[key]);
  }
  buildThemeGrid();
  schedulePreview();
});

async function searchCities() {
  const q = citySearchInput.value.trim();
  if (!q) return;
  cityResultsEl.hidden = true;
  cityResultsEl.innerHTML = "";
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=5&language=vi&format=json`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const list = data.results || [];
    if (list.length === 0) {
      const li = document.createElement("li");
      const msg = document.createElement("button");
      msg.type = "button";
      msg.disabled = true;
      msg.textContent = "Không tìm thấy địa điểm phù hợp.";
      li.append(msg);
      cityResultsEl.append(li);
      cityResultsEl.hidden = false;
      return;
    }
    for (const item of list) {
      const placeStr = item.country ? `${item.name}, ${item.country}` : item.name;
      const detail = [item.admin1, item.country, item.timezone].filter(Boolean).join(" · ");
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = `${placeStr} (${detail})`;
      btn.addEventListener("click", () => {
        cfg.location.place = placeStr.slice(0, 80);
        cfg.location.lat = Number(item.latitude.toFixed(4));
        cfg.location.lon = Number(item.longitude.toFixed(4));
        if (item.timezone) cfg.location.timezone = item.timezone;
        cityResultsEl.hidden = true;
        populateFormFromState();
        renderPreviewNow();
        refreshWeather(true);
      });
      li.append(btn);
      cityResultsEl.append(li);
    }
    cityResultsEl.hidden = false;
  } catch (err) {
    setStatus(`Lỗi tìm thành phố: ${err.message}`, true);
  }
}

btnCitySearch.addEventListener("click", searchCities);
citySearchInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    searchCities();
  }
});

async function refreshR2Status(fetchImage = true) {
  try {
    const res = await apiFetch("/api/status");
    const status = await res.json();
    if (!res.ok) {
      r2StatusText.textContent = status.error || "Không đọc được trạng thái R2.";
      return null;
    }

    lastKnownUploaded = status.image?.uploaded || null;
    if (status.image) {
      const dt = new Date(status.image.uploaded).toLocaleString("vi-VN");
      const kb = (status.image.size / 1024).toFixed(1);
      r2StatusText.textContent = `Cập nhật lúc ${dt} (${kb} KB)`;
    } else {
      r2StatusText.textContent = "Chưa có ảnh dashboard trên R2.";
    }

    if (!status.dispatchConfigured) {
      btnSaveRender.disabled = true;
      btnSaveRender.title = "Thiếu cấu hình render backend (LAMBDA_RENDER_URL hoặc GH_DISPATCH_TOKEN) trên Worker";
    } else {
      btnSaveRender.disabled = false;
      btnSaveRender.title = "";
    }

    if (fetchImage) {
      if (status.image) {
        const imgRes = await apiFetch(`/api/dashboard.png?t=${Date.now()}`);
        if (imgRes.ok) {
          const blob = await imgRes.blob();
          if (currentImageUrl) URL.revokeObjectURL(currentImageUrl);
          currentImageUrl = URL.createObjectURL(blob);
          r2ImageEl.src = currentImageUrl;
          r2ImageEl.hidden = false;
          r2ImageEmptyEl.hidden = true;
        }
      } else {
        r2ImageEl.hidden = true;
        r2ImageEmptyEl.hidden = false;
      }
    }
    return status;
  } catch {
    return null;
  }
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function startPollingForRender(prevUploaded) {
  stopPolling();
  let attempts = 0;
  const maxAttempts = 24; // 24 * 10s = 4 phút

  pollTimer = setInterval(async () => {
    attempts += 1;
    const st = await refreshR2Status(false);
    const nextUploaded = st?.image?.uploaded || null;
    if (nextUploaded && nextUploaded !== prevUploaded) {
      stopPolling();
      await refreshR2Status(true);
      setStatus("Đã vẽ lại xong và cập nhật ảnh trên R2!");
      return;
    }
    if (attempts >= maxAttempts) {
      stopPolling();
      setStatus("Đã gửi lệnh vẽ lại; vui lòng bấm Làm mới sau ít phút.");
    }
  }, 10000);
}

async function saveConfig() {
  const payload = mergeConfig(cfg);
  const res = await apiFetch("/api/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  cfg = mergeConfig(data.config);
  savedSnapshot = JSON.stringify(cfg);
  populateFormFromState();
  renderPreviewNow();
  return cfg;
}

btnSave.addEventListener("click", async () => {
  setStatus("Đang lưu...");
  try {
    await saveConfig();
    setStatus("Đã lưu cấu hình lên R2.");
  } catch (err) {
    if (err.message !== "Unauthorized") setStatus(`Lỗi lưu: ${err.message}`, true);
  }
});

btnSaveRender.addEventListener("click", async () => {
  setStatus("Đang lưu cấu hình...");
  try {
    const prevUploaded = lastKnownUploaded;
    await saveConfig();
    setStatus("Đang gửi lệnh vẽ lại...");
    const res = await apiFetch("/api/render", { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(data.message || data.error || `HTTP ${res.status}`);
    }
    if (data.completed) {
      stopPolling();
      await refreshR2Status(true);
      setStatus("Đã vẽ lại xong và cập nhật ảnh trên R2!");
    } else {
      setStatus("Đã kích hoạt vẽ lại, đang chờ ảnh mới (~30–60 giây)...");
      startPollingForRender(prevUploaded);
    }
  } catch (err) {
    if (err.message !== "Unauthorized") setStatus(`Lỗi vẽ lại: ${err.message}`, true);
  }
});

btnReset.addEventListener("click", () => {
  cfg = mergeConfig(DEFAULT_CONFIG);
  populateFormFromState();
  renderPreviewNow();
  refreshWeather(true);
  setStatus("Đã đặt về mặc định (chưa lưu).");
});

btnDiscard.addEventListener("click", async () => {
  setStatus("Đang tải lại bản đã lưu...");
  await loadFromServer();
  setStatus("Đã huỷ các thay đổi chưa lưu.");
});

btnRefreshStatus.addEventListener("click", () => {
  refreshR2Status(true);
});

btnLogout.addEventListener("click", () => {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  token = "";
  showLogin();
});

async function loadFromServer() {
  const res = await apiFetch("/api/config");
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  cfg = mergeConfig(data.config);
  savedSnapshot = JSON.stringify(cfg);
  populateFormFromState();
  await refreshWeather(true);
}

async function initSession() {
  if (!token) {
    showLogin();
    return;
  }
  try {
    await loadFromServer();
    showApp();
    setStatus("");
    await refreshR2Status(true);
  } catch (err) {
    if (err.message !== "Unauthorized") {
      showLogin(err.message);
    }
  }
}

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const entered = tokenInput.value.trim();
  if (!entered) return;
  token = entered;
  localStorage.setItem(TOKEN_STORAGE_KEY, token);
  tokenInput.value = "";
  await initSession();
});

window.addEventListener("beforeunload", (e) => {
  if (token && isDirty()) {
    e.preventDefault();
    e.returnValue = "";
  }
});

bindStaticInputs();
initSession();
