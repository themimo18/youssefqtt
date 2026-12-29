(() => {
  "use strict";

  const DATA_URL = "qt-4h-backtest.json";
  const OTHER_VIEWS = [
    "qtt-bias-root", "qtt-q3nas-root", "qtt-tempmodel-root", "qtt-tempmodel-v2-root", "qtt-tempmodel-25-root", "qtt-tempmodel-25-v2-root", "qtt-revcont-root", "qtt-backtest-root", "qtt-c3-backtest-root", "v11JournalView", "v83NewsPlan",
    "v84LiveFeed", "v85ArFeed", "v89CalcView", "v90SmtView", "v12GeoMacro",
    "newsPlanView", "smtView", "calcView", "geoView"
  ];
  const KNOWN_NAV_IDS = new Set([
    "tabDaily", "tabHeatmap", "btnSmtTab", "btnCalcTab",
    "btnJournalTab", "btnNewsPlan", "btnLiveFeed", "btnArFeed",
    "btnGeoMacro", "btnQtBiasTab", "btnQtSignalsTab", "btnBacktestTab", "btnC3BacktestTab"
  ]);
  const MAIN_TABS = new Set(["tabDaily", "tabHeatmap"]);
  const YEARS = ["2022", "2023", "2024", "2025", "2026"];
  const MONTHS = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];

  const state = {
    open: false,
    loading: false,
    data: null,
    error: null,
    period: "ALL",       // ALL | 6M | 2026 | 2025 | 2024 | 2023 | 2022
    win: "ALL",          // ALL | W06 | W10
    side: "ALL",         // ALL | LONG | SHORT
    costMode: "REAL",    // REAL (1.5pt) | STRESS (3.0pt) | GROSS (0pt)
    outcome: "ALL",      // ALL | TP | EOD | SL
    account: 100000,
    riskPct: 0.5,
    compound: false,
    showLimit: 40,
  };

  const esc = (s) => String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const fmtR = (r) => (r > 0 ? `+${r.toFixed(2)}R` : `${r.toFixed(2)}R`);
  const fmtUsd = (n) => (n < 0 ? "-" : "+") + "$" + Math.abs(Math.round(n)).toLocaleString("en-US");
  const fmtBal = (n) => "$" + Math.round(n).toLocaleString("en-US");
  const fmtHold = (m) => {
    const x = Math.max(0, Math.round(Number(m) || 0));
    return x >= 60 ? `${Math.floor(x / 60)}h${String(x % 60).padStart(2, "0")}m` : `${x}m`;
  };
  const tradeR = (t) => (state.costMode === "REAL" ? t.net_r : state.costMode === "STRESS" ? t.stress_r : t.raw_r);

  function injectStyles() {
    if (document.getElementById("qtt-4h-bt-style")) return;
    const st = document.createElement("style");
    st.id = "qtt-4h-bt-style";
    st.textContent = `
      #qtt-4h-backtest-root {
        display: none; max-width: 1320px; margin: 0 auto;
        padding: 18px 16px 72px; color: #eef2ff; font-family: inherit;
      }
      .q4h-wrap {
        background: radial-gradient(120% 90% at 12% 0%, rgba(157,0,255,.16), transparent 55%),
                    radial-gradient(90% 80% at 88% 0%, rgba(0,255,157,.09), transparent 55%),
                    rgba(10, 14, 22, 0.94);
        border: 1px solid rgba(157,0,255,.24); border-radius: 18px;
        padding: 20px; box-shadow: 0 24px 60px rgba(0,0,0,.48);
      }
      .q4h-head {
        display: flex; flex-wrap: wrap; align-items: flex-start;
        justify-content: space-between; gap: 14px;
        padding-bottom: 16px; border-bottom: 1px solid rgba(255,255,255,.08);
      }
      .q4h-title {
        font-size: 21px; font-weight: 800; letter-spacing: -.01em;
        display: flex; align-items: center; gap: 9px; flex-wrap: wrap;
      }
      .q4h-badge {
        font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 999px;
        background: rgba(157,0,255,.2); border: 1px solid rgba(157,0,255,.55);
        color: #dfa8ff; letter-spacing: .04em; text-transform: uppercase;
      }
      .q4h-badge.green {
        background: rgba(0,255,157,.14); border-color: rgba(0,255,157,.5); color: #00ff9d;
      }
      .q4h-sub { font-size: 12.5px; color: rgba(226,232,240,.68); margin-top: 5px; }
      .q4h-bar {
        display: flex; flex-wrap: wrap; gap: 10px; align-items: center;
        justify-content: space-between; margin: 14px 0;
        padding: 12px 14px; border-radius: 12px;
        background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.07);
      }
      .q4h-filters { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
      .q4h-sep { width: 1px; height: 22px; background: rgba(255,255,255,.1); margin: 0 4px; }
      .q4h-btn {
        background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.12);
        color: rgba(241,245,249,.82); font-size: 12px; font-weight: 600;
        padding: 6px 11px; border-radius: 9px; cursor: pointer; transition: .16s;
      }
      .q4h-btn:hover { background: rgba(255,255,255,.09); color: #fff; }
      .q4h-btn.active {
        background: linear-gradient(135deg, rgba(0,255,157,.18), rgba(157,0,255,.2));
        border-color: rgba(0,255,157,.55); color: #00ff9d;
      }
      .q4h-btn.purp.active {
        background: rgba(157,0,255,.24); border-color: #9D00FF; color: #e5bfff;
      }
      .q4h-sim {
        display: flex; flex-wrap: wrap; gap: 10px; align-items: center;
        padding: 11px 14px; border-radius: 12px; margin-bottom: 16px;
        background: rgba(157,0,255,.07); border: 1px solid rgba(157,0,255,.22);
        font-size: 12px;
      }
      .q4h-sim label { color: rgba(226,232,240,.75); font-weight: 600; }
      .q4h-sim select {
        background: rgba(10,14,22,.9); border: 1px solid rgba(255,255,255,.18);
        color: #fff; border-radius: 8px; padding: 5px 9px; font-size: 12px; font-weight: 700;
      }
      .q4h-sim-res {
        margin-left: auto; display: flex; flex-wrap: wrap; gap: 14px; align-items: center;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px;
      }
      .q4h-kpis {
        display: grid; grid-template-columns: repeat(6, minmax(0, 1fr));
        gap: 10px; margin-bottom: 16px;
      }
      @media (max-width: 1080px) { .q4h-kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
      @media (max-width: 600px)  { .q4h-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      .q4h-kpi {
        background: rgba(255,255,255,.03); border: 1px solid rgba(255,255,255,.08);
        border-radius: 13px; padding: 13px 14px;
      }
      .q4h-kpi-lbl { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: rgba(226,232,240,.58); font-weight: 700; }
      .q4h-kpi-val { font-size: 22px; font-weight: 800; margin-top: 5px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .q4h-kpi-sub { font-size: 11px; color: rgba(226,232,240,.58); margin-top: 3px; }
      .pos { color: #00ff9d !important; }
      .neg { color: #ff5c7a !important; }
      .pur { color: #d59bff !important; }
      .q4h-card {
        background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.08);
        border-radius: 14px; padding: 15px 16px; margin-bottom: 16px;
      }
      .q4h-card-h {
        display: flex; align-items: center; justify-content: space-between; gap: 10px;
        flex-wrap: wrap; margin-bottom: 11px;
      }
      .q4h-card-t { font-size: 13px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; color: #e2e8f0; }
      .q4h-grid2 { display: grid; grid-template-columns: 1.35fr 1fr; gap: 14px; margin-bottom: 16px; }
      @media (max-width: 960px) { .q4h-grid2 { grid-template-columns: 1fr; } }
      .q4h-splits { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
      .q4h-split {
        background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.07);
        border-radius: 11px; padding: 11px 12px;
      }
      .q4h-split-t { font-size: 11px; font-weight: 800; letter-spacing: .05em; color: #d59bff; text-transform: uppercase; }
      .q4h-split-v { font-size: 17px; font-weight: 800; margin-top: 4px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .q4h-split-s { font-size: 11.5px; color: rgba(226,232,240,.65); margin-top: 3px; }
      .q4h-tbl-wrap { overflow-x: auto; }
      .q4h-tbl {
        width: 100%; border-collapse: collapse; font-size: 12px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      }
      .q4h-tbl th {
        text-align: left; padding: 8px 9px; font-size: 10.5px; text-transform: uppercase;
        letter-spacing: .05em; color: rgba(226,232,240,.58);
        border-bottom: 1px solid rgba(255,255,255,.1); white-space: nowrap;
      }
      .q4h-tbl td {
        padding: 7px 9px; border-bottom: 1px solid rgba(255,255,255,.05); white-space: nowrap;
      }
      .q4h-tbl tr:hover td { background: rgba(157,0,255,.06); }
      .q4h-pill {
        display: inline-block; padding: 2px 7px; border-radius: 6px;
        font-size: 10.5px; font-weight: 800; letter-spacing: .04em;
      }
      .q4h-pill.long  { background: rgba(0,255,157,.14); color: #00ff9d; border: 1px solid rgba(0,255,157,.35); }
      .q4h-pill.short { background: rgba(255,92,122,.14); color: #ff6b85; border: 1px solid rgba(255,92,122,.35); }
      .q4h-pill.tp    { background: rgba(0,255,157,.18); color: #00ff9d; }
      .q4h-pill.sl    { background: rgba(255,92,122,.18); color: #ff6b85; }
      .q4h-pill.eod   { background: rgba(157,0,255,.22); color: #dfb0ff; }
      .q4h-hm { width: 100%; border-collapse: separate; border-spacing: 3px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; }
      .q4h-hm th { color: rgba(226,232,240,.55); font-size: 10px; padding: 4px; text-align: center; }
      .q4h-hm td { text-align: center; padding: 6px 4px; border-radius: 6px; font-weight: 700; }
      .q4h-rules { margin: 0; padding-left: 18px; display: grid; gap: 6px; font-size: 12.5px; color: rgba(226,232,240,.82); }
      .q4h-rules li strong { color: #e2b8ff; }
    `;
    document.head.appendChild(st);
  }

  function ensureRoot() {
    let root = document.getElementById("qtt-4h-backtest-root");
    if (!root) {
      root = document.createElement("section");
      root.id = "qtt-4h-backtest-root";
      const mainEl = document.querySelector("main");
      if (mainEl && mainEl.parentNode) mainEl.parentNode.insertBefore(root, mainEl.nextSibling);
      else document.body.appendChild(root);
    }
    return root;
  }

  function computeStats(list) {
    const n = list.length;
    if (!n) return { n: 0, tp: 0, eod: 0, sl: 0, wins: 0, wr: 0, tot: 0, pf: 0, dd: 0, rdd: 0, maxL: 0, avgSl: 0, avgHold: 0, curve: [0], gy: 0 };
    let tp = 0, eod = 0, sl = 0, wins = 0, tot = 0, gw = 0, gl = 0;
    let peak = 0, cur = 0, dd = 0, curL = 0, maxL = 0, slSum = 0, hSum = 0;
    const curve = [0];
    const byYr = {};
    for (const t of list) {
      const r = tradeR(t);
      if (t.status === "TP") tp++; else if (t.status === "EOD") eod++; else sl++;
      if (r > 0) { wins++; gw += r; curL = 0; }
      else { gl += Math.abs(r); curL++; if (curL > maxL) maxL = curL; }
      tot += r; cur += r;
      if (cur > peak) peak = cur;
      if (peak - cur > dd) dd = peak - cur;
      curve.push(Number(cur.toFixed(2)));
      slSum += t.risk_pts || 0;
      hSum += t.hold_min || 0;
      byYr[t.year] = (byYr[t.year] || 0) + r;
    }
    const pf = gl > 0 ? gw / gl : (gw > 0 ? 99 : 0);
    const gy = YEARS.filter((y) => (byYr[y] || 0) > 0).length;
    return {
      n, tp, eod, sl, wins,
      wr: (wins / n) * 100,
      tot, pf, dd: -dd,
      rdd: dd > 0 ? tot / dd : tot,
      maxL,
      avgSl: slSum / n,
      avgHold: hSum / n,
      curve, gy,
    };
  }

  function simMoney(list) {
    let bal = state.account, peak = state.account, maxDdPct = 0, maxDdUsd = 0;
    for (const t of list) {
      const r = tradeR(t);
      const base = state.compound ? bal : state.account;
      const pnl = base * (state.riskPct / 100) * r;
      bal += pnl;
      if (bal > peak) peak = bal;
      const ddUsd = peak - bal;
      const ddPct = peak > 0 ? (ddUsd / peak) * 100 : 0;
      if (ddUsd > maxDdUsd) maxDdUsd = ddUsd;
      if (ddPct > maxDdPct) maxDdPct = ddPct;
    }
    const netUsd = bal - state.account;
    const netPct = (netUsd / state.account) * 100;
    return { bal, netUsd, netPct, maxDdUsd, maxDdPct };
  }

  function renderCurveSvg(curve) {
    if (!curve || curve.length < 2) {
      return `<div style="padding:28px;text-align:center;color:rgba(226,232,240,.5);font-size:12px;">No trades match current filter.</div>`;
    }
    const W = 920, H = 220, PL = 46, PR = 20, PT = 16, PB = 24;
    const iw = W - PL - PR, ih = H - PT - PB;
    let mn = Math.min(0, ...curve), mx = Math.max(0, ...curve);
    if (mx - mn < 1) { mx += 1; mn -= 1; }
    const xAt = (i) => PL + (i / (curve.length - 1)) * iw;
    const yAt = (v) => PT + ((mx - v) / (mx - mn)) * ih;
    const pts = curve.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(" ");
    const zeroY = yAt(0);
    const lastV = curve[curve.length - 1];
    const stroke = lastV >= 0 ? "#00ff9d" : "#ff5c7a";
    const fillId = lastV >= 0 ? "q4hGradPos" : "q4hGradNeg";
    const areaPts = `${xAt(0).toFixed(1)},${zeroY.toFixed(1)} ${pts} ${xAt(curve.length - 1).toFixed(1)},${zeroY.toFixed(1)}`;
    const ticks = [mx, (mx + mn) / 2, 0, mn];
    return `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;">
        <defs>
          <linearGradient id="q4hGradPos" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#00ff9d" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="#9D00FF" stop-opacity="0.02"/>
          </linearGradient>
          <linearGradient id="q4hGradNeg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#ff5c7a" stop-opacity="0.25"/>
            <stop offset="100%" stop-color="#ff5c7a" stop-opacity="0.02"/>
          </linearGradient>
        </defs>
        ${ticks.map((v) => {
          const y = yAt(v).toFixed(1);
          const isZero = Math.abs(v) < 0.01;
          return `<line x1="${PL}" y1="${y}" x2="${W - PR}" y2="${y}" stroke="${isZero ? "rgba(255,255,255,.28)" : "rgba(255,255,255,.07)"}" stroke-dasharray="${isZero ? "4 4" : "none"}"/>
                  <text x="${PL - 6}" y="${Number(y) + 3.5}" text-anchor="end" font-size="10" fill="rgba(226,232,240,.58)" font-family="ui-monospace,monospace">${v >= 0 ? "+" : ""}${v.toFixed(1)}R</text>`;
        }).join("")}
        <polygon points="${areaPts}" fill="url(#${fillId})"/>
        <polyline points="${pts}" fill="none" stroke="${stroke}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
        <circle cx="${xAt(curve.length - 1).toFixed(1)}" cy="${yAt(lastV).toFixed(1)}" r="4.2" fill="${stroke}" stroke="#0a0e16" stroke-width="1.6"/>
        <text x="${W - PR}" y="${PT + 10}" text-anchor="end" font-size="11" font-weight="700" fill="${stroke}" font-family="ui-monospace,monospace">END: ${fmtR(lastV)} (${curve.length - 1} trades)</text>
      </svg>`;
  }

  function filterTrades(ignorePeriod = false) {
    const all = (state.data && state.data.trades) || [];
    return all.filter((t) => {
      if (!ignorePeriod) {
        if (state.period === "6M" && t.date < "2026-06-27") return false;
        else if (YEARS.includes(state.period) && t.year !== state.period) return false;
      }
      if (state.win !== "ALL" && t.win !== state.win) return false;
      if (state.side !== "ALL" && t.side !== state.side) return false;
      if (state.outcome !== "ALL" && t.status !== state.outcome) return false;
      return true;
    });
  }

  function render() {
    const root = ensureRoot();
    if (!state.open) return;
    if (state.loading) {
      root.innerHTML = `<div class="q4h-wrap" style="text-align:center;padding:48px;">Loading 4H Backtest data...</div>`;
      return;
    }
    if (state.error || !state.data) {
      root.innerHTML = `<div class="q4h-wrap" style="text-align:center;padding:48px;color:#ff6b85;">Failed to load qt-4h-backtest.json: ${esc(state.error || "Unknown error")}</div>`;
      return;
    }

    const filtered = filterTrades(false);
    const allForMatrix = filterTrades(true);
    const s = computeStats(filtered);
    const m = simMoney(filtered);

    const sLong  = computeStats(filtered.filter((t) => t.side === "LONG"));
    const sShort = computeStats(filtered.filter((t) => t.side === "SHORT"));
    const sW06   = computeStats(filtered.filter((t) => t.win === "W06"));
    const sW10   = computeStats(filtered.filter((t) => t.win === "W10"));

    const costLbl = state.costMode === "REAL" ? "1.5 pts Real Cost" : state.costMode === "STRESS" ? "3.0 pts Stress Cost" : "0 pts Gross";
    const btn = (group, val, label, extra = "") =>
      `<button type="button" class="q4h-btn ${extra} ${state[group] === val ? "active" : ""}" data-q4h-k="${group}" data-q4h-v="${val}">${label}</button>`;

    const yrRows = YEARS.map((y) => {
      const sub = allForMatrix.filter((t) => t.year === y);
      const sy = computeStats(sub);
      return `<tr>
        <td><strong>${y}</strong></td>
        <td>${sy.n}</td>
        <td>${sy.tp}</td>
        <td>${sy.eod}</td>
        <td>${sy.wr.toFixed(1)}%</td>
        <td class="${sy.tot >= 0 ? "pos" : "neg"}"><strong>${fmtR(sy.tot)}</strong></td>
        <td>${sy.pf.toFixed(2)}</td>
        <td class="neg">${sy.dd.toFixed(2)}R</td>
        <td>${sy.maxL}</td>
      </tr>`;
    }).join("");

    const hmRows = YEARS.map((y) => {
      let yTot = 0;
      const cells = MONTHS.map((_, idx) => {
        const key = `${y}-${String(idx + 1).padStart(2, "0")}`;
        const tm = allForMatrix.filter((t) => t.month === key);
        if (!tm.length) return `<td style="background:rgba(255,255,255,.02);color:rgba(226,232,240,.28);">--</td>`;
        const mr = tm.reduce((a, t) => a + tradeR(t), 0);
        yTot += mr;
        const alpha = Math.min(0.42, 0.1 + Math.abs(mr) * 0.05);
        const bg = mr > 0 ? `rgba(0,255,157,${alpha.toFixed(2)})` : mr < 0 ? `rgba(255,92,122,${alpha.toFixed(2)})` : "rgba(255,255,255,.05)";
        const col = mr > 0 ? "#00ff9d" : mr < 0 ? "#ff7a92" : "#cbd5e1";
        return `<td style="background:${bg};color:${col};">${mr >= 0 ? "+" : ""}${mr.toFixed(1)}</td>`;
      }).join("");
      return `<tr>
        <td style="text-align:left;color:#e2e8f0;">${y}</td>
        ${cells}
        <td style="background:${yTot >= 0 ? "rgba(0,255,157,.16)" : "rgba(255,92,122,.16)"};color:${yTot >= 0 ? "#00ff9d" : "#ff7a92"};">${yTot >= 0 ? "+" : ""}${yTot.toFixed(1)}R</td>
      </tr>`;
    }).join("");

    // Trade log with cumulative R (newest first toggle? keep chronological cum then reverse for display)
    let cumAcc = 0;
    const withCum = filtered.map((t, idx) => {
      const r = tradeR(t);
      cumAcc += r;
      return { ...t, _idx: idx + 1, _r: r, _cum: cumAcc };
    }).reverse();
    const visibleTrades = withCum.slice(0, state.showLimit);
    const trRows = visibleTrades.map((t) => `<tr>
      <td>${t._idx}</td>
      <td>${esc(t.entry_ny)}</td>
      <td>${esc(t.exit_ny)}</td>
      <td>${fmtHold(t.hold_min)}</td>
      <td><span class="pur">${esc(t.win)}</span></td>
      <td><span class="q4h-pill ${t.side === "LONG" ? "long" : "short"}">${esc(t.side)}</span></td>
      <td>${t.entry.toFixed(1)}</td>
      <td>${t.sl.toFixed(1)}</td>
      <td>${t.tp.toFixed(1)}</td>
      <td>${t.risk_pts.toFixed(1)}p</td>
      <td>${t.mfe_r.toFixed(2)}R</td>
      <td><span class="q4h-pill ${t.status.toLowerCase()}">${esc(t.status)}</span></td>
      <td class="${t._r >= 0 ? "pos" : "neg"}"><strong>${fmtR(t._r)}</strong></td>
      <td class="${t._cum >= 0 ? "pos" : "neg"}">${fmtR(t._cum)}</td>
    </tr>`).join("");

    root.innerHTML = `
      <div class="q4h-wrap">
        <div class="q4h-head">
          <div>
            <div class="q4h-title">
              <span>4H BACKTEST · NAS100</span>
              <span class="q4h-badge">TWO_BIAS · 1:3</span>
              <span class="q4h-badge">ZERO EMA · PURE PA</span>
              <span class="q4h-badge green">${s.gy}/5 GREEN YEARS</span>
            </div>
            <div class="q4h-sub">
              ${esc(state.data.period.start)} → ${esc(state.data.period.end)} · Next-1m-Open Fill · EOD 16:00 NY · Max 1 Trade/Day · <strong>${esc(costLbl)}</strong>
            </div>
          </div>
          <div class="q4h-filters">
            ${btn("costMode", "REAL", "1.5pt Real", "purp")}
            ${btn("costMode", "STRESS", "3.0pt Stress", "purp")}
            ${btn("costMode", "GROSS", "Gross (0pt)", "purp")}
          </div>
        </div>

        <div class="q4h-bar">
          <div class="q4h-filters">
            ${btn("period", "ALL", "ALL 5Y")}
            ${btn("period", "6M", "Last 6M")}
            ${YEARS.slice().reverse().map((y) => btn("period", y, y)).join("")}
            <span class="q4h-sep"></span>
            ${btn("win", "ALL", "W06 + W10")}
            ${btn("win", "W06", "W06 (09:30)")}
            ${btn("win", "W10", "W10 (10:00)")}
            <span class="q4h-sep"></span>
            ${btn("side", "ALL", "Both")}
            ${btn("side", "LONG", "LONG")}
            ${btn("side", "SHORT", "SHORT")}
            <span class="q4h-sep"></span>
            ${btn("outcome", "ALL", "All")}
            ${btn("outcome", "TP", "TP 1:3")}
            ${btn("outcome", "EOD", "EOD")}
            ${btn("outcome", "SL", "SL")}
          </div>
        </div>

        <div class="q4h-sim">
          <label>Account:</label>
          <select id="q4hAcc">
            ${[10000, 25000, 50000, 100000, 200000].map((v) => `<option value="${v}" ${state.account === v ? "selected" : ""}>${fmtBal(v)}</option>`).join("")}
          </select>
          <label>Risk / Trade:</label>
          <select id="q4hRisk">
            ${[0.25, 0.5, 0.75, 1.0].map((v) => `<option value="${v}" ${state.riskPct === v ? "selected" : ""}>${v.toFixed(2)}%</option>`).join("")}
          </select>
          <button type="button" class="q4h-btn ${state.compound ? "active" : ""}" id="q4hComp">Compound: ${state.compound ? "ON" : "OFF"}</button>
          <div class="q4h-sim-res">
            <span>Net PnL: <strong class="${m.netUsd >= 0 ? "pos" : "neg"}">${fmtUsd(m.netUsd)} (${m.netPct >= 0 ? "+" : ""}${m.netPct.toFixed(1)}%)</strong></span>
            <span>End Bal: <strong>${fmtBal(m.bal)}</strong></span>
            <span>Max DD: <strong class="neg">-${m.maxDdPct.toFixed(1)}% (${fmtUsd(-m.maxDdUsd)})</strong></span>
          </div>
        </div>

        <div class="q4h-kpis">
          <div class="q4h-kpi">
            <div class="q4h-kpi-lbl">Net Return</div>
            <div class="q4h-kpi-val ${s.tot >= 0 ? "pos" : "neg"}">${fmtR(s.tot)}</div>
            <div class="q4h-kpi-sub">${fmtUsd(m.netUsd)} @ ${state.riskPct}% risk</div>
          </div>
          <div class="q4h-kpi">
            <div class="q4h-kpi-lbl">Profit Factor</div>
            <div class="q4h-kpi-val ${s.pf >= 1.2 ? "pos" : s.pf >= 1 ? "" : "neg"}">${s.pf.toFixed(2)}</div>
            <div class="q4h-kpi-sub">R / DD: ${s.rdd.toFixed(2)}</div>
          </div>
          <div class="q4h-kpi">
            <div class="q4h-kpi-lbl">Win Rate</div>
            <div class="q4h-kpi-val">${s.wr.toFixed(1)}%</div>
            <div class="q4h-kpi-sub">${s.tp} TP · ${s.eod} EOD · ${s.sl} SL</div>
          </div>
          <div class="q4h-kpi">
            <div class="q4h-kpi-lbl">Max Drawdown</div>
            <div class="q4h-kpi-val neg">${s.dd.toFixed(2)}R</div>
            <div class="q4h-kpi-sub">Max Loss Streak: ${s.maxL}</div>
          </div>
          <div class="q4h-kpi">
            <div class="q4h-kpi-lbl">Total Trades</div>
            <div class="q4h-kpi-val pur">${s.n}</div>
            <div class="q4h-kpi-sub">Avg Hold: ${fmtHold(s.avgHold)}</div>
          </div>
          <div class="q4h-kpi">
            <div class="q4h-kpi-lbl">Avg Stop Loss</div>
            <div class="q4h-kpi-val">${s.avgSl.toFixed(1)} pt</div>
            <div class="q4h-kpi-sub">${esc(costLbl)}</div>
          </div>
        </div>

        <div class="q4h-card">
          <div class="q4h-card-h">
            <span class="q4h-card-t">Cumulative Equity Curve (R)</span>
            <span style="font-size:11.5px;color:rgba(226,232,240,.6);">Verified Next-1m-Open Execution</span>
          </div>
          ${renderCurveSvg(s.curve)}
        </div>

        <div class="q4h-grid2">
          <div class="q4h-card" style="margin-bottom:0;">
            <div class="q4h-card-h"><span class="q4h-card-t">Year-by-Year Breakdown (2022 → 2026)</span></div>
            <div class="q4h-tbl-wrap">
              <table class="q4h-tbl">
                <thead><tr><th>Year</th><th>Trd</th><th>TP</th><th>EOD</th><th>WR%</th><th>Net R</th><th>PF</th><th>Max DD</th><th>MaxL</th></tr></thead>
                <tbody>${yrRows}</tbody>
              </table>
            </div>
          </div>
          <div class="q4h-card" style="margin-bottom:0;">
            <div class="q4h-card-h"><span class="q4h-card-t">Direction & Window Splits</span></div>
            <div class="q4h-splits">
              <div class="q4h-split">
                <div class="q4h-split-t">LONG</div>
                <div class="q4h-split-v ${sLong.tot >= 0 ? "pos" : "neg"}">${fmtR(sLong.tot)}</div>
                <div class="q4h-split-s">${sLong.n}t · WR ${sLong.wr.toFixed(1)}% · PF ${sLong.pf.toFixed(2)} · DD ${sLong.dd.toFixed(1)}R</div>
              </div>
              <div class="q4h-split">
                <div class="q4h-split-t">SHORT</div>
                <div class="q4h-split-v ${sShort.tot >= 0 ? "pos" : "neg"}">${fmtR(sShort.tot)}</div>
                <div class="q4h-split-s">${sShort.n}t · WR ${sShort.wr.toFixed(1)}% · PF ${sShort.pf.toFixed(2)} · DD ${sShort.dd.toFixed(1)}R</div>
              </div>
              <div class="q4h-split">
                <div class="q4h-split-t">WIN 06h (09:30–11:30)</div>
                <div class="q4h-split-v ${sW06.tot >= 0 ? "pos" : "neg"}">${fmtR(sW06.tot)}</div>
                <div class="q4h-split-s">${sW06.n}t · WR ${sW06.wr.toFixed(1)}% · PF ${sW06.pf.toFixed(2)} · DD ${sW06.dd.toFixed(1)}R</div>
              </div>
              <div class="q4h-split">
                <div class="q4h-split-t">WIN 10h (10:00–13:30)</div>
                <div class="q4h-split-v ${sW10.tot >= 0 ? "pos" : "neg"}">${fmtR(sW10.tot)}</div>
                <div class="q4h-split-s">${sW10.n}t · WR ${sW10.wr.toFixed(1)}% · PF ${sW10.pf.toFixed(2)} · DD ${sW10.dd.toFixed(1)}R</div>
              </div>
            </div>
          </div>
        </div>

        <div class="q4h-card">
          <div class="q4h-card-h"><span class="q4h-card-t">60-Month Net R Heatmap (${esc(costLbl)})</span></div>
          <div class="q4h-tbl-wrap">
            <table class="q4h-hm">
              <thead><tr><th style="text-align:left;">YEAR</th>${MONTHS.map((mo) => `<th>${mo}</th>`).join("")}<th>TOTAL</th></tr></thead>
              <tbody>${hmRows}</tbody>
            </table>
          </div>
        </div>

        <div class="q4h-card">
          <div class="q4h-card-h"><span class="q4h-card-t">Pure PA Strategy Rules (Zero EMA · Zero SMT)</span></div>
          <ul class="q4h-rules">
            ${(state.data.rules || []).map((r) => `<li>${esc(r)}</li>`).join("")}
          </ul>
        </div>

        <div class="q4h-card" style="margin-bottom:0;">
          <div class="q4h-card-h">
            <span class="q4h-card-t">Trade-by-Trade Replay Log (${filtered.length} trades · Newest First)</span>
            ${filtered.length > state.showLimit ? `<button type="button" class="q4h-btn" id="q4hShowAll">Show All ${filtered.length} Trades</button>` : ""}
          </div>
          <div class="q4h-tbl-wrap">
            <table class="q4h-tbl">
              <thead>
                <tr>
                  <th>#</th><th>Entry (NY)</th><th>Exit</th><th>Hold</th><th>Win</th><th>Side</th>
                  <th>Entry</th><th>SL</th><th>TP</th><th>SL pt</th><th>MFE</th><th>Sts</th><th>Net R</th><th>Cum R</th>
                </tr>
              </thead>
              <tbody>${trRows || `<tr><td colspan="14" style="text-align:center;padding:24px;color:rgba(226,232,240,.5);">No trades match filter.</td></tr>`}</tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll("[data-q4h-k]").forEach((el) => {
      el.addEventListener("click", () => {
        state[el.dataset.q4hK] = el.dataset.q4hV;
        state.showLimit = 40;
        render();
      });
    });
    const accEl = root.querySelector("#q4hAcc");
    if (accEl) accEl.addEventListener("change", () => { state.account = Number(accEl.value); render(); });
    const rskEl = root.querySelector("#q4hRisk");
    if (rskEl) rskEl.addEventListener("change", () => { state.riskPct = Number(rskEl.value); render(); });
    const cmpEl = root.querySelector("#q4hComp");
    if (cmpEl) cmpEl.addEventListener("click", () => { state.compound = !state.compound; render(); });
    const allEl = root.querySelector("#q4hShowAll");
    if (allEl) allEl.addEventListener("click", () => { state.showLimit = filtered.length + 10; render(); });
  }

  async function loadData() {
    if (state.data || state.loading) return;
    state.loading = true;
    render();
    try {
      const res = await fetch(`${DATA_URL}?v=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.data = await res.json();
      state.error = null;
    } catch (e) {
      state.error = e && e.message ? e.message : String(e);
    } finally {
      state.loading = false;
      render();
    }
  }

  function open4hBacktest() {
    injectStyles();
    if (typeof window.__qbtClose === "function") window.__qbtClose(false);
    if (typeof window.__qbtQ3NasClose === "function") window.__qbtQ3NasClose(false);
    if (typeof window.__qbtTempModelClose === "function") window.__qbtTempModelClose(false);
    if (typeof window.__qbtRevContClose === "function") window.__qbtRevContClose(false);
    if (typeof window.__qbtC3Close === "function") window.__qbtC3Close(false);
    OTHER_VIEWS.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.style.display = "none";
    });
    const mainEl = document.querySelector("main");
    const ctrlEl = document.querySelector(".controls");
    if (mainEl) mainEl.style.display = "none";
    if (ctrlEl) ctrlEl.style.display = "none";

    KNOWN_NAV_IDS.forEach((id) => {
      const b = document.getElementById(id);
      if (b) b.classList.remove("active");
    });

    const btn = document.getElementById("btn4hBacktestTab", "btnRevContTab", "btnTempModelTab", "btnQ3NasTab");
    if (btn) btn.classList.add("active");

    state.open = true;
    const root = ensureRoot();
    root.style.display = "block";
    if (!state.data) loadData();
    else render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function close4hBacktest(restoreMain) {
    if (!state.open) return;
    state.open = false;
    const root = document.getElementById("qtt-4h-backtest-root");
    if (root) root.style.display = "none";
    const btn = document.getElementById("btn4hBacktestTab");
    if (btn) btn.classList.remove("active");
    if (restoreMain) {
      const mainEl = document.querySelector("main");
      const ctrlEl = document.querySelector(".controls");
      if (mainEl) mainEl.style.display = "";
      if (ctrlEl) ctrlEl.style.display = "";
    }
  }
  window.__qbt4hClose = close4hBacktest;

  function mountTab(forceFallback) {
    if (document.getElementById("btn4hBacktestTab")) return true;
    const btBtn = document.getElementById("btnBacktestTab");
    const subRow = document.querySelector(".v10-nav-secondary");
    const jBtn = document.getElementById("btnJournalTab");
    if (!btBtn && !forceFallback) return false;
    const targetParent = (btBtn && btBtn.parentElement) || subRow || (jBtn && jBtn.parentElement);
    if (!targetParent) return false;

    const btn = document.createElement("button");
    btn.id = "btn4hBacktestTab";
    btn.type = "button";
    btn.title = "4H Backtest · NAS100 TWO_BIAS 1:3 (Zero EMA · 5Y Replay)";
    btn.innerHTML = `<svg class="qnav-ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 14v-4"/><path d="M12 16V8"/><path d="M16 12v-2"/></svg><span>4H Backtest</span>`;

    if (btBtn && btBtn.parentElement === targetParent) btBtn.insertAdjacentElement("afterend", btn);
    else if (jBtn && jBtn.parentElement === targetParent) jBtn.insertAdjacentElement("afterend", btn);
    else targetParent.appendChild(btn);

    btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); open4hBacktest(); });
    document.addEventListener("click", (e) => {
      const b = e.target && e.target.closest ? e.target.closest("button") : null;
      if (!b || b.id === "btn4hBacktestTab") return;
      if (KNOWN_NAV_IDS.has(b.id)) close4hBacktest(MAIN_TABS.has(b.id));
    }, true);
    return true;
  }

  let tries = 0;
  const timer = setInterval(() => {
    tries++;
    if (mountTab(tries > 12) || tries > 60) clearInterval(timer);
  }, 150);
  if (document.readyState !== "loading") mountTab(false);
  else document.addEventListener("DOMContentLoaded", () => mountTab(false));
})();
