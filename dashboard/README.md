# PokeFrame Custom Weather Dashboard (GitHub Actions + Cloudflare R2 + Worker — \$0/tháng)

Kiến trúc **miễn phí 100%** (chỉ cần tài khoản **GitHub** + **Cloudflare Free**, không cần thẻ/tài khoản AWS), kết hợp tốc độ tải siêu nhanh (~50–150 ms tại Việt Nam):

```
Cloudflare Worker Cron Trigger (phút :28, :58 — 05:28–22:58 giờ VN, <1 ms CPU)
  ──► GitHub API workflow_dispatch (không bao giờ bị khóa 60 ngày)
        ──► GitHub Actions: Open-Meteo + @resvg/resvg-wasm (~220 ms)
              └──► Upload dashboard.png (1448×1072, ~150 KB) ──► Cloudflare R2 (Free, $0 egress)
                                                                      ▲
BOOX Poke 3 (Get URL) ──► Cloudflare Worker Free (<1 ms CPU, kiểm tra ?token=)
```

- **Chi phí thực tế: \$0/tháng**
  - GitHub Actions: không giới hạn ở repo public; ~1.080 phút/tháng ở repo private (nằm gọn trong 2.000 phút Free Tier).
  - Cloudflare R2 Free: 10 GB lưu trữ, 0 phí băng thông.
  - Cloudflare Worker Free: 100.000 request/ngày, chỉ đọc từ R2 nên tốn < 1 ms CPU.

---

## 1. Xem trước ảnh ngay trên máy tính

```bash
cd dashboard/renderer
npm install
npm run preview
# Mở dashboard/renderer/preview.png để xem kết quả
```

Tuỳ chỉnh nhanh khi thử local:
```bash
DASH_PLACE="Đà Nẵng, Việt Nam" DASH_LAT=16.0544 DASH_LON=108.2022 DASH_LOCALE=vi npm run preview
```

---

## 2. Thiết lập GitHub Secrets & Variables (chỉ làm 1 lần)

Vào repo GitHub → **Settings → Secrets and variables → Actions**:

### A. Tab **Secrets** (bắt buộc)

| Tên Secret | Cách lấy trên Cloudflare Dashboard |
|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | Trang chính **Workers & Pages** hoặc **R2** → cột phải **Account ID** |
| `CLOUDFLARE_API_TOKEN` | **My Profile → API Tokens → Create Token** → chọn template **Edit Cloudflare Workers** (cần thêm quyền **Workers R2 Storage: Edit** để Action tự tạo bucket) |
| `R2_ACCESS_KEY_ID` | **R2 → Manage R2 API Tokens → Create API Token** (quyền *Object Read & Write*) → **Access Key ID** |
| `R2_SECRET_ACCESS_KEY` | Cùng màn hình tạo R2 API Token ở trên → **Secret Access Key** |
| `DASH_TOKEN` *(khuyên dùng)* | Chuỗi mật khẩu tuỳ bạn đặt (vd. `my-secret-123`) để bảo vệ URL ảnh |
| `ADMIN_TOKEN` *(bắt buộc cho `/admin`)* | Mật khẩu đăng nhập trang chỉnh sửa web `/admin/` (nếu chưa đặt sẽ tạm dùng `DASH_TOKEN`) |
| `GH_DISPATCH_TOKEN` | GitHub **Fine-grained Personal Access Token** (chỉ chọn repo này, quyền **Actions: Read and write**) để Cloudflare Worker Cron tự kích hoạt `render-dashboard.yml` mỗi 30 phút |

### B. Tab **Variables** (tuỳ chọn — có sẵn mặc định cho Hà Nội)

| Tên Variable | Mặc định | Ghi chú |
|---|---|---|
| `DASH_PLACE` | `Hà Nội, Việt Nam` | Tên địa điểm hiện ở tiêu đề |
| `DASH_LAT` | `21.0285` | Vĩ độ |
| `DASH_LON` | `105.8542` | Kinh độ |
| `DASH_TIMEZONE` | `Asia/Ho_Chi_Minh` | Múi giờ IANA |
| `DASH_UNITS` | `metric` | `metric` (°C, km/h, km) hoặc `imperial` (°F, mph, mi) |
| `DASH_LOCALE` | `en` | `en` hoặc `vi` |
| `DASH_24H` | `false` | `true` = 24h (`13:00`), `false` = 12h (`1 PM`) |
| `DASH_ROTATE` | `0` | `0` = ngang `1448×1072`; `90` hoặc `270` = xoay sẵn `1072×1448` cho panel Poke 3 |
| `R2_BUCKET` | `pokeframe-dashboard` | Tên R2 bucket (nếu đổi, sửa khớp trong `dashboard/worker/wrangler.toml`) |
| `R2_OBJECT_KEY` | `dashboard.png` | Tên file lưu trong R2 |

