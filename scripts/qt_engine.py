#!/usr/bin/env python3
import json
import urllib.request
import urllib.parse
from datetime import datetime, timedelta, timezone
from pathlib import Path

OUT_FILE = Path("qt-engine.json")

INDEX_ASSETS = [
    {"key": "NAS100", "label": "NAS100", "symbol": "NQ=F", "fallback": "^NDX"},
    {"key": "SPX500", "label": "SPX500", "symbol": "ES=F", "fallback": "^GSPC"},
    {"key": "US30",   "label": "US30",   "symbol": "YM=F", "fallback": "^DJI"},
]

METALS_ASSETS = [
    {"key": "XAUUSD", "label": "XAUUSD", "symbol": "GC=F", "fallback": "GLD"},
    {"key": "XAGUSD", "label": "XAGUSD", "symbol": "SI=F", "fallback": "SLV"},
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
        return {"side": "LONG", "c1": c1, "c2": c2, "swept": c1["l"]}
    if bear and not bull:
        return {"side": "SHORT", "c1": c1, "c2": c2, "swept": c1["h"]}
    return None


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
            return {"side": "LONG", "key": curr_k}
        if bear and not bull:
            return {"side": "SHORT", "key": curr_k}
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
        return "LONG"
    if bear and not bull:
        return "SHORT"
    return None


def fmt_price(val, asset_key):
    if val is None:
        return "--"
    dec = 3 if asset_key == "XAGUSD" else 2
    return f"{val:,.{dec}f}"


def evaluate_qt_group(group_name, assets_map, prev_bias, now_utc, now_ny):
    if group_name == "INDEXES":
        prim = assets_map.get("NAS100")
        sibs = [a for a in (assets_map.get("SPX500"), assets_map.get("US30")) if a]
        tag_assets = "NAS100 · SPX500 · US30"
        prim_key = "NAS100"
        group_label = "Triad"
    else:
        prim = assets_map.get("XAUUSD")
        sibs = [a for a in (assets_map.get("XAGUSD"),) if a]
        tag_assets = "XAUUSD · XAGUSD"
        prim_key = "XAUUSD"
        group_label = "Metals"

    if not prim:
        return prev_bias or {
            "direction": "NEUTRAL",
            "headline": "Stand aside",
            "tag": f"{tag_assets} · Quiet",
            "description": "Market data temporarily unavailable.",
            "active_since": now_utc.isoformat(),
            "score": 0, "reasons": [], "true_opens": {}, "ssmt": {},
        }

    bars_15m = prim["bars_15m"]
    closed_1h = prim["bars_1h"][:-1] if len(prim["bars_1h"]) > 3 else prim["bars_1h"]
    bars_4h = resample_4h(prim["bars_1h"])
    closed_4h = bars_4h[:-1] if len(bars_4h) > 3 else bars_4h

    to = compute_true_opens(bars_15m, now_ny)
    price = prim["price"]

    p_6h = aggregate_quarters(bars_15m, "6H")
    p_90 = aggregate_quarters(bars_15m, "90M")

    # 1. Previous 6H Quarter 50% Equilibrium (Fractal 50% EQ)
    p6_keys = sorted(p_6h.keys())
    prev_6h_eq = None
    if len(p6_keys) >= 2:
        prev_blk = p_6h[p6_keys[-2]]
        prev_6h_eq = (prev_blk["h"] + prev_blk["l"]) / 2.0

    # 2. Sequential SMT (6H DC / 90m / 1H) across Triad / Metals
    dc_ssmt = m90_ssmt = h1_ssmt = None
    for sib in sibs:
        s_6h = aggregate_quarters(sib["bars_15m"], "6H")
        s_90 = aggregate_quarters(sib["bars_15m"], "90M")
        if dc_ssmt is None:
            dc_ssmt = detect_ssmt_blocks(p_6h, s_6h)
        if m90_ssmt is None:
            m90_ssmt = detect_ssmt_blocks(p_90, s_90)
        if h1_ssmt is None:
            h1_ssmt = detect_1h_ssmt(prim["bars_1h"], sib["bars_1h"])

    # 3. Confirmed 4H & 1H C2 Closures
    c2_4h = None
    for off in (-1, -2, -3, -4):
        hit = detect_c2(closed_4h, off)
        if hit:
            c2_4h = hit
            break

    c2_1h_latest = detect_c2(closed_1h, -1)
    c2_1h_recent = c2_1h_latest or detect_c2(closed_1h, -2)

    # 4. Triad / Pair TDO Alignment (Pure QT Expansion Confirmation)
    above_two = (to["two"] is not None) and (price > to["two"])
    above_tdo = (to["tdo"] is not None) and (price > to["tdo"])
    above_tso = (to["tso"] is not None) and (price > to["tso"])

    sib_tdo_states = []
    for sib in sibs:
        s_to = compute_true_opens(sib["bars_15m"], now_ny)
        if s_to["tdo"] is not None:
            sib_tdo_states.append(sib["price"] > s_to["tdo"])

    all_above_tdo = above_tdo and bool(sib_tdo_states) and all(sib_tdo_states)
    all_below_tdo = (to["tdo"] is not None and not above_tdo) and bool(sib_tdo_states) and all(not x for x in sib_tdo_states)

    # 5. Pure Quarterly Theory Score (Reversal + Expansion, ZERO lagging indicators)
    score = 0.0
    reasons = []

    if dc_ssmt:
        score += 3.0 if dc_ssmt["side"] == "LONG" else -3.0
        reasons.append(("Bullish" if dc_ssmt["side"] == "LONG" else "Bearish") + " 6H DC SSMT")
    if m90_ssmt:
        score += 2.0 if m90_ssmt["side"] == "LONG" else -2.0
        reasons.append(("Bullish" if m90_ssmt["side"] == "LONG" else "Bearish") + " 90m SSMT")
    if h1_ssmt:
        score += 1.0 if h1_ssmt == "LONG" else -1.0
    if c2_4h:
        score += 2.0 if c2_4h["side"] == "LONG" else -2.0
        reasons.append("4H Bullish C2" if c2_4h["side"] == "LONG" else "4H Bearish C2")
    if c2_1h_recent:
        score += 1.0 if c2_1h_recent["side"] == "LONG" else -1.0
        reasons.append("1H Bullish C2" if c2_1h_recent["side"] == "LONG" else "1H Bearish C2")

    if to["two"] is not None:
        score += 1.0 if above_two else -1.0
        reasons.append("Above TWO" if above_two else "Below TWO")
    if to["tdo"] is not None:
        score += 1.5 if above_tdo else -1.5
        reasons.append("Above TDO" if above_tdo else "Below TDO")
    if to["tso"] is not None:
        score += 1.0 if above_tso else -1.0
        reasons.append("Above TSO" if above_tso else "Below TSO")

    if all_above_tdo:
        score += 1.5
        reasons.append(f"{group_label} Bullish > TDO")
    elif all_below_tdo:
        score -= 1.5
        reasons.append(f"{group_label} Bearish < TDO")

    if prev_6h_eq is not None:
        if price > prev_6h_eq:
            score += 1.0
            reasons.append("Above 6H 50% EQ")
        else:
            score -= 1.0
            reasons.append("Below 6H 50% EQ")

    score = round(score, 2)

    bull_reversal = (dc_ssmt and dc_ssmt["side"] == "LONG") or (m90_ssmt and m90_ssmt["side"] == "LONG") or (c2_4h and c2_4h["side"] == "LONG")
    bear_reversal = (dc_ssmt and dc_ssmt["side"] == "SHORT") or (m90_ssmt and m90_ssmt["side"] == "SHORT") or (c2_4h and c2_4h["side"] == "SHORT")
    bull_expansion = all_above_tdo and above_two and above_tso
    bear_expansion = all_below_tdo and (to["two"] is not None and not above_two) and (to["tso"] is not None and not above_tso)

    if score >= 3.5 and (bull_reversal or bull_expansion):
        direction = "LONG"
        headline = "Longs favoured"
        mode = "QT Expansion" if (bull_expansion and not bull_reversal) else ("QT Reversal + Expansion" if bull_expansion else "QT Reversal")
        tag = f"{tag_assets} · {mode}"
        desc = f"{mode} favours longs on {tag_assets} in {to['q6_label']} ({to['q90_label']}). Look for LTF sweep/CISD around True Opens (TDO/TSO)."
    elif score <= -3.5 and (bear_reversal or bear_expansion):
        direction = "SHORT"
        headline = "Shorts favoured"
        mode = "QT Expansion" if (bear_expansion and not bear_reversal) else ("QT Reversal + Expansion" if bear_expansion else "QT Reversal")
        tag = f"{tag_assets} · {mode}"
        desc = f"{mode} favours shorts on {tag_assets} in {to['q6_label']} ({to['q90_label']}). Look for LTF sweep/CISD around True Opens (TDO/TSO)."
    else:
        direction = "NEUTRAL"
        headline = "Stand aside"
        tag = f"{tag_assets} · Quiet / Mixed"
        desc = f"Mixed True Open / Triad positioning in {to['q6_label']} ({to['q90_label']}). Waiting for clean SSMT or full True Open alignment."

    prev_dir = (prev_bias or {}).get("direction")
    active_since = (prev_bias or {}).get("active_since") if prev_dir == direction and (prev_bias or {}).get("active_since") else now_utc.isoformat()

    return {
        "direction": direction,
        "headline": headline,
        "tag": tag,
        "description": desc,
        "active_since": active_since,
        "score": score,
        "reasons": reasons[:6],
        "quarter": {"q6": to["q6"], "q6_label": to["q6_label"], "q90": to["q90"], "q90_label": to["q90_label"]},
        "true_opens": {
            "asset": prim_key,
            "two": fmt_price(to["two"], prim_key), "two_pos": "ABOVE" if above_two else "BELOW",
            "tdo": fmt_price(to["tdo"], prim_key), "tdo_pos": "ABOVE" if above_tdo else "BELOW",
            "tso": fmt_price(to["tso"], prim_key), "tso_pos": "ABOVE" if above_tso else "BELOW",
        },
        "ssmt": {
            "dc_6h": dc_ssmt["side"] if dc_ssmt else "NONE",
            "m90": m90_ssmt["side"] if m90_ssmt else "NONE",
            "h1": h1_ssmt or "NONE",
        },
        "_internal": {
            "closed_1h": closed_1h, "latest_1h_c2": c2_1h_latest,
            "dc_ssmt": dc_ssmt, "m90_ssmt": m90_ssmt, "h1_ssmt": h1_ssmt,
            "q6": to["q6"], "q90": to["q90"],
            "tdo_val": to["tdo"], "tso_val": to["tso"],
        },
    }


def monday_ny_start(now_ny):
    mon = now_ny - timedelta(days=now_ny.weekday())
    return mon.replace(hour=0, minute=0, second=0, microsecond=0)


def update_and_generate_signals(existing_signals, assets_map, idx_bias, met_bias, now_utc, now_ny):
    signals = [s for s in (existing_signals or []) if s.get("asset_key") in ("NAS100", "XAUUSD")]

    for sig in signals:
        if sig.get("status") != "ACTIVE":
            continue
        adata = assets_map.get(sig.get("asset_key"))
        if not adata:
            continue
        later = [b for b in adata["bars_15m"] if b["t"] > sig.get("c2_ts", 0)]
        stop_v = float(sig["stop_num"])
        tp1_v = float(sig["tp1_num"])
        side = sig["side"]
        for b in later:
            if side == "LONG":
                if b["l"] <= stop_v:
                    sig["status"] = "INVALIDATED"; sig["closed_at"] = now_utc.isoformat(); break
                if b["h"] >= tp1_v:
                    sig["status"] = "TP HIT"; sig["closed_at"] = now_utc.isoformat(); break
            else:
                if b["h"] >= stop_v:
                    sig["status"] = "INVALIDATED"; sig["closed_at"] = now_utc.isoformat(); break
                if b["l"] <= tp1_v:
                    sig["status"] = "TP HIT"; sig["closed_at"] = now_utc.isoformat(); break

    mon_start = monday_ny_start(now_ny)
    week_signals = []
    for s in signals:
        try:
            dt = to_ny(datetime.fromisoformat(s["created_at"].replace("Z", "+00:00")))
            if dt >= mon_start:
                week_signals.append(s)
        except Exception:
            pass

    if len(week_signals) >= 3 or now_ny.weekday() >= 5:
        return signals[:12], len(week_signals)

    for prim_key, group_bias in [("NAS100", idx_bias), ("XAUUSD", met_bias)]:
        if len(week_signals) >= 3:
            break
        bias_dir = group_bias.get("direction")
        if bias_dir not in ("LONG", "SHORT"):
            continue
        if any(s.get("status") == "ACTIVE" and s.get("asset_key") == prim_key for s in signals):
            continue

        meta = group_bias.get("_internal") or {}
        q6, q90 = meta.get("q6"), meta.get("q90")
        if q6 not in (2, 3, 4) or q90 not in (2, 3):
            continue

        c2 = meta.get("latest_1h_c2")
        if not c2 or c2["side"] != bias_dir:
            continue

        c2_bar = c2["c2"]
        c2_ts = c2_bar["t"]
        if any(s.get("asset_key") == prim_key and s.get("c2_ts") == c2_ts for s in signals):
            continue

        dc_hit = meta.get("dc_ssmt") and meta["dc_ssmt"]["side"] == bias_dir
        m90_hit = meta.get("m90_ssmt") and meta["m90_ssmt"]["side"] == bias_dir
        h1_hit = meta.get("h1_ssmt") == bias_dir

        # Also allow clean QT True Open sweep/reclaim on the 1H C2 candle
        to_reclaim = False
        for lv in (meta.get("tdo_val"), meta.get("tso_val")):
            if lv is None:
                continue
            if bias_dir == "LONG" and c2_bar["l"] <= lv and c2_bar["c"] > lv:
                to_reclaim = True
            if bias_dir == "SHORT" and c2_bar["h"] >= lv and c2_bar["c"] < lv:
                to_reclaim = True

        if not (dc_hit or m90_hit or h1_hit or to_reclaim):
            continue

        entry = c2_bar["c"]
        if bias_dir == "LONG":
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

        tags = [f"{Q6_NAMES[q6]} · {Q90_PHASES[q90]}", "1H C2"]
        if dc_hit: tags.append("6H DC SSMT")
        if m90_hit: tags.append("90m SSMT")
        if h1_hit and not (dc_hit or m90_hit): tags.append("1H SSMT")
        if to_reclaim: tags.append("True Open Reclaim")

        new_sig = {
            "id": f"qt-{prim_key}-{c2_ts}",
            "asset_key": prim_key,
            "asset": prim_key,
            "timeframe": "1H C2 · QT",
            "side": bias_dir,
            "status": "ACTIVE",
            "entry_zone": fmt_price(entry, prim_key),
            "stop_level": fmt_price(stop, prim_key),
            "target_1": fmt_price(tp1, prim_key),
            "target_2": fmt_price(tp2, prim_key),
            "stop_num": round(stop, 4),
            "tp1_num": round(tp1, 4),
            "tp2_num": round(tp2, 4),
            "c2_ts": c2_ts,
            "ny_session": Q6_NAMES[q6],
            "rationale": " + ".join(tags),
            "created_at": now_utc.isoformat(),
            "source": "QT-AUTO",
        }
        signals.insert(0, new_sig)
        week_signals.append(new_sig)

    return signals[:12], len(week_signals)


def main():
    now_utc = datetime.now(timezone.utc)
    now_ny = to_ny(now_utc)

    prev = {}
    if OUT_FILE.exists():
        try:
            prev = json.loads(OUT_FILE.read_text(encoding="utf-8"))
        except Exception:
            prev = {}

    assets_map = {}
    idx_prices, met_prices = [], []

    for item in INDEX_ASSETS:
        d = get_asset_data(item)
        if d:
            assets_map[item["key"]] = d
            idx_prices.append({"key": d["key"], "label": d["label"], "price": d["price"], "change_pct": d["change_pct"]})

    for item in METALS_ASSETS:
        d = get_asset_data(item)
        if d:
            assets_map[item["key"]] = d
            met_prices.append({"key": d["key"], "label": d["label"], "price": d["price"], "change_pct": d["change_pct"]})

    if not idx_prices:
        idx_prices = (prev.get("prices") or {}).get("INDEXES") or []
    if not met_prices:
        met_prices = (prev.get("prices") or {}).get("METALS") or []

    idx_bias = evaluate_qt_group("INDEXES", assets_map, (prev.get("bias") or {}).get("INDEXES"), now_utc, now_ny)
    met_bias = evaluate_qt_group("METALS", assets_map, (prev.get("bias") or {}).get("METALS"), now_utc, now_ny)

    signals, week_count = update_and_generate_signals(
        prev.get("signals") or [], assets_map, idx_bias, met_bias, now_utc, now_ny
    )

    idx_clean = {k: v for k, v in idx_bias.items() if k != "_internal"}
    met_clean = {k: v for k, v in met_bias.items() if k != "_internal"}
    tday_now, q6_now, q90_now = qt_coords(now_ny)

    payload = {
        "engine": "YoussefQTT Pure QT Engine v4 (Expansion + Reversal)",
        "updated_at": now_utc.isoformat(),
        "updated_ny_display": now_ny.strftime("%a %d %b %H:%M") + " New York",
        "current_quarter": {
            "trading_day": tday_now,
            "q6": q6_now, "q6_label": Q6_NAMES[q6_now],
            "q90": q90_now, "q90_label": Q90_PHASES[q90_now],
        },
        "weekly_quota": {"used": week_count, "max": 3},
        "bias": {"INDEXES": idx_clean, "METALS": met_clean},
        "prices": {"INDEXES": idx_prices, "METALS": met_prices},
        "signals": signals,
    }

    OUT_FILE.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(
        f"[QT-PURE v4] {payload['updated_ny_display']} | {Q6_NAMES[q6_now]} / {Q90_PHASES[q90_now]} | "
        f"INDEXES={idx_clean['direction']} (score={idx_clean['score']}, tag={idx_clean['tag']}) | "
        f"METALS={met_clean['direction']} (score={met_clean['score']}, tag={met_clean['tag']})"
    )


if __name__ == "__main__":
    main()
