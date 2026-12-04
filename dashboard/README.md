# PokeFrame Custom Weather Dashboard (AWS Lambda + Cloudflare R2 + Worker — \$0/tháng)

Kiến trúc chạy trên **AWS Free Tier** (Lambda `arm64` ở `ap-southeast-1` + EventBridge Scheduler) kết hợp **Cloudflare R2 + Worker Free** để tải ảnh siêu nhanh (~50–150 ms tại Việt Nam):

```
EventBridge Scheduler (phút :28, :58 — 05:28–22:58 giờ VN)
  ──► AWS Lambda (`provided.al2023` arm64, binary Rust thuần): Open-Meteo (dự phòng MET Norway + R2 cache) + `resvg` native
        └──► Upload dashboard.png (1448×1072, ~118 KB) ──► Cloudflare R2 (Free, $0 egress)
                                                              ▲
BOOX Poke 3 (Get URL) ──► Cloudflare Worker Free (<1 ms CPU, kiểm tra ?token=)
Trang /admin ("Lưu & vẽ lại ngay") ──► Worker ──► POST Lambda Function URL (Bearer LAMBDA_RENDER_TOKEN)
```

- **Chi phí thực tế: \$0/tháng**
  - AWS Lambda Free Tier: 1.000.000 request & 400.000 GB-giây/tháng (~1.080 lần chạy/tháng × 512 MB × 3s chỉ dùng < 0,5% Free Tier).
  - EventBridge Scheduler: 14.000.000 lần kích hoạt miễn phí/tháng.
  - Cloudflare R2 Free: 10 GB lưu trữ, 0 phí băng thông.
  - Cloudflare Worker Free: 100.000 request/ngày, chỉ đọc từ R2 nên tốn < 1 ms CPU.

---

## 1. Xem trước ảnh ngay trên máy tính

Renderer chính là binary Rust thuần (`dashboard/renderer/rust`, nhúng sẵn font Inter và `resvg` native):

```bash
cd dashboard/renderer/rust
cargo run --release -- --check     # chạy self-test offline
cargo run --release                # lấy thời tiết live -> xuất dashboard/renderer/preview.png
cargo run --release -- --sample    # thử nhanh offline bằng SAMPLE_DATA
cargo run --release -- --bench     # đo tốc độ dựng SVG + PNG bằng resvg native
# Mở dashboard/renderer/preview.png để xem kết quả
```

Tuỳ chỉnh nhanh khi thử local:
```bash
DASH_PLACE="Đà Nẵng, Việt Nam" DASH_LAT=16.0544 DASH_LON=108.2022 DASH_LOCALE=vi cargo run --release
```

*(Các module `dashboard/renderer/src/*.mjs` vẫn được giữ để phục vụ xem trước SVG trực tiếp trên trang `/admin/` của Cloudflare Worker.)*

---

## 2. Thiết lập GitHub Secrets & Variables (chỉ làm 1 lần)

Vào repo GitHub → **Settings → Secrets and variables → Actions**:

### A. Tab **Secrets** (bắt buộc)

| Tên Secret | Cách lấy / Giá trị |
|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | Trang chính **Workers & Pages** hoặc **R2** → cột phải **Account ID** |
| `CLOUDFLARE_API_TOKEN` | **My Profile → API Tokens → Create Token** → chọn template **Edit Cloudflare Workers** (thêm quyền **Workers R2 Storage: Edit** để tự tạo bucket) |
| `R2_ACCESS_KEY_ID` | **R2 → Manage R2 API Tokens → Create API Token** (quyền *Object Read & Write*) → **Access Key ID** |
| `R2_SECRET_ACCESS_KEY` | Cùng màn hình tạo R2 API Token ở trên → **Secret Access Key** |
| `AWS_ACCESS_KEY_ID` | IAM User trên AWS có quyền deploy SAM (CloudFormation, S3, Lambda, IAM, EventBridge Scheduler) → **Access Key ID** |
| `AWS_SECRET_ACCESS_KEY` | **Secret Access Key** của IAM User ở trên |
| `LAMBDA_RENDER_TOKEN` | Chuỗi bí mật ngẫu nhiên (vd. `openssl rand -hex 24`) để Worker xác thực khi gọi Lambda Function URL |
| `LAMBDA_RENDER_URL` | Output `RenderFunctionUrl` in ra sau lần chạy đầu workflow **`Deploy AWS Lambda Renderer (SAM)`** |
| `DASH_TOKEN` *(khuyên dùng)* | Chuỗi mật khẩu tuỳ bạn đặt (vd. `my-secret-123`) để bảo vệ URL ảnh |
| `ADMIN_TOKEN` *(bắt buộc cho `/admin`)* | Mật khẩu đăng nhập trang chỉnh sửa web `/admin/` (nếu chưa đặt sẽ tạm dùng `DASH_TOKEN`) |

### B. Tab **Variables** (tuỳ chọn — có sẵn mặc định cho Hà Nội & Singapore)

