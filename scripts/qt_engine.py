#!/usr/bin/env python3
import html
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

    # HTF 50% Equilibrium Levels (Previous Day 50% EQ + Previous 6H Quarter 50% EQ)
    prev_day_eq = None
    if len(bars_1d) >= 2:
        prev_day_eq = (bars_1d[-2]["h"] + bars_1d[-2]["l"]) / 2.0

    p6_keys = sorted(p_6h.keys())
    prev_6h_eq = None
    if len(p6_keys) >= 2:
        prev_blk = p_6h[p6_keys[-2]]
        prev_6h_eq = (prev_blk["h"] + prev_blk["l"]) / 2.0

    # Sequential SMT across Triad / Metals
    dc_ssmt = m90_ssmt = h1_ssmt = None
    sib_tdo_bull = []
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
        s_to = compute_true_opens(sib["bars_15m"], now_ny)
        if s_to["tdo"] is not None:
            sib_tdo_bull.append(sib["price"] > s_to["tdo"])

    # Confirmed HTF 4H C2 + LTF 1H / 15m C2
    c2_4h = None
    for off in (-1, -2, -3, -4):
        hit = detect_c2(closed_4h, off)
        if hit:
            c2_4h = hit
            break
    c2_1h_latest = detect_c2(closed_1h, -1)
    c2_15m_latest = detect_c2(closed_15m, -1)

    above_two    = (to["two"] is not None) and (price > to["two"])
    above_tdo    = (to["tdo"] is not None) and (price > to["tdo"])
    above_tso    = (to["tso"] is not None) and (price > to["tso"])
    above_day_eq = (prev_day_eq is not None) and (price > prev_day_eq)
    above_6h_eq  = (prev_6h_eq is not None) and (price > prev_6h_eq)

    # ==========================================================================
    # HTF STABLE DAILY BIAS (ZERO TSO / ZERO 90m / ZERO intraday noise)
    # Pillars: TWO + TDO + Prev Day 50% EQ + 6H 50% EQ + 6H DC SSMT + 4H C2 + Triad TDO
    # ==========================================================================
    score = 0.0
    tags = []

    if to["two"] is not None:
        score += 1.5 if above_two else -1.5
    if to["tdo"] is not None:
        score += 2.5 if above_tdo else -2.5
    if prev_day_eq is not None:
        score += 1.5 if above_day_eq else -1.5
    if prev_6h_eq is not None:
        score += 1.0 if above_6h_eq else -1.0

    if sib_tdo_bull:
        if above_tdo and all(sib_tdo_bull):
            score += 1.5
        elif (to["tdo"] is not None and not above_tdo) and all(not x for x in sib_tdo_bull):
            score -= 1.5

    if dc_ssmt:
        score += 2.5 if dc_ssmt == "BULLISH" else -2.5
        tags.append("6H DC SSMT")
    if c2_4h:
        score += 2.0 if c2_4h["side"] == "BULLISH" else -2.0
        tags.append("4H C2")

    score = round(score, 2)

    bull_rev = (dc_ssmt == "BULLISH") or (c2_4h and c2_4h["side"] == "BULLISH")
    bear_rev = (dc_ssmt == "BEARISH") or (c2_4h and c2_4h["side"] == "BEARISH")
    bull_exp = above_tdo and (above_two or above_day_eq)
    bear_exp = (to["tdo"] is not None and not above_tdo) and ((to["two"] is not None and not above_two) or (prev_day_eq is not None and not above_day_eq))

    if score >= 3.5 and (bull_exp or bull_rev):
        bias = "BULLISH"
        mode = "HTF Expansion" if (bull_exp and not bull_rev) else ("HTF Reversal" if not bull_exp else "HTF Rev + Exp")
    elif score <= -3.5 and (bear_exp or bear_rev):
        bias = "BEARISH"
        mode = "HTF Expansion" if (bear_exp and not bear_rev) else ("HTF Reversal" if not bear_exp else "HTF Rev + Exp")
    else:
        bias = "NEUTRAL"
        mode = "HTF Range"

    # Same-Day HTF Stability Lock: never flicker to NEUTRAL during a pullback if price holds TDO side
    prev_bias = (prev_item or {}).get("bias")
    prev_day = (prev_item or {}).get("bias_day")
    if prev_day == to["tday"] and bias == "NEUTRAL":
        if prev_bias == "BULLISH" and above_tdo and score >= 1.0:
            bias = "BULLISH"
            mode = "HTF Hold > TDO"
        elif prev_bias == "BEARISH" and (to["tdo"] is not None and not above_tdo) and score <= -1.0:
            bias = "BEARISH"
            mode = "HTF Hold < TDO"

    summary_parts = [mode]
    if bias == "BULLISH":
        summary_parts.append("> TDO/TWO" if (above_tdo and above_two) else "> TDO" if above_tdo else "HTF SSMT/C2")
    elif bias == "BEARISH":
        summary_parts.append("< TDO/TWO" if (not above_tdo and not above_two) else "< TDO" if not above_tdo else "HTF SSMT/C2")
    if tags:
        summary_parts.append(tags[0])

    active_since = (prev_item or {}).get("active_since") if prev_bias == bias and (prev_item or {}).get("active_since") else now_utc.isoformat()

    return {
        "key": key,
        "label": adata["label"],
        "group": adata["group"],
        "bias": bias,
        "bias_day": to["tday"],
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
    signals = list(existing_signals or [])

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
                        sig["status"] = "INVALIDATED"; sig["result_r"] = "-1.0R"; sig["closed_at"] = now_utc.isoformat(); break
                    if b["h"] >= tp2_v:
                        sig["tp1_reached"] = True; sig["status"] = "TP2 HIT"; sig["result_r"] = "+2.5R"; sig["closed_at"] = now_utc.isoformat(); break
                    if b["h"] >= tp1_v:
                        tp1_hit = True; sig["tp1_reached"] = True
                else:
                    if b["h"] >= tp2_v:
                        sig["status"] = "TP2 HIT"; sig["result_r"] = "+2.5R"; sig["closed_at"] = now_utc.isoformat(); break
                    if entry_v > 0 and b["l"] <= entry_v:
                        sig["status"] = "TP1 HIT"; sig["result_r"] = "+1.5R"; sig["closed_at"] = now_utc.isoformat(); break
            else:
                if not tp1_hit:
                    if b["h"] >= stop_v:
                        sig["status"] = "INVALIDATED"; sig["result_r"] = "-1.0R"; sig["closed_at"] = now_utc.isoformat(); break
                    if b["l"] <= tp2_v:
                        sig["tp1_reached"] = True; sig["status"] = "TP2 HIT"; sig["result_r"] = "+2.5R"; sig["closed_at"] = now_utc.isoformat(); break
                    if b["l"] <= tp1_v:
                        tp1_hit = True; sig["tp1_reached"] = True
                else:
                    if b["l"] <= tp2_v:
                        sig["status"] = "TP2 HIT"; sig["result_r"] = "+2.5R"; sig["closed_at"] = now_utc.isoformat(); break
                    if entry_v > 0 and b["h"] >= entry_v:
                        sig["status"] = "TP1 HIT"; sig["result_r"] = "+1.5R"; sig["closed_at"] = now_utc.isoformat(); break

    if now_ny.weekday() >= 5:
        return signals, compute_stats(signals)

    fired_group_candles = set()

    for key in ["NAS100", "XAUUSD", "EURUSD", "GBPUSD", "SPX500", "US30", "XAGUSD"]:
        ev = evaluated_map.get(key)
        if not ev or ev["bias"] not in ("BULLISH", "BEARISH"):
            continue
        if any(s.get("status") == "ACTIVE" and s.get("asset_key") == key for s in signals):
            continue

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
        if q6 not in (2, 3, 4) or q90 not in (2, 3):
            continue

        bias = ev["bias"]
        levels = (meta.get("two_val"), meta.get("tdo_val"), meta.get("tso_val"))
        dc_hit = meta.get("dc_ssmt") == bias
        m90_hit = meta.get("m90_ssmt") == bias
        h1_hit = meta.get("h1_ssmt") == bias

        chosen = None
        c2_1h = meta.get("latest_1h_c2")
        if c2_1h and c2_1h["side"] == bias:
            bar = c2_1h["c2"]
            to_rec = check_to_reclaim(bar, bias, levels)
            if dc_hit or m90_hit or h1_hit or to_rec:
                chosen = ("1H C2 · QT", c2_1h, to_rec, False)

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

        min_risk_pct = 0.0004 if ev["group"] == "FX" else 0.0006
        if (risk / entry) < min_risk_pct:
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
            "entry_num": round(entry, 5),
            "stop_num": round(stop, 5),
            "tp1_num": round(tp1, 5),
            "tp2_num": round(tp2, 5),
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
    return {"total": len(signals), "active": active, "wins": wins, "losses": losses, "closed": closed, "win_rate": wr}



# === TELEGRAM_ALERTS_START ===
def send_telegram(text):
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.environ.get("TELEGRAM_CHAT_ID", "").strip()
    if not token or not chat_id:
        return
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
    except Exception as e:
        print(f"[TG WARN] {e}")


def notify_telegram(prev_assets, prev_sig_snap, evaluated_list, signals, payload):
    if not os.environ.get("TELEGRAM_BOT_TOKEN") or not os.environ.get("TELEGRAM_CHAT_ID"):
        return

    for sig in signals:
        sid = sig.get("id")
        if not sid:
            continue
        asset = html.escape(str(sig.get("asset", "")))
        side = html.escape(str(sig.get("side", "")))
        tf = html.escape(str(sig.get("timeframe", "")))
        sess = html.escape(str(sig.get("ny_session", "NY")))
        entry = html.escape(str(sig.get("entry_zone", "--")))
        stop = html.escape(str(sig.get("stop_level", "--")))
        tp1 = html.escape(str(sig.get("target_1", "--")))
        tp2 = html.escape(str(sig.get("target_2", "--")))
        rat = html.escape(str(sig.get("rationale", "")))
        st = sig.get("status")
        tp1_r = bool(sig.get("tp1_reached"))

        if sid not in prev_sig_snap:
            icon = "🟢" if side == "LONG" else "🔴"
            send_telegram(
                f"{icon} <b>QT {side} · {asset}</b> ({tf})\n"
                f"🕒 {sess} · {html.escape(payload.get('updated_ny_display', ''))}\n\n"
                f"<b>Entry:</b> <code>{entry}</code>\n"
                f"<b>SL:</b> <code>{stop}</code>\n"
                f"<b>TP1 (1.5R):</b> <code>{tp1}</code>\n"
                f"<b>TP2 (2.5R):</b> <code>{tp2}</code>\n\n"
                f"📌 {rat}\n"
                f"🔗 https://themimo18.github.io/youssefqtt/"
            )
        else:
            old_st, old_tp1 = prev_sig_snap[sid]
            if old_st == "ACTIVE" and st != "ACTIVE":
                res_r = html.escape(str(sig.get("result_r") or ""))
                icon = "✅" if "TP" in str(st) else "❌"
                send_telegram(
                    f"{icon} <b>{html.escape(str(st))} ({res_r}) · {asset} {side}</b>\n"
                    f"Entry <code>{entry}</code> · {tf}"
                )
            elif old_st == "ACTIVE" and st == "ACTIVE" and (not old_tp1) and tp1_r:
                send_telegram(
                    f"🎯 <b>TP1 HIT (+1.5R) · {asset} {side}</b>\n"
                    f"TP1 <code>{tp1}</code> reached — SL locked at BE (<code>{entry}</code>). Running for TP2 <code>{tp2}</code>."
                )

    shifts = []
    for a in evaluated_list:
        k = a.get("key")
        old_b = (prev_assets.get(k) or {}).get("bias")
        new_b = a.get("bias")
        if old_b and old_b != new_b and new_b in ("BULLISH", "BEARISH"):
            arrow = "🟢 BULLISH ▲" if new_b == "BULLISH" else "🔴 BEARISH ▼"
            shifts.append(f"• <b>{html.escape(k)}</b>: {arrow} ({html.escape(str(a.get('summary', '')))})")

    if shifts:
        q = payload.get("current_quarter") or {}
        q_lbl = html.escape(f"{q.get('q6_label', '')} · {q.get('q90_label', '')}")
        send_telegram(
            f"⚡ <b>YoussefQTt HTF Bias Shift</b>\n"
            f"🕒 {q_lbl}\n\n" + "\n".join(shifts)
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
        "engine": "YoussefQTT Pure QT Engine v7 (HTF Stable Daily Bias + Intraday History)",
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
    summary = " | ".join(f"{a['key']}={a['bias']}({a['score']})" for a in evaluated_list)
    print(f"[QT v7 HTF-STABLE] {payload['updated_ny_display']} | {Q6_NAMES[q6_now]} / {Q90_PHASES[q90_now]} | {summary}")


if __name__ == "__main__":
    main()
