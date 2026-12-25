#!/usr/bin/env python3
import bisect
import json
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import qt_engine as qe

OUT_FILE = Path("qt-backtest.json")
ENTRY_ORDER = ["NAS100", "SPX500", "US30", "XAGUSD"]          # v9.5 Core 4
FETCH_ORDER = ["NAS100", "SPX500", "US30", "XAGUSD", "XAUUSD"] # XAUUSD = XAGUSD SSMT sibling


def fetch_hist(symbol, tf, targets):
    for bars_n in targets:
        for host in ("data.tradingview.com", "prodata.tradingview.com"):
            try:
                res = qe._fetch_tv_once(host, symbol, tf, bars_n)
                if res and res.get("bars") and len(res["bars"]) >= 50:
                    return res["bars"]
            except Exception:
                pass
            time.sleep(0.5)
    return []


def bar_1d_tday(bar):
    dt_ny = qe.to_ny(datetime.fromtimestamp(bar["t"], tz=timezone.utc))
    return (dt_ny + timedelta(hours=7)).date().isoformat()


def summarize(trades, cost_r=0.0):
    closed = [t for t in trades if t["status"] != "ACTIVE"]
    rs = [round(t["r_val"] - cost_r, 3) for t in closed]
    wins = sum(1 for r in rs if r > 0)
    losses = sum(1 for r in rs if r < 0)
    bes = sum(1 for r in rs if r == 0)
    total_r = round(sum(rs), 2)
    gross_win = sum(r for r in rs if r > 0)
    gross_loss = abs(sum(r for r in rs if r < 0))
    pf = round(gross_win / gross_loss, 2) if gross_loss > 0 else (99.0 if gross_win > 0 else 0.0)
    wr = round((wins / len(closed)) * 100.0, 1) if closed else 0.0
    avg_r = round(total_r / len(closed), 2) if closed else 0.0

    peak = 0.0
    cur = 0.0
    max_dd = 0.0
    curve = []
    for t, r in zip(closed, rs):
        cur = round(cur + r, 2)
        if cur > peak:
            peak = cur
        dd = round(peak - cur, 2)
        if dd > max_dd:
            max_dd = dd
        curve.append({
            "t": t["closed_ts"],
            "date": t["entry_time"],
            "asset": t["asset"],
            "r": round(r, 2),
            "cum_r": cur,
        })

    return {
        "trades": len(closed),
        "wins": wins,
        "losses": losses,
        "be": bes,
        "win_rate": wr,
        "total_r": total_r,
        "avg_r": avg_r,
        "profit_factor": pf,
        "max_dd_r": round(-max_dd, 2),
        "curve": curve,
    }