| Tên Variable | Mặc định | Ghi chú |
|---|---|---|
| `AWS_REGION` | `ap-southeast-1` | Region deploy Lambda (Singapore, gần VN và tránh dải IP Azure US) |
| `AWS_STACK_NAME` | `pokeframe-weather-renderer` | Tên stack CloudFormation/SAM |
| `WEATHER_PROVIDER` | `auto` | `auto` (Open-Meteo, lỗi tự sang MET Norway), `open-meteo`, hoặc `met-no` |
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

## 3. Deploy bằng GitHub Actions (3 bước)

Vào tab **Actions** trên GitHub:

1. Chạy **`Deploy AWS Lambda Renderer (SAM)`** (`Run workflow`):
   - Build & deploy Lambda + EventBridge Scheduler lên `ap-southeast-1`.
   - Mở log bước `Print RenderFunctionUrl` và copy URL dạng `https://xxxx.lambda-url.ap-southeast-1.on.aws/`.
2. Thêm Secret **`LAMBDA_RENDER_URL`** bằng URL vừa copy ở bước 1.
3. Chạy **`Deploy Cloudflare Worker (R2)`** (`Run workflow`):
   - Tự tạo bucket `pokeframe-dashboard`, deploy Worker và đồng bộ `DASH_TOKEN`, `ADMIN_TOKEN`, `LAMBDA_RENDER_URL`, `LAMBDA_RENDER_TOKEN`.
   - Mở trang `/admin/` rồi bấm **Lưu & vẽ lại ngay** để tạo ngay ảnh đầu tiên lên R2.
   - Kiểm tra URL ảnh: `https://pokeframe-dashboard.<subdomain>.workers.dev/dashboard.png?token=<DASH_TOKEN>`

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
  - Bấm **Lưu** → ghi cấu hình vào `config.json` trên R2; lần chạy định kỳ tiếp theo của AWS Lambda (EventBridge Scheduler) sẽ tự dùng cấu hình này.
  - Bấm **Lưu & vẽ lại ngay** → lưu `config.json` lên R2 và gọi thẳng AWS Lambda Function URL để render & cập nhật ảnh mới ngay lập tức (thường chỉ mất ~1–3 giây).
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

## 6. Nguồn thời tiết & cơ chế dự phòng 3 lớp

Ở chế độ mặc định `WEATHER_PROVIDER=auto`, renderer xử lý theo thứ tự 3 lớp để dashboard luôn cập nhật ổn định:

1. **Open-Meteo (`api.open-meteo.com`)** *(ưu tiên — fail-fast 2×7s)*: có đủ **Visibility**, **%** xác suất mưa gốc và **UV** đã tính độ che phủ mây.
2. **MET Norway (`api.met.no`)** *(tự chuyển nếu Open-Meteo lỗi hoặc bị chặn IP)*: có đủ nhiệt độ, `Feels Like`, độ ẩm, gió, áp suất, bình minh/hoàng hôn và dự báo 7 ngày; **AQI** vẫn lấy song song từ `air-quality-api.open-meteo.com`. Khác biệt nhỏ: `Visibility` hiện `—`, `%` mưa trên biểu đồ được ước lượng từ lượng mưa (`mm/giờ`), và UV là `clear_sky`.
3. **Cache R2 (`weather-cache.json`, tối đa 6 giờ)**: nếu cả 2 API đều lỗi, renderer tự lấy lại dữ liệu hợp lệ gần nhất cùng toạ độ/đơn vị/múi giờ từ R2 để vẫn xuất ảnh và ghi cảnh báo.

### Chuyển từ nhánh `main` (GitHub Actions) sang `feat/aws-lambda` (AWS Lambda)

1. Merge nhánh `feat/aws-lambda` vào `main` rồi push lên GitHub.
2. Thêm các GitHub Secrets: `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, và `LAMBDA_RENDER_TOKEN` (chuỗi bí mật tự tạo).
3. Chạy workflow **`Deploy AWS Lambda Renderer (SAM)`**, copy `RenderFunctionUrl` từ log đưa vào GitHub Secret **`LAMBDA_RENDER_URL`**.
4. Chạy lại workflow **`Deploy Cloudflare Worker (R2)`** để Worker đồng bộ URL/token mới cho trang `/admin/`.

---

## Deploy thủ công AWS Lambda từ máy tính (tuỳ chọn)

Nếu bạn đã cài `cargo-lambda`, AWS CLI và AWS SAM CLI trên máy tính:

```bash
cd dashboard/renderer/rust && cargo lambda build --release --arm64
cd .. && sam deploy --template-file template.yaml --guided
```
Sau khi deploy xong, copy output `RenderFunctionUrl` đưa vào secret `LAMBDA_RENDER_URL` của Cloudflare Worker (trên GitHub Actions hoặc qua `npx wrangler secret put LAMBDA_RENDER_URL`).
