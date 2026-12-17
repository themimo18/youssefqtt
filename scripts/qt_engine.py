#!/usr/bin/env python3
import json
import math
import os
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
    {"key": "DXY", "label": "US Dollar (DXY)", "symbol": "DX-Y.NYB", "fallback": "DX=F"},
]


def is_us_dst(dt_utc):
    year = dt_utc.year
    # 2nd Sunday in March at 07:00 UTC (02:00 EST)
    mar1 = datetime(year, 3, 1, tzinfo=timezone.utc)
    dst_start = mar1 + timedelta(days=(6 - mar1.weekday()) % 7 + 7, hours=7)
    # 1st Sunday in November at 06:00 UTC (02:00 EDT)
    nov1 = datetime(year, 11, 1, tzinfo=timezone.utc)
    dst_end = nov1 + timedelta(days=(6 - nov1.weekday()) % 7, hours=6)
    return dst_start <= dt_utc < dst_end


def to_ny(dt_utc):
    offset = -4 if is_us_dst(dt_utc) else -5
    return dt_utc.astimezone(timezone(timedelta(hours=offset)))


def fetch_yahoo(symbol, interval="60m", range_str="14d"):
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
        bars.append({
            "t": int(ts[i]),
            "o": float(o),
            "h": float(h),
            "l": float(l),
            "c": float(c),
        })
    return {"meta": meta, "bars": bars}


def get_asset_data(item):
    for sym in [item["symbol"], item.get("fallback")]:
        if not sym:
            continue
        try:
            h1 = fetch_yahoo(sym, interval="60m", range_str="14d")
            d1 = fetch_yahoo(sym, interval="1d", range_str="5d")
            if h1 and len(h1["bars"]) >= 12:
                price = h1["meta"].get("regularMarketPrice") or h1["bars"][-1]["c"]
                prev_close = None
                if d1 and len(d1["bars"]) >= 2:
                    prev_close = d1["bars"][-2]["c"]
                elif d1 and d1["meta"].get("chartPreviousClose"):
                    prev_close = d1["meta"].get("chartPreviousClose")
                elif h1["meta"].get("previousClose"):
                    prev_close = h1["meta"].get("previousClose")

                pct = 0.0
                if prev_close and prev_close > 0:
                    pct = ((price - prev_close) / prev_close) * 100.0

                return {
                    "key": item["key"],
                    "label": item["label"],
                    "symbol": sym,
                    "price": round(float(price), 4 if "USD" in item["key"] else 2),
                    "change_pct": round(float(pct), 2),
                    "bars_1h": h1["bars"],
                    "bars_1d": (d1 or {}).get("bars") or [],
                }
        except Exception:
            continue
    return None


def resample_4h(bars_1h):
    buckets = {}
    for b in bars_1h:
        dt_ny = to_ny(datetime.fromtimestamp(b["t"], tz=timezone.utc))
        # Align 4H blocks cleanly to NY 00:00, 04:00, 08:00, 12:00, 16:00, 20:00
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
    """Exact C2 Closure on confirmed candle at index idx (compared to idx-1)."""
    if len(bars) < 3:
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


def calc_ema(values, period=20):
    if not values:
        return 0.0
    k = 2.0 / (period + 1)
    ema = values[0]
    for v in values[1:]:
        ema = v * k + ema * (1.0 - k)
    return ema


def ny_midnight_open(bars_1h):
    if not bars_1h:
        return None
    last_ny = to_ny(datetime.fromtimestamp(bars_1h[-1]["t"], tz=timezone.utc))
    today = (last_ny.year, last_ny.month, last_ny.day)
    for b in bars_1h:
        dt_ny = to_ny(datetime.fromtimestamp(b["t"], tz=timezone.utc))
        if (dt_ny.year, dt_ny.month, dt_ny.day) == today:
            return b["o"]
    return bars_1h[-1]["o"]


def is_swing_extreme(bars, idx, side, lookback=6):
    start = max(0, idx - lookback)
    window = bars[start : idx + 1]
    if not window:
        return False
    if side == "LONG":
        return bars[idx]["l"] <= min(x["l"] for x in window)
    return bars[idx]["h"] >= max(x["h"] for x in window)


