#!/usr/bin/env python3
"""Đẩy cả thư mục ảnh lên khung PokeFrame qua Wi-Fi (chỉ dùng thư viện chuẩn).

    python3 tools/push_photos.py http://192.168.1.50:8080 ~/Pictures/khung [--pin 1234] [--sync]

--sync : xoá trên khung những ảnh không còn trong thư mục.
"""
import argparse
import json
import pathlib
import sys
import urllib.error
import urllib.parse
import urllib.request

EXT = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif"}


def call(base, method, path, pin, data=None):
    req = urllib.request.Request(base.rstrip("/") + path, data=data, method=method)
    if pin:
        req.add_header("X-Pin", pin)
    if data is not None:
        req.add_header("Content-Type", "application/octet-stream")
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read() or b"{}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("url")
    ap.add_argument("folder")
    ap.add_argument("--pin", default="")
    ap.add_argument("--sync", action="store_true")
    a = ap.parse_args()

    local = sorted(p for p in pathlib.Path(a.folder).expanduser().iterdir()
                   if p.is_file() and p.suffix.lower() in EXT)
    remote = {p["name"]: p["size"] for p in call(a.url, "GET", "/api/photos", a.pin)["photos"]}

    for p in local:
        if remote.get(p.name) == p.stat().st_size:
            print("  =", p.name)
            continue
        try:
            r = call(a.url, "PUT", "/api/photos/" + urllib.parse.quote(p.name), a.pin, p.read_bytes())
            print("  +", r.get("name", p.name), f'{r.get("width")}x{r.get("height")}')
        except urllib.error.HTTPError as e:
            print("  !", p.name, e.read().decode(errors="replace"), file=sys.stderr)

    if a.sync:
        names = {p.name for p in local}
        for n in remote:
            if n not in names:
                call(a.url, "DELETE", "/api/photos/" + urllib.parse.quote(n), a.pin)
                print("  -", n)


if __name__ == "__main__":
    main()
