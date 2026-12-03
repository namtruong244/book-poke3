# PokeFrame – khung tranh e-ink để bàn từ BOOX Poke 3

Biến máy đọc sách **Onyx BOOX Poke 3** thành **dashboard / khung ảnh e-ink để bàn chạy pin**: vỏ in 3D (CAD tham số) và app điều khiển chạy trên máy. App thức định kỳ để cập nhật thời tiết, lịch và ghi chú, rồi ngủ sâu để tiết kiệm pin.

```
boox-poke3/
├── cad/
│   ├── pokeframe.py        # CAD tham số (FreeCAD script) – sửa thông số rồi chạy lại
│   ├── render_preview.py   # render ảnh xem trước
│   └── out/                # STEP + STL + FCStd + params.json + preview.png
├── dashboard/
│   ├── renderer/           # Render SVG/PNG thời tiết (Open-Meteo / MET Norway -> R2) + SAM template
│   └── worker/             # Cloudflare Worker phục vụ ảnh R2 & trang chỉnh sửa /admin
├── firmware/android/       # App Android "PokeFrame" (Kotlin) chạy trên Poke 3
├── firmware/dashboard_mock.png  # mô phỏng giao diện dashboard
├── tools/push_photos.py    # đồng bộ thư mục ảnh từ máy tính lên khung
└── tools/magisk/           # script Magisk service.d (tắt cảm ứng)
```

---

## 1. Nghiên cứu nhanh

### Thông số Poke 3 dùng cho thiết kế

| Hạng mục | Giá trị | Ghi chú |
|---|---|---|
| Kích thước | 153 × 107 × 6.8 mm, 150 g | theo trang ONYX |
| Màn hình | 6" E Ink Carta, 1072 × 1448, 300 ppi, 16 mức xám | vùng hiển thị ≈ 90.8 × 122.6 mm |
| Hệ điều hành | Android 10 | Snapdragon 636, 2 GB RAM, 32 GB |
| Pin | 1500 mAh | |
| Cổng | USB-C ở cạnh dưới, nút nguồn ở cạnh trên | vị trí chính xác cần đo |

### Vì sao "firmware" là một app Android thay vì ROM tự viết

| Phương án | Đánh giá |
|---|---|
| **A. App kiosk trên firmware gốc + root Magisk** ✅ | Giữ nguyên ROM ONYX, chỉ patch `boot` để có `su`. Gỡ app và flash lại boot gốc là về máy đọc sách. **Đã chọn.** Không root thì chỉ chạy được chế độ cắm điện, vì FW 3.5 chặn app bật panel khi đang ngủ (xem mục 3). |
| B. Tự viết / flash ROM | ONYX không công bố mã nguồn driver EPD → rủi ro "brick" cao, không đáng. |
| C. Thêm vi điều khiển (ESP32…) | Không cần: Poke 3 đã có Wi-Fi, CPU và cảm ứng. Chỉ hợp lý nếu muốn nút bấm vật lý. |

### Những vấn đề riêng của e-ink và cách app xử lý

- **Bóng mờ (ghosting / lưu hình)** khi đổi ảnh → mỗi lần cập nhật đều full refresh bằng waveform **GC** của panel. App gọi thẳng API ẩn có sẵn trong framework ONYX FW 3.5 (tìm bằng `dexdump framework.jar`): `View.applyGCOnce()` rồi `android.onyx.ViewUpdateHelper.fullRefreshScreen(view)`. Hai API này bị Android chặn (hidden API blacklist), nên app tự mở khoá bằng meta-reflection `VMRuntime.setHiddenApiExemptions`. Nếu không gọi được thì dùng Onyx SDK (nếu đóng gói), cuối cùng mới "nháy đen → trắng → ảnh". Log: `EPD: … applyGCOnce=true fullRefreshScreen=true`.
- **Chỉ 16 mức xám** → ảnh được chuyển xám, tăng tương phản/gamma, rồi **dithering Floyd–Steinberg** xuống 16 mức để chuyển sắc mượt, không bị "dải màu".
- **Đúng độ phân giải**: ảnh được xoay theo EXIF, cắt/co đúng 1072 × 1448 rồi cache lại (PNG) để lần sau không xử lý lại.
- **Điện năng**: e-ink giữ ảnh không tốn điện; cái tốn là Android thức. Vì vậy app chạy theo **chu kỳ thức–ngủ**: thức vài giây để cập nhật rồi ngủ sâu, màn chờ "Transparent" của BOOX giữ nguyên hình (xem mục 3).

