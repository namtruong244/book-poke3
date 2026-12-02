#!/system/bin/sh
# PokeFrame: giới hạn sạc cho Poke 3 cắm điện 24/7.
# Chạy bởi Magisk service.d khi khởi động (cài vào /data/adb/service.d/).
#
#   pin >= STOP  -> ngắt nguồn vào (input_suspend=1): máy chạy bằng pin, không sạc
#   pin <= START -> cho sạc lại (input_suspend=0) tới STOP
#   rút cáp lúc đang ngắt -> trả input_suspend=0 để lần cắm sau sạc bình thường
#
# Đổi ngưỡng: echo "STOP=80 START=30" > /data/adb/pokeframe_charge.conf  (áp dụng ngay)
# Tắt hẳn:    touch /data/adb/pokeframe_charge_off  (sạc bình thường tới 100%)
# Nhật ký:    /data/adb/pokeframe_charge.log
#
# Lúc ĐANG SẠC script giữ wakelock nhân để CPU không ngủ sâu -> vòng lặp chạy liên tục và
# ngắt đúng STOP (máy ngủ sâu thì vòng lặp đứng, có thể sạc quá ngưỡng ~10%). Đang cắm điện
# nên wakelock không tốn pin. Lúc ngắt sạc thì nhả wakelock, máy ngủ sâu bình thường.

P=/sys/class/power_supply
SUSP=$P/battery/input_suspend
CONF=/data/adb/pokeframe_charge.conf
OFF=/data/adb/pokeframe_charge_off
LOG=/data/adb/pokeframe_charge.log
WL=pokeframe_charge
HELD=0

log() {
  echo "$(date '+%m-%d %H:%M:%S') $*" >> "$LOG"
  [ "$(wc -l < "$LOG")" -gt 500 ] && { tail -n 250 "$LOG" > "$LOG.tmp"; mv "$LOG.tmp" "$LOG"; }
}
hold()    { [ $HELD = 0 ] && echo $WL > /sys/power/wake_lock && HELD=1; }
release() { [ $HELD = 1 ] && echo $WL > /sys/power/wake_unlock; HELD=0; }

until [ -e "$SUSP" ]; do sleep 2; done
log "start"

while true; do
  STOP=80; START=30
  [ -f "$CONF" ] && . "$CONF"
  cap=$(cat $P/battery/capacity)
  sus=$(cat "$SUSP")
  present=$(cat $P/usb/present)

  if [ -e "$OFF" ]; then
    [ "$sus" = 1 ] && { echo 0 > "$SUSP"; log "tắt giới hạn -> sạc ($cap%)"; }
    release
  elif [ "$sus" = 1 ]; then
    if [ "$present" != 1 ]; then
      echo 0 > "$SUSP"; log "rút cáp -> bỏ ngắt ($cap%)"
    elif [ "$cap" -le "$START" ]; then
      echo 0 > "$SUSP"; log "pin $cap% <= $START% -> sạc lại"
    fi
    release
  elif [ "$present" = 1 ]; then
    if [ "$cap" -ge "$STOP" ]; then
      echo 1 > "$SUSP"; log "pin $cap% >= $STOP% -> ngắt sạc"
      release
    else
      hold
    fi
  else
    release
  fi
  sleep 20
done