def check_smt(primary_closed, pair_closed, side):
    """Simple SMT divergence check on last 2 closed 1H candles."""
    if len(primary_closed) < 3 or len(pair_closed) < 3:
        return False
    p1, p2 = primary_closed[-2], primary_closed[-1]
    q1, q2 = pair_closed[-2], pair_closed[-1]
    if side == "LONG":
        # Primary swept low while correlated pair held higher low (or vice versa)
        return (p2["l"] < p1["l"] and q2["l"] >= q1["l"]) or (q2["l"] < q1["l"] and p2["l"] >= p1["l"])
    return (p2["h"] > p1["h"] and q2["h"] <= q1["h"]) or (q2["h"] > q1["h"] and p2["h"] <= p1["h"])


def score_asset(asset_data):
    bars_1h = asset_data["bars_1h"]
    closed_1h = bars_1h[:-1] if len(bars_1h) > 3 else bars_1h
    bars_4h = resample_4h(bars_1h)
    closed_4h = bars_4h[:-1] if len(bars_4h) > 3 else bars_4h

    score = 0.0
    reasons = []

    # 1. Recent 4H C2 Closure (last 2 confirmed 4H bars)
    c2_4h = detect_c2(closed_4h, -1) or (detect_c2(closed_4h, -2) if len(closed_4h) >= 4 else None)
    if c2_4h:
        if c2_4h["side"] == "LONG":
            score += 2.0
            reasons.append("4H Bullish C2")
        else:
            score -= 2.0
            reasons.append("4H Bearish C2")

    # 2. Recent 1H C2 Closure (last 3 confirmed 1H bars)
    c2_1h_recent = None
    for offset in (-1, -2, -3):
        if len(closed_1h) >= abs(offset) + 2:
            hit = detect_c2(closed_1h, offset)
            if hit:
                c2_1h_recent = hit
                break
    if c2_1h_recent:
        if c2_1h_recent["side"] == "LONG":
            score += 1.5
            reasons.append("1H Bullish C2")
        else:
            score -= 1.5
            reasons.append("1H Bearish C2")

    # 3. Position vs NY Midnight Open & 1H EMA20
    last_close = closed_1h[-1]["c"]
    ny_open = ny_midnight_open(bars_1h)
    ema20 = calc_ema([b["c"] for b in closed_1h[-40:]], 20)

    if ny_open is not None:
        if last_close > ny_open:
            score += 1.0
            reasons.append("Above NY Open")
        elif last_close < ny_open:
            score -= 1.0
            reasons.append("Below NY Open")

    if last_close > ema20:
        score += 1.0
    elif last_close < ema20:
        score -= 1.0

    # 4. Daily change momentum alignment
    if asset_data["change_pct"] >= 0.25:
        score += 0.5
    elif asset_data["change_pct"] <= -0.25:
        score -= 0.5

    return {
        "score": round(score, 2),
        "reasons": reasons,
        "closed_1h": closed_1h,
        "closed_4h": closed_4h,
        "latest_1h_c2": detect_c2(closed_1h, -1),
        "latest_4h_c2": detect_c2(closed_4h, -1),
    }


