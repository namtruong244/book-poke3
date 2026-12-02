#!/system/bin/sh
# PokeFrame: bỏ các app không cần cho dashboard trên BOOX Poke 3 FW 3.5.
#
# `pm disable` / `pm disable-user` KHÔNG bền: mỗi lần khởi động ONYX đặt lại trạng thái app.
# Vì vậy script tạo một MODULE MAGISK "systemless": thư mục rỗng + file .replace che APK gốc,
# phân vùng /system không bị sửa. Gỡ module rồi khởi động lại là mọi app quay về.
#
#   su -c sh /data/local/tmp/debloat.sh install   # tạo module (có hiệu lực sau khi khởi động lại)
#   su -c sh /data/local/tmp/debloat.sh remove    # xoá module (khởi động lại để khôi phục)
#   su -c sh /data/local/tmp/debloat.sh list      # xem app nào đang bị che
#
# KHÔNG đưa vào: com.onyx (launcher + màn chờ Transparent + quản lý nguồn), systemui, settings,
# webview, providers.*, permissioncontroller, dreams.basic, bàn phím latinime, Magisk,
# com.onyx.kreader (chứa provider com.onyx.content.database.ContentProvider — thiếu nó launcher com.onyx crash),
# printspooler / cellbroadcastreceiver / wfd (hệ thống có thể bind tới; để yên cũng không tốn gì).
PKGS="
com.onyx.android.ksync
com.onyx.easytransfer
com.onyx.mail
com.onyx.appmarket
com.onyx.igetshop
com.onyx.dict
com.onyx.calculator
com.onyx.floatingbutton
com.onyx.kime
com.simplemobiletools.clock
com.simplemobiletools.gallery
com.simplemobiletools.musicplayer
com.simplemobiletools.voicerecorder
org.chromium.chrome
com.android.email
com.android.quicksearchbox
com.android.protips
com.android.dreams.phototable
com.android.wallpaper.livepicker
com.android.bips
com.android.printservice.recommendation
com.android.bookmarkprovider
com.android.bluetoothmidiservice
com.dsi.ant.server
com.google.android.gms.setup
com.google.android.partnersetup
com.google.android.syncadapters.calendar
com.google.android.syncadapters.contacts
com.google.android.tts
"
MOD=/data/adb/modules/pokeframe_debloat

case "$1" in
  install)
    # bàn phím mặc định có thể nằm trong danh sách -> chuyển sang LatinIME trước
    ime=$(settings get secure default_input_method)
    case "$ime" in com.onyx.kime/*) ime set com.onyx.latinime/.latin.LatinIME >/dev/null ;; esac
    mkdir -p "$MOD"
    cat > "$MOD/module.prop" <<PROP
id=pokeframe_debloat
name=PokeFrame debloat
version=1
versionCode=1
author=pokeframe
description=Che (systemless) cac app khong can cho dashboard e-ink PokeFrame
PROP
    for p in $PKGS; do
      apk=$(pm path "$p" 2>/dev/null | head -1 | sed 's/^package://')
      case "$apk" in
        /system/*) d=$(dirname "$apk"); mkdir -p "$MOD$d"; touch "$MOD$d/.replace"; echo "che  $p  ($d)" ;;
        "") echo "không thấy $p (đã che?)" ;;
        *)  echo "bỏ qua $p ($apk không nằm trong /system)" ;;
      esac
      am force-stop "$p" 2>/dev/null
    done
    echo "Xong. Khởi động lại máy để có hiệu lực." ;;
  remove)
    rm -rf "$MOD" && echo "Đã xoá module. Khởi động lại máy để khôi phục app." ;;
  list)
    [ -d "$MOD" ] && find "$MOD" -name .replace | sed "s|^$MOD||; s|/.replace$||" || echo "chưa cài module" ;;
  *) echo "dùng: $0 install|remove|list"; exit 1 ;;
esac