---

## 2. Phần cứng (CAD)

![preview](cad/out/preview.png)

Gồm 3 chi tiết in 3D:

| File | Mô tả | Kích thước |
|---|---|---|
| `frame_front.stl` | Khung trước kiểu passe-partout: cửa sổ vát 45° che đúng vùng hiển thị, hốc chứa máy, hốc cho đầu cắm USB-C chữ L, lỗ chọc nút nguồn | 133.8 × 185.5 × 12.3 mm |
| `frame_back.stl` | Nắp lưng lọt lòng, 4 vít M3 đầu côn, lỗ thoát cáp | 127.4 × 179.1 × 2.5 mm |
| `stand.stl` | Đế nghiêng 15°, rãnh đỡ khung, khe + rãnh đáy đi cáp ra sau, hốc chân cao su | 96 × 60 × 24 mm |

### Sửa thông số & xuất lại

Mở [cad/pokeframe.py](cad/pokeframe.py), sửa phần THÔNG SỐ, rồi:

```bash
FreeCADCmd cad/pokeframe.py          # xuất STEP/STL/FCStd vào cad/out/
FreeCADCmd cad/render_preview.py     # (tuỳ chọn) ảnh xem trước
```

Script tự kiểm tra hình học (solid hợp lệ, khung không va chạm đế, đủ lề cho vít).

> ⚠️ **Đo máy thật trước khi in bản cuối.** Các thông số `[ĐO LẠI]` là ước lượng: viền trên màn hình (`BEZEL_TOP` = 9 mm), vị trí cổng USB-C (`USB_OFFSET_X`), vị trí nút nguồn (`PWR_FROM_RIGHT`). Nên in thử trước một miếng mỏng (cắt bớt chiều dày) để kiểm tra cửa sổ khớp vùng hiển thị.

### In 3D

| | Khung trước | Nắp lưng | Đế |
|---|---|---|---|
| Hướng in | úp mặt trước xuống bàn (STL đã xoay sẵn) | phẳng | đáy xuống |
| Vật liệu | PLA/PETG mờ (đen/trắng/màu gỗ) | PLA | PLA/PETG |
| Layer / infill | 0.2 mm / 20 % | 0.2 mm / 20 % | 0.2 mm / 25 % |
| Support | không cần (vát 45°; hốc USB là bridge ngắn) | không | không |

### Vật tư (BOM)

| SL | Món |
|---|---|
| 1 | BOOX Poke 3 |
| 4 | Vít M3 × 8 đầu côn (hoặc M3 × 6 + heat-set insert M3 – đổi `SCREW_PILOT_D = 4.0`) |
| 1 | Cáp USB-C **đầu bẻ góc 90° (L, bẻ lên/xuống)**, dài 1–2 m |
| 1 | Củ sạc USB 5 V ≥ 1 A |
| ~ | Mút xốp dán 1 mm (lưng máy) để ép máy sát mặt khung |
| 4 | Chân cao su Ø10 × 1 mm |

### Lắp ráp

1. Dán mút 1 mm lên lưng máy (tránh lỗ loa/nhãn).
2. Úp khung trước xuống, đặt máy vào hốc (màn hình hướng xuống, cổng USB-C về phía hốc dưới).
3. Cắm cáp USB-C chữ L, luồn cáp qua lỗ trên nắp lưng.
4. Đậy nắp lưng, bắt 4 vít M3.
5. Cắm khung vào rãnh của đế, kéo cáp qua khe sau và rãnh dưới đáy đế.

---

## 3. Phần mềm điều khiển (app PokeFrame)

![dashboard](firmware/dashboard_mock.png)

*Bản mô phỏng layout (vẽ bằng Python theo đúng toạ độ trong `DashboardRenderer.kt`); ảnh thật do app vẽ trên máy. Chữ trên dashboard là tiếng Anh, font Inter (hỗ trợ dấu tiếng Việt cho tên địa điểm và việc cần làm).*

### Ba chế độ hiển thị

