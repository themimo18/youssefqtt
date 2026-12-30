#!/usr/bin/env python3
import html
import base64
import random
import socket
import ssl
import string
import struct
import time
import json
import os
import urllib.request
import urllib.parse
from datetime import datetime, timedelta, timezone
from pathlib import Path

OUT_FILE = Path("qt-engine.json")

ALL_ASSETS = [
    {"key": "NAS100", "label": "NAS100", "group": "INDEXES", "symbol": "NQ=F", "fallback": "^NDX",  "siblings": ["SPX500", "US30"]},
    {"key": "SPX500", "label": "SPX500", "group": "INDEXES", "symbol": "ES=F", "fallback": "^GSPC", "siblings": ["NAS100", "US30"]},
    {"key": "US30",   "label": "US30",   "group": "INDEXES", "symbol": "YM=F", "fallback": "^DJI",  "siblings": ["NAS100", "SPX500"]},
    {"key": "XAUUSD", "label": "XAUUSD", "group": "METALS",  "symbol": "GC=F", "fallback": "GLD",   "siblings": ["XAGUSD"]},
    {"key": "XAGUSD", "label": "XAGUSD", "group": "METALS",  "symbol": "SI=F", "fallback": "SLV",   "siblings": ["XAUUSD"]},
    {"key": "EURUSD", "label": "EURUSD", "group": "FX",      "symbol": "EURUSD=X", "fallback": None, "siblings": ["GBPUSD"]},
    {"key": "GBPUSD", "label": "GBPUSD", "group": "FX",      "symbol": "GBPUSD=X", "fallback": None, "siblings": ["EURUSD"]},
]

Q6_NAMES = {1: "Q1 Asia", 2: "Q2 London", 3: "Q3 NY AM", 4: "Q4 NY PM"}
Q90_PHASES = {1: "Q1 Accum", 2: "Q2 Manip", 3: "Q3 Distrib", 4: "Q4 X/Cont"}


def is_us_dst(dt_utc):
    year = dt_utc.year
    mar1 = datetime(year, 3, 1, tzinfo=timezone.utc)
    dst_start = mar1 + timedelta(days=(6 - mar1.weekday()) % 7 + 7, hours=7)
    nov1 = datetime(year, 11, 1, tzinfo=timezone.utc)
    dst_end = nov1 + timedelta(days=(6 - nov1.weekday()) % 7, hours=6)
    return dst_start <= dt_utc < dst_end


def to_ny(dt_utc):
    offset = -4 if is_us_dst(dt_utc) else -5
    return dt_utc.astimezone(timezone(timedelta(hours=offset)))


