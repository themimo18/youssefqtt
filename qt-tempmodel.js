(() => {
  "use strict";

  const DATA_URL = "qt-revcont-backtest.json";
  const OTHER_VIEWS = [
    "qtt-bias-root", "qtt-q3nas-root", "qtt-backtest-root", "qtt-4h-backtest-root",
    "qtt-c3-backtest-root", "qtt-revcont-root",
    "v11JournalView", "v83NewsPlan", "v84LiveFeed", "v85ArFeed",
    "v89CalcView", "v90SmtView", "v12GeoMacro",
    "newsPlanView", "smtView", "calcView", "geoView"
  ];
  const KNOWN_NAV_IDS = new Set([
    "tabDaily", "tabHeatmap", "btnSmtTab", "btnCalcTab",
    "btnJournalTab", "btnNewsPlan", "btnLiveFeed", "btnArFeed",
    "btnGeoMacro", "btnQtBiasTab", "btnQtSignalsTab",
    "btnBacktestTab", "btn4hBacktestTab", "btnC3BacktestTab", "btnRevContTab"
  ]);
  const MAIN_TABS = new Set(["tabDaily", "tabHeatmap"]);
  const YEARS = ["2022", "2023", "2024", "2025", "2026"];
  const MONTHS = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
  const DOWS = ["MON","TUE","WED","THU","FRI"];
  const ALL_YMS = [];
  for (const y of YEARS) {
    for (let m = 1; m <= 12; m++) ALL_YMS.push(`${y}-${String(m).padStart(2, "0")}`);
  }

  const state = {
    open: false,
    loading: false,
    data: null,
    error: null,
    rrMode: "2R",        // 2R | 15R
    costMode: "REAL",    // REAL | STRESS | GROSS
    onePerDay: false,
    maxSl: "ALL",        // ALL | 150 | 200 | 250 | 300
    period: "ALL",       // ALL | 6M | 2M | 2026..2022
    ym: "ALL",           // ALL | YYYY-MM
    calM: "ALL",         // ALL | 01..12
    clsType: "ALL",      // ALL | CLS_IN | CLS_OUT
    legFilter: "ALL",    // ALL | CONT | REV_SN
    two: "ALL",          // ALL | ALIGNED | COUNTER
    side: "ALL",         // ALL | LONG | SHORT
    dow: "ALL",          // ALL | MON..FRI
    hr: "ALL",           // ALL | 10 | 11 | 12+
    slTier: "ALL",       // ALL | LT80 | 80_150 | 150_250 | GT250
    outcome: "ALL",      // ALL | TP | EOD | SL
    account: 100000,
    riskPct: 0.5,
    compound: false,
    showLimit: 60,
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
  const ymPretty = (ym) => {
    if (!ym || ym === "ALL") return "All 60 Months";
    const [y, m] = ym.split("-");
    return `${MONTHS[Math.max(0, Number(m) - 1)] || m} ${y}`;
  };
  const legObj = (t) => (state.rrMode === "15R" ? t.r15 : t.r2);
  const tradeR = (t) => {
    const x = legObj(t);
    return state.costMode === "REAL" ? x.net_r : state.costMode === "STRESS" ? x.stress_r : x.raw_r;
  };
  const slTierOf = (rk) => (rk < 80 ? "LT80" : rk <= 150 ? "80_150" : rk <= 250 ? "150_250" : "GT250");

  function buildHighFreqPool() {
    if (!state.data) return { trades: [], blocked: 0, capSkipped: 0 };
    const clsInDates = new Set((state.data.cls_in_cont || []).map((t) => t.date));
    const cap = state.maxSl === "ALL" ? Infinity : Number(state.maxSl);

    const combined = (state.data.all06_cont || []).map((t) => ({
      ...t,
      cls_type: clsInDates.has(t.date) ? "CLS_IN" : "CLS_OUT",
      sl_tier: slTierOf(t.risk_pts),
    })).concat(
      (state.data.rev_snip || []).map((t) => ({
        ...t,
        cls_type: "CLS_IN",
        sl_tier: slTierOf(t.risk_pts),
      }))
    );

    combined.sort((a, b) => (a.fill_ts - b.fill_ts) || (a.leg < b.leg ? -1 : a.leg > b.leg ? 1 : 0));

    const out = [];
    const seenDays = new Set();
    let activeExitTs = -1;
    let blocked = 0;
    let capSkipped = 0;

    for (const t of combined) {
      if (t.risk_pts > cap) { capSkipped++; continue; }
      if (state.onePerDay && seenDays.has(t.date)) { blocked++; continue; }
      if (t.fill_ts < activeExitTs) { blocked++; continue; }
      out.push(t);
      seenDays.add(t.date);
      const holdSec = Math.max(60, Math.round((legObj(t).hold_min || 1) * 60));
      activeExitTs = t.fill_ts + holdSec;
    }
    return { trades: out, blocked, capSkipped };
  }

  function injectStyles() {
    if (document.getElementById("qtt-tempmodel-style")) return;
    const st = document.createElement("style");
    st.id = "qtt-tempmodel-style";
    st.textContent = `
      #qtt-tempmodel-root {
        display: none; max-width: 1340px; margin: 0 auto;
        padding: 18px 16px 72px; color: #eef2ff; font-family: inherit;
      }
      .qtm-wrap {
        background: radial-gradient(120% 90% at 10% 0%, rgba(0,229,255,.15), transparent 52%),
                    radial-gradient(90% 80% at 90% 0%, rgba(0,255,157,.12), transparent 55%),
                    rgba(10, 14, 22, 0.96);
        border: 1px solid rgba(0,229,255,.32); border-radius: 18px;
        padding: 20px; box-shadow: 0 24px 60px rgba(0,0,0,.52);
      }
      .qtm-head {
        display: flex; flex-wrap: wrap; align-items: flex-start;
        justify-content: space-between; gap: 14px;
        padding-bottom: 16px; border-bottom: 1px solid rgba(255,255,255,.08);
      }
      .qtm-title {
        font-size: 21px; font-weight: 800; letter-spacing: -.01em;
        display: flex; align-items: center; gap: 9px; flex-wrap: wrap;
      }
      .qtm-badge {
        font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 999px;
        background: rgba(0,229,255,.16); border: 1px solid rgba(0,229,255,.55);
        color: #67e8f9; letter-spacing: .04em; text-transform: uppercase;
      }
      .qtm-badge.green { background: rgba(0,255,157,.15); border-color: rgba(0,255,157,.5); color: #00ff9d; }
      .qtm-badge.gold  { background: rgba(255,184,0,.16); border-color: rgba(255,184,0,.55); color: #ffd166; }
      .qtm-sub { font-size: 12.5px; color: rgba(226,232,240,.68); margin-top: 5px; }
      .qtm-monthbar {
        display: flex; flex-wrap: wrap; gap: 8px; align-items: center;
        margin: 14px 0 10px; padding: 11px 14px; border-radius: 12px;
        background: linear-gradient(135deg, rgba(0,229,255,.08), rgba(0,255,157,.08));
        border: 1px solid rgba(0,229,255,.28);
      }
      .qtm-monthbar-lbl { font-size: 11px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: #67e8f9; margin-right: 4px; }
      .qtm-select {
        background: rgba(10,14,22,.94); border: 1px solid rgba(255,255,255,.22);
        color: #fff; border-radius: 9px; padding: 6px 10px;
        font-size: 12px; font-weight: 700; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      }
      .qtm-bar {
        display: flex; flex-wrap: wrap; gap: 8px; align-items: center;
        justify-content: space-between; margin: 10px 0 12px;
        padding: 11px 14px; border-radius: 12px;
        background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.07);
      }
      .qtm-filters { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
      .qtm-sep { width: 1px; height: 20px; background: rgba(255,255,255,.12); margin: 0 4px; }
      .qtm-btn {
        background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.12);
        color: rgba(241,245,249,.82); font-size: 11.5px; font-weight: 600;
        padding: 5px 10px; border-radius: 8px; cursor: pointer; transition: .15s;
      }
      .qtm-btn:hover { background: rgba(255,255,255,.1); color: #fff; }
      .qtm-btn.active {
        background: linear-gradient(135deg, rgba(0,229,255,.2), rgba(0,255,157,.18));
        border-color: rgba(0,229,255,.7); color: #67e8f9;
      }
      .qtm-btn.gold.active { background: rgba(255,184,0,.22); border-color: #ffb800; color: #ffd166; }
      .qtm-btn.purp.active { background: rgba(157,0,255,.28); border-color: #9D00FF; color: #e8c4ff; }
      .qtm-btn.warn { border-color: rgba(255,92,122,.45); color: #ff8aa0; }
      .qtm-sim {
        display: flex; flex-wrap: wrap; gap: 10px; align-items: center;
        padding: 11px 14px; border-radius: 12px; margin-bottom: 16px;
        background: rgba(0,229,255,.07); border: 1px solid rgba(0,229,255,.24);
        font-size: 12px;
      }
      .qtm-sim label { color: rgba(226,232,240,.75); font-weight: 600; }
      .qtm-sim select {
        background: rgba(10,14,22,.9); border: 1px solid rgba(255,255,255,.18);
        color: #fff; border-radius: 8px; padding: 5px 9px; font-size: 12px; font-weight: 700;
      }
      .qtm-sim-res {
        margin-left: auto; display: flex; flex-wrap: wrap; gap: 14px; align-items: center;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px;
      }
      .qtm-kpis { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; margin-bottom: 16px; }
      @media (max-width: 1080px) { .qtm-kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
      @media (max-width: 600px)  { .qtm-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      .qtm-kpi {
        background: rgba(255,255,255,.03); border: 1px solid rgba(255,255,255,.08);
        border-radius: 13px; padding: 13px 14px;
      }
      .qtm-kpi-lbl { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: rgba(226,232,240,.58); font-weight: 700; }
      .qtm-kpi-val { font-size: 22px; font-weight: 800; margin-top: 5px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .qtm-kpi-sub { font-size: 11px; color: rgba(226,232,240,.58); margin-top: 3px; }
      .qtm-pos  { color: #00ff9d !important; }
      .qtm-neg  { color: #ff5c7a !important; }
      .qtm-cyan { color: #67e8f9 !important; }
      .qtm-card {
        background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.08);
        border-radius: 14px; padding: 15px 16px; margin-bottom: 16px;
      }
      .qtm-card-h { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 11px; }
      .qtm-card-t { font-size: 13px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; color: #e2e8f0; }
      .qtm-grid2 { display: grid; grid-template-columns: 1.2fr 1fr; gap: 14px; margin-bottom: 16px; }
      @media (max-width: 960px) { .qtm-grid2 { grid-template-columns: 1fr; } }
      .qtm-grid3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
      @media (max-width: 960px) { .qtm-grid3 { grid-template-columns: 1fr; } }
      .qtm-splits { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 9px; }
      @media (max-width: 720px) { .qtm-splits { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      .qtm-split {
        background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.07);
        border-radius: 11px; padding: 10px 11px; cursor: pointer; transition: .15s;
      }
      .qtm-split:hover { border-color: rgba(0,229,255,.45); background: rgba(0,229,255,.06); }
      .qtm-split.active { border-color: #67e8f9; background: rgba(0,229,255,.12); }
      .qtm-split-t { font-size: 10px; font-weight: 800; letter-spacing: .05em; color: #67e8f9; text-transform: uppercase; }
      .qtm-split-v { font-size: 16px; font-weight: 800; margin-top: 4px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .qtm-split-s { font-size: 10.5px; color: rgba(226,232,240,.65); margin-top: 3px; }
      .qtm-tbl-wrap { overflow-x: auto; }
      .qtm-tbl { width: 100%; border-collapse: collapse; font-size: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .qtm-tbl th {
        text-align: left; padding: 7px 8px; font-size: 10.5px; text-transform: uppercase;
        letter-spacing: .05em; color: rgba(226,232,240,.58);
        border-bottom: 1px solid rgba(255,255,255,.1); white-space: nowrap;
      }
      .qtm-tbl td { padding: 6.5px 8px; border-bottom: 1px solid rgba(255,255,255,.05); white-space: nowrap; }
      .qtm-tbl tr:hover td { background: rgba(0,229,255,.06); }
      .qtm-tbl tr.qtm-click { cursor: pointer; }
      .qtm-tbl tr.qtm-click.active td { background: rgba(0,229,255,.14); }
      .qtm-pill { display: inline-block; padding: 2px 6px; border-radius: 6px; font-size: 10px; font-weight: 800; letter-spacing: .04em; }
      .qtm-pill.long  { background: rgba(0,255,157,.14); color: #00ff9d; border: 1px solid rgba(0,255,157,.35); }
      .qtm-pill.short { background: rgba(255,92,122,.14); color: #ff6b85; border: 1px solid rgba(255,92,122,.35); }
      .qtm-pill.cont  { background: rgba(0,229,255,.15); color: #67e8f9; border: 1px solid rgba(0,229,255,.4); }
      .qtm-pill.rev   { background: rgba(255,184,0,.18); color: #ffd166; border: 1px solid rgba(255,184,0,.45); }
      .qtm-pill.in    { background: rgba(0,255,157,.12); color: #7dffcc; }
      .qtm-pill.out   { background: rgba(148,163,184,.16); color: #cbd5e1; }
      .qtm-pill.tp    { background: rgba(0,255,157,.18); color: #00ff9d; }
      .qtm-pill.sl    { background: rgba(255,92,122,.18); color: #ff6b85; }
      .qtm-pill.eod   { background: rgba(157,0,255,.22); color: #dfb0ff; }
      .qtm-hm { width: 100%; border-collapse: separate; border-spacing: 3px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; }
      .qtm-hm th { color: rgba(226,232,240,.65); font-size: 10px; padding: 5px 4px; text-align: center; cursor: pointer; border-radius: 6px; }
      .qtm-hm th:hover { background: rgba(255,255,255,.08); color: #fff; }
      .qtm-hm th.active { background: rgba(0,229,255,.22); color: #67e8f9; }
      .qtm-hm td { text-align: center; padding: 6px 4px; border-radius: 6px; font-weight: 700; transition: .12s; }
      .qtm-hm td.qtm-hm-cell { cursor: pointer; border: 1px solid transparent; }
      .qtm-hm td.qtm-hm-cell:hover { border-color: rgba(255,255,255,.55); transform: translateY(-1px); }
      .qtm-hm td.qtm-hm-cell.active { border: 2px solid #67e8f9; box-shadow: 0 0 12px rgba(0,229,255,.45); }
      .qtm-hm td.qtm-hm-yr { text-align: left; color: #e2e8f0; cursor: pointer; padding: 6px 8px; }
      .qtm-hm td.qtm-hm-yr:hover { background: rgba(255,255,255,.08); }
      .qtm-hm td.qtm-hm-yr.active { color: #67e8f9; background: rgba(0,229,255,.16); }
      .qtm-hm-cnt { display: block; font-size: 9px; font-weight: 500; opacity: .72; margin-top: 1px; }
    `;
    document.head.appendChild(st);
  }

  function ensureRoot() {
    let root = document.getElementById("qtt-tempmodel-root", "qtt-tempmodel-v2-root", "qtt-tempmodel-25-root", "qtt-tempmodel-25-v2-root");
    if (!root) {
      root = document.createElement("section");
      root.id = "qtt-tempmodel-root";
      const mainEl = document.querySelector("main");
      if (mainEl && mainEl.parentNode) mainEl.parentNode.insertBefore(root, mainEl.nextSibling);
      else document.body.appendChild(root);
    }
    return root;
  }

  function computeStats(list) {
    const n = list.length;
    if (!n) return { n: 0, cN: 0, rN: 0, tp: 0, eod: 0, sl: 0, wins: 0, wr: 0, tot: 0, exp: 0, pf: 0, dd: 0, rdd: 0, maxL: 0, avgSl: 0, avgHold: 0, curve: [0], gy: 0 };
    let cN = 0, rN = 0, tp = 0, eod = 0, sl = 0, wins = 0, tot = 0, gw = 0, gl = 0;
    let peak = 0, cur = 0, dd = 0, curL = 0, maxL = 0, slSum = 0, hSum = 0;
    const curve = [0];
    const byYr = {};
    for (const t of list) {
      const lg = legObj(t);
      const r = tradeR(t);
      if (t.leg === "CONT") cN++; else rN++;
      if (lg.status === "TP") tp++; else if (lg.status === "EOD") eod++; else sl++;
      if (r > 0) { wins++; gw += r; curL = 0; }
      else { gl += Math.abs(r); curL++; if (curL > maxL) maxL = curL; }
      tot += r; cur += r;
      if (cur > peak) peak = cur;
      if (peak - cur > dd) dd = peak - cur;
      curve.push(Number(cur.toFixed(2)));
      slSum += t.risk_pts || 0;
      hSum += lg.hold_min || 0;
      byYr[t.year] = (byYr[t.year] || 0) + r;
    }
    const pf = gl > 0 ? gw / gl : (gw > 0 ? 99 : 0);
    const gy = YEARS.filter((y) => (byYr[y] || 0) > 0).length;
    return {
      n, cN, rN, tp, eod, sl, wins,
      wr: (wins / n) * 100, tot, exp: tot / n, pf, dd: -dd,
      rdd: dd > 0 ? tot / dd : tot, maxL,
      avgSl: slSum / n, avgHold: hSum / n, curve, gy,
    };
  }

  function simMoney(list) {
    let bal = state.account, peak = state.account, maxDdPct = 0, maxDdUsd = 0;
    for (const t of list) {
      const r = tradeR(t);
      const base = state.compound ? bal : state.account;
      bal += base * (state.riskPct / 100) * r;
      if (bal > peak) peak = bal;
      const ddUsd = peak - bal;
      const ddPct = peak > 0 ? (ddUsd / peak) * 100 : 0;
      if (ddUsd > maxDdUsd) maxDdUsd = ddUsd;
      if (ddPct > maxDdPct) maxDdPct = ddPct;
    }
    const netUsd = bal - state.account;
    return { bal, netUsd, netPct: (netUsd / state.account) * 100, maxDdUsd, maxDdPct };
  }

  function renderCurveSvg(curve) {
    if (!curve || curve.length < 2) {
      return `<div style="padding:28px;text-align:center;color:rgba(226,232,240,.5);font-size:12px;">No trades match current filter / month.</div>`;
    }
    const W = 920, H = 215, PL = 46, PR = 20, PT = 16, PB = 24;
    const iw = W - PL - PR, ih = H - PT - PB;
    let mn = Math.min(0, ...curve), mx = Math.max(0, ...curve);
    if (mx - mn < 1) { mx += 1; mn -= 1; }
    const xAt = (i) => PL + (i / (curve.length - 1)) * iw;
    const yAt = (v) => PT + ((mx - v) / (mx - mn)) * ih;
    const pts = curve.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(" ");
    const zeroY = yAt(0);
    const lastV = curve[curve.length - 1];
    const stroke = lastV >= 0 ? "#00e5ff" : "#ff5c7a";
    const fillId = lastV >= 0 ? "qtmGradPos" : "qtmGradNeg";
    const areaPts = `${xAt(0).toFixed(1)},${zeroY.toFixed(1)} ${pts} ${xAt(curve.length - 1).toFixed(1)},${zeroY.toFixed(1)}`;
    const ticks = [mx, (mx + mn) / 2, 0, mn];
    return `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;">
        <defs>
          <linearGradient id="qtmGradPos" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#00e5ff" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="#00ff9d" stop-opacity="0.02"/>
          </linearGradient>
          <linearGradient id="qtmGradNeg" x1="0" y1="0" x2="0" y2="1">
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
        <polyline points="${pts}" fill="none" stroke="${stroke}" stroke-width="2.3" stroke-linejoin="round" stroke-linecap="round"/>
        <circle cx="${xAt(curve.length - 1).toFixed(1)}" cy="${yAt(lastV).toFixed(1)}" r="4.2" fill="${stroke}" stroke="#0a0e16" stroke-width="1.6"/>
        <text x="${W - PR}" y="${PT + 10}" text-anchor="end" font-size="11" font-weight="700" fill="${stroke}" font-family="ui-monospace,monospace">END: ${fmtR(lastV)} (${curve.length - 1} trades)</text>
      </svg>`;
  }

  function filterTrades(pool, opts = {}) {
    const cut2m = (state.data && state.data.period && state.data.period.cut_2m) || "2026-10-24";
    const cut6m = (state.data && state.data.period && state.data.period.cut_6m) || "2026-06-24";
    return pool.filter((t) => {
      if (!opts.ignoreTime) {
        if (state.ym !== "ALL") {
          if (t.month !== state.ym) return false;
        } else {
          if (state.period === "2M" && t.date < cut2m) return false;
          else if (state.period === "6M" && t.date < cut6m) return false;
          else if (YEARS.includes(state.period) && t.year !== state.period) return false;
          if (state.calM !== "ALL" && t.cal_m !== state.calM) return false;
        }
      }
      if (!opts.ignoreCls && state.clsType !== "ALL" && t.cls_type !== state.clsType) return false;
      if (!opts.ignoreLeg && state.legFilter !== "ALL" && t.leg !== state.legFilter) return false;
      if (!opts.ignoreTwo && state.two !== "ALL") {
        if (state.two === "ALIGNED" && !t.two_aligned) return false;
        if (state.two === "COUNTER" && t.two_aligned) return false;
      }
      if (!opts.ignoreSide && state.side !== "ALL" && t.side !== state.side) return false;
      if (!opts.ignoreDow && state.dow !== "ALL" && t.dow !== state.dow) return false;
      if (!opts.ignoreHr && state.hr !== "ALL" && t.hr !== state.hr) return false;
      if (!opts.ignoreSl && state.slTier !== "ALL" && t.sl_tier !== state.slTier) return false;
      if (!opts.ignoreOutcome && state.outcome !== "ALL" && legObj(t).status !== state.outcome) return false;
      return true;
    });
  }

  function hasActiveFilter() {
    return state.period !== "ALL" || state.ym !== "ALL" || state.calM !== "ALL" ||
           state.clsType !== "ALL" || state.legFilter !== "ALL" || state.two !== "ALL" ||
           state.side !== "ALL" || state.dow !== "ALL" || state.hr !== "ALL" ||
           state.slTier !== "ALL" || state.outcome !== "ALL" || state.maxSl !== "ALL" || state.onePerDay;
  }

  function render() {
    const root = ensureRoot();
    if (!state.open) return;
    if (state.loading) {
      root.innerHTML = `<div class="qtm-wrap" style="text-align:center;padding:48px;">Loading TempModel (High-Freq Lab)...</div>`;
      return;
    }
    if (state.error || !state.data) {
      root.innerHTML = `<div class="qtm-wrap" style="text-align:center;padding:48px;color:#ff6b85;">Failed to load qt-revcont-backtest.json: ${esc(state.error || "Unknown error")}</div>`;
      return;
    }

    const built = buildHighFreqPool();
    const pool = built.trades;
    const filtered = filterTrades(pool);
    const allForMatrix = filterTrades(pool, { ignoreTime: true });
    const s = computeStats(filtered);
    const m = simMoney(filtered);

    const rrLbl = state.rrMode === "15R" ? "Fixed 1:1.5" : "Fixed 1:2";
    const costLbl = state.costMode === "REAL" ? "1.5pt Real" : state.costMode === "STRESS" ? "3.0pt Stress" : "0pt Gross";
    const scopeLbl = state.ym !== "ALL"
      ? `Month: ${ymPretty(state.ym)}`
      : `${state.period === "ALL" ? "ALL 5Y" : state.period}${state.calM !== "ALL" ? ` · ${MONTHS[Number(state.calM) - 1]} Only` : ""}`;

    const btn = (group, val, label, extra = "") => {
      const isAct = (group === "period" ? (state.ym === "ALL" && state.period === val) : state[group] === val);
      return `<button type="button" class="qtm-btn ${extra} ${isAct ? "active" : ""}" data-qtm-k="${group}" data-qtm-v="${val}">${label}</button>`;
    };

    const ymMap = {};
    for (const t of allForMatrix) {
      if (!ymMap[t.month]) ymMap[t.month] = { n: 0, r: 0 };
      ymMap[t.month].n += 1;
      ymMap[t.month].r += tradeR(t);
    }

    const ymOpts = [
      `<option value="ALL" ${state.ym === "ALL" ? "selected" : ""}>All 60 Months (${allForMatrix.length}t · ${fmtR(computeStats(allForMatrix).tot)})</option>`
    ].concat(
      ALL_YMS.slice().reverse().map((ym) => {
        const info = ymMap[ym] || { n: 0, r: 0 };
        const rTxt = info.n ? `${info.r >= 0 ? "+" : ""}${info.r.toFixed(2)}R` : "0.00R";
        return `<option value="${ym}" ${state.ym === ym ? "selected" : ""}>${ym} (${MONTHS[Number(ym.slice(5)) - 1]}) — ${info.n}t · ${rTxt}</option>`;
      })
    ).join("");

    const calPills = MONTHS.map((mo, idx) => {
      const cm = String(idx + 1).padStart(2, "0");
      const act = state.ym === "ALL" && state.calM === cm;
      return `<button type="button" class="qtm-btn ${act ? "active" : ""}" data-qtm-mo="${cm}">${mo}</button>`;
    }).join("");

    // Diagnostic splits
    const baseCls  = filterTrades(pool, { ignoreCls: true });
    const sClsIn   = computeStats(baseCls.filter((t) => t.cls_type === "CLS_IN"));
    const sClsOut  = computeStats(baseCls.filter((t) => t.cls_type === "CLS_OUT"));

    const baseLeg  = filterTrades(pool, { ignoreLeg: true });
    const sCont    = computeStats(baseLeg.filter((t) => t.leg === "CONT"));
    const sRev     = computeStats(baseLeg.filter((t) => t.leg === "REV_SN"));

    const baseTwo  = filterTrades(pool, { ignoreTwo: true });
    const sTwoAl   = computeStats(baseTwo.filter((t) => t.two_aligned));
    const sTwoCt   = computeStats(baseTwo.filter((t) => !t.two_aligned));

    const baseDow = filterTrades(pool, { ignoreDow: true });
    const dowRows = DOWS.map((d) => {
      const sd = computeStats(baseDow.filter((t) => t.dow === d));
      return `<tr class="qtm-click ${state.dow === d ? "active" : ""}" data-qtm-k="dow" data-qtm-v="${state.dow === d ? "ALL" : d}">
        <td><strong>${d}</strong></td><td>${sd.n}</td><td>${sd.wr.toFixed(0)}%</td>
        <td class="${sd.tot >= 0 ? "qtm-pos" : "qtm-neg"}"><strong>${fmtR(sd.tot)}</strong></td>
        <td>${sd.pf.toFixed(2)}</td>
      </tr>`;
    }).join("");

    const baseHr = filterTrades(pool, { ignoreHr: true });
    const hrRows = [["10","10:00–10:59"],["11","11:00–11:59"],["12+","12:00–13:30"]].map(([k, lbl]) => {
      const sh = computeStats(baseHr.filter((t) => t.hr === k));
      return `<tr class="qtm-click ${state.hr === k ? "active" : ""}" data-qtm-k="hr" data-qtm-v="${state.hr === k ? "ALL" : k}">
        <td><strong>${lbl}</strong></td><td>${sh.n}</td><td>${sh.wr.toFixed(0)}%</td>
        <td class="${sh.tot >= 0 ? "qtm-pos" : "qtm-neg"}"><strong>${fmtR(sh.tot)}</strong></td>
        <td>${sh.pf.toFixed(2)}</td>
      </tr>`;
    }).join("");

    const baseSl = filterTrades(pool, { ignoreSl: true });
    const slRows = [["LT80","SL < 80p"],["80_150","SL 80–150p"],["150_250","SL 150–250p"],["GT250","SL > 250p"]].map(([k, lbl]) => {
      const ss = computeStats(baseSl.filter((t) => t.sl_tier === k));
      return `<tr class="qtm-click ${state.slTier === k ? "active" : ""}" data-qtm-k="slTier" data-qtm-v="${state.slTier === k ? "ALL" : k}">
        <td><strong>${lbl}</strong></td><td>${ss.n}</td><td>${ss.wr.toFixed(0)}%</td>
        <td class="${ss.tot >= 0 ? "qtm-pos" : "qtm-neg"}"><strong>${fmtR(ss.tot)}</strong></td>
        <td>${ss.pf.toFixed(2)}</td>
      </tr>`;
    }).join("");

    const yrRows = YEARS.map((y) => {
      const sy = computeStats(allForMatrix.filter((t) => t.year === y));
      const act = state.ym === "ALL" && state.period === y;
      return `<tr class="qtm-click ${act ? "active" : ""}" data-qtm-yr="${y}">
        <td><strong>${y}</strong></td>
        <td>${sy.n} <span style="opacity:.6;">(${sy.cN}C/${sy.rN}R)</span></td>
        <td>${sy.wr.toFixed(1)}%</td>
        <td class="${sy.tot >= 0 ? "qtm-pos" : "qtm-neg"}"><strong>${fmtR(sy.tot)}</strong></td>
        <td>${sy.pf.toFixed(2)}</td>
        <td class="qtm-neg">${sy.dd.toFixed(2)}R</td>
        <td>${sy.maxL}</td>
      </tr>`;
    }).join("");

    const hmRows = YEARS.map((y) => {
      let yTot = 0, yCnt = 0;
      const cells = MONTHS.map((_, idx) => {
        const cm = String(idx + 1).padStart(2, "0");
        const key = `${y}-${cm}`;
        const info = ymMap[key];
        const isSel = state.ym === key;
        if (!info || !info.n) {
          return `<td class="qtm-hm-cell ${isSel ? "active" : ""}" data-qtm-ym="${key}" style="background:rgba(255,255,255,.02);color:rgba(226,232,240,.28);">--<span class="qtm-hm-cnt">0t</span></td>`;
        }
        const mr = info.r;
        yTot += mr; yCnt += info.n;
        const alpha = Math.min(0.45, 0.11 + Math.abs(mr) * 0.055);
        const bg = mr > 0 ? `rgba(0,255,157,${alpha.toFixed(2)})` : mr < 0 ? `rgba(255,92,122,${alpha.toFixed(2)})` : "rgba(255,255,255,.06)";
        const col = mr > 0 ? "#00ff9d" : mr < 0 ? "#ff7a92" : "#cbd5e1";
        return `<td class="qtm-hm-cell ${isSel ? "active" : ""}" data-qtm-ym="${key}" title="Inspect ${ymPretty(key)} (${info.n} trades)" style="background:${bg};color:${col};">${mr >= 0 ? "+" : ""}${mr.toFixed(1)}<span class="qtm-hm-cnt">${info.n}t</span></td>`;
      }).join("");
      const yrAct = state.ym === "ALL" && state.period === y;
      return `<tr>
        <td class="qtm-hm-yr ${yrAct ? "active" : ""}" data-qtm-yr="${y}">${y}</td>
        ${cells}
        <td style="background:${yTot >= 0 ? "rgba(0,255,157,.16)" : "rgba(255,92,122,.16)"};color:${yTot >= 0 ? "#00ff9d" : "#ff7a92"};">${yTot >= 0 ? "+" : ""}${yTot.toFixed(1)}R<span class="qtm-hm-cnt">${yCnt}t</span></td>
      </tr>`;
    }).join("");

    const seasCells = MONTHS.map((_, idx) => {
      const cm = String(idx + 1).padStart(2, "0");
      const tm = allForMatrix.filter((t) => t.cal_m === cm);
      const mr = tm.reduce((a, t) => a + tradeR(t), 0);
      const col = mr > 0 ? "#00ff9d" : mr < 0 ? "#ff7a92" : "#cbd5e1";
      return `<td style="background:rgba(255,255,255,.04);color:${col};font-size:10.5px;">${mr >= 0 ? "+" : ""}${mr.toFixed(1)}<span class="qtm-hm-cnt">${tm.length}t</span></td>`;
    }).join("");
    const allTot = computeStats(allForMatrix).tot;

    let cumAcc = 0;
    const withCum = filtered.map((t, idx) => {
      const r = tradeR(t);
      cumAcc += r;
      return { ...t, _idx: idx + 1, _lg: legObj(t), _r: r, _cum: cumAcc };
    }).reverse();
    const limit = state.ym !== "ALL" ? withCum.length : state.showLimit;
    const visibleTrades = withCum.slice(0, limit);
    const trRows = visibleTrades.map((t) => `<tr>
      <td>${t._idx}</td>
      <td><span class="qtm-pill ${t.leg === "CONT" ? "cont" : "rev"}">${t.leg === "CONT" ? "CONT" : "REV SN"}</span></td>
      <td><span class="qtm-pill ${t.cls_type === "CLS_IN" ? "in" : "out"}">${t.cls_type === "CLS_IN" ? "IN" : "OUT"}</span></td>
      <td>${esc(t.entry_ny)}</td>
      <td>${esc(t._lg.exit_ny)}</td>
      <td>${fmtHold(t._lg.hold_min)}</td>
      <td>${esc(t.dow)}</td>
      <td><span class="qtm-pill ${t.side === "LONG" ? "long" : "short"}">${esc(t.side)}</span></td>
      <td>${t.entry.toFixed(1)}</td>
      <td>${t.sl.toFixed(1)}</td>
      <td>${t._lg.tp.toFixed(1)}</td>
      <td>${t.risk_pts.toFixed(1)}p</td>
      <td style="color:#ff94a7;">-${t._lg.mae_r.toFixed(2)}R</td>
      <td style="color:#7dffcc;">+${t._lg.mfe_r.toFixed(2)}R</td>
      <td><span class="qtm-pill ${t._lg.status.toLowerCase()}">${esc(t._lg.status)}</span></td>
      <td class="${t._r >= 0 ? "qtm-pos" : "qtm-neg"}"><strong>${fmtR(t._r)}</strong></td>
      <td class="${t._cum >= 0 ? "qtm-pos" : "qtm-neg"}">${fmtR(t._cum)}</td>
    </tr>`).join("");

    root.innerHTML = `
      <div class="qtm-wrap">
        <div class="qtm-head">
          <div>
            <div class="qtm-title">
              <span>TEMPMODEL · HIGH-FREQ ANALYZER</span>
              <span class="qtm-badge">ALL 06H CONT + REV SNIPER</span>
              <span class="qtm-badge green">ZERO HEDGING · ${built.blocked} BLOCKED</span>
              <span class="qtm-badge gold">${computeStats(allForMatrix).gy}/5 GREEN YEARS</span>
            </div>
            <div class="qtm-sub">
              NAS100 10:00 NY Sandbox · ${esc(state.data.period.start)} → ${esc(state.data.period.end)} · Scope: <strong style="color:#67e8f9;">${esc(scopeLbl)}</strong> · <strong>${esc(rrLbl)} · ${esc(costLbl)}</strong>${built.capSkipped ? ` · <span style="color:#ffd166;">SL Cap skipped ${built.capSkipped}t</span>` : ""}
            </div>
          </div>
          <div class="qtm-filters">
            ${btn("rrMode", "2R", "TP 1:2")}
            ${btn("rrMode", "15R", "TP 1:1.5")}
            <span class="qtm-sep"></span>
            ${btn("costMode", "REAL", "1.5pt Real", "purp")}
            ${btn("costMode", "STRESS", "3.0pt Stress", "purp")}
            ${btn("costMode", "GROSS", "Gross", "purp")}
            <span class="qtm-sep"></span>
            <button type="button" class="qtm-btn ${state.onePerDay ? "active" : ""}" id="qtmOneDay">Max 1/Day: ${state.onePerDay ? "ON" : "OFF"}</button>
          </div>
        </div>

        <div class="qtm-monthbar">
          <span class="qtm-monthbar-lbl">Month Inspector:</span>
          <button type="button" class="qtm-btn" id="qtmPrevMo">◀ Prev</button>
          <select id="qtmYmSel" class="qtm-select">${ymOpts}</select>
          <button type="button" class="qtm-btn" id="qtmNextMo">Next ▶</button>
          ${state.ym !== "ALL" ? `<button type="button" class="qtm-btn warn" id="qtmClearYm">× All Months</button>` : ""}
          <span class="qtm-sep"></span>
          <div class="qtm-filters">${calPills}</div>
        </div>

        <div class="qtm-bar">
          <div class="qtm-filters">
            ${btn("period", "ALL", "ALL 5Y")}
            ${btn("period", "6M", "Last 6M")}
            ${btn("period", "2M", "Last 2M")}
            ${YEARS.slice().reverse().map((y) => btn("period", y, y)).join("")}
            <span class="qtm-sep"></span>
            <span style="font-size:11px;color:rgba(226,232,240,.6);font-weight:700;">SL CAP:</span>
            ${btn("maxSl", "ALL", "OFF", "gold")}
            ${btn("maxSl", "150", "≤150p", "gold")}
            ${btn("maxSl", "200", "≤200p", "gold")}
            ${btn("maxSl", "250", "≤250p", "gold")}
            ${btn("maxSl", "300", "≤300p", "gold")}
            <span class="qtm-sep"></span>
            ${btn("clsType", "ALL", "IN+OUT")}
            ${btn("clsType", "CLS_IN", "CLS_IN")}
            ${btn("clsType", "CLS_OUT", "CLS_OUT")}
            <span class="qtm-sep"></span>
            ${btn("legFilter", "ALL", "C+R")}
            ${btn("legFilter", "CONT", "CONT")}
            ${btn("legFilter", "REV_SN", "REV SN")}
            <span class="qtm-sep"></span>
            ${btn("side", "ALL", "L+S")}
            ${btn("side", "LONG", "LONG")}
            ${btn("side", "SHORT", "SHORT")}
            <span class="qtm-sep"></span>
            ${btn("outcome", "ALL", "All")}
            ${btn("outcome", "TP", "TP")}
            ${btn("outcome", "EOD", "EOD")}
            ${btn("outcome", "SL", "SL")}
            ${hasActiveFilter() ? `<button type="button" class="qtm-btn warn" id="qtmResetAll">Reset</button>` : ""}
          </div>
        </div>

        <div class="qtm-sim">
          <label>Account:</label>
          <select id="qtmAcc">
            ${[10000, 25000, 50000, 100000, 200000].map((v) => `<option value="${v}" ${state.account === v ? "selected" : ""}>${fmtBal(v)}</option>`).join("")}
          </select>
          <label>Risk / Trade:</label>
          <select id="qtmRisk">
            ${[0.25, 0.5, 0.75, 1.0].map((v) => `<option value="${v}" ${state.riskPct === v ? "selected" : ""}>${v.toFixed(2)}%</option>`).join("")}
          </select>
          <button type="button" class="qtm-btn ${state.compound ? "active" : ""}" id="qtmComp">Compound: ${state.compound ? "ON" : "OFF"}</button>
          <div class="qtm-sim-res">
            <span>Net PnL: <strong class="${m.netUsd >= 0 ? "qtm-pos" : "qtm-neg"}">${fmtUsd(m.netUsd)} (${m.netPct >= 0 ? "+" : ""}${m.netPct.toFixed(1)}%)</strong></span>
            <span>End Bal: <strong>${fmtBal(m.bal)}</strong></span>
            <span>Max DD: <strong class="qtm-neg">-${m.maxDdPct.toFixed(1)}% (${fmtUsd(-m.maxDdUsd)})</strong></span>
          </div>
        </div>

        <div class="qtm-kpis">
          <div class="qtm-kpi">
            <div class="qtm-kpi-lbl">Net Return</div>
            <div class="qtm-kpi-val ${s.tot >= 0 ? "qtm-pos" : "qtm-neg"}">${fmtR(s.tot)}</div>
            <div class="qtm-kpi-sub">Exp: ${s.exp >= 0 ? "+" : ""}${s.exp.toFixed(2)}R / trade</div>
          </div>
          <div class="qtm-kpi">
            <div class="qtm-kpi-lbl">Profit Factor</div>
            <div class="qtm-kpi-val ${s.pf >= 1.2 ? "qtm-pos" : s.pf >= 1 ? "" : "qtm-neg"}">${s.pf.toFixed(2)}</div>
            <div class="qtm-kpi-sub">R / DD: ${s.rdd.toFixed(2)}</div>
          </div>
          <div class="qtm-kpi">
            <div class="qtm-kpi-lbl">Win Rate</div>
            <div class="qtm-kpi-val">${s.wr.toFixed(1)}%</div>
            <div class="qtm-kpi-sub">${s.tp} TP · ${s.eod} EOD · ${s.sl} SL</div>
          </div>
          <div class="qtm-kpi">
            <div class="qtm-kpi-lbl">Max Drawdown</div>
            <div class="qtm-kpi-val qtm-neg">${s.dd.toFixed(2)}R</div>
            <div class="qtm-kpi-sub">Max Loss Streak: ${s.maxL}</div>
          </div>
          <div class="qtm-kpi">
            <div class="qtm-kpi-lbl">Trades (C / R)</div>
            <div class="qtm-kpi-val qtm-cyan">${s.n}</div>
            <div class="qtm-kpi-sub">${s.cN} CONT · ${s.rN} REV (${(s.n / 260).toFixed(1)}/wk)</div>
          </div>
          <div class="qtm-kpi">
            <div class="qtm-kpi-lbl">Avg Stop Loss</div>
            <div class="qtm-kpi-val">${s.avgSl.toFixed(1)} pt</div>
            <div class="qtm-kpi-sub">Avg Hold: ${fmtHold(s.avgHold)}</div>
          </div>
        </div>

        <div class="qtm-card">
          <div class="qtm-card-h">
            <span class="qtm-card-t">60-Month Interactive Heatmap (Click ANY Month to Inspect · Click Header for Seasonality)</span>
            <span style="font-size:11px;color:rgba(226,232,240,.6);">Selected: <strong style="color:#67e8f9;">${esc(scopeLbl)}</strong></span>
          </div>
          <div class="qtm-tbl-wrap">
            <table class="qtm-hm">
              <thead>
                <tr>
                  <th style="text-align:left;" data-qtm-yr="ALL">YEAR</th>
                  ${MONTHS.map((mo, i) => {
                    const cm = String(i + 1).padStart(2, "0");
                    return `<th class="${state.ym === "ALL" && state.calM === cm ? "active" : ""}" data-qtm-mo="${cm}">${mo}</th>`;
                  }).join("")}
                  <th>TOTAL</th>
                </tr>
              </thead>
              <tbody>
                ${hmRows}
                <tr>
                  <td style="text-align:left;color:#67e8f9;font-size:10px;">5Y SUM</td>
                  ${seasCells}
                  <td style="background:rgba(0,229,255,.18);color:#67e8f9;">${allTot >= 0 ? "+" : ""}${allTot.toFixed(1)}R</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="qtm-card">
          <div class="qtm-card-h">
            <span class="qtm-card-t">TempModel Equity Curve (${esc(scopeLbl)})</span>
            <span style="font-size:11.5px;color:rgba(226,232,240,.6);">ALL 06H Cont (SL_06H) + REV Sniper · Zero Hedging</span>
          </div>
          ${renderCurveSvg(s.curve)}
        </div>

        <div class="qtm-grid3">
          <div class="qtm-card" style="margin-bottom:0;">
            <div class="qtm-card-h"><span class="qtm-card-t">Day of Week (Click to Filter)</span></div>
            <table class="qtm-tbl">
              <thead><tr><th>Day</th><th>T</th><th>WR</th><th>Net R</th><th>PF</th></tr></thead>
              <tbody>${dowRows}</tbody>
            </table>
          </div>
          <div class="qtm-card" style="margin-bottom:0;">
            <div class="qtm-card-h"><span class="qtm-card-t">Entry Hour NY (Click to Filter)</span></div>
            <table class="qtm-tbl">
              <thead><tr><th>Hour</th><th>T</th><th>WR</th><th>Net R</th><th>PF</th></tr></thead>
              <tbody>${hrRows}</tbody>
            </table>
          </div>
          <div class="qtm-card" style="margin-bottom:0;">
            <div class="qtm-card-h"><span class="qtm-card-t">SL Size Tier (Click to Filter)</span></div>
            <table class="qtm-tbl">
              <thead><tr><th>SL Pts</th><th>T</th><th>WR</th><th>Net R</th><th>PF</th></tr></thead>
              <tbody>${slRows}</tbody>
            </table>
          </div>
        </div>

        <div class="qtm-grid2">
          <div class="qtm-card" style="margin-bottom:0;">
            <div class="qtm-card-h"><span class="qtm-card-t">Year-by-Year Breakdown (Click Row to Filter)</span></div>
            <div class="qtm-tbl-wrap">
              <table class="qtm-tbl">
                <thead><tr><th>Year</th><th>Trades</th><th>WR%</th><th>Net R</th><th>PF</th><th>DD</th><th>ML</th></tr></thead>
                <tbody>${yrRows}</tbody>
              </table>
            </div>
          </div>
          <div class="qtm-card" style="margin-bottom:0;">
            <div class="qtm-card-h"><span class="qtm-card-t">Diagnostic Splits (Click Card to Isolate)</span></div>
            <div class="qtm-splits">
              <div class="qtm-split ${state.clsType === "CLS_IN" ? "active" : ""}" data-qtm-k="clsType" data-qtm-v="${state.clsType === "CLS_IN" ? "ALL" : "CLS_IN"}">
                <div class="qtm-split-t">06H Close IN</div>
                <div class="qtm-split-v ${sClsIn.tot >= 0 ? "qtm-pos" : "qtm-neg"}">${fmtR(sClsIn.tot)}</div>
                <div class="qtm-split-s">${sClsIn.n}t · WR ${sClsIn.wr.toFixed(0)}% · PF ${sClsIn.pf.toFixed(2)}</div>
              </div>
              <div class="qtm-split ${state.clsType === "CLS_OUT" ? "active" : ""}" data-qtm-k="clsType" data-qtm-v="${state.clsType === "CLS_OUT" ? "ALL" : "CLS_OUT"}">
                <div class="qtm-split-t">06H Close OUT</div>
                <div class="qtm-split-v ${sClsOut.tot >= 0 ? "qtm-pos" : "qtm-neg"}">${fmtR(sClsOut.tot)}</div>
                <div class="qtm-split-s">${sClsOut.n}t · WR ${sClsOut.wr.toFixed(0)}% · PF ${sClsOut.pf.toFixed(2)}</div>
              </div>
              <div class="qtm-split ${state.legFilter === "CONT" ? "active" : ""}" data-qtm-k="legFilter" data-qtm-v="${state.legFilter === "CONT" ? "ALL" : "CONT"}">
                <div class="qtm-split-t">CONT Leg</div>
                <div class="qtm-split-v ${sCont.tot >= 0 ? "qtm-pos" : "qtm-neg"}">${fmtR(sCont.tot)}</div>
                <div class="qtm-split-s">${sCont.n}t · WR ${sCont.wr.toFixed(0)}% · PF ${sCont.pf.toFixed(2)}</div>
              </div>
              <div class="qtm-split ${state.legFilter === "REV_SN" ? "active" : ""}" data-qtm-k="legFilter" data-qtm-v="${state.legFilter === "REV_SN" ? "ALL" : "REV_SN"}">
                <div class="qtm-split-t" style="color:#ffd166;">REV Sniper</div>
                <div class="qtm-split-v ${sRev.tot >= 0 ? "qtm-pos" : "qtm-neg"}">${fmtR(sRev.tot)}</div>
                <div class="qtm-split-s">${sRev.n}t · WR ${sRev.wr.toFixed(0)}% · PF ${sRev.pf.toFixed(2)}</div>
              </div>
              <div class="qtm-split ${state.two === "ALIGNED" ? "active" : ""}" data-qtm-k="two" data-qtm-v="${state.two === "ALIGNED" ? "ALL" : "ALIGNED"}">
                <div class="qtm-split-t">TWO Aligned</div>
                <div class="qtm-split-v ${sTwoAl.tot >= 0 ? "qtm-pos" : "qtm-neg"}">${fmtR(sTwoAl.tot)}</div>
                <div class="qtm-split-s">${sTwoAl.n}t · WR ${sTwoAl.wr.toFixed(0)}% · PF ${sTwoAl.pf.toFixed(2)}</div>
              </div>
              <div class="qtm-split ${state.two === "COUNTER" ? "active" : ""}" data-qtm-k="two" data-qtm-v="${state.two === "COUNTER" ? "ALL" : "COUNTER"}">
                <div class="qtm-split-t">Counter TWO</div>
                <div class="qtm-split-v ${sTwoCt.tot >= 0 ? "qtm-pos" : "qtm-neg"}">${fmtR(sTwoCt.tot)}</div>
                <div class="qtm-split-s">${sTwoCt.n}t · WR ${sTwoCt.wr.toFixed(0)}% · PF ${sTwoCt.pf.toFixed(2)}</div>
              </div>
            </div>
          </div>
        </div>

        <div class="qtm-card" style="margin-bottom:0;">
          <div class="qtm-card-h">
            <span class="qtm-card-t">TempModel Replay Log — ${esc(scopeLbl)} (${filtered.length} trades · Newest First)</span>
            ${filtered.length > limit ? `<button type="button" class="qtm-btn" id="qtmShowAll">Show All ${filtered.length} Trades</button>` : ""}
          </div>
          <div class="qtm-tbl-wrap">
            <table class="qtm-tbl">
              <thead>
                <tr>
                  <th>#</th><th>Leg</th><th>06H</th><th>Entry (NY)</th><th>Exit</th><th>Hold</th><th>Day</th><th>Side</th>
                  <th>Entry</th><th>SL</th><th>TP</th><th>SL pt</th><th>MAE</th><th>MFE</th><th>Sts</th><th>Net R</th><th>Cum R</th>
                </tr>
              </thead>
              <tbody>${trRows || `<tr><td colspan="17" style="text-align:center;padding:24px;color:rgba(226,232,240,.5);">No trades in ${esc(scopeLbl)} with current filters.</td></tr>`}</tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll("[data-qtm-k]").forEach((el) => {
      el.addEventListener("click", () => {
        const k = el.dataset.qtmK, v = el.dataset.qtmV;
        if (k === "period") state.ym = "ALL";
        state[k] = v;
        state.showLimit = 60;
        render();
      });
    });

    root.querySelectorAll("[data-qtm-ym]").forEach((el) => {
      el.addEventListener("click", () => {
        const ym = el.dataset.qtmYm;
        state.ym = (state.ym === ym) ? "ALL" : ym;
        render();
      });
    });

    root.querySelectorAll("[data-qtm-mo]").forEach((el) => {
      el.addEventListener("click", () => {
        const cm = el.dataset.qtmMo;
        state.ym = "ALL";
        state.calM = (state.calM === cm) ? "ALL" : cm;
        render();
      });
    });

    root.querySelectorAll("[data-qtm-yr]").forEach((el) => {
      el.addEventListener("click", () => {
        const yr = el.dataset.qtmYr;
        state.ym = "ALL";
        state.period = (yr === "ALL" || state.period === yr) ? "ALL" : yr;
        render();
      });
    });

    const ymSel = root.querySelector("#qtmYmSel");
    if (ymSel) ymSel.addEventListener("change", () => { state.ym = ymSel.value; render(); });

    const prevBtn = root.querySelector("#qtmPrevMo");
    if (prevBtn) prevBtn.addEventListener("click", () => {
      const idx = state.ym === "ALL" ? ALL_YMS.length - 1 : ALL_YMS.indexOf(state.ym) - 1;
      state.ym = ALL_YMS[Math.max(0, idx)];
      render();
    });

    const nextBtn = root.querySelector("#qtmNextMo");
    if (nextBtn) nextBtn.addEventListener("click", () => {
      const idx = state.ym === "ALL" ? 0 : ALL_YMS.indexOf(state.ym) + 1;
      state.ym = ALL_YMS[Math.min(ALL_YMS.length - 1, idx)];
      render();
    });

    const clrYm = root.querySelector("#qtmClearYm");
    if (clrYm) clrYm.addEventListener("click", () => { state.ym = "ALL"; render(); });

    const oneEl = root.querySelector("#qtmOneDay");
    if (oneEl) oneEl.addEventListener("click", () => { state.onePerDay = !state.onePerDay; state.showLimit = 60; render(); });

    const rstBtn = root.querySelector("#qtmResetAll");
    if (rstBtn) rstBtn.addEventListener("click", () => {
      state.period = "ALL"; state.ym = "ALL"; state.calM = "ALL";
      state.clsType = "ALL"; state.legFilter = "ALL"; state.two = "ALL";
      state.side = "ALL"; state.dow = "ALL"; state.hr = "ALL";
      state.slTier = "ALL"; state.outcome = "ALL"; state.maxSl = "ALL"; state.onePerDay = false;
      state.showLimit = 60;
      render();
    });

    const accEl = root.querySelector("#qtmAcc");
    if (accEl) accEl.addEventListener("change", () => { state.account = Number(accEl.value); render(); });
    const rskEl = root.querySelector("#qtmRisk");
    if (rskEl) rskEl.addEventListener("change", () => { state.riskPct = Number(rskEl.value); render(); });
    const cmpEl = root.querySelector("#qtmComp");
    if (cmpEl) cmpEl.addEventListener("click", () => { state.compound = !state.compound; render(); });
    const allEl = root.querySelector("#qtmShowAll");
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

  function openTempModel() {
    injectStyles();
    if (typeof window.__qbtClose === "function") window.__qbtClose(false);
    if (typeof window.__qbtQ3NasClose === "function") window.__qbtQ3NasClose(false);
    if (typeof window.__qbt4hClose === "function") window.__qbt4hClose(false);
    if (typeof window.__qbtC3Close === "function") window.__qbtC3Close(false);
    if (typeof window.__qbtRevContClose === "function") window.__qbtRevContClose(false);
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

    const btn = document.getElementById("btnTempModelTab", "btnQ3NasTab");
    if (btn) btn.classList.add("active");

    state.open = true;
    const root = ensureRoot();
    root.style.display = "block";
    if (!state.data) loadData();
    else render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function closeTempModel(restoreMain) {
    if (!state.open) return;
    state.open = false;
    const root = document.getElementById("qtt-tempmodel-root");
    if (root) root.style.display = "none";
    const btn = document.getElementById("btnTempModelTab");
    if (btn) btn.classList.remove("active");
    if (restoreMain) {
      const mainEl = document.querySelector("main");
      const ctrlEl = document.querySelector(".controls");
      if (mainEl) mainEl.style.display = "";
      if (ctrlEl) ctrlEl.style.display = "";
    }
  }
  window.__qbtTempModelClose = closeTempModel;

  function mountTab(forceFallback) {
    if (document.getElementById("btnTempModelTab")) return true;
    const rcBtn = document.getElementById("btnRevContTab");
    const c3Btn = document.getElementById("btnC3BacktestTab");
    const h4Btn = document.getElementById("btn4hBacktestTab");
    const btBtn = document.getElementById("btnBacktestTab");
    const subRow = document.querySelector(".v10-nav-secondary");
    const jBtn = document.getElementById("btnJournalTab");
    if (!rcBtn && !forceFallback) return false;
    const targetParent = (rcBtn && rcBtn.parentElement) || (c3Btn && c3Btn.parentElement) || (h4Btn && h4Btn.parentElement) || (btBtn && btBtn.parentElement) || subRow || (jBtn && jBtn.parentElement);
    if (!targetParent) return false;

    const btn = document.createElement("button");
    btn.id = "btnTempModelTab";
    btn.type = "button";
    btn.title = "TempModel · High-Freq 10:00 Analyzer (Sandbox)";
    btn.innerHTML = `<svg class="qnav-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6M10 3v5l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3"/></svg><span>TempModel</span>`;

    if (rcBtn && rcBtn.parentElement === targetParent) rcBtn.insertAdjacentElement("afterend", btn);
    else if (c3Btn && c3Btn.parentElement === targetParent) c3Btn.insertAdjacentElement("afterend", btn);
    else if (h4Btn && h4Btn.parentElement === targetParent) h4Btn.insertAdjacentElement("afterend", btn);
    else if (btBtn && btBtn.parentElement === targetParent) btBtn.insertAdjacentElement("afterend", btn);
    else if (jBtn && jBtn.parentElement === targetParent) jBtn.insertAdjacentElement("afterend", btn);
    else targetParent.appendChild(btn);

    btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openTempModel(); });
    document.addEventListener("click", (e) => {
      const b = e.target && e.target.closest ? e.target.closest("button") : null;
      if (!b || b.id === "btnTempModelTab") return;
      if (KNOWN_NAV_IDS.has(b.id)) closeTempModel(MAIN_TABS.has(b.id));
    }, true);
    return true;
  }

  let tries = 0;
  const timer = setInterval(() => {
    tries++;
    if (mountTab(tries > 20) || tries > 75) clearInterval(timer);
  }, 150);
  if (document.readyState !== "loading") mountTab(false);
  else document.addEventListener("DOMContentLoaded", () => mountTab(false));
})();