---

## 3. Chạy 2 GitHub Actions để kích hoạt

Vào tab **Actions** trên GitHub:

1. Chạy **`Deploy Cloudflare Worker (R2)`** (`Run workflow`):
   - Tự tạo bucket `pokeframe-dashboard`, deploy Worker và đồng bộ secret `DASH_TOKEN`.
   - Mở log bước deploy để lấy URL Worker dạng:
     `https://pokeframe-dashboard.<subdomain>.workers.dev`
2. Chạy **`Render Weather Dashboard to R2`** (`Run workflow`):
   - Tự vẽ ảnh PNG mới nhất và đẩy lên R2. Từ đây về sau, Action tự chạy định kỳ mỗi 30 phút (05:28–22:58 giờ VN).
3. Mở thử trình duyệt:
   `https://pokeframe-dashboard.<subdomain>.workers.dev/dashboard.png?token=<DASH_TOKEN>`

---

## 4. Cài đặt trên PokeFrame (BOOX Poke 3)

Mở `http://<ip-poke3>:8080` khi máy đang ở chế độ cài đặt:

1. **Chế độ hiển thị:** `Ảnh dashboard từ URL`
2. **URL ảnh:** `https://pokeframe-dashboard.<subdomain>.workers.dev/dashboard.png?token=<DASH_TOKEN>`
3. **Xoay ảnh ngang cho to:**
   - Tích chọn nếu `DASH_ROTATE=0` (ảnh `1448×1072`).
   - Bỏ tích nếu `DASH_ROTATE=90` hoặc `270` (xoay sẵn `1072×1448` theo đúng chiều đế).
4. **Tối ưu hiển thị e-ink:**
   - **Tương phản:** `1.0`
   - **Gamma:** `1.0`
   - **Dithering:** bỏ tích (hoặc tích nếu muốn dải xám vùng nhiệt độ mịn hơn)
5. Nhấn **Lưu cài đặt**.

---

## 5. Trang chỉnh sửa giao diện (`/admin`)

Thay vì sửa code hay GitHub Variables thủ công, bạn có thể chỉnh sửa trực tiếp trên trình duyệt:

- **URL:** `https://pokeframe-dashboard.<subdomain>.workers.dev/admin/`
- **Mật khẩu đăng nhập:** giá trị `ADMIN_TOKEN` trong GitHub Secrets (được đồng bộ lên Worker khi chạy `Deploy Cloudflare Worker (R2)`).
- **Tính năng:**
  - Tìm thành phố (Open-Meteo) hoặc nhập toạ độ/múi giờ thủ công.
  - Chọn ngôn ngữ (`en`/`vi`), đơn vị, 12/24h, xoay khung (`0°`/`90°`/`270°`), bật/tắt giờ cập nhật.
  - Bật/tắt và đổi thứ tự 4 khối chính (`header`, `hero`, `chart`, `forecast`) và 8 ô thông số.
  - Đổi tên nhãn chữ, cỡ chữ, bảng màu (hoặc chuyển nhanh sang thang xám) kèm **xem trước trực tiếp** dùng chung mã vẽ SVG với renderer.
- **Cách lưu & áp dụng:**
  - Bấm **Lưu** → ghi cấu hình vào `config.json` trên R2; lần chạy định kỳ tiếp theo của GitHub Actions sẽ tự dùng cấu hình này.
  - Bấm **Lưu & vẽ lại ngay** → lưu `config.json` lên R2 và kích hoạt ngay workflow `Render Weather Dashboard to R2` (chờ ~30–60 giây để ảnh mới xuất hiện).
- **Thứ tự ưu tiên cấu hình:** Cấu hình lưu trên web (`config.json` trên R2) **ưu tiên cao hơn** `DASH_CONFIG_FILE` và các GitHub Variables (`DASH_PLACE`, `DASH_LAT`, ...).

### Chạy thử Worker & trang `/admin` trên máy tính (local)

Tạo file `dashboard/worker/.dev.vars` (đã được `.gitignore` bỏ qua) với nội dung:

```ini
ADMIN_TOKEN=test
```

Sau đó chạy:

```bash
cd dashboard/worker
npm install
npx wrangler dev
```

Mở `http://localhost:8787/admin/` và đăng nhập bằng `test`.

---

## (Tuỳ chọn) Dùng AWS Lambda thay cho GitHub Actions Cron

GitHub Actions cron đôi khi có thể trễ vài phút vào giờ cao điểm. Nếu bạn muốn lịch chạy chuẩn từng phút trên AWS Free Tier, repo vẫn có sẵn [renderer/template.yaml](renderer/template.yaml) (AWS SAM — EventBridge Scheduler + Lambda `arm64` → upload lên cùng bucket Cloudflare R2):

```bash
cd dashboard/renderer
sam build && sam deploy --guided
```
