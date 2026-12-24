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


def summarize(trades):
    closed = [t for t in trades if t["status"] != "ACTIVE"]
    wins = [t for t in closed if t["r_val"] > 0]
    losses = [t for t in closed if t["r_val"] < 0]
    bes = [t for t in closed if t["r_val"] == 0]
    total_r = round(sum(t["r_val"] for t in closed), 2)
    gross_win = sum(t["r_val"] for t in wins)
    gross_loss = abs(sum(t["r_val"] for t in losses))
    pf = round(gross_win / gross_loss, 2) if gross_loss > 0 else (99.0 if gross_win > 0 else 0.0)
    wr = round((len(wins) / len(closed)) * 100.0, 1) if closed else 0.0
    avg_r = round(total_r / len(closed), 2) if closed else 0.0

    peak = 0.0
    cur = 0.0
    max_dd = 0.0
    curve = []
    for t in closed:
        cur = round(cur + t["r_val"], 2)
        if cur > peak:
            peak = cur
        dd = round(peak - cur, 2)
        if dd > max_dd:
            max_dd = dd
        curve.append({
            "t": t["closed_ts"],
            "date": t["entry_time"],
            "asset": t["asset"],
            "r": t["r_val"],
            "cum_r": cur,
        })

    return {
        "trades": len(closed),
        "wins": len(wins),
        "losses": len(losses),
        "be": len(bes),
        "win_rate": wr,
        "total_r": total_r,
        "avg_r": avg_r,
        "profit_factor": pf,
        "max_dd_r": round(-max_dd, 2),
        "curve": curve,
    }