| Chế độ | Nội dung |
|---|---|
| **Dashboard** (mặc định) | Ngày tháng, thời tiết hiện tại và 12 giờ / 3 ngày tới ([Open-Meteo](https://open-meteo.com), không cần API key), lịch từ URL iCal (Google/iCloud/Outlook), ghi chú, % pin |
| **Dashboard ngang** (`layout=landscape`) | 1448×1072. Bên trái là ngày tháng và thời tiết (hiện tại, 12 giờ, 5 ngày tới); bên phải là **việc cần làm**, sửa trên trang web (việc đã xong bị gạch và dồn xuống cuối). App vẽ ngang rồi xoay 90°/270° lên panel, tuỳ chiều đặt máy (`landscapeRotation`) |
| Khung ảnh | Ảnh của bạn, xử lý cho e-ink (xám 16 mức, dithering) |
| Ảnh từ URL | Tải một ảnh PNG/JPEG do máy khác vẽ sẵn (Home Assistant, server riêng…), muốn hiển thị gì cũng được |

### Chạy pin: chu kỳ thức → cập nhật → ngủ (cần root)

```
        ┌──── ngủ sâu: SoC ngủ, BOOX tự bật chế độ máy bay (Wi-Fi tắt), màn chờ Transparent giữ dashboard ────┐
        ▼                                                                                                     │
 setAlarmClock(action "onyx_pokeframe.WAKE.OnyxAlarmReceiver") ──► WakeReceiver (CPU thức, giữ wake lock)    │
   ──► su: input keyevent WAKEUP + am start FrameActivity     (hệ thống tự bật lại Wi-Fi, 0,5–4 s)            │
   ──► chờ mạng (≤ 20 s, thử lại DNS) ──► tải thời tiết + lịch (có cache) ──► vẽ 1072×1448 ──► full refresh   │
   ──► hẹn lần thức tới ──► su: input keyevent SLEEP ─────────────────────────────────────────────────────────┘
```

- Mặc định cập nhật **30 phút/lần**, canh theo mốc :00/:30 (bản release tối thiểu 15 phút, bản debug 2 phút để thử). **Giờ yên lặng** (mặc định 23h–6h) thì ngủ một mạch tới sáng.
- **Đo thực tế (2026-12-02, rút cáp, chu kỳ 30 phút):** mỗi lần thức mất khoảng 13–15 giây. Một đêm *trước* bản sửa lỗi thức hai lần hao 3% trong 5,3 giờ (~0,57%/giờ, khoảng 7 ngày). Lúc đó mỗi lần thức kéo dài 75–120 giây, nên sau khi sửa pin sẽ lâu hơn. Con số mới cần đo thêm.
- **Bấm nút nguồn** (hoặc nhấn giữ màn hình nếu còn cảm ứng) → *chế độ cài đặt* (mặc định 5 phút): Wi-Fi + web server bật, hiện địa chỉ IP. Hết giờ thì máy tự vẽ lại rồi ngủ. Chạm một lần không vào chế độ cài đặt, để cảm ứng chập chờn không đánh thức máy.
- Khi cắm điện thường trực có thể chọn *"Cắm điện – luôn thức"* (`powerMode=always`) để cập nhật dày hơn. Chế độ này không cần root.

#### Vì sao phải root

Firmware 3.5 của BOOX sửa AlarmManager/PowerManager, nên app thường **không thể** vẽ lại màn hình khi máy đang ngủ:

| Rào cản | Hiện tượng | Cách vượt qua |
|---|---|---|
| `OnyxAlarmHelper.isAllowToSetAlarm` lọc báo thức. Khi ngủ, `cleanDenyRetainAlarm` xoá báo thức của app lạ | log `***** Do not allow` | Đặt action bắt đầu bằng `onyx_` **và** kết thúc bằng `OnyxAlarmReceiver`, vd. `onyx_pokeframe.WAKE.OnyxAlarmReceiver` (không cần root) |
| Báo thức chỉ đánh thức CPU, panel vẫn `Display Power: state=OFF`. `ACQUIRE_CAUSES_WAKEUP`, `setTurnScreenOn`, full-screen intent đều bị bỏ qua | Activity "resume" nhưng màn không đổi | **Root:** `su -c "input keyevent 224"` (WAKEUP) bật được panel |
| Mở Activity từ nền bị chặn (lỗi -88) | không mở được màn | `am start` chạy qua su |
| Wake lock chỉ hợp lệ với danh sách (package, tag) cố định của ONYX | máy vẫn ngủ sau `screen_off_timeout` | Tự gọi `input keyevent 223` (SLEEP) ngay sau khi vẽ |
| DreamService: khi ngủ, BOOX dùng `custom_doze_component` = `com.onyx/.common.dream.OnyxDaydreamService` | màn chờ của app không bao giờ chạy | Bỏ hướng này (mã `PokeDreamService` vẫn còn trong repo) |

### ⚠️ Cài đặt bắt buộc trên BOOX

1. **Màn chờ "trong suốt"**: *Ứng dụng → Màn hình chờ → Kiểu màn hình khoá → Màn hình chờ trong suốt*, thanh phủ = *Không*. Nếu không đặt, mỗi lần ngủ BOOX sẽ vẽ ảnh màn chờ đè lên dashboard.
2. **Không đóng băng app**: tắt *Tự đóng băng app mới cài*, rồi đặt PokeFrame là *Không đóng băng*.
3. **Tự tắt nguồn: Không bao giờ.** Máy tắt nguồn thì không còn báo thức.
4. Quyền su cho PokeFrame (xem mục root bên dưới). Quyền *quản trị thiết bị* (`lockNow`) giờ chỉ là phương án dự phòng.
5. Tuỳ chọn: E-Ink Center cho PokeFrame để chế độ HD/Normal, tắt đèn nền.

### Root Poke 3 (FW 3.5) bằng Magisk

> ⚠️ Flash boot có rủi ro brick. Trên máy dùng cho dự án này, bootloader **đã mở sẵn** (`ro.boot.flash.locked=0`, `verifiedbootstate=orange`, fastboot báo `unlocked: yes`), nên **không bị xoá dữ liệu**. Nếu máy bạn còn khoá thì mở khoá sẽ xoá sạch máy. Luôn giữ lại `boot.img` gốc.

Thông tin máy đã root: build `ONYX/Poke3/Poke3:10/2023-12-12_23-45_3.5_4687b1901/12699:user/dev-keys`, Snapdragon 636 (fastboot báo `sdm660`), dạng *legacy system-as-root*, boot ramdisk rỗng (`RAMDISK_SZ=0`).

1. **Lấy firmware đúng bản đang chạy.** Firmware là file `update.upx`, lấy từ JSON kiểm tra cập nhật của BOOX (bản 12699: md5 `729099b8ab981a2b2f4a3d29af22b0db`). Đối chiếu `getprop ro.build.fingerprint` với firmware trước khi dùng.
2. **Giải mã** bằng [Hagb/decryptBooxUpdateUpx](https://github.com/Hagb/decryptBooxUpdateUpx). Khoá Poke3 có sẵn trong `BooxKeys.csv`:
   ```sh
   python DeBooxUpx.py Poke3 update.upx update.zip
   unzip update.zip boot.img          # boot.img nằm thẳng trong zip
   ```
3. **Patch ngay trên máy** bằng script CLI của Magisk v27.0, không cần mở app hay chạm màn hình. Lấy `libmagiskboot.so`, `libmagiskinit.so`, `libmagisk64.so` (trong `lib/arm64-v8a/`, đổi tên bỏ `lib`/`.so`), `boot_patch.sh`, `util_functions.sh` và `stub.apk` (trong `assets/`) từ `Magisk-v27.0.apk`, rồi:
   ```sh
   adb push magiskboot magiskinit magisk64 boot_patch.sh util_functions.sh stub.apk boot.img /data/local/tmp/pf/
   adb shell "cd /data/local/tmp/pf && chmod 755 magisk* && \
     KEEPVERITY=false KEEPFORCEENCRYPT=false LEGACYSAR=true ASH_STANDALONE=1 sh boot_patch.sh boot.img"
   adb pull /data/local/tmp/pf/new-boot.img
   ```
   **Bắt buộc `LEGACYSAR=true`**, để Magisk đổi `skip_initramfs` → `want_initramfs` trong kernel. Thiếu cờ này thì máy vẫn khởi động bình thường nhưng **không có root**. Patch lại phải dùng thư mục sạch và `boot.img` gốc, nếu không sẽ gặp lỗi *"Magisk patched boot image detected"*.
4. **Thử trước, flash sau:**
   ```sh
   adb reboot bootloader
   fastboot boot  /đường/dẫn/tuyệt/đối/new-boot.img   # chỉ khởi động tạm, kiểm tra: adb shell su -c id
   fastboot flash boot /đường/dẫn/tuyệt/đối/new-boot.img && fastboot reboot
   ```
   (fastboot trên macOS báo *"cannot load"* nếu dùng đường dẫn tương đối.)
5. **Cài app Magisk** (`adb install Magisk-v27.0.apk`). Nếu Magisk báo *environment incomplete* (thư mục `/data/adb/magisk` trống, `service.d` không chạy), chép các binary từ thư mục lib của app Magisk vào `/data/adb/magisk/` bằng su.
6. **Cấp su không cần hộp thoại** (vì cảm ứng hỏng/tắt):
   ```sh
   UIDPF=$(adb shell dumpsys package dev.pokeframe | grep -m1 -oE 'userId=[0-9]+' | cut -d= -f2)
   adb shell su -c "magisk --sqlite 'REPLACE INTO policies (uid,policy,until,logging,notification) VALUES ($UIDPF,2,0,0,0)'"
   ```
   Lần đầu chạy `su` từ `adb shell` (uid 2000) sẽ hiện hộp hỏi trên máy, cần chạm *Cho phép* một lần. Cách khác là ghi chính sách cho uid 2000 bằng cùng câu lệnh trên. Gỡ cài đặt app rồi cài lại thì uid có thể đổi, khi đó phải cấp lại.

**Khôi phục:** `fastboot flash boot boot.img` (bản gốc) là mất root, máy về như cũ.

#### Gỡ app thừa (tuỳ chọn)

`pm disable` / `pm disable-user` **không bền** trên FW 3.5: mỗi lần khởi động, ONYX đặt lại trạng thái app. [tools/magisk/debloat.sh](tools/magisk/debloat.sh) vì vậy tạo module Magisk `pokeframe_debloat`. Module dùng các thư mục `.replace` để che APK theo kiểu systemless, phân vùng `/system` không bị sửa.
```sh
adb push tools/magisk/debloat.sh /data/local/tmp/
adb shell su -c "sh /data/local/tmp/debloat.sh install" && adb reboot   # che 29 app
adb shell su -c "sh /data/local/tmp/debloat.sh remove"  && adb reboot   # khôi phục
```
Danh sách gồm: đồng bộ đám mây, EasyTransfer, Mail, App Store, cửa hàng sách, từ điển, máy tính, nút nổi, bàn phím Kime, bộ app SimpleMobileTools, trình duyệt, Email, các dịch vụ in, ANT, và phần setup/sync/TTS của Google. RAM đã dùng giảm từ khoảng 1,13 GB xuống khoảng 0,95 GB, và các dịch vụ nền đó không còn chạy mỗi lần máy thức.

⚠️ **Không che `com.onyx.kreader`**: launcher `com.onyx` cần provider `com.onyx.content.database.ContentProvider` nằm trong đó, thiếu thì crash ngay khi khởi động. Muốn che thêm app nào thì kiểm tra provider của nó trước bằng `aapt dump xmltree … | grep authorities`.

#### Tắt hẳn cảm ứng (tuỳ chọn)

Cảm ứng của máy này bị loạn (tự chạm ma), nên [tools/magisk/disable-touch.sh](tools/magisk/disable-touch.sh) được cài vào `/data/adb/service.d/`. Script giữ IRQ của driver `fts_ts` luôn bị khoá, kể cả sau khi máy ngủ/thức (`/sys/onyx_misc/captp_disable` không có tác dụng).
```sh
adb push tools/magisk/disable-touch.sh /data/local/tmp/
adb shell su -c "cp /data/local/tmp/disable-touch.sh /data/adb/service.d/ && chmod 755 /data/adb/service.d/disable-touch.sh"
adb shell su -c "touch /data/adb/pokeframe_touch_on"   # bật lại cảm ứng (~5 s); xoá file để tắt lại
```

#### Giới hạn sạc khi cắm điện 24/7

[tools/magisk/charge-limit.sh](tools/magisk/charge-limit.sh) (cài vào `/data/adb/service.d/`) giữ pin trong khoảng 30–80 %: pin ≥ 80 % thì ngắt nguồn vào bằng `battery/input_suspend=1` (máy chạy bằng pin), pin ≤ 30 % thì cho sạc lại. Rút cáp lúc đang ngắt thì script trả `input_suspend=0`. Lúc đang sạc, script giữ wakelock nhân để ngắt đúng 80 % (nếu máy ngủ sâu, vòng lặp đứng và có thể sạc quá ngưỡng); khi đã ngắt sạc thì nhả wakelock.

```sh
adb push tools/magisk/charge-limit.sh /data/local/tmp/
adb shell su -c "cp /data/local/tmp/charge-limit.sh /data/adb/service.d/ && chmod 755 /data/adb/service.d/charge-limit.sh"
# đổi ngưỡng (áp dụng trong ~20 s):  echo "STOP=80 START=30" > /data/adb/pokeframe_charge.conf
# tắt giới hạn, sạc tới 100 %:        touch /data/adb/pokeframe_charge_off
# nhật ký:                            cat /data/adb/pokeframe_charge.log
```

### Build & cài đặt

Toolchain cài bằng [mise](https://mise.jdx.dev) (`mise.toml`: Temurin 17, Gradle 8.9, Android SDK):

```sh
mise install
cd firmware/android && mise exec -- ./gradlew assembleDebug
mise exec -- adb install -r app/build/outputs/apk/debug/app-debug.apk
mise exec -- adb shell su -c "input keyevent 224; am start -n dev.pokeframe/.FrameActivity"
```

Lần đầu chạy, app sẽ vẽ dashboard, vào chế độ cài đặt, hết giờ thì ngủ và tự hẹn báo thức. Bật **USB debugging** trên Poke 3: *Cài đặt → Giới thiệu → chạm 7 lần vào số hiệu bản dựng → Tuỳ chọn nhà phát triển → Gỡ lỗi USB*.

`targetSdk = 28` là cố ý, vì Android 10 không cho app nhắm SDK ≥ 29 bật/tắt Wi-Fi. Thực tế trên FW 3.5 thì BOOX đã tự bật **chế độ máy bay** khi ngủ (`airplane_mode_on=1`) và hệ thống tự bật lại Wi-Fi lúc thức. Vì vậy Wi-Fi luôn tắt khi ngủ, app không cần (và lúc đó cũng không được phép) tự bật/tắt.

Theo dõi khi gỡ lỗi: `adb logcat -v time PokeFrame:V '*:S'`. Ảnh vừa vẽ được lưu ở `/data/data/dev.pokeframe/files/last.png`.

(Tuỳ chọn) Để dùng full refresh GC của Onyx, bỏ comment `onyxsdk-device` và `hiddenapibypass` trong [app/build.gradle.kts](firmware/android/app/build.gradle.kts). Không có SDK thì app dùng cách nháy đen-trắng.

### Cài đặt qua web

Trong lúc máy ở chế độ cài đặt, mở `http://<ip>:8080` trên điện thoại/máy tính cùng Wi-Fi:
- chọn chế độ, chu kỳ cập nhật, giờ yên lặng, chạy pin / cắm điện;
- tìm thành phố (tự điền toạ độ), dán URL lịch iCal, viết ghi chú;
- chọn bố cục dọc/ngang; thêm, đánh dấu xong, sắp xếp và xoá **việc cần làm** (bấm *Lưu & cập nhật khung* để vẽ lại ngay);
- xem trước đúng ảnh đang hiển thị trên khung;
- tải ảnh lên (chế độ khung ảnh), hoặc chạy `python3 tools/push_photos.py http://<ip>:8080 ~/Pictures/khung --sync`.

### API

| Method | Path | |
|---|---|---|
| GET | `/api/status` | chế độ, pin, lần cập nhật cuối / kế tiếp, quyền đã cấp, lỗi gần nhất |
| GET | `/api/preview.png` | ảnh đang hiển thị |
| GET/POST | `/api/config` | cấu hình JSON |
| POST | `/api/update`, `/api/next`, `/api/prev`, `/api/refresh`, `/api/show/{name}` | điều khiển |
| GET / PUT / DELETE | `/api/photos[/{name}]` | quản lý ảnh |

Có PIN thì gửi header `X-Pin`. Server chỉ dùng trong LAN, **không mở ra Internet**. Khi máy ngủ thì server không trả lời.

### Dashboard thời tiết trên Cloud (AWS Lambda / GitHub Actions + Cloudflare R2)

Ngoài phần tự vẽ dashboard ngay trên app Android, repo có sẵn hệ thống render ảnh dashboard thời tiết từ xa (`1448×1072` grayscale PNG) để Poke 3 tải trực tiếp qua chế độ **Ảnh từ URL**:

- **Renderer (`dashboard/renderer`)**: lấy dữ liệu thời tiết từ **Open-Meteo** (tự động chuyển sang **MET Norway `api.met.no`** khi Open-Meteo timeout/lỗi, kèm **cache 6 giờ** `weather-cache.json` trên R2 và AQI từ Open-Meteo), vẽ SVG → PNG bằng `@resvg/resvg-wasm` và upload lên **Cloudflare R2**.
- **Chạy định kỳ**: mặc định trên nhánh này dùng **AWS Lambda (`arm64`, `ap-southeast-1`) + EventBridge Scheduler** (phút `:28`/`:58`, `05:28–22:58` giờ VN) để tránh việc dải IP Azure US của GitHub Actions bị `api.open-meteo.com` drop kết nối; vẫn giữ workflow GitHub Actions chạy tay dự phòng.
- **Cloudflare Worker (`dashboard/worker`)**: phục vụ ảnh `/dashboard.png?token=...` siêu nhanh từ R2 và trang chỉnh sửa giao diện trực quan `/admin/` (nút *Lưu & vẽ lại ngay* gọi thẳng AWS Lambda Function URL).

Xem chi tiết cài đặt, GitHub Secrets và hướng dẫn deploy tại [dashboard/README.md](dashboard/README.md).

---

## 4. Hạn chế đã biết / việc cần làm

- **Chế độ chạy pin cần root.** Không root thì chỉ có thể dùng chế độ cắm điện, luôn thức.
- Cập nhật firmware BOOX qua OTA sẽ ghi đè boot (mất root), và có thể đổi cơ chế lọc báo thức. Trên máy này đã tắt OTA: `su -c "pm disable com.onyx.android.onyxotaservice"` và đặt `ota_auto_check_key=false` trong `/data/data/com.onyx/shared_prefs/com.onyx_preferences.xml`. Muốn bật lại thì chạy `pm enable` cho gói đó.
- Vỏ CAD hiện thiết kế cho máy đặt dọc. Dùng dashboard ngang thì cần đổi chân đế/khe đặt.
- Thời gian chạy pin sau bản sửa lỗi thức hai lần chưa được đo lại.
- Bộ đọc iCal hỗ trợ các trường hợp phổ biến (sự kiện cả ngày, TZID, RRULE DAILY/WEEKLY+BYDAY/MONTHLY/YEARLY, COUNT, UNTIL, EXDATE, lần lặp bị sửa). Chưa hỗ trợ BYDAY có số thứ tự (vd. "thứ Hai đầu tiên của tháng").
- Kích thước viền màn hình, vị trí USB-C và nút nguồn trong CAD vẫn là ước lượng → cần đo và in thử.
- Ý tưởng mở rộng: tỉ giá/chứng khoán, việc cần làm (Todoist/Google Tasks), cảm biến Home Assistant, lịch âm.

## Nguồn tham khảo

- [ONYX BOOX Poke 3 – trang chính thức](https://onyxboox.com/boox_poke3)
- [Liliputing – Poke3 Android 10 eReader](https://liliputing.com/2020/10/190-onyx-boox-poke3-is-an-android-10-ereader-with-usb-c.html)
- [MobileRead Wiki – BOOX Poke3](https://wiki.mobileread.com/wiki/BOOX_Poke3)
- [Onyx SDK – EPD rendering (tài liệu không chính thức)](https://progressive-kiwi.github.io/onyx-inking-unofficial-docs/epd-rendering.html)
- [EpdController reference (không chính thức)](https://progressive-kiwi.github.io/onyx-inking-unofficial-docs/reference/epdcontroller.html)
- [BOOX Help – Screensaver](https://help.boox.com/hc/en-us/articles/10701146091284-Screensaver) · [Screensavers (Transparent)](https://help.boox.com/hc/en-us/articles/8569260546196-Screensavers)
- [The eBook Reader – màn chờ trong suốt trên BOOX](https://blog.the-ebook-reader.com/2020/12/15/e-ink-ereaders-the-best-screensaver-is-no-screensaver/)
- [Open-Meteo API](https://open-meteo.com/en/docs)
- [MET Norway Weather API](https://api.met.no/weatherapi/locationforecast/2.0/documentation) – nguồn thời tiết dự phòng miễn phí (CC BY 4.0)
- [Inter](https://rsms.me/inter/) (SIL Open Font License, `assets/fonts/`) – font của dashboard
- [Hagb/decryptBooxUpdateUpx](https://github.com/Hagb/decryptBooxUpdateUpx) – giải mã firmware `.upx` của BOOX
- [Magisk](https://github.com/topjohnwu/Magisk)
