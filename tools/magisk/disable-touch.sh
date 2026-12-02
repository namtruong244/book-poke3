#!/system/bin/sh
# PokeFrame: tắt hẳn cảm ứng Poke 3 (driver fts_ts).
# Chạy bởi Magisk service.d khi khởi động; giữ IRQ cảm ứng luôn bị khoá,
# kể cả khi driver tự bật lại sau ngủ/thức.
# Bật lại cảm ứng: touch /data/adb/pokeframe_touch_on  (rồi chờ ~5 giây)
IRQ=/sys/devices/soc/c178000.i2c/i2c-4/4-0038/fts_irq
FLAG=/data/adb/pokeframe_touch_on

until [ -e "$IRQ" ]; do sleep 2; done

while true; do
  depth=$(sed 's/.*://' "$IRQ")
  if [ -e "$FLAG" ]; then
    [ "$depth" -gt 0 ] 2>/dev/null && echo 1 > "$IRQ"
  else
    [ "$depth" = "0" ] && echo 0 > "$IRQ"
  fi
  sleep 3
done
