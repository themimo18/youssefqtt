#!/usr/bin/env python3
import json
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


def get_asset_data(item):
    for sym in [item["symbol"], item.get("fallback")]:
        if not sym:
            continue
        try:
            m15 = fetch_yahoo(sym, interval="15m", range_str="10d")
            h1 = fetch_yahoo(sym, interval="60m", range_str="14d")
            d1 = fetch_yahoo(sym, interval="1d", range_str="5d")
            if h1 and len(h1["bars"]) >= 12:
                bars_15m = (m15 or {}).get("bars") or h1["bars"]
                price = h1["meta"].get("regularMarketPrice") or bars_15m[-1]["c"]
                prev_close = None
                if d1 and len(d1["bars"]) >= 2:
                    prev_close = d1["bars"][-2]["c"]
                elif d1 and d1["meta"].get("chartPreviousClose"):
                    prev_close = d1["meta"].get("chartPreviousClose")
                elif h1["meta"].get("previousClose"):
                    prev_close = h1["meta"].get("previousClose")

                pct = ((price - prev_close) / prev_close * 100.0) if (prev_close and prev_close > 0) else 0.0
                dec = 3 if item["key"] == "XAGUSD" else 2
                return {
                    "key": item["key"],
                    "label": item["label"],
                    "group": item["group"],
                    "siblings": item["siblings"],
                    "symbol": sym,
                    "price": round(float(price), dec),
                    "change_pct": round(float(pct), 2),
                    "bars_15m": bars_15m,
                    "bars_1h": h1["bars"],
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
            blocks[key] = {"key": key, "t": b["t"], "o": b["o"], "h": b["h"], "l": b["l"], "c": b["c"]}
        else:
            cur = blocks[key]
            cur["h"] = max(cur["h"], b["h"])
            cur["l"] = min(cur["l"], b["l"])
            cur["c"] = b["c"]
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


def detect_c2(bars, idx=-1):
    if len(bars) < abs(idx) + 2:
        return None
    c2 = bars[idx]
    c1 = bars[idx - 1]
    bull = (c2["l"] < c1["l"]) and (c2["c"] > c1["l"])
    bear = (c2["h"] > c1["h"]) and (c2["c"] < c1["h"])
    if bull and not bear:
        return {"side": "BULLISH", "c1": c1, "c2": c2}
    if bear and not bull:
        return {"side": "BEARISH", "c1": c1, "c2": c2}
    return None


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
        "two": two, "tdo": tdo, "tso": tso,
        "q6": q6_now, "q6_label": Q6_NAMES[q6_now],
        "q90": q90_now, "q90_label": Q90_PHASES[q90_now],
    }


def detect_ssmt_blocks(blocks_a, blocks_b):
    common = sorted(set(blocks_a.keys()) & set(blocks_b.keys()))
    if len(common) < 3:
        return None
    for prev_k, curr_k in [(common[-2], common[-1]), (common[-3], common[-2])]:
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
    dec = 3 if asset_key == "XAGUSD" else 2
    return f"{val:,.{dec}f}"