def compute_group_bias(group_name, assets_map, prev_bias, now_ny_iso):
    if group_name == "INDEXES":
        primary = assets_map.get("NAS100")
        secondary = assets_map.get("SP500")
        tag_assets = "S&P 500 · Nasdaq 100"
    else:
        primary = assets_map.get("EURUSD")
        secondary = assets_map.get("GBPUSD")
        tag_assets = "EUR/USD · GBP/USD"

    if not primary:
        return prev_bias or {
            "direction": "NEUTRAL",
            "headline": "Stand aside",
            "tag": f"{tag_assets} · Quiet",
            "description": "Market data temporarily unavailable.",
            "active_since": now_ny_iso,
            "score": 0,
            "reasons": [],
        }

    s1 = score_asset(primary)
    s2 = score_asset(secondary) if secondary else {"score": s1["score"], "reasons": []}

    combined = round((s1["score"] * 0.6) + (s2["score"] * 0.4), 2)
    aligned = (s1["score"] > 0 and s2["score"] >= 0) or (s1["score"] < 0 and s2["score"] <= 0)

    if combined >= 2.0 and aligned:
        direction = "LONG"
        headline = "Longs favoured"
        tag = f"{tag_assets} · Active"
        desc = (
            f"Algorithmic QT model favours longs on {tag_assets.replace(' · ', ' and ')} "
            f"based on 1H/4H C2 structure & NY session alignment. Find your own entries."
        )
    elif combined <= -2.0 and aligned:
        direction = "SHORT"
        headline = "Shorts favoured"
        tag = f"{tag_assets} · Active"
        desc = (
            f"Algorithmic QT model favours shorts on {tag_assets.replace(' · ', ' and ')} "
            f"based on 1H/4H C2 structure & NY session alignment. Find your own entries."
        )
    else:
        direction = "NEUTRAL"
        headline = "Stand aside"
        tag = f"{tag_assets} · Quiet"
        desc = (
            f"No clear directional alignment across {tag_assets.replace(' · ', ' and ')} right now. "
            f"Waiting for clean 1H/4H C2 closure and NY expansion."
        )

    prev_dir = (prev_bias or {}).get("direction")
    active_since = (prev_bias or {}).get("active_since") if prev_dir == direction and (prev_bias or {}).get("active_since") else now_ny_iso

    return {
        "direction": direction,
        "headline": headline,
        "tag": tag,
        "description": desc,
        "active_since": active_since,
        "score": combined,
        "reasons": list(dict.fromkeys(s1["reasons"] + s2["reasons"]))[:4],
        "analysis": {"primary": s1, "secondary": s2},
    }


def monday_ny_start(now_ny):
    mon = now_ny - timedelta(days=now_ny.weekday())
    return mon.replace(hour=0, minute=0, second=0, microsecond=0)


def fmt_price(val, asset_key):
    decimals = 4 if asset_key in ("EURUSD", "GBPUSD") else 2
    return f"{val:,.{decimals}f}"


def update_and_generate_signals(existing_signals, assets_map, idx_bias, fx_bias, now_utc, now_ny):
    signals = list(existing_signals or [])

    # 1. Auto-evaluate existing ACTIVE signals against latest 1H bars
    for sig in signals:
        if sig.get("status") != "ACTIVE":
            continue
        asset_key = sig.get("asset_key")
        adata = assets_map.get(asset_key)
        if not adata:
            continue
        c2_ts = sig.get("c2_ts", 0)
        later_bars = [b for b in adata["bars_1h"] if b["t"] > c2_ts]
        stop_v = float(sig["stop_num"])
        tp1_v = float(sig["tp1_num"])
        tp2_v = float(sig["tp2_num"])
        side = sig["side"]

        for b in later_bars:
            if side == "LONG":
                if b["l"] <= stop_v:
                    sig["status"] = "INVALIDATED"
                    sig["closed_at"] = now_utc.isoformat()
                    break
                if b["h"] >= tp2_v:
                    sig["status"] = "TP HIT"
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
                if b["l"] <= tp2_v:
                    sig["status"] = "TP HIT"
                    sig["closed_at"] = now_utc.isoformat()
                    break
                if b["l"] <= tp1_v:
                    sig["status"] = "TP HIT"
                    sig["closed_at"] = now_utc.isoformat()
                    break

    # 2. Check weekly cap (max 3 selective signals per week)
    mon_start = monday_ny_start(now_ny)
    week_signals = []
    for s in signals:
        try:
            dt = to_ny(datetime.fromisoformat(s["created_at"].replace("Z", "+00:00")))
            if dt >= mon_start:
                week_signals.append(s)
        except Exception:
            pass

    if len(week_signals) >= 3:
        return signals[:12], len(week_signals)

    # Only trigger new setups during active London / NY Quarterly Windows (02:00 - 16:00 NY, Mon-Fri)
    in_session = (now_ny.weekday() < 5) and (2 <= now_ny.hour <= 16)
    if not in_session:
        return signals[:12], len(week_signals)

    # 3. Scan Nasdaq 100 (primary) & EUR/USD (secondary) for high-conviction 1H C2 aligned with Daily Bias
    candidates = [
        ("NAS100", "SP500", idx_bias),
        ("EURUSD", "GBPUSD", fx_bias),
    ]

    for prim_key, pair_key, group_bias in candidates:
        if len(week_signals) >= 3:
            break
        bias_dir = group_bias.get("direction")
        if bias_dir not in ("LONG", "SHORT"):
            continue
        if any(s.get("status") == "ACTIVE" and s.get("asset_key") == prim_key for s in signals):
            continue

        adata = assets_map.get(prim_key)
        pdata = assets_map.get(pair_key)
        if not adata:
            continue

        analysis = (group_bias.get("analysis") or {}).get("primary")
        if not analysis:
            continue

        closed_1h = analysis["closed_1h"]
        c2 = analysis.get("latest_1h_c2")
        if not c2 or c2["side"] != bias_dir:
            continue

        c2_bar = c2["c2"]
        c2_ts = c2_bar["t"]
        # Prevent duplicate signal on the exact same 1H C2 candle
        if any(s.get("asset_key") == prim_key and s.get("c2_ts") == c2_ts for s in signals):
            continue

        # Require quality filter: swing extreme OR SMT divergence with correlated index/pair
        swing_ok = is_swing_extreme(closed_1h, len(closed_1h) - 1, bias_dir, lookback=6)
        smt_ok = check_smt(closed_1h, (pdata["bars_1h"][:-1] if pdata else []), bias_dir)
        if not (swing_ok or smt_ok):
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

        tags = ["1H C2 Closure", "Daily Bias Aligned"]
        if smt_ok:
            tags.append("SMT Divergence")
        if swing_ok:
            tags.append("Swing Sweep")

        ny_sess = "NY AM" if 7 <= now_ny.hour < 12 else ("NY PM" if 12 <= now_ny.hour <= 16 else "LONDON")

        new_sig = {
            "id": f"auto-{prim_key}-{c2_ts}",
            "asset_key": prim_key,
            "asset": "NAS100" if prim_key == "NAS100" else "EUR/USD",
            "timeframe": "1H C2",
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
            "ny_session": ny_sess,
            "rationale": " + ".join(tags),
            "created_at": now_utc.isoformat(),
            "source": "AUTO",
        }
        signals.insert(0, new_sig)
        week_signals.append(new_sig)

    return signals[:12], len(week_signals)


