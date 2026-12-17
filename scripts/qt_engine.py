#!/usr/bin/env python3
import json
import urllib.request
import urllib.parse
from datetime import datetime, timedelta, timezone
from pathlib import Path

OUT_FILE = Path("qt-engine.json")

INDEX_ASSETS = [
    {"key": "SP500", "label": "S&P 500", "symbol": "ES=F", "fallback": "^GSPC"},
    {"key": "NAS100", "label": "Nasdaq 100", "symbol": "NQ=F", "fallback": "^NDX"},
    {"key": "DOW", "label": "Dow", "symbol": "YM=F", "fallback": "^DJI"},
]

FX_ASSETS = [
    {"key": "EURUSD", "label": "EUR/USD", "symbol": "EURUSD=X", "fallback": None},
    {"key": "GBPUSD", "label": "GBP/USD", "symbol": "GBPUSD=X", "fallback": None},
    {"key": "DXY", "label": "US Dollar (DXY)", "symbol": "DX=F", "fallback": "DX-Y.NYB"},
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
    """Map NY timestamp to Trader Daye Quarterly Theory coordinates."""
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
                return {
                    "key": item["key"],
                    "label": item["label"],
                    "symbol": sym,
                    "price": round(float(price), 4 if "USD" in item["key"] else 2),
                    "change_pct": round(float(pct), 2),
                    "bars_15m": bars_15m,
                    "bars_1h": h1["bars"],
                }
        except Exception:
            continue
    return None


def aggregate_quarters(bars_15m, level="6H"):
    """Build exact NY-aligned 6H or 90m OHLC quarter blocks keyed by QT coordinates."""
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
    """Exact C2 Closure on confirmed candle at idx vs idx-1."""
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
    """
    True Week Open (TWO): Monday 18:00 NY (start of Weekly Q2)
    True Day Open  (TDO): 00:00 NY (start of Daily Q2 London)
    True Session Open (TSO): Start of 90m Q2 in current 6H session (19:30 / 01:30 / 07:30 / 13:30 NY)
    """
    tday_now, q6_now, q90_now = qt_coords(now_ny)

    two = None
    tdo = None
    tso = None
    last_tdo = None
    last_tso = None

    # Find latest Monday 18:00 NY on or before now_ny
    # weekday(): Mon=0 .. Sun=6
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

    # Fallback if exact :00/:30 bar was skipped by feed
    if tdo is None:
        q6_blocks = aggregate_quarters(bars_15m, "6H")
        if (tday_now, 2) in q6_blocks:
            tdo = q6_blocks[(tday_now, 2)]["o"]
        else:
            tdo = last_tdo

    if tso is None:
        q90_blocks = aggregate_quarters(bars_15m, "90M")
        if (tday_now, q6_now, 2) in q90_blocks:
            tso = q90_blocks[(tday_now, q6_now, 2)]["o"]
        else:
            tso = last_tso

    if two is None and bars_15m:
        two = bars_15m[0]["o"]

    return {
        "two": two,
        "tdo": tdo,
        "tso": tso,
        "q6": q6_now,
        "q6_label": Q6_NAMES[q6_now],
        "q90": q90_now,
        "q90_label": Q90_PHASES[q90_now],
    }


def detect_ssmt_blocks(blocks_a, blocks_b, inverse=False):
    """
    Sequential SMT across matched Quarter blocks (6H DC SSMT or 90m SSMT).
    Checks the latest quarter vs previous quarter (and falls back 1 step if current just opened).
    """
    common = sorted(set(blocks_a.keys()) & set(blocks_b.keys()))
    if len(common) < 3:
        return None

    # Check latest 2 sequential transitions (most recent first)
    pairs_to_check = [(common[-2], common[-1]), (common[-3], common[-2])]
    for prev_k, curr_k in pairs_to_check:
        a1, a2 = blocks_a[prev_k], blocks_a[curr_k]
        b1, b2 = blocks_b[prev_k], blocks_b[curr_k]

        if not inverse:
            bull_a = (a2["l"] < a1["l"]) and (b2["l"] >= b1["l"])
            bull_b = (b2["l"] < b1["l"]) and (a2["l"] >= a1["l"])
            bear_a = (a2["h"] > a1["h"]) and (b2["h"] <= b1["h"])
            bear_b = (b2["h"] > b1["h"]) and (a2["h"] <= a1["h"])
        else:
            # Inverse correlation (e.g., EUR/USD vs DXY)
            bull_a = (a2["l"] < a1["l"]) and (b2["h"] <= b1["h"])
            bull_b = (a2["l"] >= a1["l"]) and (b2["h"] > b1["h"])
            bear_a = (a2["h"] > a1["h"]) and (b2["l"] >= b1["l"])
            bear_b = (a2["h"] <= a1["h"]) and (b2["l"] < b1["l"])

        bull = bull_a or bull_b
        bear = bear_a or bear_b
        if bull and not bear:
            return {"side": "LONG", "key": curr_k}
        if bear and not bull:
            return {"side": "SHORT", "key": curr_k}
    return None


def detect_1h_ssmt(bars_a, bars_b, inverse=False):
    """1H Sequential SMT on aligned last 2 confirmed 1H candles."""
    map_a = {b["t"]: b for b in bars_a[:-1]}
    map_b = {b["t"]: b for b in bars_b[:-1]}
    common = sorted(set(map_a.keys()) & set(map_b.keys()))
    if len(common) < 2:
        return None
    a1, a2 = map_a[common[-2]], map_a[common[-1]]
    b1, b2 = map_b[common[-2]], map_b[common[-1]]
    if not inverse:
        bull = (a2["l"] < a1["l"] and b2["l"] >= b1["l"]) or (b2["l"] < b1["l"] and a2["l"] >= a1["l"])
        bear = (a2["h"] > a1["h"] and b2["h"] <= b1["h"]) or (b2["h"] > b1["h"] and a2["h"] <= a1["h"])
    else:
        bull = (a2["l"] < a1["l"] and b2["h"] <= b1["h"]) or (a2["l"] >= a1["l"] and b2["h"] > b1["h"])
        bear = (a2["h"] > a1["h"] and b2["l"] >= b1["l"]) or (a2["h"] <= a1["h"] and b2["l"] < b1["l"])
    if bull and not bear:
        return "LONG"
    if bear and not bull:
        return "SHORT"
    return None


def fmt_price(val, asset_key):
    if val is None:
        return "--"
    decimals = 4 if asset_key in ("EURUSD", "GBPUSD") else 2
    return f"{val:,.{decimals}f}"


def evaluate_qt_group(group_name, assets_map, prev_bias, now_utc, now_ny):
    if group_name == "INDEXES":
        prim = assets_map.get("NAS100")
        sib1 = assets_map.get("SP500")
        sib2 = assets_map.get("DOW")
        tag_assets = "S&P 500 · Nasdaq 100"
        prim_key = "NAS100"
        inv_sib2 = False
    else:
        prim = assets_map.get("EURUSD")
        sib1 = assets_map.get("GBPUSD")
        sib2 = assets_map.get("DXY")
        tag_assets = "EUR/USD · GBP/USD"
        prim_key = "EURUSD"
        inv_sib2 = True

    if not prim:
        return prev_bias or {
            "direction": "NEUTRAL",
            "headline": "Stand aside",
            "tag": f"{tag_assets} · Quiet",
            "description": "Market data temporarily unavailable.",
            "active_since": now_utc.isoformat(),
            "score": 0,
            "reasons": [],
            "true_opens": {},
            "ssmt": {},
        }

    bars_15m = prim["bars_15m"]
    closed_1h = prim["bars_1h"][:-1] if len(prim["bars_1h"]) > 3 else prim["bars_1h"]
    bars_4h = resample_4h(prim["bars_1h"])
    closed_4h = bars_4h[:-1] if len(bars_4h) > 3 else bars_4h

    # 1. Quarters & True Opens
    to = compute_true_opens(bars_15m, now_ny)
    price = prim["price"]

    # 2. Sequential SMT (6H DC SSMT, 90m SSMT, 1H SSMT) across Triad
    p_6h = aggregate_quarters(bars_15m, "6H")
    p_90 = aggregate_quarters(bars_15m, "90M")

    dc_ssmt = None
    m90_ssmt = None
    h1_ssmt = None

    if sib1:
        s1_6h = aggregate_quarters(sib1["bars_15m"], "6H")
        s1_90 = aggregate_quarters(sib1["bars_15m"], "90M")
        dc_ssmt = detect_ssmt_blocks(p_6h, s1_6h, inverse=False)
        m90_ssmt = detect_ssmt_blocks(p_90, s1_90, inverse=False)
        h1_ssmt = detect_1h_ssmt(prim["bars_1h"], sib1["bars_1h"], inverse=False)

    if sib2:
        s2_6h = aggregate_quarters(sib2["bars_15m"], "6H")
        s2_90 = aggregate_quarters(sib2["bars_15m"], "90M")
        if dc_ssmt is None:
            dc_ssmt = detect_ssmt_blocks(p_6h, s2_6h, inverse=inv_sib2)
        if m90_ssmt is None:
            m90_ssmt = detect_ssmt_blocks(p_90, s2_90, inverse=inv_sib2)
        if h1_ssmt is None:
            h1_ssmt = detect_1h_ssmt(prim["bars_1h"], sib2["bars_1h"], inverse=inv_sib2)

    # 3. Confirmed 4H & 1H C2 Closures
    c2_4h = detect_c2(closed_4h, -1) or detect_c2(closed_4h, -2)
    c2_1h_latest = detect_c2(closed_1h, -1)
    c2_1h_recent = c2_1h_latest or detect_c2(closed_1h, -2)

    # 4. 100% Pure Quarterly Theory Confluence Score (ZERO EMA / ZERO lagging indicators)
    score = 0.0
    reasons = []

    if dc_ssmt:
        if dc_ssmt["side"] == "LONG":
            score += 3.0
            reasons.append("Bullish 6H DC SSMT")
        else:
            score -= 3.0
            reasons.append("Bearish 6H DC SSMT")

    if m90_ssmt:
        if m90_ssmt["side"] == "LONG":
            score += 2.0
            reasons.append("Bullish 90m SSMT")
        else:
            score -= 2.0
            reasons.append("Bearish 90m SSMT")

    if c2_4h:
        if c2_4h["side"] == "LONG":
            score += 2.0
            reasons.append("4H Bullish C2")
        else:
            score -= 2.0
            reasons.append("4H Bearish C2")

    if c2_1h_recent:
        if c2_1h_recent["side"] == "LONG":
            score += 1.5
            reasons.append("1H Bullish C2")
        else:
            score -= 1.5
            reasons.append("1H Bearish C2")

    # True Open Positioning (PO3: Distribution above/below True Opens)
    above_tdo = (to["tdo"] is not None) and (price > to["tdo"])
    above_tso = (to["tso"] is not None) and (price > to["tso"])
    above_two = (to["two"] is not None) and (price > to["two"])

    if to["tdo"] is not None:
        score += 1.0 if above_tdo else -1.0
        reasons.append("Above TDO" if above_tdo else "Below TDO")
    if to["tso"] is not None:
        score += 1.0 if above_tso else -1.0
        reasons.append("Above TSO" if above_tso else "Below TSO")
    if to["two"] is not None:
        score += 0.5 if above_two else -0.5

    score = round(score, 2)

    # Require real QT footprint (SSMT or C2 + True Open alignment)
    has_bull_footprint = (
        (dc_ssmt and dc_ssmt["side"] == "LONG")
        or (m90_ssmt and m90_ssmt["side"] == "LONG")
        or (c2_4h and c2_4h["side"] == "LONG")
    )
    has_bear_footprint = (
        (dc_ssmt and dc_ssmt["side"] == "SHORT")
        or (m90_ssmt and m90_ssmt["side"] == "SHORT")
        or (c2_4h and c2_4h["side"] == "SHORT")
    )

    if score >= 3.0 and has_bull_footprint:
        direction = "LONG"
        headline = "Longs favoured"
        tag = f"{tag_assets} · Active"
        desc = (
            f"Quarterly Theory alignment favours longs on {tag_assets.replace(' · ', ' and ')} "
            f"({to['q6_label']} · {to['q90_label']}). Execute on LTF sweep/CISD around True Opens."
        )
    elif score <= -3.0 and has_bear_footprint:
        direction = "SHORT"
        headline = "Shorts favoured"
        tag = f"{tag_assets} · Active"
        desc = (
            f"Quarterly Theory alignment favours shorts on {tag_assets.replace(' · ', ' and ')} "
            f"({to['q6_label']} · {to['q90_label']}). Execute on LTF sweep/CISD around True Opens."
        )
    else:
        direction = "NEUTRAL"
        headline = "Stand aside"
        tag = f"{tag_assets} · Quiet"
        desc = (
            f"No high-conviction Quarterly Theory alignment in {to['q6_label']} ({to['q90_label']}). "
            f"Waiting for clean DC/90m SSMT + True Open displacement."
        )

    prev_dir = (prev_bias or {}).get("direction")
    active_since = (
        (prev_bias or {}).get("active_since")
        if prev_dir == direction and (prev_bias or {}).get("active_since")
        else now_utc.isoformat()
    )

    return {
        "direction": direction,
        "headline": headline,
        "tag": tag,
        "description": desc,
        "active_since": active_since,
        "score": score,
        "reasons": reasons[:5],
        "quarter": {
            "q6": to["q6"],
            "q6_label": to["q6_label"],
            "q90": to["q90"],
            "q90_label": to["q90_label"],
        },
        "true_opens": {
            "asset": prim_key,
            "two": fmt_price(to["two"], prim_key),
            "two_pos": "ABOVE" if above_two else "BELOW",
            "tdo": fmt_price(to["tdo"], prim_key),
            "tdo_pos": "ABOVE" if above_tdo else "BELOW",
            "tso": fmt_price(to["tso"], prim_key),
            "tso_pos": "ABOVE" if above_tso else "BELOW",
        },
        "ssmt": {
            "dc_6h": dc_ssmt["side"] if dc_ssmt else "NONE",
            "m90": m90_ssmt["side"] if m90_ssmt else "NONE",
            "h1": h1_ssmt or "NONE",
        },
        "_internal": {
            "closed_1h": closed_1h,
            "latest_1h_c2": c2_1h_latest,
            "dc_ssmt": dc_ssmt,
            "m90_ssmt": m90_ssmt,
            "h1_ssmt": h1_ssmt,
            "q6": to["q6"],
            "q90": to["q90"],
        },
    }


def monday_ny_start(now_ny):
    mon = now_ny - timedelta(days=now_ny.weekday())
    return mon.replace(hour=0, minute=0, second=0, microsecond=0)


def update_and_generate_signals(existing_signals, assets_map, idx_bias, fx_bias, now_utc, now_ny):
    signals = list(existing_signals or [])

    # 1. Auto-manage existing ACTIVE signals
    for sig in signals:
        if sig.get("status") != "ACTIVE":
            continue
        adata = assets_map.get(sig.get("asset_key"))
        if not adata:
            continue
        c2_ts = sig.get("c2_ts", 0)
        later = [b for b in adata["bars_15m"] if b["t"] > c2_ts]
        stop_v = float(sig["stop_num"])
        tp1_v = float(sig["tp1_num"])
        side = sig["side"]
        for b in later:
            if side == "LONG":
                if b["l"] <= stop_v:
                    sig["status"] = "INVALIDATED"
                    sig["closed_at"] = now_utc.isoformat()
                    break
                if b["h"] >= tp1_v:
                    sig["status"] = "TP HIT"
                    sig["closed_at"] = now_utc.isoformat()
                    break
            else:
                if b["h"] >= stop_v:
                    sig["status"] = "INVALIDATED"
                    sig["closed_at"] = now_utc.isoformat()
                    break
                if b["l"] <= tp1_v:
                    sig["status"] = "TP HIT"
                    sig["closed_at"] = now_utc.isoformat()
                    break

    # 2. Enforce max 3 selective signals per week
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

    # 3. Pure QT Signal Trigger: Active Bias + Q2/Q3 Window (London/NY) + SSMT + Confirmed 1H C2
    for prim_key, group_bias in [("NAS100", idx_bias), ("EURUSD", fx_bias)]:
        if len(week_signals) >= 3:
            break
        bias_dir = group_bias.get("direction")
        if bias_dir not in ("LONG", "SHORT"):
            continue
        if any(s.get("status") == "ACTIVE" and s.get("asset_key") == prim_key for s in signals):
            continue

        meta = group_bias.get("_internal") or {}
        q6 = meta.get("q6")
        q90 = meta.get("q90")

        # Only trigger during Q2 (London), Q3 (NY AM), or Q4 (NY PM) and in 90m Q2 (Manip) or Q3 (Distrib)
        if q6 not in (2, 3, 4) or q90 not in (2, 3):
            continue

        c2 = meta.get("latest_1h_c2")
        if not c2 or c2["side"] != bias_dir:
            continue

        dc_hit = meta.get("dc_ssmt") and meta["dc_ssmt"]["side"] == bias_dir
        m90_hit = meta.get("m90_ssmt") and meta["m90_ssmt"]["side"] == bias_dir
        h1_hit = meta.get("h1_ssmt") == bias_dir
        if not (dc_hit or m90_hit or h1_hit):
            continue

        c2_bar = c2["c2"]
        c2_ts = c2_bar["t"]
        if any(s.get("asset_key") == prim_key and s.get("c2_ts") == c2_ts for s in signals):
            continue

        entry = c2_bar["c"]
        if bias_dir == "LONG":
            stop = min(c2_bar["l"], c2["c1"]["l"])
            risk = entry - stop
            if risk <= 0:
                continue
            tp1 = entry + risk * 1.5
            tp2 = entry + risk * 2.5
        else:
            stop = max(c2_bar["h"], c2["c1"]["h"])
            risk = stop - entry
            if risk <= 0:
                continue
            tp1 = entry - risk * 1.5
            tp2 = entry - risk * 2.5

        tags = [f"{Q6_NAMES[q6]} · {Q90_PHASES[q90]}", "1H C2"]
        if dc_hit:
            tags.append("6H DC SSMT")
        if m90_hit:
            tags.append("90m SSMT")
        if h1_hit and not (dc_hit or m90_hit):
            tags.append("1H SSMT")

        new_sig = {
            "id": f"qt-{prim_key}-{c2_ts}",
            "asset_key": prim_key,
            "asset": "NAS100" if prim_key == "NAS100" else "EUR/USD",
            "timeframe": "1H C2 · QT",
            "side": bias_dir,
            "status": "ACTIVE",
            "entry_zone": fmt_price(entry, prim_key),
            "stop_level": fmt_price(stop, prim_key),
            "target_1": fmt_price(tp1, prim_key),
            "target_2": fmt_price(tp2, prim_key),
            "stop_num": round(stop, 5),
            "tp1_num": round(tp1, 5),
            "tp2_num": round(tp2, 5),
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
    idx_prices = []
    fx_prices = []

    for item in INDEX_ASSETS:
        d = get_asset_data(item)
        if d:
            assets_map[item["key"]] = d
            idx_prices.append({"key": d["key"], "label": d["label"], "price": d["price"], "change_pct": d["change_pct"]})

    for item in FX_ASSETS:
        d = get_asset_data(item)
        if d:
            assets_map[item["key"]] = d
            fx_prices.append({"key": d["key"], "label": d["label"], "price": d["price"], "change_pct": d["change_pct"]})

    if not idx_prices:
        idx_prices = (prev.get("prices") or {}).get("INDEXES") or []
    if not fx_prices:
        fx_prices = (prev.get("prices") or {}).get("FX") or []

    idx_bias = evaluate_qt_group("INDEXES", assets_map, (prev.get("bias") or {}).get("INDEXES"), now_utc, now_ny)
    fx_bias = evaluate_qt_group("FX", assets_map, (prev.get("bias") or {}).get("FX"), now_utc, now_ny)

    signals, week_count = update_and_generate_signals(
        prev.get("signals") or [], assets_map, idx_bias, fx_bias, now_utc, now_ny
    )

    idx_clean = {k: v for k, v in idx_bias.items() if k != "_internal"}
    fx_clean = {k: v for k, v in fx_bias.items() if k != "_internal"}

    tday_now, q6_now, q90_now = qt_coords(now_ny)

    payload = {
        "engine": "YoussefQTT Pure Quarterly Theory Engine v2",
        "updated_at": now_utc.isoformat(),
        "updated_ny_display": now_ny.strftime("%a %d %b %H:%M") + " New York",
        "current_quarter": {
            "trading_day": tday_now,
            "q6": q6_now,
            "q6_label": Q6_NAMES[q6_now],
            "q90": q90_now,
            "q90_label": Q90_PHASES[q90_now],
        },
        "weekly_quota": {"used": week_count, "max": 3},
        "bias": {"INDEXES": idx_clean, "FX": fx_clean},
        "prices": {"INDEXES": idx_prices, "FX": fx_prices},
        "signals": signals,
    }

    OUT_FILE.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(
        f"[QT-PURE] {payload['updated_ny_display']} | {Q6_NAMES[q6_now]} / {Q90_PHASES[q90_now]} | "
        f"IDX={idx_clean['direction']} (score={idx_clean['score']}, DC_SSMT={idx_clean['ssmt']['dc_6h']}, 90m_SSMT={idx_clean['ssmt']['m90']}) | "
        f"FX={fx_clean['direction']} (score={fx_clean['score']}, DC_SSMT={fx_clean['ssmt']['dc_6h']})"
    )


if __name__ == "__main__":
    main()