def main():
    print("[BT v9.5] Fetching max Pepperstone history (15m / 1H / 1D) for Core 4 + XAUUSD sibling...")
    item_by_key = {x["key"]: x for x in qe.ALL_ASSETS}
    raw = {}
    for key in FETCH_ORDER:
        item = item_by_key[key]
        sym = qe.PEPPERSTONE_MAP[key]
        b15 = fetch_hist(sym, "15", (6500, 5000, 3500, 2000))
        b1h = fetch_hist(sym, "60", (2500, 2000, 1200, 600))
        b1d = fetch_hist(sym, "1D", (180, 120, 60))
        if not b15 or not b1h or not b1d:
            print(f"  [WARN] Skipping {key}: 15m={len(b15)} 1H={len(b1h)} 1D={len(b1d)}")
            continue
        by_tday_15 = {}
        for b in b15:
            td = qe.qt_coords(qe.to_ny(datetime.fromtimestamp(b["t"], tz=timezone.utc)))[0]
            by_tday_15.setdefault(td, []).append(b)
        raw[key] = {
            "item": item,
            "b15": b15, "t15_close": [b["t"] + 900 for b in b15],
            "b1h": b1h, "t1h_close": [b["t"] + 3600 for b in b1h],
            "b1d": b1d, "d1_days": [bar_1d_tday(b) for b in b1d],
            "by_tday_15": by_tday_15,
            "b15_by_t": {b["t"]: b for b in b15},
        }

    if not raw:
        print("[BT ERR] No Pepperstone data fetched.")
        sys.exit(1)

    entry_keys = [k for k in ENTRY_ORDER if k in raw]
    all_steps = sorted({t for d in raw.values() for t in d["t15_close"]})
    min_start = max(d["t15_close"][0] for d in raw.values()) + 7 * 86400
    steps = [t for t in all_steps if t >= min_start]
    start_str = datetime.fromtimestamp(steps[0], tz=timezone.utc).strftime("%Y-%m-%d")
    end_str = datetime.fromtimestamp(steps[-1], tz=timezone.utc).strftime("%Y-%m-%d")

    day_bias_cache = {}
    active_trades = {}
    last_created_ts = {}
    seen_sig_ids = set()
    daily_r = {}
    all_trades = []

    for step_ts in steps:
        now_utc = datetime.fromtimestamp(step_ts, tz=timezone.utc)
        now_ny = qe.to_ny(now_utc)
        tday, q6, q90 = qe.qt_coords(now_ny)

        # 1) Update active trades — 100% Real MT5 (-1.0R / +2.5R + BE @ +1.5R / EOD 16:45 NY)
        bar_open_ts = step_ts - 900
        for key in list(active_trades.keys()):
            sig = active_trades[key]
            b = raw[key]["b15_by_t"].get(bar_open_ts)
            if b and b["t"] >= sig["entry_ts"]:
                sig["_last_c"] = b["c"]
                side = sig["side"]
                entry_v, stop_v, tp1_v, tp2_v = sig["entry_num"], sig["stop_num"], sig["tp1_num"], sig["tp2_num"]
                tp1_hit = sig["tp1_reached"]
                if side == "LONG":
                    if not tp1_hit:
                        if b["l"] <= stop_v:
                            sig["status"], sig["r_val"], sig["result_r"], sig["closed_ts"] = "INVALIDATED", -1.0, "-1.0R", step_ts
                        elif b["h"] >= tp2_v:
                            sig["tp1_reached"] = True
                            sig["status"], sig["r_val"], sig["result_r"], sig["closed_ts"] = "TP2 HIT", 2.5, "+2.5R", step_ts
                        elif b["h"] >= tp1_v:
                            sig["tp1_reached"] = True
                    else:
                        if b["l"] <= entry_v:
                            sig["status"], sig["r_val"], sig["result_r"], sig["closed_ts"] = "BE", 0.0, "0.0R", step_ts
                        elif b["h"] >= tp2_v:
                            sig["status"], sig["r_val"], sig["result_r"], sig["closed_ts"] = "TP2 HIT", 2.5, "+2.5R", step_ts
                else:
                    if not tp1_hit:
                        if b["h"] >= stop_v:
                            sig["status"], sig["r_val"], sig["result_r"], sig["closed_ts"] = "INVALIDATED", -1.0, "-1.0R", step_ts
                        elif b["l"] <= tp2_v:
                            sig["tp1_reached"] = True
                            sig["status"], sig["r_val"], sig["result_r"], sig["closed_ts"] = "TP2 HIT", 2.5, "+2.5R", step_ts
                        elif b["l"] <= tp1_v:
                            sig["tp1_reached"] = True
                    else:
                        if b["h"] >= entry_v:
                            sig["status"], sig["r_val"], sig["result_r"], sig["closed_ts"] = "BE", 0.0, "0.0R", step_ts
                        elif b["l"] <= tp2_v:
                            sig["status"], sig["r_val"], sig["result_r"], sig["closed_ts"] = "TP2 HIT", 2.5, "+2.5R", step_ts

            if sig["status"] == "ACTIVE" and step_ts >= sig["eod_ts"]:
                close_p = sig["_last_c"]
                risk = abs(sig["entry_num"] - sig["stop_num"])
                raw_r = (((close_p - sig["entry_num"]) / risk) if sig["side"] == "LONG" else ((sig["entry_num"] - close_p) / risk)) if risk > 0 else 0.0
                lo = 0.0 if sig["tp1_reached"] else -1.0
                rv = max(lo, min(2.5, round(raw_r, 2)))
                if abs(rv) < 0.03:
                    rv = 0.0
                sig["status"], sig["r_val"], sig["result_r"] = "EOD CLOSE", rv, (f"{rv:+.2f}R" if rv != 0 else "0.0R")
                sig["closed_ts"] = step_ts

            if sig["status"] != "ACTIVE":
                daily_r[sig["tday"]] = round(daily_r.get(sig["tday"], 0.0) + sig["r_val"], 2)
                del active_trades[key]

        if now_ny.weekday() >= 5:
            continue

        # v9.5 NO 7H: London (Q2) + NY AM (Q3) only, Q2 Manip / Q3 Distrib, < 12:00 NY
        can_enter_time = (now_ny.hour < 12) and (q6 in (2, 3)) and (q90 in (2, 3))
        if not can_enter_time or daily_r.get(tday, 0.0) <= -2.0:
            continue

        fired_group_candles = set()
        q_cache_6h, q_cache_90 = {}, {}

        def get_q_blocks(k):
            if k not in q_cache_6h:
                idx15_k = bisect.bisect_right(raw[k]["t15_close"], step_ts)
                sl = raw[k]["b15"][max(0, idx15_k - 220):idx15_k]
                q_cache_6h[k] = qe.aggregate_quarters(sl, "6H")
                q_cache_90[k] = qe.aggregate_quarters(sl, "90M")
            return q_cache_6h[k], q_cache_90[k]

        for key in entry_keys:
            if key in active_trades:
                continue
            d = raw[key]
            # GroupCap: Max 1 active trade per correlated group
            if any(t["group"] == d["item"]["group"] for t in active_trades.values()):
                continue
            if (step_ts - last_created_ts.get(key, 0)) < 5400:
                continue

            idx15 = bisect.bisect_right(d["t15_close"], step_ts)
            idx1h = bisect.bisect_right(d["t1h_close"], step_ts)
            if idx15 < 20 or idx1h < 15:
                continue
            price = d["b15"][idx15 - 1]["c"]

            # Direct Pre-Day Bias (NO 7H) + ADR(14) < 80% guard
            ck = (key, tday)
            if ck not in day_bias_cache:
                idx1d = bisect.bisect_left(d["d1_days"], tday)
                prior_1d = d["b1d"][:idx1d]
                pb, pr, ps, adr14 = qe.compute_pre_day_bias(prior_1d + [{"t": step_ts, "o": price, "h": price, "l": price, "c": price}])
                day_bias_cache[ck] = (pb, pr, ps, adr14)
            pre_bias, pre_reason, pre_score, adr_14 = day_bias_cache[ck]
            if pre_bias not in ("BULLISH", "BEARISH") or (abs(pre_score) + 1.0) < 3.5:
                continue

            today_bars = [x for x in d["by_tday_15"].get(tday, []) if x["t"] + 900 <= step_ts]
            if adr_14 > 0 and today_bars:
                if ((max(x["h"] for x in today_bars) - min(x["l"] for x in today_bars)) / adr_14) * 100.0 >= 80.0:
                    continue

            bias = pre_bias
            closed_15m = d["b15"][max(0, idx15 - 650):idx15]
            closed_1h = d["b1h"][max(0, idx1h - 60):idx1h]
            if len(closed_15m) < 20 or len(closed_1h) < 8:
                continue

            # Strict 1H C2 only
            c2_1h = qe.detect_c2(closed_1h, -1, strict=True)
            if not (c2_1h and c2_1h["side"] == bias and 0 <= (step_ts - (c2_1h["c2"]["t"] + 3600)) < 900):
                continue

            p_6h, p_90 = get_q_blocks(key)
            dc_ssmt = m90_ssmt = None
            for skey in d["item"]["siblings"]:
                if skey not in raw:
                    continue
                s_6h, s_90 = get_q_blocks(skey)
                if dc_ssmt is None:
                    dc_ssmt = qe.detect_ssmt_blocks(p_6h, s_6h, min_bars=2)
                if m90_ssmt is None:
                    m90_ssmt = qe.detect_ssmt_blocks(p_90, s_90, min_bars=2)

            dc_hit = (dc_ssmt == bias)
            m90_hit = (m90_ssmt == bias)
            if not (dc_hit or m90_hit):
                continue

            to = qe.compute_true_opens(closed_15m, now_ny)
            levels = (to["two"], to["tdo"], to["tso"])
            bar = c2_1h["c2"]

            # v9.5 Rule 1: True Open Reclaim (TO_REC) mandatory
            if not qe.check_to_reclaim(bar, bias, levels):
                continue

            side = "LONG" if bias == "BULLISH" else "SHORT"
            entry = float(bar["c"])

            # v9.5 Rule 2: WITH_TWO mandatory
            two = to.get("two")
            if two is not None:
                if (bias == "BULLISH" and entry <= two) or (bias == "BEARISH" and entry >= two):
                    continue

            tf_label = "1H C2 · QT"
            c2_ts = int(bar["t"])
            entry_ts = c2_ts + 3600
            sig_id = f"bt-{key}-1H-{c2_ts}"
            if sig_id in seen_sig_ids:
                continue
            grp_key = (d["item"]["group"], tf_label, c2_ts)
            if grp_key in fired_group_candles:
                continue

            atr = qe.compute_atr(closed_1h, period=14)
            buf = max(atr * 0.15, entry * 0.0003)

            if side == "LONG":
                stop = min(bar["l"], c2_1h["c1"]["l"]) - buf
                risk = entry - stop
                if risk <= 0:
                    continue
                tp1, tp2 = entry + risk * 1.5, entry + risk * 2.5
            else:
                stop = max(bar["h"], c2_1h["c1"]["h"]) + buf
                risk = stop - entry
                if risk <= 0:
                    continue
                tp1, tp2 = entry - risk * 1.5, entry - risk * 2.5

            # v9.5 Rule 3: Risk 1.0x - 2.8x ATR(14)
            min_risk_pct = 0.0018 if key == "XAGUSD" else 0.0012
            if (risk / entry) < min_risk_pct or (atr > 0 and (risk < atr * 1.0 or risk > atr * 2.8)):
                continue

            eod_ny = now_ny.replace(hour=16, minute=45, second=0, microsecond=0)
            tags = [f"{qe.Q6_NAMES[q6]} · {qe.Q90_PHASES[q90]}", "1H CISD"]
            if dc_hit: tags.append("6H DC SSMT")
            if m90_hit: tags.append("90m SSMT")
            tags.append("True Open Reclaim")
            tags.append("With TWO")

            trade = {
                "id": sig_id,
                "asset": key,
                "group": d["item"]["group"],
                "timeframe": tf_label,
                "side": side,
                "status": "ACTIVE",
                "tp1_reached": False,
                "r_val": 0.0,
                "result_r": None,
                "entry_zone": qe.fmt_price(entry, key),
                "stop_level": qe.fmt_price(stop, key),
                "target_1": qe.fmt_price(tp1, key),
                "target_2": qe.fmt_price(tp2, key),
                "entry_num": round(entry, 5),
                "stop_num": round(stop, 5),
                "tp1_num": round(tp1, 5),
                "tp2_num": round(tp2, 5),
                "entry_ts": entry_ts,
                "eod_ts": int(eod_ny.timestamp()),
                "closed_ts": None,
                "tday": tday,
                "ny_session": qe.Q6_NAMES[q6],
                "bias_mode": f"{pre_reason} · Direct Bias (No 7H)",
                "rationale": " + ".join(tags),
                "entry_time": now_ny.strftime("%b %d · %H:%M NY"),
                "_last_c": entry,
            }
            seen_sig_ids.add(sig_id)
            fired_group_candles.add(grp_key)
            active_trades[key] = trade
            last_created_ts[key] = step_ts
            all_trades.append(trade)

    for t in all_trades:
        t.pop("_last_c", None)

    cutoff_30d = steps[-1] - 30 * 86400
    trades_30d = [t for t in all_trades if t["entry_ts"] >= cutoff_30d]

    full_gross = summarize(all_trades, 0.0)
    full_net = summarize(all_trades, 0.08)
    m1_net = summarize(trades_30d, 0.08)

    by_asset = {}
    for k in entry_keys:
        by_asset[k] = summarize([t for t in all_trades if t["asset"] == k], 0.08)
        by_asset[k].pop("curve", None)

    by_session = {}
    for sess in ("Q2 London", "Q3 NY AM"):
        by_session[sess] = summarize([t for t in all_trades if t["ny_session"] == sess], 0.08)
        by_session[sess].pop("curve", None)

    payload = {
        "engine": "YoussefQTT v9.5 Pure 1H Backtest (NO 7H · Core 4 · 100% Real MT5)",
        "version": "v9.5",
        "default_cost_r": 0.08,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "period": {"start": start_str, "end": end_str, "days": max(1, int((steps[-1] - steps[0]) / 86400))},
        "full": full_gross,
        "full_net": full_net,
        "last_30d_net": m1_net,
        "by_asset": by_asset,
        "by_session": by_session,
        "trades": list(reversed(all_trades)),
    }
    OUT_FILE.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    print(f"[BT v9.5] FULL ({start_str} -> {end_str}, ~{payload['period']['days']}d): "
          f"{full_net['trades']} trades | {full_net['wins']}W-{full_net['losses']}L | WR {full_net['win_rate']}% | "
          f"Gross {full_gross['total_r']:+.2f}R | Net(-0.08R) {full_net['total_r']:+.2f}R | PF {full_net['profit_factor']} | MaxDD {full_net['max_dd_r']:.2f}R")
    print(f"[BT v9.5] LAST 30D NET: {m1_net['trades']} trades | WR {m1_net['win_rate']}% | Net {m1_net['total_r']:+.2f}R | PF {m1_net['profit_factor']} | MaxDD {m1_net['max_dd_r']:.2f}R")


if __name__ == "__main__":
    main()