def main():
    now_utc = datetime.now(timezone.utc)
    now_ny = to_ny(now_utc)
    now_ny_iso = now_utc.isoformat()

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
            idx_prices.append({
                "key": d["key"],
                "label": d["label"],
                "price": d["price"],
                "change_pct": d["change_pct"],
            })

    for item in FX_ASSETS:
        d = get_asset_data(item)
        if d:
            assets_map[item["key"]] = d
            fx_prices.append({
                "key": d["key"],
                "label": d["label"],
                "price": d["price"],
                "change_pct": d["change_pct"],
            })

    # Fallback to previous prices if network temporarily failed
    if not idx_prices:
        idx_prices = (prev.get("prices") or {}).get("INDEXES") or []
    if not fx_prices:
        fx_prices = (prev.get("prices") or {}).get("FX") or []

    idx_bias = compute_group_bias("INDEXES", assets_map, (prev.get("bias") or {}).get("INDEXES"), now_ny_iso)
    fx_bias = compute_group_bias("FX", assets_map, (prev.get("bias") or {}).get("FX"), now_ny_iso)

    signals, week_count = update_and_generate_signals(
        prev.get("signals") or [], assets_map, idx_bias, fx_bias, now_utc, now_ny
    )

    # Strip internal analysis arrays before writing JSON
    idx_bias_clean = {k: v for k, v in idx_bias.items() if k != "analysis"}
    fx_bias_clean = {k: v for k, v in fx_bias.items() if k != "analysis"}

    payload = {
        "engine": "YoussefQTT Algorithmic QT Engine v1",
        "updated_at": now_ny_iso,
        "updated_ny_display": now_ny.strftime("%a %d %b %H:%M") + " New York",
        "weekly_quota": {"used": week_count, "max": 3},
        "bias": {
            "INDEXES": idx_bias_clean,
            "FX": fx_bias_clean,
        },
        "prices": {
            "INDEXES": idx_prices,
            "FX": fx_prices,
        },
        "signals": signals,
    }

    OUT_FILE.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(
        f"[QT-ENGINE] Updated {payload['updated_ny_display']} | "
        f"INDEXES={idx_bias_clean['direction']} ({idx_bias_clean['score']}) | "
        f"FX={fx_bias_clean['direction']} ({fx_bias_clean['score']}) | "
        f"Signals={len(signals)} (week={week_count}/3)"
    )


if __name__ == "__main__":
    main()