def qt_coords(dt_ny):
    h, m = dt_ny.hour, dt_ny.minute
    if h >= 18:
        tday = (dt_ny + timedelta(days=1)).date().isoformat()
        q6 = 1
        mins_in_q6 = (h - 18) * 60 + m
    elif h < 6:
        tday = dt_ny.date().isoformat()
        q6 = 2
        mins_in_q6 = h * 60 + m
    elif h < 12:
        tday = dt_ny.date().isoformat()
        q6 = 3
        mins_in_q6 = (h - 6) * 60 + m
    else:
        tday = dt_ny.date().isoformat()
        q6 = 4
        mins_in_q6 = (h - 12) * 60 + m
    q90 = min(4, (mins_in_q6 // 90) + 1)
    return tday, q6, q90


def fetch_yahoo(symbol, interval="15m", range_str="10d"):
    url = (
        "https://query1.finance.yahoo.com/v8/finance/chart/"
        + urllib.parse.quote(symbol, safe="")
        + f"?interval={interval}&range={range_str}&includePrePost=true"
    )
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
            "Accept": "application/json",
        },
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    res = (data.get("chart") or {}).get("result")
    if not res:
        return None
    r0 = res[0]
    meta = r0.get("meta") or {}
    ts = r0.get("timestamp") or []
    quote = ((r0.get("indicators") or {}).get("quote") or [{}])[0]
    opens = quote.get("open") or []
    highs = quote.get("high") or []
    lows = quote.get("low") or []
    closes = quote.get("close") or []

    bars = []
    for i in range(min(len(ts), len(opens), len(highs), len(lows), len(closes))):
        o, h, l, c = opens[i], highs[i], lows[i], closes[i]
        if None in (o, h, l, c):
            continue
        bars.append({"t": int(ts[i]), "o": float(o), "h": float(h), "l": float(l), "c": float(c)})
    return {"meta": meta, "bars": bars}



# === PEPPERSTONE_TV_START ===
LIVE_PEPPERSTONE_SYMS = set()

PEPPERSTONE_MAP = {
    "NAS100": "PEPPERSTONE:NAS100",
    "SPX500": "PEPPERSTONE:US500",
    "US30": "PEPPERSTONE:US30",
    "XAUUSD": "PEPPERSTONE:XAUUSD",
    "XAGUSD": "PEPPERSTONE:XAGUSD",
    "EURUSD": "PEPPERSTONE:EURUSD",
    "GBPUSD": "PEPPERSTONE:GBPUSD",
}


def _tv_frame(msg):
    return f"~m~{len(msg)}~m~{msg}".encode("utf-8")


def _tv_msg(func, params):
    return _tv_frame(json.dumps({"m": func, "p": params}, separators=(",", ":")))


def _fetch_tv_once(host, symbol, tf, bars_n):
    ctx = ssl.create_default_context()
    for ca in ("/etc/ssl/cert.pem", "/etc/ssl/certs/ca-certificates.crt"):
        if os.path.exists(ca):
            ctx.load_verify_locations(ca)
            break
    raw = socket.create_connection((host, 443), timeout=15)
    sock = ctx.wrap_socket(raw, server_hostname=host)
    sock.settimeout(15)
    try:
        key = base64.b64encode(os.urandom(16)).decode()
        req = (
            "GET /socket.io/websocket HTTP/1.1\r\n"
            f"Host: {host}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            "Origin: https://www.tradingview.com\r\n"
            "User-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            "Sec-WebSocket-Version: 13\r\n\r\n"
        )
        sock.sendall(req.encode("ascii"))
        buf = bytearray()
        while b"\r\n\r\n" not in buf:
            chunk = sock.recv(4096)
            if not chunk:
                return None
            buf.extend(chunk)
        del buf[:buf.index(b"\r\n\r\n") + 4]

        def send_ws(data, opcode=0x1):
            n = len(data)
            if n < 126:
                hdr = struct.pack("!BB", 0x80 | opcode, 0x80 | n)
            elif n < 65536:
                hdr = struct.pack("!BBH", 0x80 | opcode, 0x80 | 126, n)
            else:
                hdr = struct.pack("!BBQ", 0x80 | opcode, 0x80 | 127, n)
            mask = os.urandom(4)
            sock.sendall(hdr + mask + bytes(b ^ mask[i & 3] for i, b in enumerate(data)))

        def read_exact(n):
            while len(buf) < n:
                chunk = sock.recv(65536)
                if not chunk:
                    raise EOFError("Socket closed")
                buf.extend(chunk)
            out = bytes(buf[:n])
            del buf[:n]
            return out

        def recv_ws():
            chunks = []
            while True:
                b1, b2 = read_exact(2)
                fin, op, masked, ln = bool(b1 & 0x80), b1 & 0x0F, bool(b2 & 0x80), b2 & 0x7F
                if ln == 126:
                    ln = struct.unpack("!H", read_exact(2))[0]
                elif ln == 127:
                    ln = struct.unpack("!Q", read_exact(8))[0]
                mkey = read_exact(4) if masked else None
                pl = read_exact(ln)
                if masked:
                    pl = bytes(b ^ mkey[i & 3] for i, b in enumerate(pl))
                if op == 0x8:
                    return None
                if op == 0x9:
                    send_ws(pl, 0xA)
                    continue
                if op == 0xA:
                    continue
                chunks.append(pl)
                if fin:
                    return b"".join(chunks).decode("utf-8", "ignore")

        cs = "cs_" + "".join(random.choices(string.ascii_lowercase + string.digits, k=12))
        send_ws(_tv_msg("set_auth_token", ["unauthorized_user_token"]))
        send_ws(_tv_msg("chart_create_session", [cs, ""]))
        send_ws(_tv_msg("resolve_symbol", [cs, "sds_sym_1", "=" + json.dumps({"symbol": symbol, "adjustment": "splits"})]))
        send_ws(_tv_msg("create_series", [cs, "sds_1", "s1", "sds_sym_1", str(tf), int(bars_n)]))

        by_t = {}
        for _ in range(85):
            txt = recv_ws()
            if txt is None:
                break
            i = 0
            while i < len(txt) and txt.startswith("~m~", i):
                j = txt.find("~m~", i + 3)
                if j < 0:
                    break
                plen = int(txt[i + 3:j])
                pkt = txt[j + 3:j + 3 + plen]
                i = j + 3 + plen
                if pkt.startswith("~h~"):
                    send_ws(_tv_frame(pkt))
                elif pkt.startswith("{"):
                    obj = json.loads(pkt)
                    m = obj.get("m")
                    if m in ("timescale_update", "du"):
                        for row in ((obj.get("p") or [None, {}])[1].get("sds_1", {}).get("s") or []):
                            v = row.get("v")
                            if v and len(v) >= 5 and None not in v[:5]:
                                t = int(v[0])
                                by_t[t] = {"t": t, "o": float(v[1]), "h": float(v[2]), "l": float(v[3]), "c": float(v[4])}
                    elif m == "symbol_error":
                        return None
                    elif m == "series_completed":
                        bars = [by_t[k] for k in sorted(by_t)]
                        if not bars:
                            return None
                        return {"meta": {"regularMarketPrice": bars[-1]["c"], "source": "PEPPERSTONE"}, "bars": bars}
        bars = [by_t[k] for k in sorted(by_t)]
        if not bars:
            return None
        return {"meta": {"regularMarketPrice": bars[-1]["c"], "source": "PEPPERSTONE"}, "bars": bars}
    finally:
        sock.close()


def fetch_tv_ohlc(symbol, interval="15m", range_str="10d"):
    tf_map = {"3m": ("3", 1200), "15m": ("15", 800), "60m": ("60", 320), "1d": ("1D", 45)}
    tf, bars_n = tf_map.get(interval, ("15", 400))
    for attempt, host in enumerate(("data.tradingview.com", "data.tradingview.com", "prodata.tradingview.com")):
        try:
            res = _fetch_tv_once(host, symbol, tf, bars_n)
            if res and res.get("bars"):
                LIVE_PEPPERSTONE_SYMS.add(symbol)
                return res
        except Exception as e:
            print(f"[PEPPERSTONE RETRY {attempt + 1}] {symbol} ({interval}) on {host}: {e}")
        time.sleep(1.5)
    return None


def fetch_candles(sym, interval="15m", range_str="10d"):
    if sym and sym.startswith("PEPPERSTONE:"):
        return fetch_tv_ohlc(sym, interval=interval, range_str=range_str)
    return None
# === PEPPERSTONE_TV_END ===


def get_asset_data(item):
    for sym in [PEPPERSTONE_MAP.get(item["key"])]:
        if not sym:
            continue
        try:
            m15 = fetch_candles(sym, interval="15m", range_str="10d")
            h1 = fetch_candles(sym, interval="60m", range_str="14d")
            d1 = fetch_candles(sym, interval="1d", range_str="5d")
            m3 = fetch_candles(sym, interval="3m", range_str="5d") if item["key"] in ("NAS100", "SPX500") else None
            if h1 and len(h1["bars"]) >= 12:
                bars_15m = (m15 or {}).get("bars") or h1["bars"]
                bars_1d = (d1 or {}).get("bars") or []
                price = h1["meta"].get("regularMarketPrice") or bars_15m[-1]["c"]
                prev_close = None
                if len(bars_1d) >= 2:
                    prev_close = bars_1d[-2]["c"]
                elif d1 and d1["meta"].get("chartPreviousClose"):
                    prev_close = d1["meta"].get("chartPreviousClose")
                elif h1["meta"].get("previousClose"):
                    prev_close = h1["meta"].get("previousClose")

                pct = ((price - prev_close) / prev_close * 100.0) if (prev_close and prev_close > 0) else 0.0
                dec = 5 if item["key"] in ("EURUSD", "GBPUSD") else (3 if item["key"] == "XAGUSD" else 2)
                return {
                    "key": item["key"],
                    "label": item["label"],
                    "group": item["group"],
                    "siblings": item["siblings"],
                    "symbol": sym,
                    "price": round(float(price), dec),
                    "change_pct": round(float(pct), 2),
                    "bars_3m": (m3 or {}).get("bars") or [],
                    "bars_15m": bars_15m,
                    "bars_1h": h1["bars"],
                    "bars_1d": bars_1d,
                }
        except Exception:
            continue
    return None


def aggregate_quarters(bars_15m, level="6H"):
    blocks = {}
    for b in bars_15m:
        dt_ny = to_ny(datetime.fromtimestamp(b["t"], tz=timezone.utc))
        tday, q6, q90 = qt_coords(dt_ny)
        key = (tday, q6) if level == "6H" else (tday, q6, q90)
        if key not in blocks:
            blocks[key] = {"key": key, "t": b["t"], "o": b["o"], "h": b["h"], "l": b["l"], "c": b["c"], "count": 1}
        else:
            cur = blocks[key]
            cur["h"] = max(cur["h"], b["h"])
            cur["l"] = min(cur["l"], b["l"])
            cur["c"] = b["c"]
            cur["count"] += 1
    return blocks


def resample_4h(bars_1h):
    buckets = {}
    for b in bars_1h:
        dt_ny = to_ny(datetime.fromtimestamp(b["t"], tz=timezone.utc))
        blk_hour = (dt_ny.hour // 4) * 4
        key = (dt_ny.year, dt_ny.month, dt_ny.day, blk_hour)
        if key not in buckets:
            buckets[key] = {"t": b["t"], "o": b["o"], "h": b["h"], "l": b["l"], "c": b["c"]}
        else:
            cur = buckets[key]
            cur["h"] = max(cur["h"], b["h"])
            cur["l"] = min(cur["l"], b["l"])
            cur["c"] = b["c"]
    return [buckets[k] for k in sorted(buckets.keys())]


def detect_c2(bars, idx=-1, strict=False):
    if len(bars) < abs(idx) + 2:
        return None
    c2 = bars[idx]
    c1 = bars[idx - 1]
    bull = (c2["l"] < c1["l"]) and (c2["c"] > c1["l"])
    bear = (c2["h"] > c1["h"]) and (c2["c"] < c1["h"])
    if strict:
        rng = c2["h"] - c2["l"]
        if rng <= 0:
            return None
        bull_pos = (c2["c"] - c2["l"]) / rng
        bear_pos = (c2["h"] - c2["c"]) / rng
        bull_cisd = (c2["c"] > c1["o"]) or (bull_pos >= 0.60)
        bear_cisd = (c2["c"] < c1["o"]) or (bear_pos >= 0.60)
        bull = bull and (c2["c"] > c2["o"]) and (bull_pos >= 0.50) and bull_cisd
        bear = bear and (c2["c"] < c2["o"]) and (bear_pos >= 0.50) and bear_cisd
    if bull and not bear:
        return {"side": "BULLISH", "c1": c1, "c2": c2}
    if bear and not bull:
        return {"side": "BEARISH", "c1": c1, "c2": c2}
    return None


def compute_atr(bars, period=14):
    if not bars or len(bars) < 3:
        return 0.0
    slice_b = bars[-(period + 1):]
    trs = []
    for i in range(1, len(slice_b)):
        cur, prev = slice_b[i], slice_b[i - 1]
        trs.append(max(cur["h"] - cur["l"], abs(cur["h"] - prev["c"]), abs(cur["l"] - prev["c"])))
    return (sum(trs) / len(trs)) if trs else 0.0


def in_value_zone(bar, bias, tdo, tso, prev_6h_eq):
    lvls = [lv for lv in (tso, tdo, prev_6h_eq) if lv is not None]
    if not lvls:
        return True
    if bias == "BULLISH":
        return any(bar["l"] <= lv for lv in lvls)
    return any(bar["h"] >= lv for lv in lvls)


def is_swing_sweep(bars, idx, bias, lookback=6):
    if len(bars) < lookback + 2:
        return False
    bar = bars[idx]
    prev_slice = bars[idx - lookback : idx]
    if bias == "BULLISH":
        return bar["l"] < min(x["l"] for x in prev_slice)
    return bar["h"] > max(x["h"] for x in prev_slice)


def compute_true_opens(bars_15m, now_ny):
    tday_now, q6_now, q90_now = qt_coords(now_ny)
    two = tdo = tso = last_tdo = last_tso = None

    mon_18 = now_ny.replace(hour=18, minute=0, second=0, microsecond=0) - timedelta(days=now_ny.weekday())
    if now_ny < mon_18:
        mon_18 -= timedelta(days=7)
    mon_18_ts = int(mon_18.timestamp())

    for b in bars_15m:
        dt_ny = to_ny(datetime.fromtimestamp(b["t"], tz=timezone.utc))
        td, q6, q90 = qt_coords(dt_ny)

        if two is None and b["t"] >= mon_18_ts:
            two = b["o"]
        if q6 == 2 and dt_ny.hour == 0 and dt_ny.minute == 0:
            last_tdo = b["o"]
            if td == tday_now:
                tdo = b["o"]
        if q90 == 2 and (dt_ny.hour in (19, 1, 7, 13)) and dt_ny.minute == 30:
            last_tso = b["o"]
            if td == tday_now and q6 == q6_now:
                tso = b["o"]

    if tdo is None:
        q6_blocks = aggregate_quarters(bars_15m, "6H")
        tdo = q6_blocks[(tday_now, 2)]["o"] if (tday_now, 2) in q6_blocks else last_tdo
    if tso is None:
        q90_blocks = aggregate_quarters(bars_15m, "90M")
        tso = q90_blocks[(tday_now, q6_now, 2)]["o"] if (tday_now, q6_now, 2) in q90_blocks else last_tso
    if two is None and bars_15m:
        two = bars_15m[0]["o"]

    return {
        "tday": tday_now,
        "two": two, "tdo": tdo, "tso": tso,
        "q6": q6_now, "q6_label": Q6_NAMES[q6_now],
        "q90": q90_now, "q90_label": Q90_PHASES[q90_now],
    }


def detect_ssmt_blocks(blocks_a, blocks_b, min_bars=2):
    common = sorted(set(blocks_a.keys()) & set(blocks_b.keys()))
    if len(common) < 3:
        return None
    # Skip an ultra-fresh block with fewer than min_bars candles to avoid open noise
    latest_k = common[-1]
    if blocks_a[latest_k].get("count", 1) >= min_bars and blocks_b[latest_k].get("count", 1) >= min_bars:
        pairs = [(common[-2], common[-1]), (common[-3], common[-2])]
    else:
        pairs = [(common[-3], common[-2])]

    for prev_k, curr_k in pairs:
        a1, a2 = blocks_a[prev_k], blocks_a[curr_k]
        b1, b2 = blocks_b[prev_k], blocks_b[curr_k]
        bull = ((a2["l"] < a1["l"]) and (b2["l"] >= b1["l"])) or ((b2["l"] < b1["l"]) and (a2["l"] >= a1["l"]))
        bear = ((a2["h"] > a1["h"]) and (b2["h"] <= b1["h"])) or ((b2["h"] > b1["h"]) and (a2["h"] <= a1["h"]))
        if bull and not bear:
            return "BULLISH"
        if bear and not bull:
            return "BEARISH"
    return None


def detect_1h_ssmt(bars_a, bars_b):
    map_a = {b["t"]: b for b in bars_a[:-1]}
    map_b = {b["t"]: b for b in bars_b[:-1]}
    common = sorted(set(map_a.keys()) & set(map_b.keys()))
    if len(common) < 2:
        return None
    a1, a2 = map_a[common[-2]], map_a[common[-1]]
    b1, b2 = map_b[common[-2]], map_b[common[-1]]
    bull = (a2["l"] < a1["l"] and b2["l"] >= b1["l"]) or (b2["l"] < b1["l"] and a2["l"] >= a1["l"])
    bear = (a2["h"] > a1["h"] and b2["h"] <= b1["h"]) or (b2["h"] > b1["h"] and a2["h"] <= a1["h"])
    if bull and not bear:
        return "BULLISH"
    if bear and not bull:
        return "BEARISH"
    return None


def fmt_price(val, asset_key):
    if val is None:
        return "--"
    dec = 5 if asset_key in ("EURUSD", "GBPUSD") else (3 if asset_key == "XAGUSD" else 2)
    return f"{val:,.{dec}f}"


def compute_pre_day_bias(bars_1d):
    """AM Trades Daily Framework: 30D Relevant Swings + Yesterday Manipulation / Decisive Close."""
    if not bars_1d or len(bars_1d) < 4:
        return "NEUTRAL", "Insufficient 1D", 0.0, 0.0

    closed_1d = bars_1d[:-1]
    yday = closed_1d[-1]
    prev_d = closed_1d[-2]
    hist = closed_1d[-31:-1] if len(closed_1d) >= 5 else closed_1d[:-1]

    adr_slice = closed_1d[-14:]
    adr_14 = sum(max(0.0, b["h"] - b["l"]) for b in adr_slice) / max(1, len(adr_slice))

    # Relevant (unswept) 3-bar swing highs & lows prior to yesterday
    rel_highs = []
    rel_lows = []
    for i in range(1, len(hist) - 1):
        h_val, l_val = hist[i]["h"], hist[i]["l"]
        if h_val > hist[i - 1]["h"] and h_val >= hist[i + 1]["h"]:
            if all(hist[j]["h"] <= h_val for j in range(i + 1, len(hist))):
                rel_highs.append(h_val)
        if l_val < hist[i - 1]["l"] and l_val <= hist[i + 1]["l"]:
            if all(hist[j]["l"] >= l_val for j in range(i + 1, len(hist))):
                rel_lows.append(l_val)

    ref_highs = rel_highs + [prev_d["h"]]
    ref_lows = rel_lows + [prev_d["l"]]

    y_rng = max(yday["h"] - yday["l"], 1e-9)
    y_pos = (yday["c"] - yday["l"]) / y_rng

    bull_manip = any(yday["l"] < lv and yday["c"] > lv for lv in ref_lows) and (y_pos >= 0.40)
    bear_manip = any(yday["h"] > lv and yday["c"] < lv for lv in ref_highs) and (y_pos <= 0.60)
    bull_cont = any(yday["c"] > lv for lv in ref_highs) and (yday["c"] > yday["o"]) and (y_pos >= 0.55)
    bear_cont = any(yday["c"] < lv for lv in ref_lows) and (yday["c"] < yday["o"]) and (y_pos <= 0.45)

    if bull_manip and bear_manip:
        return "NEUTRAL", "Pre-Day Outside Day", 0.0, adr_14
    if bull_manip and not bear_cont:
        return "BULLISH", "Pre-Day Manipulation", 5.5, adr_14
    if bear_manip and not bull_cont:
        return "BEARISH", "Pre-Day Manipulation", -5.5, adr_14
    if bull_cont and not bear_manip:
        return "BULLISH", "Pre-Day Continuation", 5.0, adr_14
    if bear_cont and not bull_manip:
        return "BEARISH", "Pre-Day Continuation", -5.0, adr_14

    # Inside day / carry from D-2 if not invalidated
    if len(closed_1d) >= 3:
        d3 = closed_1d[-3]
        d2_bull = (prev_d["c"] > d3["h"] and prev_d["c"] > prev_d["o"]) or (prev_d["l"] < d3["l"] and prev_d["c"] > d3["l"])
        d2_bear = (prev_d["c"] < d3["l"] and prev_d["c"] < prev_d["o"]) or (prev_d["h"] > d3["h"] and prev_d["c"] < d3["h"])
        if d2_bull and not d2_bear and yday["c"] > prev_d["l"]:
            return "BULLISH", "Pre-Day Carry", 4.0, adr_14
        if d2_bear and not d2_bull and yday["c"] < prev_d["h"]:
            return "BEARISH", "Pre-Day Carry", -4.0, adr_14

    return "NEUTRAL", "Pre-Day Unclear", 0.0, adr_14


def resample_7h_day(bars_15m, tday_now):
    """AM Trades 3x 7H Daily Profile blocks: 1=18:00 NY, 2=01:00 NY, 3=08:00 NY."""
    blocks = {}
    for b in bars_15m:
        dt_ny = to_ny(datetime.fromtimestamp(b["t"], tz=timezone.utc))
        if qt_coords(dt_ny)[0] != tday_now:
            continue
        mins = ((dt_ny.hour - 18) * 60 + dt_ny.minute) if dt_ny.hour >= 18 else ((dt_ny.hour + 6) * 60 + dt_ny.minute)
        idx = min(3, (mins // 420) + 1)
        if idx not in blocks:
            blocks[idx] = {"o": b["o"], "h": b["h"], "l": b["l"], "c": b["c"], "count": 1}
        else:
            cur = blocks[idx]
            cur["h"] = max(cur["h"], b["h"])
            cur["l"] = min(cur["l"], b["l"])
            cur["c"] = b["c"]
            cur["count"] += 1
    return blocks


def check_7h_profile(pre_bias, blocks_7h, price, tdo, pdh, pdl):
    """Confirms Pre-Day Bias using 18:00 / 01:00 / 08:00 7H candles (never flips bias)."""
    b1 = blocks_7h.get(1)
    b2 = blocks_7h.get(2)
    b3 = blocks_7h.get(3)
    if not b1 or pre_bias not in ("BULLISH", "BEARISH"):
        return False, "No 7H Profile"

    b1_eq = (b1["h"] + b1["l"]) / 2.0
    if pre_bias == "BULLISH":
        if b2 and b2["l"] < b1["l"] and price > b1["l"]:
            return True, "01:00 7H Reversal"
        if b3 and b2 and b3["l"] < b2["l"] and price > b2["l"]:
            return True, "08:00 7H Reversal"
        if b1["c"] >= b1_eq and price >= b1["l"] and (tdo is None or price >= tdo or (b2 and b2["c"] >= b1_eq)):
            return True, "18:00 7H Profile"
        if tdo is not None and price > tdo and (pdl is None or price > pdl):
            return True, "7H Aligned > TDO"
        return False, "Wait 7H Bull Confirm"
    else:
        if b2 and b2["h"] > b1["h"] and price < b1["h"]:
            return True, "01:00 7H Reversal"
        if b3 and b2 and b3["h"] > b2["h"] and price < b2["h"]:
            return True, "08:00 7H Reversal"
        if b1["c"] <= b1_eq and price <= b1["h"] and (tdo is None or price <= tdo or (b2 and b2["c"] <= b1_eq)):
            return True, "18:00 7H Profile"
        if tdo is not None and price < tdo and (pdh is None or price < pdh):
            return True, "7H Aligned < TDO"
        return False, "Wait 7H Bear Confirm"


def evaluate_asset(adata, assets_map, prev_item, now_utc, now_ny):
    key = adata["key"]
    price = adata["price"]
    bars_15m = adata["bars_15m"]
    bars_1d = adata.get("bars_1d") or []
    closed_15m = bars_15m[:-1] if len(bars_15m) > 8 else bars_15m
    closed_1h = adata["bars_1h"][:-1] if len(adata["bars_1h"]) > 3 else adata["bars_1h"]
    bars_4h = resample_4h(adata["bars_1h"])
    closed_4h = bars_4h[:-1] if len(bars_4h) > 3 else bars_4h

    to = compute_true_opens(bars_15m, now_ny)
    p_6h = aggregate_quarters(bars_15m, "6H")
    p_90 = aggregate_quarters(bars_15m, "90M")

    # 1) Pre-Day Daily Bias (AM Trades Daily Chart - fixed before 18:00 NY)
    pre_bias, pre_reason, pre_score, adr_14 = compute_pre_day_bias(bars_1d)

    # 2) Trading-day 7H profiling clock (18:00 NY -> 01:00 NY = 7.0h)
    if now_ny.hour >= 18:
        elapsed_h = (now_ny.hour - 18) + (now_ny.minute / 60.0)
    else:
        elapsed_h = (now_ny.hour + 6) + (now_ny.minute / 60.0)
    blocks_7h = resample_7h_day(bars_15m, to["tday"])
    profile_ready = (elapsed_h >= 7.0) and (1 in blocks_7h)

    # Pre-NY Range Exhaustion check (18:00 + 01:00 7H blocks vs 14-day ADR)
    pre_ny_blocks = [blocks_7h[k] for k in (1, 2) if k in blocks_7h]
    pre_ny_adr_pct = 0.0
    exhausted = False
    if adr_14 > 0 and pre_ny_blocks:
        pre_ny_rng = max(b["h"] for b in pre_ny_blocks) - min(b["l"] for b in pre_ny_blocks)
        pre_ny_adr_pct = round((pre_ny_rng / adr_14) * 100.0, 1)
        exhausted = pre_ny_adr_pct >= 80.0

    pdh = bars_1d[-2]["h"] if len(bars_1d) >= 2 else None
    pdl = bars_1d[-2]["l"] if len(bars_1d) >= 2 else None
    p6_keys = sorted(p_6h.keys())
    prev_6h_eq = ((p_6h[p6_keys[-2]]["h"] + p_6h[p6_keys[-2]]["l"]) / 2.0) if len(p6_keys) >= 2 else None

    # QT SSMT & Execution Candles (kept intact for signals)
    dc_ssmt = m90_ssmt = h1_ssmt = None
    for skey in adata["siblings"]:
        sib = assets_map.get(skey)
        if not sib:
            continue
        s_6h = aggregate_quarters(sib["bars_15m"], "6H")
        s_90 = aggregate_quarters(sib["bars_15m"], "90M")
        if dc_ssmt is None:
            dc_ssmt = detect_ssmt_blocks(p_6h, s_6h, min_bars=2)
        if m90_ssmt is None:
            m90_ssmt = detect_ssmt_blocks(p_90, s_90, min_bars=2)
        if h1_ssmt is None:
            h1_ssmt = detect_1h_ssmt(adata["bars_1h"], sib["bars_1h"])

    c2_1h_latest = detect_c2(closed_1h, -1, strict=True)
    c2_15m_latest = detect_c2(closed_15m, -1, strict=True)

    above_two = (to["two"] is not None) and (price > to["two"])
    above_tdo = (to["tdo"] is not None) and (price > to["tdo"])
    above_tso = (to["tso"] is not None) and (price > to["tso"])

    prev_bias = (prev_item or {}).get("bias")
    prev_day = (prev_item or {}).get("bias_day")
    prev_locked = bool((prev_item or {}).get("bias_locked")) and ((prev_item or {}).get("bias_engine") == "AM_V9")

    if exhausted:
        bias = "NEUTRAL"
        score = 0.0
        mode = f"Exhausted ({pre_ny_adr_pct:.0f}% ADR)"
        summary = f"Untradeable · {pre_ny_adr_pct:.0f}% ADR Used"
        bias_locked = False
        bias_locked_at = None
        active_since = now_utc.isoformat()
    elif prev_day == to["tday"] and prev_locked and prev_bias in ("BULLISH", "BEARISH"):
        bias = prev_bias
        score = round(float((prev_item or {}).get("score") or pre_score), 2)
        mode = (prev_item or {}).get("mode") or "7H Profile Lock"
        summary = (prev_item or {}).get("summary") or f"AM Lock · {pre_reason}"
        bias_locked = True
        bias_locked_at = (prev_item or {}).get("bias_locked_at") or now_ny.strftime("%H:%M NY")
        active_since = (prev_item or {}).get("active_since") or now_utc.isoformat()
    elif pre_bias == "NEUTRAL":
        bias = "NEUTRAL"
        score = 0.0
        mode = pre_reason
        summary = f"{pre_reason} · No Daily Edge"
        bias_locked = False
        bias_locked_at = None
        active_since = (prev_item or {}).get("active_since") if (prev_day == to["tday"] and prev_bias == "NEUTRAL" and (prev_item or {}).get("active_since")) else now_utc.isoformat()
    elif not profile_ready:
        bias = "NEUTRAL"
        score = 0.0
        mode = f"Pre {pre_bias[:4]} · {elapsed_h:.1f}h/7h"
        summary = f"Pre-Day {pre_bias} · Wait 7H ({elapsed_h:.1f}h)"
        bias_locked = False
        bias_locked_at = None
        active_since = (prev_item or {}).get("active_since") if (prev_day == to["tday"] and prev_bias == "NEUTRAL" and (prev_item or {}).get("active_since")) else now_utc.isoformat()
    else:
        prof_ok, prof_label = check_7h_profile(pre_bias, blocks_7h, price, to["tdo"], pdh, pdl)
        if prof_ok:
            bias = pre_bias
            bonus = 1.0 + (1.0 if dc_ssmt == pre_bias else 0.0)
            score = round(pre_score + (bonus if pre_bias == "BULLISH" else -bonus), 2)
            mode = prof_label
            bias_locked = True
            bias_locked_at = now_ny.strftime("%H:%M NY")
            summary = f"{pre_reason} · {prof_label}"[:42]
            active_since = now_utc.isoformat()
        else:
            bias = "NEUTRAL"
            score = 0.0
            mode = prof_label
            summary = f"Pre-Day {pre_bias} · {prof_label}"[:42]
            bias_locked = False
            bias_locked_at = None
            active_since = (prev_item or {}).get("active_since") if (prev_day == to["tday"] and prev_bias == "NEUTRAL" and (prev_item or {}).get("active_since")) else now_utc.isoformat()

    return {
        "key": key,
        "label": adata["label"],
        "group": adata["group"],
        "bias": bias,
        "pre_day_bias": pre_bias,
        "pre_day_reason": pre_reason,
        "bias_engine": "AM_V9",
        "bias_day": to["tday"],
        "bias_locked": bias_locked,
        "bias_locked_at": bias_locked_at,
        "profile_hours": round(elapsed_h, 1),
        "pre_ny_adr_pct": pre_ny_adr_pct,
        "mode": mode,
        "summary": summary,
        "score": score,
        "price": price,
        "change_pct": adata["change_pct"],
        "active_since": active_since,
        "true_opens": {
            "two": fmt_price(to["two"], key), "two_pos": "ABOVE" if above_two else "BELOW",
            "tdo": fmt_price(to["tdo"], key), "tdo_pos": "ABOVE" if above_tdo else "BELOW",
            "tso": fmt_price(to["tso"], key), "tso_pos": "ABOVE" if above_tso else "BELOW",
        },
        "ssmt": {
            "dc_6h": dc_ssmt or "NONE",
            "m90": m90_ssmt or "NONE",
            "h1": h1_ssmt or "NONE",
        },
        "_internal": {
            "closed_1h": closed_1h,
            "closed_15m": closed_15m,
            "prev_6h_eq": prev_6h_eq,
            "latest_1h_c2": c2_1h_latest,
            "latest_15m_c2": c2_15m_latest,
            "dc_ssmt": dc_ssmt, "m90_ssmt": m90_ssmt, "h1_ssmt": h1_ssmt,
            "q6": to["q6"], "q90": to["q90"],
            "two_val": to["two"], "tdo_val": to["tdo"], "tso_val": to["tso"],
        },
    }


def check_to_reclaim(bar, bias, levels):
    for lv in levels:
        if lv is None:
            continue
        if bias == "BULLISH" and bar["l"] <= lv and bar["c"] > lv:
            return True
        if bias == "BEARISH" and bar["h"] >= lv and bar["c"] < lv:
            return True
    return False


def _tm_c2_strict(c2, c1):
    if not c2 or not c1:
        return None
    sw_l = (c2["l"] < c1["l"]) and (c2["c"] > c1["l"]) and (c2["h"] <= c1["h"])
    sw_h = (c2["h"] > c1["h"]) and (c2["c"] < c1["h"]) and (c2["l"] >= c1["l"])
    if sw_l and not sw_h:
        return "LONG"
    if sw_h and not sw_l:
        return "SHORT"
    return None


def _tm_calc_atr(bars, p=14):
    atrs = [0.0] * len(bars)
    trs = []
    for i, b in enumerate(bars):
        tr = (b["h"] - b["l"]) if i == 0 else max(
            b["h"] - b["l"], abs(b["h"] - bars[i - 1]["c"]), abs(b["l"] - bars[i - 1]["c"])
        )
        trs.append(tr)
        if i >= p:
            atrs[i] = sum(trs[i - p + 1:i + 1]) / p
    return atrs


def _tm_build_4h_slots(bars_1h, now_ts):
    b4h = {}
    for b in sorted(bars_1h or [], key=lambda x: x["t"]):
        if b["t"] + 3600 > now_ts:
            continue
        ny = to_ny(datetime.fromtimestamp(b["t"], tz=timezone.utc))
        if ny.weekday() == 5 or (ny.weekday() == 6 and ny.hour < 18) or ny.hour == 17:
            continue
        td = (ny + timedelta(days=1)).strftime("%Y-%m-%d") if ny.hour >= 18 else ny.strftime("%Y-%m-%d")
        slot = ((ny.hour - 18) % 24) // 4
        k = (td, slot)
        cur = b4h.get(k)
        if cur is None:
            b4h[k] = {"o": b["o"], "h": b["h"], "l": b["l"], "c": b["c"], "cnt": 1}
        else:
            cur["h"] = max(cur["h"], b["h"])
            cur["l"] = min(cur["l"], b["l"])
            cur["c"] = b["c"]
            cur["cnt"] += 1
    return b4h


def _tm_weekly_open(bars_15m, bars_1h, now_ny):
    to_map = compute_true_opens(bars_15m or [], now_ny)
    if to_map.get("two") is not None:
        return float(to_map["two"])
    cur_wk = None
    wk_open = None
    for b in sorted(bars_1h or [], key=lambda x: x["t"]):
        ny = to_ny(datetime.fromtimestamp(b["t"], tz=timezone.utc))
        if ny.weekday() == 6 and ny.hour >= 18:
            wk_k = ny.strftime("%Y-%W")
            if wk_k != cur_wk:
                cur_wk = wk_k
                wk_open = float(b["o"])
    return wk_open


def _tm_ret06_pct(c06, px, side):
    rng = c06["h"] - c06["l"]
    if rng <= 0:
        return 0.0
    if side == "LONG":
        return round((c06["h"] - px) / rng * 100.0, 1)
    return round((px - c06["l"]) / rng * 100.0, 1)


def _tm_scan_today_candidates(bars_3m, c18, c22, c02, c06, two, tday_now, now_ts):
    """
    tempmodel25 v2 Live Scanner (NAS100 · 10:00–13:30 NY):
      - Pool: 1-sided 06H sweep of 02H + REV PO3 Sniper (CLEAN1822 + TWO)
      - Entry: Retracement Limit at exact 3m CISD Line (OB Open)
      - Hard Guard: OB Open MUST sit >= 25% inside previous 06:00 4H candle
      - True Labels: CONT (same 06H color) | REV (opposite 06H color or PO3 Sniper)
      - Fixed TP 1:3 | SL_06H (+1pt) | Forced EOD 16:00 NY | Zero Hedging
    """
    if not (c02 and c06 and bars_3m):
        return []
    took_h = c06["h"] > c02["h"]
    took_l = c06["l"] < c02["l"]
    if took_h == took_l:
        return []

    c06_col = "GREEN" if c06["c"] > c06["o"] else ("RED" if c06["c"] < c06["o"] else "DOJI")
    cls_in = (c02["l"] <= c06["c"] <= c02["h"])
    cls_tag = "CLS_IN" if cls_in else "CLS_OUT"
    cont_side = "LONG" if took_h else "SHORT"
    swp_txt = "06H swept 02H High" if took_h else "06H swept 02H Low"

    po3_side = None
    if cls_in and c18 and c22 and two is not None:
        c2_ok = _tm_c2_strict(c06, c02)
        if c2_ok == "BULL" and took_l:
            clean = (c18["l"] >= c02["l"] and c22["l"] >= c02["l"])
            if clean and c06["c"] >= two:
                po3_side = "LONG"
        elif c2_ok == "BEAR" and took_h:
            clean = (c18["h"] <= c02["h"] and c22["h"] <= c02["h"])
            if clean and c06["c"] <= two:
                po3_side = "SHORT"

    day_m3 = []
    for b in bars_3m:
        ny = to_ny(datetime.fromtimestamp(b["t"], tz=timezone.utc))
        td = (ny + timedelta(days=1)).strftime("%Y-%m-%d") if ny.hour >= 18 else ny.strftime("%Y-%m-%d")
        if td != tday_now:
            continue
        hm = ny.hour * 60 + ny.minute
        if 600 <= hm <= 810:
            day_m3.append((b, hm))

    if len(day_m3) < 2:
        return []

    cands = []
    run_h10, run_l10 = -1e18, 1e18
    in_l = in_s = False
    op_l = op_s = None
    got_cont = got_po3 = False

    for b, hm in day_m3:
        close_ts = b["t"] + 180
        if close_ts > now_ts:
            break
        run_h10 = max(run_h10, b["h"])
        run_l10 = min(run_l10, b["l"])

        cisd_l = cisd_s = None
        if b["c"] < b["o"]:
            if not in_l:
                in_l = True
                op_l = b["o"]
        elif b["c"] > b["o"]:
            in_l = False
            if op_l is not None and b["c"] > op_l:
                cisd_l = op_l
            op_l = None

        if b["c"] > b["o"]:
            if not in_s:
                in_s = True
                op_s = b["o"]
        elif b["c"] < b["o"]:
            in_s = False
            if op_s is not None and b["c"] < op_s:
                cisd_s = op_s
            op_s = None

        if not got_cont:
            ob_px = cisd_l if cont_side == "LONG" else cisd_s
            if ob_px is not None:
                ret06 = _tm_ret06_pct(c06, ob_px, cont_side)
                if ret06 >= 25.0:
                    sl = (min(c06["l"], run_l10) - 1.0) if cont_side == "LONG" else (max(c06["h"], run_h10) + 1.0)
                    rk = (ob_px - sl) if cont_side == "LONG" else (sl - ob_px)
                    if max(5.0, ob_px * 0.0002) <= rk <= ob_px * 0.030:
                        same_col = (cont_side == "LONG" and c06_col == "GREEN") or (cont_side == "SHORT" and c06_col == "RED")
                        leg = "CONT" if same_col else "REV"
                        sub_leg = "CONT" if same_col else "OPP_06H"
                        tp3 = (ob_px + rk * 3.0) if cont_side == "LONG" else (ob_px - rk * 3.0)
                        cands.append({
                            "leg": leg,
                            "sub_leg": sub_leg,
                            "side": cont_side,
                            "fill_ts": close_ts,
                            "entry": round(ob_px, 2),
                            "stop": round(sl, 2),
                            "tp": round(tp3, 2),
                            "risk_pts": round(rk, 1),
                            "ret06": ret06,
                            "tf": f"tempmodel25 v2 {leg} · 3m",
                            "rationale": f"{swp_txt} ({cls_tag} · 06H {c06_col}) · Limit @ OB Open ({ret06:.0f}% 06H) · SL_06H ({rk:.1f}p) · Fixed 1:3 · Cancel 60m/1.5R",
                        })
                        got_cont = True

        if po3_side and not got_po3:
            ob_px = cisd_l if po3_side == "LONG" else cisd_s
            if ob_px is not None:
                ret06 = _tm_ret06_pct(c06, ob_px, po3_side)
                if ret06 >= 25.0:
                    sl = (min(c06["l"], run_l10) - 1.0) if po3_side == "LONG" else (max(c06["h"], run_h10) + 1.0)
                    rk = (ob_px - sl) if po3_side == "LONG" else (sl - ob_px)
                    if max(5.0, ob_px * 0.0002) <= rk <= ob_px * 0.030:
                        tp3 = (ob_px + rk * 3.0) if po3_side == "LONG" else (ob_px - rk * 3.0)
                        cands.append({
                            "leg": "REV",
                            "sub_leg": "PO3",
                            "side": po3_side,
                            "fill_ts": close_ts,
                            "entry": round(ob_px, 2),
                            "stop": round(sl, 2),
                            "tp": round(tp3, 2),
                            "risk_pts": round(rk, 1),
                            "ret06": ret06,
                            "tf": "tempmodel25 v2 REV · PO3 · 3m",
                            "rationale": f"PO3 Reversal Sniper ({swp_txt} · {cls_tag} · TWO) · Limit @ OB Open ({ret06:.0f}% 06H) · SL_06H ({rk:.1f}p) · Fixed 1:3",
                        })
                        got_po3 = True

    cands.sort(key=lambda x: (x["fill_ts"], 0 if x["leg"] == "CONT" else 1))
    return cands


# === Q3NAS_LIVE_SCANNER_START ===
def _q3nas_scan_today(nas_m3, spx_m3, nas_m15, spx_m15, tday_now, now_ts):
    """
    Q3 NAS · 90m SSMT (NAS_SWP) Live Scanner (SITE ONLY — silent_tg=True):
      - Q2 reference: 07:30–09:00 NY High/Low on NAS100 & SPX500
      - Q3 window:    09:00–10:27 NY (3m closed bars)
      - Trigger:      NAS100 sweeps Q2 High/Low while SPX500 does NOT (90m SSMT) + 3m CISD
      - Risk/Target:  SL_LEG (+1pt) | Fixed 1:3 RR | EOD 16:00 NY | Max 1 trade/day
    """
    if not (nas_m3 and spx_m3):
        return None

    def day_slice(bars, hm_lo, hm_hi):
        res = []
        for b in (bars or []):
            ny = to_ny(datetime.fromtimestamp(b["t"], tz=timezone.utc))
            td = (ny + timedelta(days=1)).strftime("%Y-%m-%d") if ny.hour >= 18 else ny.strftime("%Y-%m-%d")
            if td != tday_now:
                continue
            hm = ny.hour * 60 + ny.minute
            if hm_lo <= hm <= hm_hi:
                res.append((b, hm, ny))
        return res

    # Q2 (07:30–08:59 NY) High/Low
    nq2 = day_slice(nas_m3, 450, 537) or day_slice(nas_m15, 450, 525)
    sq2 = day_slice(spx_m3, 450, 537) or day_slice(spx_m15, 450, 525)
    if not (nq2 and sq2):
        return None

    nas_q2_h = max(b["h"] for b, _, _ in nq2)
    nas_q2_l = min(b["l"] for b, _, _ in nq2)
    spx_q2_h = max(b["h"] for b, _, _ in sq2)
    spx_q2_l = min(b["l"] for b, _, _ in sq2)

    nq3 = day_slice(nas_m3, 540, 627)
    sq3 = day_slice(spx_m3, 540, 627)
    if len(nq3) < 2 or not sq3:
        return None

    spx_by_ts = {b["t"]: b for b, _, _ in sq3}
    nas_run_h, nas_run_l = -1e18, 1e18
    spx_run_h, spx_run_l = -1e18, 1e18

    in_l = in_s = False
    op_l = op_s = None

    for b, hm, ny in nq3:
        close_ts = b["t"] + 180
        if close_ts > now_ts:
            break

        nas_run_h = max(nas_run_h, b["h"])
        nas_run_l = min(nas_run_l, b["l"])
        sb = spx_by_ts.get(b["t"])
        if sb:
            spx_run_h = max(spx_run_h, sb["h"])
            spx_run_l = min(spx_run_l, sb["l"])

        cisd_l = cisd_s = False
        if b["c"] < b["o"]:
            if not in_l:
                in_l, op_l = True, b["o"]
        elif b["c"] > b["o"]:
            in_l = False
            if op_l is not None and b["c"] > op_l:
                cisd_l = True
            op_l = None

        if b["c"] > b["o"]:
            if not in_s:
                in_s, op_s = True, b["o"]
        elif b["c"] < b["o"]:
            in_s = False
            if op_s is not None and b["c"] < op_s:
                cisd_s = True
            op_s = None

        # Bullish NAS_SWP: NAS swept Q2 Low, SPX did NOT
        if cisd_l and nas_run_l < nas_q2_l and spx_run_l >= spx_q2_l:
            entry = float(b["c"])
            sl = float(nas_run_l - 1.0)
            rk = entry - sl
            if max(5.0, entry * 0.0002) <= rk <= entry * 0.025:
                tp3 = entry + rk * 3.0
                return {
                    "id": f"q3nas-NAS100-LONG-{close_ts}",
                    "model": "Q3NAS",
                    "leg": "NAS_SWP",
                    "trading_day": tday_now,
                    "asset_key": "NAS100",
                    "asset": "NAS100",
                    "timeframe": "Q3 NAS · 90m SSMT · 3m (Site Only)",
                    "side": "LONG",
                    "status": "ACTIVE",
                    "tp1_reached": False,
                    "result_r": None,
                    "entry_zone": fmt_price(entry, "NAS100"),
                    "stop_level": fmt_price(sl, "NAS100"),
                    "target_1": fmt_price(tp3, "NAS100"),
                    "entry_num": round(entry, 2),
                    "stop_num": round(sl, 2),
                    "tp1_num": round(tp3, 2),
                    "risk_pts": round(rk, 1),
                    "rr": "1:3",
                    "entry_ts": close_ts,
                    "entry_time": ny.strftime("%H:%M NY"),
                    "time_ny": ny.strftime("%H:%M NY"),
                    "rationale": f"Q3 NAS_SWP 90m SSMT (NAS < Q2L {nas_q2_l:.1f} · SPX held Q2L) · 3m CISD · SL_LEG ({rk:.1f}p) · Fixed 1:3 · Site Only",
                    "source": "Q3NAS-AUTO",
                    "silent_tg": True,
                }

        # Bearish NAS_SWP: NAS swept Q2 High, SPX did NOT
        if cisd_s and nas_run_h > nas_q2_h and spx_run_h <= spx_q2_h:
            entry = float(b["c"])
            sl = float(nas_run_h + 1.0)
            rk = sl - entry
            if max(5.0, entry * 0.0002) <= rk <= entry * 0.025:
                tp3 = entry - rk * 3.0
                return {
                    "id": f"q3nas-NAS100-SHORT-{close_ts}",
                    "model": "Q3NAS",
                    "leg": "NAS_SWP",
                    "trading_day": tday_now,
                    "asset_key": "NAS100",
                    "asset": "NAS100",
                    "timeframe": "Q3 NAS · 90m SSMT · 3m (Site Only)",
                    "side": "SHORT",
                    "status": "ACTIVE",
                    "tp1_reached": False,
                    "result_r": None,
                    "entry_zone": fmt_price(entry, "NAS100"),
                    "stop_level": fmt_price(sl, "NAS100"),
                    "target_1": fmt_price(tp3, "NAS100"),
                    "entry_num": round(entry, 2),
                    "stop_num": round(sl, 2),
                    "tp1_num": round(tp3, 2),
                    "risk_pts": round(rk, 1),
                    "rr": "1:3",
                    "entry_ts": close_ts,
                    "entry_time": ny.strftime("%H:%M NY"),
                    "time_ny": ny.strftime("%H:%M NY"),
                    "rationale": f"Q3 NAS_SWP 90m SSMT (NAS > Q2H {nas_q2_h:.1f} · SPX held Q2H) · 3m CISD · SL_LEG ({rk:.1f}p) · Fixed 1:3 · Site Only",
                    "source": "Q3NAS-AUTO",
                    "silent_tg": True,
                }

    return None
# === Q3NAS_LIVE_SCANNER_END ===

# === Q3NASV2_LIVE_SCANNER_START ===
def _q3nas_v2_scan_today(nas_m3, spx_m3, nas_m15, spx_m15, tday_now, now_ts, existing_legs=None):
    """
    Q3 NAS V2 · NY AM Q1 + Q3 90m SSMT (NAS_SWP) Live Scanner (SITE ONLY — silent_tg=True):
      - NY Q1: Ref 04:30-05:59 NY -> Active 06:00-07:27 NY
      - NY Q3: Ref 07:30-08:59 NY -> Active 09:00-10:27 NY
      - Trigger: NAS100 sweeps prev 90m High/Low while SPX500 holds + 3m CISD
      - Risk/Target: SL_LEG (+1pt) | Fixed 1:2 RR | EOD 16:00 NY | Max 1 trade per window
    """
    if not (nas_m3 and spx_m3):
        return []
    existing_legs = set(existing_legs or [])

    def day_slice(bars, hm_lo, hm_hi):
        res = []
        for b in (bars or []):
            ny = to_ny(datetime.fromtimestamp(b["t"], tz=timezone.utc))
            td = (ny + timedelta(days=1)).strftime("%Y-%m-%d") if ny.hour >= 18 else ny.strftime("%Y-%m-%d")
            if td != tday_now:
                continue
            hm = ny.hour * 60 + ny.minute
            if hm_lo <= hm <= hm_hi:
                res.append((b, hm, ny))
        return res

    windows = [
        ("NYQ1", "NYQ1_NAS_SWP", 270, 357, 270, 345, 360, 447, "04:30-05:59"),
        ("NYQ3", "NYQ3_NAS_SWP", 450, 537, 450, 525, 540, 627, "07:30-08:59"),
    ]
    found = []
    for wtag, leg_name, r3_lo, r3_hi, r15_lo, r15_hi, a_lo, a_hi, ref_lbl in windows:
        if leg_name in existing_legs:
            continue
        nref = day_slice(nas_m3, r3_lo, r3_hi) or day_slice(nas_m15, r15_lo, r15_hi)
        sref = day_slice(spx_m3, r3_lo, r3_hi) or day_slice(spx_m15, r15_lo, r15_hi)
        if not (nref and sref):
            continue
        nas_rh = max(b["h"] for b, _, _ in nref)
        nas_rl = min(b["l"] for b, _, _ in nref)
        spx_rh = max(b["h"] for b, _, _ in sref)
        spx_rl = min(b["l"] for b, _, _ in sref)

        nact = day_slice(nas_m3, a_lo, a_hi)
        sact = day_slice(spx_m3, a_lo, a_hi)
        if len(nact) < 2 or not sact:
            continue

        spx_by_ts = {b["t"]: b for b, _, _ in sact}
        nas_run_h, nas_run_l = -1e18, 1e18
        spx_run_h, spx_run_l = -1e18, 1e18
        in_l = in_s = False
        op_l = op_s = None

        for b, hm, ny in nact:
            close_ts = b["t"] + 180
            if close_ts > now_ts:
                break
            nas_run_h = max(nas_run_h, b["h"])
            nas_run_l = min(nas_run_l, b["l"])
            sb = spx_by_ts.get(b["t"])
            if sb:
                spx_run_h = max(spx_run_h, sb["h"])
                spx_run_l = min(spx_run_l, sb["l"])

            cisd_l = cisd_s = False
            if b["c"] < b["o"]:
                if not in_l:
                    in_l, op_l = True, b["o"]
            elif b["c"] > b["o"]:
                in_l = False
                if op_l is not None and b["c"] > op_l:
                    cisd_l = True
                op_l = None

            if b["c"] > b["o"]:
                if not in_s:
                    in_s, op_s = True, b["o"]
            elif b["c"] < b["o"]:
                in_s = False
                if op_s is not None and b["c"] < op_s:
                    cisd_s = True
                op_s = None

            if cisd_l and nas_run_l < nas_rl and spx_run_l >= spx_rl:
                entry = float(b["c"])
                sl = float(nas_run_l - 1.0)
                rk = entry - sl
                if max(5.0, entry * 0.0002) <= rk <= entry * 0.025:
                    tp2 = entry + rk * 2.0
                    found.append({
                        "id": f"q3nasv2-{wtag.lower()}-NAS100-LONG-{close_ts}",
                        "model": "Q3NASV2",
                        "leg": leg_name,
                        "trading_day": tday_now,
                        "asset_key": "NAS100",
                        "asset": "NAS100",
                        "timeframe": f"Q3 NAS V2 ({wtag}) · 90m SSMT · 3m (Site Only)",
                        "side": "LONG",
                        "status": "ACTIVE",
                        "tp1_reached": False,
                        "result_r": None,
                        "entry_zone": fmt_price(entry, "NAS100"),
                        "stop_level": fmt_price(sl, "NAS100"),
                        "target_1": fmt_price(tp2, "NAS100"),
                        "entry_num": round(entry, 2),
                        "stop_num": round(sl, 2),
                        "tp1_num": round(tp2, 2),
                        "risk_pts": round(rk, 1),
                        "rr": "1:2",
                        "entry_ts": close_ts,
                        "entry_time": ny.strftime("%H:%M NY"),
                        "time_ny": ny.strftime("%H:%M NY"),
                        "rationale": f"Q3 NAS V2 ({wtag}) NAS_SWP 90m SSMT (NAS < {ref_lbl} L {nas_rl:.1f} · SPX held) · 3m CISD · SL_LEG ({rk:.1f}p) · Fixed 1:2 · Site Only",
                        "source": "Q3NASV2-AUTO",
                        "silent_tg": True,
                    })
                    break

            if cisd_s and nas_run_h > nas_rh and spx_run_h <= spx_rh:
                entry = float(b["c"])
                sl = float(nas_run_h + 1.0)
                rk = sl - entry
                if max(5.0, entry * 0.0002) <= rk <= entry * 0.025:
                    tp2 = entry - rk * 2.0
                    found.append({
                        "id": f"q3nasv2-{wtag.lower()}-NAS100-SHORT-{close_ts}",
                        "model": "Q3NASV2",
                        "leg": leg_name,
                        "trading_day": tday_now,
                        "asset_key": "NAS100",
                        "asset": "NAS100",
                        "timeframe": f"Q3 NAS V2 ({wtag}) · 90m SSMT · 3m (Site Only)",
                        "side": "SHORT",
                        "status": "ACTIVE",
                        "tp1_reached": False,
                        "result_r": None,
                        "entry_zone": fmt_price(entry, "NAS100"),
                        "stop_level": fmt_price(sl, "NAS100"),
                        "target_1": fmt_price(tp2, "NAS100"),
                        "entry_num": round(entry, 2),
                        "stop_num": round(sl, 2),
                        "tp1_num": round(tp2, 2),
                        "risk_pts": round(rk, 1),
                        "rr": "1:2",
                        "entry_ts": close_ts,
                        "entry_time": ny.strftime("%H:%M NY"),
                        "time_ny": ny.strftime("%H:%M NY"),
                        "rationale": f"Q3 NAS V2 ({wtag}) NAS_SWP 90m SSMT (NAS > {ref_lbl} H {nas_rh:.1f} · SPX held) · 3m CISD · SL_LEG ({rk:.1f}p) · Fixed 1:2 · Site Only",
                        "source": "Q3NASV2-AUTO",
                        "silent_tg": True,
                    })
                    break
    return found
# === Q3NASV2_LIVE_SCANNER_END ===


def update_and_generate_signals(existing_signals, assets_map, evaluated_map, now_utc, now_ny):
    signals = [
        s for s in (existing_signals or [])
        if isinstance(s, dict) and (s.get("source") in ("TEMPMODEL25V2-AUTO", "TEMPMODEL-AUTO", "Q3NAS-AUTO") or s.get("model") in ("TEMPMODEL25V2", "TEMPMODEL", "Q3NAS", "Q3NASV2"))
    ]
    nas = assets_map.get("NAS100") or {}
    bars_3m = sorted(nas.get("bars_3m") or [], key=lambda x: x["t"])
    bars_15m = sorted(nas.get("bars_15m") or [], key=lambda x: x["t"])
    bars_1h = sorted(nas.get("bars_1h") or [], key=lambda x: x["t"])
    now_ts = int(now_utc.timestamp())
    tday_now = (now_ny + timedelta(days=1)).strftime("%Y-%m-%d") if now_ny.hour >= 18 else now_ny.strftime("%Y-%m-%d")

    for sig in signals:
        if sig.get("status") != "ACTIVE":
            continue
        entry_ts = int(sig.get("entry_ts") or 0)
        side = sig.get("direction", "LONG")
        entry_v = float(sig.get("entry_num") or 0)
        stop_v = float(sig.get("stop_num") or 0)
        tp_v = float(sig.get("tp_num") or 0)
        if not (entry_v and stop_v and tp_v):
            continue
        later = [b for b in bars_3m if b["t"] >= entry_ts]
        for b in later:
            b_ny = to_ny(datetime.fromtimestamp(b["t"], tz=timezone.utc))
            b_td = (b_ny + timedelta(days=1)).strftime("%Y-%m-%d") if b_ny.hour >= 18 else b_ny.strftime("%Y-%m-%d")
            if b_td != sig.get("tday") or (b_ny.hour >= 16 and b_ny.hour < 18):
                close_p = b["o"]
                rk = abs(entry_v - stop_v) or 1.0
                r_eod = ((close_p - entry_v) / rk) if side == "LONG" else ((entry_v - close_p) / rk)
                sig["status"] = "TP HIT" if r_eod > 0 else "INVALIDATED"
                sig["result_r"] = round(r_eod, 2)
                sig["closed_ny"] = "16:00 NY (EOD)"
                break
            if side == "LONG":
                if b["l"] <= stop_v:
                    sig["status"] = "INVALIDATED"; sig["result_r"] = -1.0; sig["closed_ny"] = b_ny.strftime("%H:%M NY"); break
                if b["h"] >= tp_v:
                    sig["status"] = "TP HIT"; sig["result_r"] = 3.0; sig["tp1_reached"] = True; sig["closed_ny"] = b_ny.strftime("%H:%M NY"); break
            else:
                if b["h"] >= stop_v:
                    sig["status"] = "INVALIDATED"; sig["result_r"] = -1.0; sig["closed_ny"] = b_ny.strftime("%H:%M NY"); break
                if b["l"] <= tp_v:
                    sig["status"] = "TP HIT"; sig["result_r"] = 3.0; sig["tp1_reached"] = True; sig["closed_ny"] = b_ny.strftime("%H:%M NY"); break

    hm_now = now_ny.hour * 60 + now_ny.minute
    if not (600 <= hm_now <= 825):
        return signals[:200], compute_stats(signals)

    if any(s.get("status") == "ACTIVE" for s in signals):
        return signals[:200], compute_stats(signals)

    if not (bars_3m and bars_1h):
        return signals[:200], compute_stats(signals)

    slots = _tm_build_4h_slots(bars_1h, now_ts)
    c18, c22, c02, c06 = slots.get((tday_now, 0)), slots.get((tday_now, 1)), slots.get((tday_now, 2)), slots.get((tday_now, 3))
    if not (c02 and c06):
        return signals[:200], compute_stats(signals)

    two = _tm_weekly_open(bars_15m, bars_1h, now_ny)
    cands = _tm_scan_today_candidates(bars_3m, c18, c22, c02, c06, two, tday_now, now_ts)
    if not cands:
        return signals[:200], compute_stats(signals)

    emitted_today = {s.get("leg") for s in signals if s.get("tday") == tday_now}
    for cand in cands:
        leg = cand["leg"]
        fill_ts = int(cand["fill_ts"])
        if leg in emitted_today:
            continue
        if any(s.get("leg") == leg and int(s.get("entry_ts") or 0) == fill_ts for s in signals):
            continue
        if now_ts - fill_ts > 25 * 60:
            continue

        entry, stop, tp_3r = cand["entry"], cand["stop"], cand["tp"]
        ny_dt = to_ny(datetime.fromtimestamp(fill_ts, tz=timezone.utc))
        signals.insert(0, {
            "id": f"tm25v2-NAS100-{leg}-{fill_ts}",
            "model": "TEMPMODEL25V2",
            "leg": leg,
            "sub_leg": cand["sub_leg"],
            "asset_key": "NAS100",
            "asset": "NAS100",
            "direction": cand["side"],
            "timeframe": cand["tf"],
            "status": "ACTIVE",
            "tday": tday_now,
            "entry_ts": fill_ts,
            "entry_ny": ny_dt.strftime("%b %d · %H:%M NY"),
            "entry_zone": fmt_price(entry, "NAS100"),
            "stop_level": fmt_price(stop, "NAS100"),
            "target_1": fmt_price(tp_3r, "NAS100"),
            "entry_num": entry,
            "stop_num": stop,
            "tp_num": tp_3r,
            "risk_pts": cand["risk_pts"],
            "ret06": cand["ret06"],
            "rr": "1:3",
            "tp1_reached": False,
            "rationale": cand["rationale"],
            "source": "TEMPMODEL25V2-AUTO",
        })
        break

    # === Q3NAS_HOOK_START ===
    try:
        _nas_d = assets_map.get("NAS100") or {}
        _spx_d = assets_map.get("SPX500") or {}
        _tday_q3 = (now_ny + timedelta(days=1)).strftime("%Y-%m-%d") if now_ny.hour >= 18 else now_ny.strftime("%Y-%m-%d")
        _has_q3_today = any(
            isinstance(s, dict) and s.get("model") == "Q3NAS" and s.get("trading_day") == _tday_q3
            for s in signals
        )
        if not _has_q3_today:
            _q3_sig = _q3nas_scan_today(
                _nas_d.get("bars_3m"), _spx_d.get("bars_3m"),
                _nas_d.get("bars_15m"), _spx_d.get("bars_15m"),
                _tday_q3, int(now_utc.timestamp()),
            )
            if _q3_sig:
                signals.insert(0, _q3_sig)
    except Exception as _q3_err:
        print(f"[Q3NAS SKIP] {_q3_err}")
    # === Q3NAS_HOOK_END ===

    # === Q3NASV2_HOOK_START ===
    try:
        _nas_v2 = assets_map.get("NAS100") or {}
        _spx_v2 = assets_map.get("SPX500") or {}
        _tday_v2 = (now_ny + timedelta(days=1)).strftime("%Y-%m-%d") if now_ny.hour >= 18 else now_ny.strftime("%Y-%m-%d")
        _existing_v2_legs = {
            s.get("leg") for s in signals
            if isinstance(s, dict) and s.get("model") == "Q3NASV2" and s.get("trading_day") == _tday_v2
        }
        _v2_sigs = _q3nas_v2_scan_today(
            _nas_v2.get("bars_3m"), _spx_v2.get("bars_3m"),
            _nas_v2.get("bars_15m"), _spx_v2.get("bars_15m"),
            _tday_v2, int(now_utc.timestamp()),
            existing_legs=_existing_v2_legs,
        )
        for _vs in _v2_sigs:
            signals.insert(0, _vs)
    except Exception as _v2_err:
        print(f"[Q3NASV2 SKIP] {_v2_err}")
    # === Q3NASV2_HOOK_END ===

    return signals[:200], compute_stats(signals)


def compute_stats(signals):
    wins = sum(1 for s in signals if s.get("status") in ("TP HIT", "TP1 HIT", "TP2 HIT"))
    losses = sum(1 for s in signals if s.get("status") == "INVALIDATED")
    active = sum(1 for s in signals if s.get("status") == "ACTIVE")
    closed = wins + losses
    wr = round((wins / closed) * 100.0, 1) if closed > 0 else 0.0
    return {"total": len(signals), "active": active, "wins": wins, "losses": losses, "closed": closed, "win_rate": wr}



# === TELEGRAM_ALERTS_START ===
def send_telegram(text):
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.environ.get("TELEGRAM_CHAT_ID", "").strip()
    if not token or not chat_id:
        print("[TG SKIP] Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID")
        return False
    try:
        url = f"https://api.telegram.org/bot{token}/sendMessage"
        body = json.dumps({
            "chat_id": chat_id,
            "text": text,
            "parse_mode": "HTML",
            "disable_web_page_preview": True,
        }).encode("utf-8")
        req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            resp.read()
        print("[TG OK] Alert delivered")
        return True
    except urllib.error.HTTPError as e:
        err_body = ""
        try:
            err_body = e.read().decode("utf-8", "ignore")
        except Exception:
            pass
        print(f"[TG HTTP ERR] {e.code} {e.reason} | {err_body}")
        return False
    except Exception as e:
        print(f"[TG WARN] {e}")
        return False


def notify_telegram(prev_assets, prev_sig_snap, evaluated_list, signals, payload):
    if not os.environ.get("TELEGRAM_BOT_TOKEN") or not os.environ.get("TELEGRAM_CHAT_ID"):
        return

    pep_ok = {k for k, v in PEPPERSTONE_MAP.items() if v in LIVE_PEPPERSTONE_SYMS}

    for sig in signals:
        sid = sig.get("id")
        asset_key = str(sig.get("asset", "")).strip().upper()
        if not sid or asset_key not in pep_ok:
            continue
        if sig.get("silent_tg") or sig.get("model") in ("Q3NAS", "Q3NASV2") or sig.get("source") in ("Q3NAS-AUTO", "Q3NASV2-AUTO"):
            continue

        asset = html.escape(asset_key)
        side = html.escape(str(sig.get("side", "")).upper())
        tf = html.escape(str(sig.get("timeframe", "TempModel")))
        t_ny = html.escape(str(
            sig.get("entry_time") or sig.get("time_ny")
            or payload.get("updated_ny_display", "")
        ))
        entry = html.escape(str(sig.get("entry_zone", "--")))
        stop = html.escape(str(sig.get("stop_level", "--")))
        tp1 = html.escape(str(sig.get("target_1", "--")))
        rk = sig.get("risk_pts")
        rk_txt = f" ({rk:.1f} pts)" if isinstance(rk, (int, float)) else ""
        st = sig.get("status")

        if sid not in prev_sig_snap:
            icon = "🟢" if side == "LONG" else "🔴"
            send_telegram(
                f"{icon} <b>{asset} · {side}</b> ({tf} · Pepperstone)\n\n"
                f"<b>Entry:</b> <code>{entry}</code> · <code>{t_ny}</code>\n"
                f"<b>Stop:</b> <code>{stop}</code>{rk_txt}\n"
                f"<b>TP (1:3):</b> <code>{tp1}</code>\n"
                f"<b>EOD:</b> 16:00 NY · Zero Hedging\n\n"
                f'🔗 <a href="https://themimo18.github.io/youssefqtt/">Open Xacto Terminal</a>'
            )
        else:
            old_st, _ = prev_sig_snap[sid]
            if old_st == "ACTIVE" and st != "ACTIVE":
                res_r = html.escape(str(sig.get("result_r") or ""))
                icon = "✅" if "TP" in str(st) else ("⏱️" if "EOD" in str(st) else "❌")
                send_telegram(
                    f"{icon} <b>{asset} {side} · {html.escape(str(st))} ({res_r})</b>\n"
                    f"Entry <code>{entry}</code> ({t_ny}) · {tf} · Pepperstone"
                )
# === TELEGRAM_ALERTS_END ===


def main():
    now_utc = datetime.now(timezone.utc)
    now_ny = to_ny(now_utc)

    prev = {}
    if OUT_FILE.exists():
        try:
            prev = json.loads(OUT_FILE.read_text(encoding="utf-8"))
        except Exception:
            prev = {}

    prev_assets = {a["key"]: a for a in (prev.get("assets") or []) if isinstance(a, dict) and "key" in a}
    prev_sig_snap = {s["id"]: (s.get("status"), bool(s.get("tp1_reached"))) for s in (prev.get("signals") or []) if isinstance(s, dict) and s.get("id")}

    assets_map = {}
    for item in ALL_ASSETS:
        d = get_asset_data(item)
        if d:
            assets_map[item["key"]] = d

    evaluated_list = []
    evaluated_map = {}
    for item in ALL_ASSETS:
        key = item["key"]
        if key in assets_map:
            ev = evaluate_asset(assets_map[key], assets_map, prev_assets.get(key), now_utc, now_ny)
            evaluated_map[key] = ev
            evaluated_list.append({k: v for k, v in ev.items() if k != "_internal"})
        elif key in prev_assets:
            evaluated_list.append(prev_assets[key])

    signals, stats = update_and_generate_signals(
        prev.get("signals") or [], assets_map, evaluated_map, now_utc, now_ny
    )

    tday_now, q6_now, q90_now = qt_coords(now_ny)

    payload = {
        "engine": "Xacto Hybrid Engine v11.0 (AM Trades 7H Bias + tempmodel25 v2 NAS100 · OB Limit >=25% 06H · Fixed 1:3 · TRUE CONT/REV)",
        "updated_at": now_utc.isoformat(),
        "updated_ny_display": now_ny.strftime("%a %d %b %H:%M") + " NY",
        "current_quarter": {
            "trading_day": tday_now,
            "q6": q6_now, "q6_label": Q6_NAMES[q6_now],
            "q90": q90_now, "q90_label": Q90_PHASES[q90_now],
        },
        "stats": stats,
        "assets": evaluated_list,
        "signals": signals,
    }

    OUT_FILE.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    notify_telegram(prev_assets, prev_sig_snap, evaluated_list, signals, payload)
    summary = " | ".join(f"{a['key']}={a['bias']}({a['score']})" for a in evaluated_list)
    print(f"[QT v11.0 TEMPMODEL25-V2] {payload['updated_ny_display']} | {Q6_NAMES[q6_now]} / {Q90_PHASES[q90_now]} | {summary}")


if __name__ == "__main__":
    main()