def evaluate_asset(adata, assets_map, prev_item, now_utc, now_ny):
    key = adata["key"]
    price = adata["price"]
    bars_15m = adata["bars_15m"]
    closed_15m = bars_15m[:-1] if len(bars_15m) > 8 else bars_15m
    closed_1h = adata["bars_1h"][:-1] if len(adata["bars_1h"]) > 3 else adata["bars_1h"]
    bars_4h = resample_4h(adata["bars_1h"])
    closed_4h = bars_4h[:-1] if len(bars_4h) > 3 else bars_4h

    to = compute_true_opens(bars_15m, now_ny)
    p_6h = aggregate_quarters(bars_15m, "6H")
    p_90 = aggregate_quarters(bars_15m, "90M")

    p6_keys = sorted(p_6h.keys())
    prev_6h_eq = None
    if len(p6_keys) >= 2:
        prev_blk = p_6h[p6_keys[-2]]
        prev_6h_eq = (prev_blk["h"] + prev_blk["l"]) / 2.0

    dc_ssmt = m90_ssmt = h1_ssmt = None
    sib_tdo_bull = []
    for skey in adata["siblings"]:
        sib = assets_map.get(skey)
        if not sib:
            continue
        s_6h = aggregate_quarters(sib["bars_15m"], "6H")
        s_90 = aggregate_quarters(sib["bars_15m"], "90M")
        if dc_ssmt is None:
            dc_ssmt = detect_ssmt_blocks(p_6h, s_6h)
        if m90_ssmt is None:
            m90_ssmt = detect_ssmt_blocks(p_90, s_90)
        if h1_ssmt is None:
            h1_ssmt = detect_1h_ssmt(adata["bars_1h"], sib["bars_1h"])
        s_to = compute_true_opens(sib["bars_15m"], now_ny)
        if s_to["tdo"] is not None:
            sib_tdo_bull.append(sib["price"] > s_to["tdo"])

    c2_4h = None
    for off in (-1, -2, -3, -4):
        hit = detect_c2(closed_4h, off)
        if hit:
            c2_4h = hit
            break
    c2_1h_latest = detect_c2(closed_1h, -1)
    c2_1h_recent = c2_1h_latest or detect_c2(closed_1h, -2)
    c2_15m_latest = detect_c2(closed_15m, -1)

    above_two = (to["two"] is not None) and (price > to["two"])
    above_tdo = (to["tdo"] is not None) and (price > to["tdo"])
    above_tso = (to["tso"] is not None) and (price > to["tso"])
    above_eq  = (prev_6h_eq is not None) and (price > prev_6h_eq)

    score = 0.0
    tags = []

    if dc_ssmt:
        score += 3.0 if dc_ssmt == "BULLISH" else -3.0
        tags.append("6H DC SSMT")
    if m90_ssmt:
        score += 2.0 if m90_ssmt == "BULLISH" else -2.0
        tags.append("90m SSMT")
    if h1_ssmt:
        score += 1.0 if h1_ssmt == "BULLISH" else -1.0
    if c2_4h:
        score += 2.0 if c2_4h["side"] == "BULLISH" else -2.0
        tags.append("4H C2")
    if c2_1h_recent:
        score += 1.0 if c2_1h_recent["side"] == "BULLISH" else -1.0

    if to["two"] is not None:
        score += 1.0 if above_two else -1.0
    if to["tdo"] is not None:
        score += 1.5 if above_tdo else -1.5
    if to["tso"] is not None:
        score += 1.0 if above_tso else -1.0
    if prev_6h_eq is not None:
        score += 1.0 if above_eq else -1.0

    if sib_tdo_bull:
        if above_tdo and all(sib_tdo_bull):
            score += 1.0
        elif (not above_tdo) and all(not x for x in sib_tdo_bull):
            score -= 1.0

    score = round(score, 2)

    bull_rev = (dc_ssmt == "BULLISH") or (m90_ssmt == "BULLISH") or (c2_4h and c2_4h["side"] == "BULLISH")
    bear_rev = (dc_ssmt == "BEARISH") or (m90_ssmt == "BEARISH") or (c2_4h and c2_4h["side"] == "BEARISH")
    bull_exp = above_two and above_tdo and above_tso
    bear_exp = (to["two"] is not None and not above_two) and (to["tdo"] is not None and not above_tdo) and (to["tso"] is not None and not above_tso)

    if score >= 3.0 and (bull_rev or bull_exp):
        bias = "BULLISH"
        mode = "QT Expansion" if (bull_exp and not bull_rev) else ("QT Reversal" if not bull_exp else "QT Rev + Exp")
    elif score <= -3.0 and (bear_rev or bear_exp):
        bias = "BEARISH"
        mode = "QT Expansion" if (bear_exp and not bear_rev) else ("QT Reversal" if not bear_exp else "QT Rev + Exp")
    else:
        bias = "NEUTRAL"
        mode = "Mixed / Range"

    summary_parts = [mode]
    if bias == "BULLISH":
        summary_parts.append("> TDO/TSO" if (above_tdo and above_tso) else "> TDO" if above_tdo else "SSMT/C2")
    elif bias == "BEARISH":
        summary_parts.append("< TDO/TSO" if (not above_tdo and not above_tso) else "< TDO" if not above_tdo else "SSMT/C2")
    if tags:
        summary_parts.append(tags[0])

    prev_bias = (prev_item or {}).get("bias")
    active_since = (prev_item or {}).get("active_since") if prev_bias == bias and (prev_item or {}).get("active_since") else now_utc.isoformat()

    return {
        "key": key,
        "label": adata["label"],
        "group": adata["group"],
        "bias": bias,
        "mode": mode,
        "summary": " · ".join(dict.fromkeys(summary_parts))[:42],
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
            "closed_15m": closed_15m,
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


def update_and_generate_signals(existing_signals, assets_map, evaluated_map, now_utc, now_ny):
    # PERMANENT HISTORY: never drop past signals!
    signals = list(existing_signals or [])

    # 1. Evaluate all ACTIVE signals against latest 15m candles (TP1 -> BE lock -> TP2 or SL)
    for sig in signals:
        if sig.get("status") != "ACTIVE":
            continue
        adata = assets_map.get(sig.get("asset_key"))
        if not adata:
            continue
        c2_ts = sig.get("c2_ts", 0)
        later = [b for b in adata["bars_15m"] if b["t"] > c2_ts]
        if not later:
            continue

        entry_v = float(sig.get("entry_num") or 0)
        stop_v = float(sig["stop_num"])
        tp1_v = float(sig["tp1_num"])
        tp2_v = float(sig["tp2_num"])
        side = sig["side"]
        tp1_hit = bool(sig.get("tp1_reached"))

        for b in later:
            if side == "LONG":
                if not tp1_hit:
                    if b["l"] <= stop_v:
                        sig["status"] = "INVALIDATED"
                        sig["result_r"] = "-1.0R"
                        sig["closed_at"] = now_utc.isoformat()
                        break
                    if b["h"] >= tp2_v:
                        sig["tp1_reached"] = True
                        sig["status"] = "TP2 HIT"
                        sig["result_r"] = "+2.5R"
                        sig["closed_at"] = now_utc.isoformat()
                        break
                    if b["h"] >= tp1_v:
                        tp1_hit = True
                        sig["tp1_reached"] = True
                else:
                    if b["h"] >= tp2_v:
                        sig["status"] = "TP2 HIT"
                        sig["result_r"] = "+2.5R"
                        sig["closed_at"] = now_utc.isoformat()
                        break
                    if entry_v > 0 and b["l"] <= entry_v:
                        sig["status"] = "TP1 HIT"
                        sig["result_r"] = "+1.5R"
                        sig["closed_at"] = now_utc.isoformat()
                        break
            else:
                if not tp1_hit:
                    if b["h"] >= stop_v:
                        sig["status"] = "INVALIDATED"
                        sig["result_r"] = "-1.0R"
                        sig["closed_at"] = now_utc.isoformat()
                        break
                    if b["l"] <= tp2_v:
                        sig["tp1_reached"] = True
                        sig["status"] = "TP2 HIT"
                        sig["result_r"] = "+2.5R"
                        sig["closed_at"] = now_utc.isoformat()
                        break
                    if b["l"] <= tp1_v:
                        tp1_hit = True
                        sig["tp1_reached"] = True
                else:
                    if b["l"] <= tp2_v:
                        sig["status"] = "TP2 HIT"
                        sig["result_r"] = "+2.5R"
                        sig["closed_at"] = now_utc.isoformat()
                        break
                    if entry_v > 0 and b["h"] >= entry_v:
                        sig["status"] = "TP1 HIT"
                        sig["result_r"] = "+1.5R"
                        sig["closed_at"] = now_utc.isoformat()
                        break

    # Skip weekends for new triggers
    if now_ny.weekday() >= 5:
        return signals, compute_stats(signals)

    now_ts = int(now_utc.timestamp())
    fired_group_candles = set()

    # 2. Scan all 5 assets (NO weekly cap — every clean intraday QT setup is captured!)
    for key in ["NAS100", "XAUUSD", "SPX500", "US30", "XAGUSD"]:
        ev = evaluated_map.get(key)
        if not ev or ev["bias"] not in ("BULLISH", "BEARISH"):
            continue

        # Max 1 active signal per asset
        if any(s.get("status") == "ACTIVE" and s.get("asset_key") == key for s in signals):
            continue

        # 90-minute cooldown per asset to avoid double-firing on the same move
        asset_recent = False
        for s in signals:
            if s.get("asset_key") == key:
                try:
                    prev_dt = datetime.fromisoformat(s["created_at"].replace("Z", "+00:00"))
                    if (now_utc - prev_dt).total_seconds() < 5400:
                        asset_recent = True
                        break
                except Exception:
                    pass
        if asset_recent:
            continue

        meta = ev.get("_internal") or {}
        q6, q90 = meta.get("q6"), meta.get("q90")

        # Intraday active windows: Q2 London, Q3 NY AM, Q4 NY PM in 90m Q2 (Manip) or Q3 (Distrib)
        if q6 not in (2, 3, 4) or q90 not in (2, 3):
            continue

        bias = ev["bias"]
        levels = (meta.get("two_val"), meta.get("tdo_val"), meta.get("tso_val"))
        dc_hit = meta.get("dc_ssmt") == bias
        m90_hit = meta.get("m90_ssmt") == bias
        h1_hit = meta.get("h1_ssmt") == bias

        chosen = None

        # Priority A: Confirmed 1H C2 Closure + (SSMT or True Open Reclaim)
        c2_1h = meta.get("latest_1h_c2")
        if c2_1h and c2_1h["side"] == bias:
            bar = c2_1h["c2"]
            to_rec = check_to_reclaim(bar, bias, levels)
            if dc_hit or m90_hit or h1_hit or to_rec:
                chosen = ("1H C2 · QT", c2_1h, to_rec, False)

        # Priority B: Confirmed 15m C2 Closure + Swing Sweep + (6H/90m SSMT or True Open Reclaim)
        if chosen is None:
            c2_15 = meta.get("latest_15m_c2")
            closed_15m = meta.get("closed_15m") or []
            if c2_15 and c2_15["side"] == bias and len(closed_15m) >= 8:
                bar = c2_15["c2"]
                sw_ok = is_swing_sweep(closed_15m, len(closed_15m) - 1, bias, lookback=6)
                to_rec = check_to_reclaim(bar, bias, levels)
                if sw_ok and (dc_hit or m90_hit or to_rec):
                    chosen = ("15m C2 · QT", c2_15, to_rec, True)

        if chosen is None:
            continue

        tf_label, c2, to_rec, is_sw = chosen
        c2_bar = c2["c2"]
        c2_ts = c2_bar["t"]

        # Avoid duplicate candle on same asset or identical index candle firing twice at once
        if any(s.get("asset_key") == key and s.get("c2_ts") == c2_ts and s.get("timeframe") == tf_label for s in signals):
            continue
        group_candle_sig = (ev["group"], tf_label, c2_ts)
        if group_candle_sig in fired_group_candles:
            continue

        side = "LONG" if bias == "BULLISH" else "SHORT"
        entry = c2_bar["c"]
        if side == "LONG":
            stop = min(c2_bar["l"], c2["c1"]["l"])
            risk = entry - stop
            if risk <= 0:
                continue
            tp1, tp2 = entry + risk * 1.5, entry + risk * 2.5
        else:
            stop = max(c2_bar["h"], c2["c1"]["h"])
            risk = stop - entry
            if risk <= 0:
                continue
            tp1, tp2 = entry - risk * 1.5, entry - risk * 2.5

        # Filter micro-noise candles (risk must be at least 0.06% of price)
        if (risk / entry) < 0.0006:
            continue

        tags = [f"{Q6_NAMES[q6]} · {Q90_PHASES[q90]}", tf_label.split(" · ")[0]]
        if dc_hit: tags.append("6H DC SSMT")
        if m90_hit: tags.append("90m SSMT")
        if h1_hit and not (dc_hit or m90_hit): tags.append("1H SSMT")
        if to_rec: tags.append("True Open Reclaim")
        if is_sw: tags.append("Swing Sweep")

        new_sig = {
            "id": f"qt-{key}-{tf_label[:2]}-{c2_ts}",
            "asset_key": key,
            "asset": key,
            "timeframe": tf_label,
            "side": side,
            "status": "ACTIVE",
            "tp1_reached": False,
            "result_r": None,
            "entry_zone": fmt_price(entry, key),
            "stop_level": fmt_price(stop, key),
            "target_1": fmt_price(tp1, key),
            "target_2": fmt_price(tp2, key),
            "entry_num": round(entry, 4),
            "stop_num": round(stop, 4),
            "tp1_num": round(tp1, 4),
            "tp2_num": round(tp2, 4),
            "c2_ts": c2_ts,
            "ny_session": Q6_NAMES[q6],
            "rationale": " + ".join(tags),
            "created_at": now_utc.isoformat(),
            "closed_at": None,
            "source": "QT-AUTO",
        }
        signals.insert(0, new_sig)
        fired_group_candles.add(group_candle_sig)

    return signals, compute_stats(signals)


def compute_stats(signals):
    wins = sum(1 for s in signals if s.get("status") in ("TP HIT", "TP1 HIT", "TP2 HIT"))
    losses = sum(1 for s in signals if s.get("status") == "INVALIDATED")
    active = sum(1 for s in signals if s.get("status") == "ACTIVE")
    closed = wins + losses
    wr = round((wins / closed) * 100.0, 1) if closed > 0 else 0.0
    return {
        "total": len(signals),
        "active": active,
        "wins": wins,
        "losses": losses,
        "closed": closed,
        "win_rate": wr,
    }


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
        "engine": "YoussefQTT Pure QT Engine v6 (Intraday + Permanent History)",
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
    summary = " | ".join(f"{a['key']}={a['bias']}" for a in evaluated_list)
    print(f"[QT v6] {payload['updated_ny_display']} | {Q6_NAMES[q6_now]} / {Q90_PHASES[q90_now]} | {summary} | Signals={stats['total']} (Active={stats['active']}, W={stats['wins']}, L={stats['losses']})")


if __name__ == "__main__":
    main()