def main():
    print("[BT] Fetching max Pepperstone history (15m / 1H / 1D) for 7 assets...")
    raw = {}
    for item in qe.ALL_ASSETS:
        key = item["key"]
        sym = qe.PEPPERSTONE_MAP[key]
        b15 = fetch_hist(sym, "15", (5000, 3500, 2000))
        b1h = fetch_hist(sym, "60", (2000, 1200, 600))
        b1d = fetch_hist(sym, "1D", (180, 120, 60))
        if not b15 or not b1h or not b1d:
            print(f"  [WARN] Skipping {key}: 15m={len(b15)} 1H={len(b1h)} 1D={len(b1d)}")
            continue
        t15_close = [b["t"] + 900 for b in b15]
        t1h_close = [b["t"] + 3600 for b in b1h]
        d1_days = [bar_1d_tday(b) for b in b1d]
        by_tday_15 = {}
        for b in b15:
            td = qe.qt_coords(qe.to_ny(datetime.fromtimestamp(b["t"], tz=timezone.utc)))[0]
            by_tday_15.setdefault(td, []).append(b)
        raw[key] = {
            "item": item,
            "b15": b15, "t15_close": t15_close,
            "b1h": b1h, "t1h_close": t1h_close,
            "b1d": b1d, "d1_days": d1_days,
            "by_tday_15": by_tday_15,
            "b15_by_t": {b["t"]: b for b in b15},
        }
        d_start = datetime.fromtimestamp(b15[0]["t"], tz=timezone.utc).strftime("%Y-%m-%d")
        d_end = datetime.fromtimestamp(b15[-1]["t"], tz=timezone.utc).strftime("%Y-%m-%d")
        print(f"  {key:6} | 15m={len(b15):4} ({d_start} -> {d_end}) | 1H={len(b1h):4} | 1D={len(b1d):3}")

    if not raw:
        print("[BT ERR] No Pepperstone data fetched.")
        sys.exit(1)

    all_steps = sorted({t for d in raw.values() for t in d["t15_close"]})
    # Warmup: start 7 days after earliest bar so TWO / TDO / 6H / 1H are ready
    min_start = max(d["t15_close"][0] for d in raw.values()) + 7 * 86400
    steps = [t for t in all_steps if t >= min_start]
    start_str = datetime.fromtimestamp(steps[0], tz=timezone.utc).strftime("%Y-%m-%d")
    end_str = datetime.fromtimestamp(steps[-1], tz=timezone.utc).strftime("%Y-%m-%d")
    print(f"\n[BT] Replaying v9 Hybrid across {len(steps)} steps ({start_str} -> {end_str})...")

    day_bias_cache = {}   # (key, tday) -> (pre_bias, pre_reason, pre_score, adr_14, pdh, pdl)
    lock_state = {}       # key -> {day, bias, locked, mode, pre_bias, pre_reason, score}
    active_trades = {}    # key -> trade dict
    last_created_ts = {}  # key -> ts
    seen_sig_ids = set()
    all_trades = []

    order_keys = [k for k in ["NAS100", "XAUUSD", "EURUSD", "GBPUSD", "SPX500", "US30", "XAGUSD"] if k in raw]

    for step_ts in steps:
        now_utc = datetime.fromtimestamp(step_ts, tz=timezone.utc)
        now_ny = qe.to_ny(now_utc)
        tday, q6, q90 = qe.qt_coords(now_ny)

        # 1) Update active trades on the candle that just closed (bar open = step_ts - 900)
        bar_open_ts = step_ts - 900
        for key in list(active_trades.keys()):
            sig = active_trades[key]
            b = raw[key]["b15_by_t"].get(bar_open_ts)
            if b and b["t"] >= sig["entry_ts"]:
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
                        if b["h"] >= tp2_v:
                            sig["status"], sig["r_val"], sig["result_r"], sig["closed_ts"] = "TP2 HIT", 2.5, "+2.5R", step_ts
                        elif b["l"] <= entry_v:
                            sig["status"], sig["r_val"], sig["result_r"], sig["closed_ts"] = "TP1 HIT", 1.5, "+1.5R", step_ts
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
                        if b["l"] <= tp2_v:
                            sig["status"], sig["r_val"], sig["result_r"], sig["closed_ts"] = "TP2 HIT", 2.5, "+2.5R", step_ts
                        elif b["h"] >= entry_v:
                            sig["status"], sig["r_val"], sig["result_r"], sig["closed_ts"] = "TP1 HIT", 1.5, "+1.5R", step_ts

            # EOD check (16:45 NY)
            if sig["status"] == "ACTIVE" and step_ts >= sig["eod_ts"]:
                close_p = b["c"] if b else sig["entry_num"]
                risk = abs(sig["entry_num"] - sig["stop_num"])
                raw_r = (((close_p - sig["entry_num"]) / risk) if sig["side"] == "LONG" else ((sig["entry_num"] - close_p) / risk)) if risk > 0 else 0.0
                if sig["tp1_reached"]:
                    rv = max(1.5, min(2.5, round(raw_r, 1)))
                    sig["status"], sig["r_val"], sig["result_r"] = "TP1 HIT", rv, f"+{rv:.1f}R"
                else:
                    rv = max(-1.0, min(2.5, round(raw_r, 1)))
                    if abs(rv) < 0.05:
                        rv = 0.0
                    sig["status"], sig["r_val"], sig["result_r"] = "EOD CLOSE", rv, (f"{rv:+.1f}R" if rv != 0 else "0.0R")
                sig["closed_ts"] = step_ts

            if sig["status"] != "ACTIVE":
                del active_trades[key]

        # Skip weekend & outside trading window for new bias locks / entries
        if now_ny.weekday() >= 5:
            continue
        elapsed_h = ((now_ny.hour - 18) + now_ny.minute / 60.0) if now_ny.hour >= 18 else ((now_ny.hour + 6) + now_ny.minute / 60.0)
        if elapsed_h < 7.0:
            continue

        # 2) Update 7H Profile Bias Lock for all assets (once elapsed_h >= 7.0)
        can_enter_time = (now_ny.hour < 14 or (now_ny.hour == 14 and now_ny.minute < 30)) and (q6 in (2, 3, 4)) and (q90 in (2, 3))

        step_slices = {}
        for key in order_keys:
            d = raw[key]
            idx15 = bisect.bisect_right(d["t15_close"], step_ts)
            if idx15 < 20:
                continue
            cur_b15 = d["b15"][idx15 - 1]
            price = cur_b15["c"]

            # Pre-day bias cached once per (key, tday)
            ck = (key, tday)
            if ck not in day_bias_cache:
                idx1d = bisect.bisect_left(d["d1_days"], tday)
                prior_1d = d["b1d"][:idx1d]
                # Append dummy current day so compute_pre_day_bias[:-1] uses strictly prior closed days
                bars_1d_arg = prior_1d + [{"t": step_ts, "o": price, "h": price, "l": price, "c": price}]
                pb, pr, ps, adr14 = qe.compute_pre_day_bias(bars_1d_arg)
                pdh = prior_1d[-1]["h"] if prior_1d else None
                pdl = prior_1d[-1]["l"] if prior_1d else None
                day_bias_cache[ck] = (pb, pr, ps, adr14, pdh, pdl)
            pre_bias, pre_reason, pre_score, adr_14, pdh, pdl = day_bias_cache[ck]

            # Today's 15m bars up to step_ts
            today_bars = [x for x in d["by_tday_15"].get(tday, []) if x["t"] + 900 <= step_ts]
            blocks_7h = qe.resample_7h_day(today_bars, tday)
            pre_ny_blocks = [blocks_7h[k] for k in (1, 2) if k in blocks_7h]
            exhausted = False
            if adr_14 > 0 and pre_ny_blocks:
                pre_ny_rng = max(x["h"] for x in pre_ny_blocks) - min(x["l"] for x in pre_ny_blocks)
                exhausted = (pre_ny_rng / adr_14) * 100.0 >= 80.0

            prev_st = lock_state.get(key)
            if exhausted:
                cur_bias, cur_locked, cur_mode = "NEUTRAL", False, "Exhausted"
            elif prev_st and prev_st["day"] == tday and prev_st["locked"] and prev_st["bias"] in ("BULLISH", "BEARISH"):
                cur_bias, cur_locked, cur_mode = prev_st["bias"], True, prev_st["mode"]
            elif pre_bias in ("BULLISH", "BEARISH") and (1 in blocks_7h):
                # Quick TDO from today's 00:00 NY bar
                tdo = None
                for x in today_bars:
                    dt_x = qe.to_ny(datetime.fromtimestamp(x["t"], tz=timezone.utc))
                    if dt_x.hour == 0 and dt_x.minute == 0:
                        tdo = x["o"]
                        break
                ok, prof_lbl = qe.check_7h_profile(pre_bias, blocks_7h, price, tdo, pdh, pdl)
                if ok:
                    cur_bias, cur_locked, cur_mode = pre_bias, True, prof_lbl
                else:
                    cur_bias, cur_locked, cur_mode = "NEUTRAL", False, prof_lbl
            else:
                cur_bias, cur_locked, cur_mode = "NEUTRAL", False, pre_reason

            lock_state[key] = {
                "day": tday, "bias": cur_bias, "locked": cur_locked,
                "mode": cur_mode, "pre_bias": pre_bias, "pre_reason": pre_reason,
                "score": abs(pre_score) + 1.0 if cur_locked else 0.0,
            }
            if can_enter_time:
                step_slices[key] = (idx15, price)

        if not can_enter_time:
            continue

        # 3) Check QT v8/v9 Signal Entries
        fired_group_candles = set()
        q_cache_6h = {}
        q_cache_90 = {}

        def get_q_blocks(k):
            if k not in q_cache_6h:
                idx15_k = bisect.bisect_right(raw[k]["t15_close"], step_ts)
                sl = raw[k]["b15"][max(0, idx15_k - 220):idx15_k]
                q_cache_6h[k] = qe.aggregate_quarters(sl, "6H")
                q_cache_90[k] = qe.aggregate_quarters(sl, "90M")
            return q_cache_6h[k], q_cache_90[k]

        for key in order_keys:
            if key not in step_slices or key in active_trades:
                continue
            st = lock_state[key]
            bias = st["bias"]
            if bias not in ("BULLISH", "BEARISH") or st["score"] < 3.5:
                continue
            if (step_ts - last_created_ts.get(key, 0)) < 5400:
                continue

            d = raw[key]
            idx15, price = step_slices[key]
            idx1h = bisect.bisect_right(d["t1h_close"], step_ts)
            closed_15m = d["b15"][max(0, idx15 - 650):idx15]
            closed_1h = d["b1h"][max(0, idx1h - 60):idx1h]
            if len(closed_15m) < 20 or len(closed_1h) < 8:
                continue

            # Check C2 freshness BEFORE heavy SSMT work
            c2_1h = qe.detect_c2(closed_1h, -1, strict=True)
            c2_15 = qe.detect_c2(closed_15m, -1, strict=True)
            h1_fresh = bool(c2_1h and c2_1h["side"] == bias and 0 <= (step_ts - (c2_1h["c2"]["t"] + 3600)) <= 900)
            m15_fresh = bool(c2_15 and c2_15["side"] == bias and 0 <= (step_ts - (c2_15["c2"]["t"] + 900)) <= 600)
            if not (h1_fresh or m15_fresh):
                continue

            # SSMT Mandatory (6H DC or 90m)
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
            p6_keys = sorted(p_6h.keys())
            prev_6h_eq = ((p_6h[p6_keys[-2]]["h"] + p_6h[p6_keys[-2]]["l"]) / 2.0) if len(p6_keys) >= 2 else None

            chosen = None
            if h1_fresh:
                bar = c2_1h["c2"]
                sw_ok = qe.is_swing_sweep(closed_1h, len(closed_1h) - 1, bias, lookback=4)
                to_rec = qe.check_to_reclaim(bar, bias, levels)
                val_ok = qe.in_value_zone(bar, bias, to["tdo"], to["tso"], prev_6h_eq)
                if (sw_ok or to_rec) and (val_ok or to_rec):
                    chosen = ("1H C2 · QT", c2_1h, to_rec, sw_ok, int(bar["t"]) + 3600, closed_1h)

            if chosen is None and m15_fresh:
                bar = c2_15["c2"]
                sw_ok = qe.is_swing_sweep(closed_15m, len(closed_15m) - 1, bias, lookback=6)
                to_rec = qe.check_to_reclaim(bar, bias, levels)
                val_ok = qe.in_value_zone(bar, bias, to["tdo"], to["tso"], prev_6h_eq)
                if sw_ok and (val_ok or to_rec):
                    chosen = ("15m C2 · QT", c2_15, to_rec, sw_ok, int(bar["t"]) + 900, closed_15m)

            if chosen is None:
                continue

            tf_label, c2, to_rec, is_sw, entry_ts, tf_bars = chosen
            c2_bar = c2["c2"]
            c2_ts = int(c2_bar["t"])
            sig_id = f"bt-{key}-{tf_label[:2]}-{c2_ts}"
            if sig_id in seen_sig_ids:
                continue
            grp_key = (d["item"]["group"], tf_label, c2_ts)
            if grp_key in fired_group_candles:
                continue

            side = "LONG" if bias == "BULLISH" else "SHORT"
            entry = float(c2_bar["c"])
            atr = qe.compute_atr(tf_bars, period=14)
            min_buf_pct = 0.00015 if d["item"]["group"] == "FX" else 0.0003
            buf = max(atr * 0.15, entry * min_buf_pct)

            if side == "LONG":
                stop = min(c2_bar["l"], c2["c1"]["l"]) - buf
                risk = entry - stop
                if risk <= 0:
                    continue
                tp1, tp2 = entry + risk * 1.5, entry + risk * 2.5
            else:
                stop = max(c2_bar["h"], c2["c1"]["h"]) + buf
                risk = stop - entry
                if risk <= 0:
                    continue
                tp1, tp2 = entry - risk * 1.5, entry - risk * 2.5

            min_risk_pct = 0.0008 if d["item"]["group"] == "FX" else (0.0018 if key == "XAGUSD" else 0.0012)
            if (risk / entry) < min_risk_pct:
                continue
            if atr > 0 and risk > atr * 2.8:
                continue

            eod_ny = now_ny.replace(hour=16, minute=45, second=0, microsecond=0)
            tags = [f"{qe.Q6_NAMES[q6]} · {qe.Q90_PHASES[q90]}", tf_label.split(" · ")[0] + " CISD"]
            if dc_hit: tags.append("6H DC SSMT")
            if m90_hit: tags.append("90m SSMT")
            if to_rec: tags.append("True Open Reclaim")
            if is_sw: tags.append("Swing Sweep")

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
                "ny_session": qe.Q6_NAMES[q6],
                "bias_mode": f"{st['pre_reason']} · {st['mode']}",
                "rationale": " + ".join(tags),
                "entry_time": now_ny.strftime("%b %d · %H:%M NY"),
            }
            seen_sig_ids.add(sig_id)
            fired_group_candles.add(grp_key)
            active_trades[key] = trade
            last_created_ts[key] = step_ts
            all_trades.append(trade)

    # Split Full vs Last 30 Days
    cutoff_30d = steps[-1] - 30 * 86400
    trades_30d = [t for t in all_trades if t["entry_ts"] >= cutoff_30d]

    full_stats = summarize(all_trades)
    m1_stats = summarize(trades_30d)

    by_asset = {}
    for k in order_keys:
        by_asset[k] = summarize([t for t in all_trades if t["asset"] == k])
        by_asset[k].pop("curve", None)

    by_tf = {}
    for tf in ("1H C2 · QT", "15m C2 · QT"):
        by_tf[tf] = summarize([t for t in all_trades if t["timeframe"] == tf])
        by_tf[tf].pop("curve", None)

    by_session = {}
    for sess in ("Q2 London", "Q3 NY AM", "Q4 NY PM"):
        by_session[sess] = summarize([t for t in all_trades if t["ny_session"] == sess])
        by_session[sess].pop("curve", None)

    payload = {
        "engine": "YoussefQTT v9 Hybrid Backtest (Pepperstone Replay)",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "period": {"start": start_str, "end": end_str, "days": max(1, int((steps[-1] - steps[0]) / 86400))},
        "full": full_stats,
        "last_30d": m1_stats,
        "by_asset": by_asset,
        "by_timeframe": by_tf,
        "by_session": by_session,
        "trades": list(reversed(all_trades)),
    }
    OUT_FILE.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    print("\n================ v9 HYBRID BACKTEST RESULTS ================")
    print(f"FULL ({start_str} -> {end_str}, ~{payload['period']['days']}d): "
          f"{full_stats['trades']} trades | {full_stats['wins']}W-{full_stats['losses']}L-{full_stats['be']}BE | "
          f"WR {full_stats['win_rate']}% | Total {full_stats['total_r']:+.2f}R | PF {full_stats['profit_factor']} | MaxDD {full_stats['max_dd_r']:.2f}R")
    print(f"LAST 30 DAYS (1 Month):          "
          f"{m1_stats['trades']} trades | {m1_stats['wins']}W-{m1_stats['losses']}L-{m1_stats['be']}BE | "
          f"WR {m1_stats['win_rate']}% | Total {m1_stats['total_r']:+.2f}R | PF {m1_stats['profit_factor']} | MaxDD {m1_stats['max_dd_r']:.2f}R")
    print("\n--- BY ASSET (FULL) ---")
    for k, s in by_asset.items():
        print(f"  {k:6} | {s['trades']:3} trades | {s['wins']:2}W-{s['losses']:2}L | WR {s['win_rate']:5.1f}% | {s['total_r']:+6.2f}R | PF {s['profit_factor']:4.2f}")
    print("\n--- BY TIMEFRAME (FULL) ---")
    for k, s in by_tf.items():
        print(f"  {k:12} | {s['trades']:3} trades | {s['wins']:2}W-{s['losses']:2}L | WR {s['win_rate']:5.1f}% | {s['total_r']:+6.2f}R")
    print("\n--- BY SESSION (FULL) ---")
    for k, s in by_session.items():
        print(f"  {k:10} | {s['trades']:3} trades | {s['wins']:2}W-{s['losses']:2}L | WR {s['win_rate']:5.1f}% | {s['total_r']:+6.2f}R")
    print("\n--- LAST 10 TRADES ---")
    for t in reversed(all_trades[-10:]):
        print(f"  {t['entry_time']:18} | {t['asset']:6} {t['side']:5} ({t['timeframe'][:3]}) | {t['status']:11} {str(t['result_r']):6} | {t['rationale']}")
    print("\nOK: Saved qt-backtest.json")


if __name__ == "__main__":
    main()
