(() => {
  "use strict";

  const DATA_URL = "qt-revcont-backtest.json";
  const OTHER_VIEWS = [
    "qtt-bias-root", "qtt-q3nas-root", "qtt-tempmodel-root", "qtt-tempmodel-v2-root", "qtt-tempmodel-25-root", "qtt-tempmodel-25-v2-root", "qtt-backtest-root", "qtt-4h-backtest-root", "qtt-c3-backtest-root",
    "v11JournalView", "v83NewsPlan", "v84LiveFeed", "v85ArFeed",
    "v89CalcView", "v90SmtView", "v12GeoMacro",
    "newsPlanView", "smtView", "calcView", "geoView"
  ];
  const KNOWN_NAV_IDS = new Set([
    "tabDaily", "tabHeatmap", "btnSmtTab", "btnCalcTab",
    "btnJournalTab", "btnNewsPlan", "btnLiveFeed", "btnArFeed",
    "btnGeoMacro", "btnQtBiasTab", "btnQtSignalsTab",
    "btnBacktestTab", "btn4hBacktestTab", "btnC3BacktestTab"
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
    engineMode: "DUAL",  // DUAL | PRIORITY | HIGHFREQ
    rrMode: "2R",        // 2R | 15R
    costMode: "REAL",    // REAL | STRESS | GROSS
    period: "ALL",       // ALL | 6M | 2M | 2026..2022
    ym: "ALL",           // ALL | YYYY-MM
    calM: "ALL",         // ALL | 01..12
    legFilter: "ALL",    // ALL | CONT | REV_SN
    side: "ALL",         // ALL | LONG | SHORT
    dow: "ALL",          // ALL | MON..FRI
    hr: "ALL",           // ALL | 10 | 11 | 12+
    slBkt: "ALL",        // ALL | LT60 | 60_120 | GT120
    outcome: "ALL",      // ALL | TP | EOD | SL
    onePerDay: false,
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

  function enforceNoHedge(list, maxOnePerDay) {
    const sorted = list.slice().sort((a, b) => (a.fill_ts - b.fill_ts) || (a.leg < b.leg ? -1 : a.leg > b.leg ? 1 : 0));
    const out = [];
    let activeExitTs = -1;
    const seenDays = new Set();
    let blocked = 0;
    for (const t of sorted) {
      if (maxOnePerDay && seenDays.has(t.date)) { blocked++; continue; }
      if (t.fill_ts < activeExitTs) { blocked++; continue; }
      out.push(t);
      seenDays.add(t.date);
      const holdSec = Math.max(60, Math.round((legObj(t).hold_min || 1) * 60));
      activeExitTs = t.fill_ts + holdSec;
    }
    return { trades: out, blocked };
  }

  function buildModePool(mode) {
    if (!state.data) return { trades: [], blocked: 0 };
    const snip = state.data.rev_snip || [];
    if (mode === "PRIORITY") {
      const raw = (state.data.cls_in_cont || []).filter((t) => !t.day_has_snip).concat(snip);
      return enforceNoHedge(raw, true);
    }
    if (mode === "HIGHFREQ") {
      const raw = (state.data.all06_cont || []).concat(snip);
      return enforceNoHedge(raw, state.onePerDay);
    }
    const raw = (state.data.cls_in_cont || []).concat(snip);
    return enforceNoHedge(raw, state.onePerDay);
  }

  function getModePool() {
    return buildModePool(state.engineMode).trades;
  }

  function injectStyles() {
    if (document.getElementById("qtt-revcont-style")) return;
    const st = document.createElement("style");
    st.id = "qtt-revcont-style";
    st.textContent = `
      #qtt-revcont-root {
        display: none; max-width: 1340px; margin: 0 auto;
        padding: 18px 16px 72px; color: #eef2ff; font-family: inherit;
      }
      .qrc-wrap {
        background: radial-gradient(120% 90% at 10% 0%, rgba(255,184,0,.13), transparent 52%),
                    radial-gradient(90% 80% at 90% 0%, rgba(0,255,157,.13), transparent 55%),
                    rgba(10, 14, 22, 0.96);
        border: 1px solid rgba(255,184,0,.28); border-radius: 18px;
        padding: 20px; box-shadow: 0 24px 60px rgba(0,0,0,.52);
      }
      .qrc-head {
        display: flex; flex-wrap: wrap; align-items: flex-start;
        justify-content: space-between; gap: 14px;
        padding-bottom: 16px; border-bottom: 1px solid rgba(255,255,255,.08);
      }
      .qrc-title {
        font-size: 21px; font-weight: 800; letter-spacing: -.01em;
        display: flex; align-items: center; gap: 9px; flex-wrap: wrap;
      }
      .qrc-badge {
        font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 999px;
        background: rgba(255,184,0,.16); border: 1px solid rgba(255,184,0,.55);
        color: #ffd166; letter-spacing: .04em; text-transform: uppercase;
      }
      .qrc-badge.green { background: rgba(0,255,157,.15); border-color: rgba(0,255,157,.5); color: #00ff9d; }
      .qrc-badge.purp  { background: rgba(157,0,255,.22); border-color: rgba(157,0,255,.55); color: #e0adff; }
      .qrc-sub { font-size: 12.5px; color: rgba(226,232,240,.68); margin-top: 5px; }
      .qrc-modes {
        display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 10px; margin: 14px 0 12px;
      }
      @media (max-width: 820px) { .qrc-modes { grid-template-columns: 1fr; } }
      .qrc-mode {
        text-align: left; cursor: pointer; padding: 11px 13px; border-radius: 12px;
        background: rgba(255,255,255,.03); border: 1px solid rgba(255,255,255,.10);
        color: #e2e8f0; transition: .15s;
      }
      .qrc-mode:hover { border-color: rgba(255,184,0,.5); background: rgba(255,184,0,.06); }
      .qrc-mode.active {
        border-color: #00ff9d;
        background: linear-gradient(135deg, rgba(0,255,157,.12), rgba(255,184,0,.09));
        box-shadow: 0 0 18px rgba(0,255,157,.14);
      }
      .qrc-mode-t { font-size: 12px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; color: #00ff9d; display: flex; justify-content: space-between; align-items: center; }
      .qrc-mode-s { font-size: 11.5px; color: rgba(226,232,240,.72); margin-top: 4px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .qrc-monthbar {
        display: flex; flex-wrap: wrap; gap: 8px; align-items: center;
        margin: 10px 0; padding: 11px 14px; border-radius: 12px;
        background: linear-gradient(135deg, rgba(0,255,157,.07), rgba(157,0,255,.09));
        border: 1px solid rgba(0,255,157,.26);
      }
      .qrc-monthbar-lbl { font-size: 11px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: #00ff9d; margin-right: 4px; }
      .qrc-select {
        background: rgba(10,14,22,.94); border: 1px solid rgba(255,255,255,.22);
        color: #fff; border-radius: 9px; padding: 6px 10px;
        font-size: 12px; font-weight: 700; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      }
      .qrc-bar {
        display: flex; flex-wrap: wrap; gap: 8px; align-items: center;
        justify-content: space-between; margin: 10px 0 14px;
        padding: 11px 14px; border-radius: 12px;
        background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.07);
      }
      .qrc-filters { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
      .qrc-sep { width: 1px; height: 20px; background: rgba(255,255,255,.12); margin: 0 4px; }
      .qrc-btn {
        background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.12);
        color: rgba(241,245,249,.82); font-size: 11.5px; font-weight: 600;
        padding: 5px 10px; border-radius: 8px; cursor: pointer; transition: .15s;
      }
      .qrc-btn:hover { background: rgba(255,255,255,.1); color: #fff; }
      .qrc-btn.active {
        background: linear-gradient(135deg, rgba(0,255,157,.18), rgba(255,184,0,.18));
        border-color: rgba(0,255,157,.65); color: #00ff9d;
      }
      .qrc-btn.gold.active { background: rgba(255,184,0,.22); border-color: #ffb800; color: #ffd166; }
      .qrc-btn.purp.active { background: rgba(157,0,255,.28); border-color: #9D00FF; color: #e8c4ff; }
      .qrc-btn.warn { border-color: rgba(255,92,122,.45); color: #ff8aa0; }
      .qrc-sim {
        display: flex; flex-wrap: wrap; gap: 10px; align-items: center;
        padding: 11px 14px; border-radius: 12px; margin-bottom: 16px;
        background: rgba(255,184,0,.07); border: 1px solid rgba(255,184,0,.22);
        font-size: 12px;
      }
      .qrc-sim label { color: rgba(226,232,240,.75); font-weight: 600; }
      .qrc-sim select {
        background: rgba(10,14,22,.9); border: 1px solid rgba(255,255,255,.18);
        color: #fff; border-radius: 8px; padding: 5px 9px; font-size: 12px; font-weight: 700;
      }
      .qrc-sim-res {
        margin-left: auto; display: flex; flex-wrap: wrap; gap: 14px; align-items: center;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px;
      }
      .qrc-kpis { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; margin-bottom: 16px; }
      @media (max-width: 1080px) { .qrc-kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
      @media (max-width: 600px)  { .qrc-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      .qrc-kpi {
        background: rgba(255,255,255,.03); border: 1px solid rgba(255,255,255,.08);
        border-radius: 13px; padding: 13px 14px;
      }
      .qrc-kpi-lbl { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: rgba(226,232,240,.58); font-weight: 700; }
      .qrc-kpi-val { font-size: 22px; font-weight: 800; margin-top: 5px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .qrc-kpi-sub { font-size: 11px; color: rgba(226,232,240,.58); margin-top: 3px; }
      .qrc-pos  { color: #00ff9d !important; }
      .qrc-neg  { color: #ff5c7a !important; }
      .qrc-gold { color: #ffd166 !important; }
      .qrc-card {
        background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.08);
        border-radius: 14px; padding: 15px 16px; margin-bottom: 16px;
      }
      .qrc-card-h { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 11px; }
      .qrc-card-t { font-size: 13px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; color: #e2e8f0; }
      .qrc-grid2 { display: grid; grid-template-columns: 1.25fr 1fr; gap: 14px; margin-bottom: 16px; }
      @media (max-width: 960px) { .qrc-grid2 { grid-template-columns: 1fr; } }
      .qrc-grid3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
      @media (max-width: 960px) { .qrc-grid3 { grid-template-columns: 1fr; } }
      .qrc-splits { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; }
      .qrc-split {
        background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.07);
        border-radius: 11px; padding: 10px 11px; cursor: pointer; transition: .15s;
      }
      .qrc-split:hover { border-color: rgba(0,255,157,.45); background: rgba(0,255,157,.05); }
      .qrc-split.active { border-color: #00ff9d; background: rgba(0,255,157,.11); }
      .qrc-split-t { font-size: 10.5px; font-weight: 800; letter-spacing: .05em; color: #ffd166; text-transform: uppercase; }
      .qrc-split-v { font-size: 16.5px; font-weight: 800; margin-top: 4px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .qrc-split-s { font-size: 11px; color: rgba(226,232,240,.65); margin-top: 3px; }
      .qrc-tbl-wrap { overflow-x: auto; }
      .qrc-tbl { width: 100%; border-collapse: collapse; font-size: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .qrc-tbl th {
        text-align: left; padding: 7px 8px; font-size: 10.5px; text-transform: uppercase;
        letter-spacing: .05em; color: rgba(226,232,240,.58);
        border-bottom: 1px solid rgba(255,255,255,.1); white-space: nowrap;
      }
      .qrc-tbl td { padding: 6.5px 8px; border-bottom: 1px solid rgba(255,255,255,.05); white-space: nowrap; }
      .qrc-tbl tr:hover td { background: rgba(255,184,0,.06); }
      .qrc-tbl tr.qrc-click { cursor: pointer; }
      .qrc-tbl tr.qrc-click.active td { background: rgba(0,255,157,.13); }
      .qrc-pill { display: inline-block; padding: 2px 6px; border-radius: 6px; font-size: 10px; font-weight: 800; letter-spacing: .04em; }
      .qrc-pill.long  { background: rgba(0,255,157,.14); color: #00ff9d; border: 1px solid rgba(0,255,157,.35); }
      .qrc-pill.short { background: rgba(255,92,122,.14); color: #ff6b85; border: 1px solid rgba(255,92,122,.35); }
      .qrc-pill.cont  { background: rgba(56,189,248,.16); color: #7dd3fc; border: 1px solid rgba(56,189,248,.4); }
      .qrc-pill.rev   { background: rgba(255,184,0,.18); color: #ffd166; border: 1px solid rgba(255,184,0,.45); }
      .qrc-pill.tp    { background: rgba(0,255,157,.18); color: #00ff9d; }
      .qrc-pill.sl    { background: rgba(255,92,122,.18); color: #ff6b85; }
      .qrc-pill.eod   { background: rgba(157,0,255,.22); color: #dfb0ff; }
      .qrc-hm { width: 100%; border-collapse: separate; border-spacing: 3px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; }
      .qrc-hm th { color: rgba(226,232,240,.65); font-size: 10px; padding: 5px 4px; text-align: center; cursor: pointer; border-radius: 6px; }
      .qrc-hm th:hover { background: rgba(255,255,255,.08); color: #fff; }
      .qrc-hm th.active { background: rgba(0,255,157,.2); color: #00ff9d; }
      .qrc-hm td { text-align: center; padding: 6px 4px; border-radius: 6px; font-weight: 700; transition: .12s; }
      .qrc-hm td.qrc-hm-cell { cursor: pointer; border: 1px solid transparent; }
      .qrc-hm td.qrc-hm-cell:hover { border-color: rgba(255,255,255,.55); transform: translateY(-1px); }
      .qrc-hm td.qrc-hm-cell.active { border: 2px solid #00ff9d; box-shadow: 0 0 12px rgba(0,255,157,.45); }
      .qrc-hm td.qrc-hm-yr { text-align: left; color: #e2e8f0; cursor: pointer; padding: 6px 8px; }
      .qrc-hm td.qrc-hm-yr:hover { background: rgba(255,255,255,.08); }
      .qrc-hm td.qrc-hm-yr.active { color: #00ff9d; background: rgba(0,255,157,.16); }
      .qrc-hm-cnt { display: block; font-size: 9px; font-weight: 500; opacity: .72; margin-top: 1px; }
      .qrc-rules { margin: 0; padding-left: 18px; display: grid; gap: 6px; font-size: 12.5px; color: rgba(226,232,240,.82); }
    `;
    document.head.appendChild(st);
  }

  function ensureRoot() {
    let root = document.getElementById("qtt-revcont-root");
    if (!root) {
      root = document.createElement("section");
      root.id = "qtt-revcont-root";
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
    const stroke = lastV >= 0 ? "#00ff9d" : "#ff5c7a";
    const fillId = lastV >= 0 ? "qrcGradPos" : "qrcGradNeg";
    const areaPts = `${xAt(0).toFixed(1)},${zeroY.toFixed(1)} ${pts} ${xAt(curve.length - 1).toFixed(1)},${zeroY.toFixed(1)}`;
    const ticks = [mx, (mx + mn) / 2, 0, mn];
    return `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;">
        <defs>
          <linearGradient id="qrcGradPos" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#00ff9d" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="#ffb800" stop-opacity="0.02"/>
          </linearGradient>
          <linearGradient id="qrcGradNeg" x1="0" y1="0" x2="0" y2="1">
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

  function filterTrades(opts = {}) {
    const pool = getModePool();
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
      if (!opts.ignoreLeg && state.legFilter !== "ALL" && t.leg !== state.legFilter) return false;
      if (!opts.ignoreSide && state.side !== "ALL" && t.side !== state.side) return false;
      if (!opts.ignoreDow && state.dow !== "ALL" && t.dow !== state.dow) return false;
      if (!opts.ignoreHr && state.hr !== "ALL" && t.hr !== state.hr) return false;
      if (!opts.ignoreSl && state.slBkt !== "ALL" && t.sl_bkt !== state.slBkt) return false;
      if (!opts.ignoreOutcome && state.outcome !== "ALL" && legObj(t).status !== state.outcome) return false;
      return true;
    });
  }

  function hasActiveFilter() {
    return state.period !== "ALL" || state.ym !== "ALL" || state.calM !== "ALL" ||
           state.legFilter !== "ALL" || state.side !== "ALL" || state.dow !== "ALL" ||
           state.hr !== "ALL" || state.slBkt !== "ALL" || state.outcome !== "ALL";
  }

  function render() {
    const root = ensureRoot();
    if (!state.open) return;
    if (state.loading) {
      root.innerHTML = `<div class="qrc-wrap" style="text-align:center;padding:48px;">Loading RevCont Dual Engine Backtest...</div>`;
      return;
    }
    if (state.error || !state.data) {
      root.innerHTML = `<div class="qrc-wrap" style="text-align:center;padding:48px;color:#ff6b85;">Failed to load qt-revcont-backtest.json: ${esc(state.error || "Unknown error")}</div>`;
      return;
    }

    const filtered = filterTrades();
    const allForMatrix = filterTrades({ ignoreTime: true });
    const s = computeStats(filtered);
    const m = simMoney(filtered);

    // Quick summary numbers for the 3 mode selector cards (Zero-Hedging enforced)
    const pDual = buildModePool("DUAL");
    const pPrio = buildModePool("PRIORITY");
    const pHF   = buildModePool("HIGHFREQ");
    const stDual = computeStats(pDual.trades);
    const stPrio = computeStats(pPrio.trades);
    const stHF   = computeStats(pHF.trades);
    const blockedNow = buildModePool(state.engineMode).blocked;

    const rrLbl = state.rrMode === "15R" ? "Fixed 1:1.5" : "Fixed 1:2";
    const costLbl = state.costMode === "REAL" ? "1.5pt Real" : state.costMode === "STRESS" ? "3.0pt Stress" : "0pt Gross";
    const scopeLbl = state.ym !== "ALL"
      ? `Month: ${ymPretty(state.ym)}`
      : `${state.period === "ALL" ? "ALL 5Y" : state.period}${state.calM !== "ALL" ? ` · ${MONTHS[Number(state.calM) - 1]} Only` : ""}`;

    const btn = (group, val, label, extra = "") => {
      const isAct = (group === "period" ? (state.ym === "ALL" && state.period === val) : state[group] === val);
      return `<button type="button" class="qrc-btn ${extra} ${isAct ? "active" : ""}" data-qrc-k="${group}" data-qrc-v="${val}">${label}</button>`;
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
      return `<button type="button" class="qrc-btn ${act ? "active" : ""}" data-qrc-mo="${cm}">${mo}</button>`;
    }).join("");

    const baseLeg = filterTrades({ ignoreLeg: true });
    const sCont = computeStats(baseLeg.filter((t) => t.leg === "CONT"));
    const sRev  = computeStats(baseLeg.filter((t) => t.leg === "REV_SN"));

    const baseSide = filterTrades({ ignoreSide: true });
    const sLong  = computeStats(baseSide.filter((t) => t.side === "LONG"));
    const sShort = computeStats(baseSide.filter((t) => t.side === "SHORT"));

    const baseDow = filterTrades({ ignoreDow: true });
    const dowRows = DOWS.map((d) => {
      const sd = computeStats(baseDow.filter((t) => t.dow === d));
      return `<tr class="qrc-click ${state.dow === d ? "active" : ""}" data-qrc-k="dow" data-qrc-v="${state.dow === d ? "ALL" : d}">
        <td><strong>${d}</strong></td><td>${sd.n}</td><td>${sd.wr.toFixed(0)}%</td>
        <td class="${sd.tot >= 0 ? "qrc-pos" : "qrc-neg"}"><strong>${fmtR(sd.tot)}</strong></td>
        <td>${sd.pf.toFixed(2)}</td>
      </tr>`;
    }).join("");

    const baseHr = filterTrades({ ignoreHr: true });
    const hrRows = [["10","10:00–10:59"],["11","11:00–11:59"],["12+","12:00–13:30"]].map(([k, lbl]) => {
      const sh = computeStats(baseHr.filter((t) => t.hr === k));
      return `<tr class="qrc-click ${state.hr === k ? "active" : ""}" data-qrc-k="hr" data-qrc-v="${state.hr === k ? "ALL" : k}">
        <td><strong>${lbl}</strong></td><td>${sh.n}</td><td>${sh.wr.toFixed(0)}%</td>
        <td class="${sh.tot >= 0 ? "qrc-pos" : "qrc-neg"}"><strong>${fmtR(sh.tot)}</strong></td>
        <td>${sh.pf.toFixed(2)}</td>
      </tr>`;
    }).join("");

    const baseSl = filterTrades({ ignoreSl: true });
    const slRows = [["LT60","SL < 60p"],["60_120","SL 60–120p"],["GT120","SL > 120p"]].map(([k, lbl]) => {
      const ss = computeStats(baseSl.filter((t) => t.sl_bkt === k));
      return `<tr class="qrc-click ${state.slBkt === k ? "active" : ""}" data-qrc-k="slBkt" data-qrc-v="${state.slBkt === k ? "ALL" : k}">
        <td><strong>${lbl}</strong></td><td>${ss.n}</td><td>${ss.wr.toFixed(0)}%</td>
        <td class="${ss.tot >= 0 ? "qrc-pos" : "qrc-neg"}"><strong>${fmtR(ss.tot)}</strong></td>
        <td>${ss.pf.toFixed(2)}</td>
      </tr>`;
    }).join("");

    const yrRows = YEARS.map((y) => {
      const sy = computeStats(allForMatrix.filter((t) => t.year === y));
      const act = state.ym === "ALL" && state.period === y;
      return `<tr class="qrc-click ${act ? "active" : ""}" data-qrc-yr="${y}">
        <td><strong>${y}</strong></td>
        <td>${sy.n} <span style="opacity:.6;">(${sy.cN}C/${sy.rN}R)</span></td>
        <td>${sy.wr.toFixed(1)}%</td>
        <td class="${sy.tot >= 0 ? "qrc-pos" : "qrc-neg"}"><strong>${fmtR(sy.tot)}</strong></td>
        <td>${sy.pf.toFixed(2)}</td>
        <td class="qrc-neg">${sy.dd.toFixed(2)}R</td>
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
          return `<td class="qrc-hm-cell ${isSel ? "active" : ""}" data-qrc-ym="${key}" style="background:rgba(255,255,255,.02);color:rgba(226,232,240,.28);">--<span class="qrc-hm-cnt">0t</span></td>`;
        }
        const mr = info.r;
        yTot += mr; yCnt += info.n;
        const alpha = Math.min(0.45, 0.11 + Math.abs(mr) * 0.055);
        const bg = mr > 0 ? `rgba(0,255,157,${alpha.toFixed(2)})` : mr < 0 ? `rgba(255,92,122,${alpha.toFixed(2)})` : "rgba(255,255,255,.06)";
        const col = mr > 0 ? "#00ff9d" : mr < 0 ? "#ff7a92" : "#cbd5e1";
        return `<td class="qrc-hm-cell ${isSel ? "active" : ""}" data-qrc-ym="${key}" title="Inspect ${ymPretty(key)} (${info.n} trades)" style="background:${bg};color:${col};">${mr >= 0 ? "+" : ""}${mr.toFixed(1)}<span class="qrc-hm-cnt">${info.n}t</span></td>`;
      }).join("");
      const yrAct = state.ym === "ALL" && state.period === y;
      return `<tr>
        <td class="qrc-hm-yr ${yrAct ? "active" : ""}" data-qrc-yr="${y}">${y}</td>
        ${cells}
        <td style="background:${yTot >= 0 ? "rgba(0,255,157,.16)" : "rgba(255,92,122,.16)"};color:${yTot >= 0 ? "#00ff9d" : "#ff7a92"};">${yTot >= 0 ? "+" : ""}${yTot.toFixed(1)}R<span class="qrc-hm-cnt">${yCnt}t</span></td>
      </tr>`;
    }).join("");

    const seasCells = MONTHS.map((_, idx) => {
      const cm = String(idx + 1).padStart(2, "0");
      const tm = allForMatrix.filter((t) => t.cal_m === cm);
      const mr = tm.reduce((a, t) => a + tradeR(t), 0);
      const col = mr > 0 ? "#00ff9d" : mr < 0 ? "#ff7a92" : "#cbd5e1";
      return `<td style="background:rgba(255,255,255,.04);color:${col};font-size:10.5px;">${mr >= 0 ? "+" : ""}${mr.toFixed(1)}<span class="qrc-hm-cnt">${tm.length}t</span></td>`;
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
      <td><span class="qrc-pill ${t.leg === "CONT" ? "cont" : "rev"}">${t.leg === "CONT" ? "CONT" : "REV SN"}</span></td>
      <td>${esc(t.entry_ny)}</td>
      <td>${esc(t._lg.exit_ny)}</td>
      <td>${fmtHold(t._lg.hold_min)}</td>
      <td>${esc(t.dow)}</td>
      <td><span class="qrc-pill ${t.side === "LONG" ? "long" : "short"}">${esc(t.side)}</span></td>
      <td>${t.entry.toFixed(1)}</td>
      <td>${t.sl.toFixed(1)}</td>
      <td>${t._lg.tp.toFixed(1)}</td>
      <td>${t.risk_pts.toFixed(1)}p</td>
      <td style="color:#ff94a7;">-${t._lg.mae_r.toFixed(2)}R</td>
      <td style="color:#7dffcc;">+${t._lg.mfe_r.toFixed(2)}R</td>
      <td><span class="qrc-pill ${t._lg.status.toLowerCase()}">${esc(t._lg.status)}</span></td>
      <td class="${t._r >= 0 ? "qrc-pos" : "qrc-neg"}"><strong>${fmtR(t._r)}</strong></td>
      <td class="${t._cum >= 0 ? "qrc-pos" : "qrc-neg"}">${fmtR(t._cum)}</td>
    </tr>`).join("");

    const activeRules = (state.data.rules && state.data.rules[state.engineMode]) || [];

    root.innerHTML = `
      <div class="qrc-wrap">
        <div class="qrc-head">
          <div>
            <div class="qrc-title">
              <span>REVCONT · NAS100 10:00 NY</span>
              <span class="qrc-badge">CONTINUATION + REVERSAL</span>
              <span class="qrc-badge green">ZERO HEDGING · ${blockedNow} BLOCKED</span>
              <span class="qrc-badge green">${computeStats(allForMatrix).gy}/5 GREEN YEARS</span>
            </div>
            <div class="qrc-sub">
              ${esc(state.data.period.start)} → ${esc(state.data.period.end)} · Mode: <strong style="color:#ffd166;">${esc(state.engineMode)}</strong> · Scope: <strong style="color:#00ff9d;">${esc(scopeLbl)}</strong> · <strong>${esc(rrLbl)} · ${esc(costLbl)}</strong>
            </div>
          </div>
          <div class="qrc-filters">
            ${btn("rrMode", "2R", "TP 1:2 (King)")}
            ${btn("rrMode", "15R", "TP 1:1.5")}
            <span class="qrc-sep"></span>
            ${btn("costMode", "REAL", "1.5pt Real", "purp")}
            ${btn("costMode", "STRESS", "3.0pt Stress", "purp")}
            ${btn("costMode", "GROSS", "Gross", "purp")}
            <span class="qrc-sep"></span>
            <button type="button" class="qrc-btn ${state.engineMode === "PRIORITY" || state.onePerDay ? "active" : ""}" id="qrcOneDay" title="Strict max 1 trade per day (even after 1st closes)">Max 1/Day: ${state.engineMode === "PRIORITY" || state.onePerDay ? "ON" : "OFF"}</button>
          </div>
        </div>

        <div class="qrc-modes">
          <button type="button" class="qrc-mode ${state.engineMode === "DUAL" ? "active" : ""}" data-qrc-mode="DUAL">
            <div class="qrc-mode-t"><span>1) DUAL (NO HEDGE)</span><span>R/DD ${stDual.rdd.toFixed(2)}</span></div>
            <div class="qrc-mode-s">CLS_IN Cont + Rev Sniper · ${stDual.n}t (1.3/wk) · <strong class="qrc-pos">${fmtR(stDual.tot)}</strong> · PF ${stDual.pf.toFixed(2)} · DD ${stDual.dd.toFixed(1)}R</div>
          </button>
          <button type="button" class="qrc-mode ${state.engineMode === "PRIORITY" ? "active" : ""}" data-qrc-mode="PRIORITY">
            <div class="qrc-mode-t"><span>2) PRIORITY (NO HEDGE)</span><span>R/DD ${stPrio.rdd.toFixed(2)}</span></div>
            <div class="qrc-mode-s">Rev Sniper else CLS_IN · ${stPrio.n}t (1.0/wk) · <strong class="qrc-pos">${fmtR(stPrio.tot)}</strong> · PF ${stPrio.pf.toFixed(2)} · DD ${stPrio.dd.toFixed(1)}R</div>
          </button>
          <button type="button" class="qrc-mode ${state.engineMode === "HIGHFREQ" ? "active" : ""}" data-qrc-mode="HIGHFREQ">
            <div class="qrc-mode-t"><span>3) HIGH-FREQ (NO HEDGE)</span><span>R/DD ${stHF.rdd.toFixed(2)}</span></div>
            <div class="qrc-mode-s">ALL 06H Cont + Rev Sniper · ${stHF.n}t (3.5/wk) · <strong class="qrc-pos">${fmtR(stHF.tot)}</strong> · PF ${stHF.pf.toFixed(2)} · DD ${stHF.dd.toFixed(1)}R</div>
          </button>
        </div>

        <div class="qrc-monthbar">
          <span class="qrc-monthbar-lbl">Month Inspector:</span>
          <button type="button" class="qrc-btn" id="qrcPrevMo">◀ Prev</button>
          <select id="qrcYmSel" class="qrc-select">${ymOpts}</select>
          <button type="button" class="qrc-btn" id="qrcNextMo">Next ▶</button>
          ${state.ym !== "ALL" ? `<button type="button" class="qrc-btn warn" id="qrcClearYm">× All Months</button>` : ""}
          <span class="qrc-sep"></span>
          <div class="qrc-filters">${calPills}</div>
        </div>

        <div class="qrc-bar">
          <div class="qrc-filters">
            ${btn("period", "ALL", "ALL 5Y")}
            ${btn("period", "6M", "Last 6M")}
            ${btn("period", "2M", "Last 2M")}
            ${YEARS.slice().reverse().map((y) => btn("period", y, y)).join("")}
            <span class="qrc-sep"></span>
            ${btn("legFilter", "ALL", "Both Legs", "gold")}
            ${btn("legFilter", "CONT", "CONT Only", "gold")}
            ${btn("legFilter", "REV_SN", "REV Sniper Only", "gold")}
            <span class="qrc-sep"></span>
            ${btn("side", "ALL", "L+S")}
            ${btn("side", "LONG", "LONG")}
            ${btn("side", "SHORT", "SHORT")}
            <span class="qrc-sep"></span>
            ${btn("outcome", "ALL", "All")}
            ${btn("outcome", "TP", "TP")}
            ${btn("outcome", "EOD", "EOD")}
            ${btn("outcome", "SL", "SL")}
            ${hasActiveFilter() ? `<button type="button" class="qrc-btn warn" id="qrcResetAll">Reset</button>` : ""}
          </div>
        </div>

        <div class="qrc-sim">
          <label>Account:</label>
          <select id="qrcAcc">
            ${[10000, 25000, 50000, 100000, 200000].map((v) => `<option value="${v}" ${state.account === v ? "selected" : ""}>${fmtBal(v)}</option>`).join("")}
          </select>
          <label>Risk / Trade:</label>
          <select id="qrcRisk">
            ${[0.25, 0.5, 0.75, 1.0].map((v) => `<option value="${v}" ${state.riskPct === v ? "selected" : ""}>${v.toFixed(2)}%</option>`).join("")}
          </select>
          <button type="button" class="qrc-btn ${state.compound ? "active" : ""}" id="qrcComp">Compound: ${state.compound ? "ON" : "OFF"}</button>
          <div class="qrc-sim-res">
            <span>Net PnL: <strong class="${m.netUsd >= 0 ? "qrc-pos" : "qrc-neg"}">${fmtUsd(m.netUsd)} (${m.netPct >= 0 ? "+" : ""}${m.netPct.toFixed(1)}%)</strong></span>
            <span>End Bal: <strong>${fmtBal(m.bal)}</strong></span>
            <span>Max DD: <strong class="qrc-neg">-${m.maxDdPct.toFixed(1)}% (${fmtUsd(-m.maxDdUsd)})</strong></span>
          </div>
        </div>

        <div class="qrc-kpis">
          <div class="qrc-kpi">
            <div class="qrc-kpi-lbl">Net Return</div>
            <div class="qrc-kpi-val ${s.tot >= 0 ? "qrc-pos" : "qrc-neg"}">${fmtR(s.tot)}</div>
            <div class="qrc-kpi-sub">Exp: ${s.exp >= 0 ? "+" : ""}${s.exp.toFixed(2)}R / trade</div>
          </div>
          <div class="qrc-kpi">
            <div class="qrc-kpi-lbl">Profit Factor</div>
            <div class="qrc-kpi-val ${s.pf >= 1.2 ? "qrc-pos" : s.pf >= 1 ? "" : "qrc-neg"}">${s.pf.toFixed(2)}</div>
            <div class="qrc-kpi-sub">R / DD: ${s.rdd.toFixed(2)}</div>
          </div>
          <div class="qrc-kpi">
            <div class="qrc-kpi-lbl">Win Rate</div>
            <div class="qrc-kpi-val">${s.wr.toFixed(1)}%</div>
            <div class="qrc-kpi-sub">${s.tp} TP · ${s.eod} EOD · ${s.sl} SL</div>
          </div>
          <div class="qrc-kpi">
            <div class="qrc-kpi-lbl">Max Drawdown</div>
            <div class="qrc-kpi-val qrc-neg">${s.dd.toFixed(2)}R</div>
            <div class="qrc-kpi-sub">Max Loss Streak: ${s.maxL}</div>
          </div>
          <div class="qrc-kpi">
            <div class="qrc-kpi-lbl">Trades (C / R)</div>
            <div class="qrc-kpi-val qrc-gold">${s.n}</div>
            <div class="qrc-kpi-sub">${s.cN} CONT · ${s.rN} REV</div>
          </div>
          <div class="qrc-kpi">
            <div class="qrc-kpi-lbl">Avg Stop Loss</div>
            <div class="qrc-kpi-val">${s.avgSl.toFixed(1)} pt</div>
            <div class="qrc-kpi-sub">Avg Hold: ${fmtHold(s.avgHold)}</div>
          </div>
        </div>

        <div class="qrc-card">
          <div class="qrc-card-h">
            <span class="qrc-card-t">60-Month Interactive Heatmap (Click ANY Month to Analyze · Click Header for Seasonality)</span>
            <span style="font-size:11px;color:rgba(226,232,240,.6);">Selected: <strong style="color:#00ff9d;">${esc(scopeLbl)}</strong></span>
          </div>
          <div class="qrc-tbl-wrap">
            <table class="qrc-hm">
              <thead>
                <tr>
                  <th style="text-align:left;" data-qrc-yr="ALL">YEAR</th>
                  ${MONTHS.map((mo, i) => {
                    const cm = String(i + 1).padStart(2, "0");
                    return `<th class="${state.ym === "ALL" && state.calM === cm ? "active" : ""}" data-qrc-mo="${cm}">${mo}</th>`;
                  }).join("")}
                  <th>TOTAL</th>
                </tr>
              </thead>
              <tbody>
                ${hmRows}
                <tr>
                  <td style="text-align:left;color:#ffd166;font-size:10px;">5Y SUM</td>
                  ${seasCells}
                  <td style="background:rgba(255,184,0,.2);color:#ffd166;">${allTot >= 0 ? "+" : ""}${allTot.toFixed(1)}R</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="qrc-card">
          <div class="qrc-card-h">
            <span class="qrc-card-t">Cumulative Equity Curve (${esc(state.engineMode)} · ${esc(scopeLbl)})</span>
            <span style="font-size:11.5px;color:rgba(226,232,240,.6);">Next-1m-Open · ${esc(rrLbl)} · ${esc(costLbl)}</span>
          </div>
          ${renderCurveSvg(s.curve)}
        </div>

        <div class="qrc-grid3">
          <div class="qrc-card" style="margin-bottom:0;">
            <div class="qrc-card-h"><span class="qrc-card-t">Day of Week (Click to Filter)</span></div>
            <table class="qrc-tbl">
              <thead><tr><th>Day</th><th>T</th><th>WR</th><th>Net R</th><th>PF</th></tr></thead>
              <tbody>${dowRows}</tbody>
            </table>
          </div>
          <div class="qrc-card" style="margin-bottom:0;">
            <div class="qrc-card-h"><span class="qrc-card-t">Entry Hour NY (Click to Filter)</span></div>
            <table class="qrc-tbl">
              <thead><tr><th>Hour</th><th>T</th><th>WR</th><th>Net R</th><th>PF</th></tr></thead>
              <tbody>${hrRows}</tbody>
            </table>
          </div>
          <div class="qrc-card" style="margin-bottom:0;">
            <div class="qrc-card-h"><span class="qrc-card-t">SL Size Bucket (Click to Filter)</span></div>
            <table class="qrc-tbl">
              <thead><tr><th>SL Pts</th><th>T</th><th>WR</th><th>Net R</th><th>PF</th></tr></thead>
              <tbody>${slRows}</tbody>
            </table>
          </div>
        </div>

        <div class="qrc-grid2">
          <div class="qrc-card" style="margin-bottom:0;">
            <div class="qrc-card-h"><span class="qrc-card-t">Year-by-Year Breakdown (Click Row to Filter)</span></div>
            <div class="qrc-tbl-wrap">
              <table class="qrc-tbl">
                <thead><tr><th>Year</th><th>Trades</th><th>WR%</th><th>Net R</th><th>PF</th><th>DD</th><th>ML</th></tr></thead>
                <tbody>${yrRows}</tbody>
              </table>
            </div>
          </div>
          <div class="qrc-card" style="margin-bottom:0;">
            <div class="qrc-card-h"><span class="qrc-card-t">Engine Legs & Direction (Click to Filter)</span></div>
            <div class="qrc-splits">
              <div class="qrc-split ${state.legFilter === "CONT" ? "active" : ""}" data-qrc-k="legFilter" data-qrc-v="${state.legFilter === "CONT" ? "ALL" : "CONT"}">
                <div class="qrc-split-t" style="color:#7dd3fc;">CONT Engine</div>
                <div class="qrc-split-v ${sCont.tot >= 0 ? "qrc-pos" : "qrc-neg"}">${fmtR(sCont.tot)}</div>
                <div class="qrc-split-s">${sCont.n}t · WR ${sCont.wr.toFixed(1)}% · PF ${sCont.pf.toFixed(2)}</div>
              </div>
              <div class="qrc-split ${state.legFilter === "REV_SN" ? "active" : ""}" data-qrc-k="legFilter" data-qrc-v="${state.legFilter === "REV_SN" ? "ALL" : "REV_SN"}">
                <div class="qrc-split-t">REV Sniper Engine</div>
                <div class="qrc-split-v ${sRev.tot >= 0 ? "qrc-pos" : "qrc-neg"}">${fmtR(sRev.tot)}</div>
                <div class="qrc-split-s">${sRev.n}t · WR ${sRev.wr.toFixed(1)}% · PF ${sRev.pf.toFixed(2)}</div>
              </div>
              <div class="qrc-split ${state.side === "LONG" ? "active" : ""}" data-qrc-k="side" data-qrc-v="${state.side === "LONG" ? "ALL" : "LONG"}">
                <div class="qrc-split-t" style="color:#00ff9d;">LONG</div>
                <div class="qrc-split-v ${sLong.tot >= 0 ? "qrc-pos" : "qrc-neg"}">${fmtR(sLong.tot)}</div>
                <div class="qrc-split-s">${sLong.n}t · WR ${sLong.wr.toFixed(1)}% · PF ${sLong.pf.toFixed(2)}</div>
              </div>
              <div class="qrc-split ${state.side === "SHORT" ? "active" : ""}" data-qrc-k="side" data-qrc-v="${state.side === "SHORT" ? "ALL" : "SHORT"}">
                <div class="qrc-split-t" style="color:#ff8aa0;">SHORT</div>
                <div class="qrc-split-v ${sShort.tot >= 0 ? "qrc-pos" : "qrc-neg"}">${fmtR(sShort.tot)}</div>
                <div class="qrc-split-s">${sShort.n}t · WR ${sShort.wr.toFixed(1)}% · PF ${sShort.pf.toFixed(2)}</div>
              </div>
            </div>
          </div>
        </div>

        <div class="qrc-card">
          <div class="qrc-card-h"><span class="qrc-card-t">Active Engine Rules — ${esc(state.engineMode)}</span></div>
          <ul class="qrc-rules">
            ${activeRules.map((r) => `<li>${esc(r)}</li>`).join("")}
          </ul>
        </div>

        <div class="qrc-card" style="margin-bottom:0;">
          <div class="qrc-card-h">
            <span class="qrc-card-t">Trade-by-Trade Replay Log — ${esc(scopeLbl)} (${filtered.length} trades · Newest First)</span>
            ${filtered.length > limit ? `<button type="button" class="qrc-btn" id="qrcShowAll">Show All ${filtered.length} Trades</button>` : ""}
          </div>
          <div class="qrc-tbl-wrap">
            <table class="qrc-tbl">
              <thead>
                <tr>
                  <th>#</th><th>Leg</th><th>Entry (NY)</th><th>Exit</th><th>Hold</th><th>Day</th><th>Side</th>
                  <th>Entry</th><th>SL</th><th>TP</th><th>SL pt</th><th>MAE</th><th>MFE</th><th>Sts</th><th>Net R</th><th>Cum R</th>
                </tr>
              </thead>
              <tbody>${trRows || `<tr><td colspan="16" style="text-align:center;padding:24px;color:rgba(226,232,240,.5);">No trades in ${esc(scopeLbl)} with current filters.</td></tr>`}</tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll("[data-qrc-mode]").forEach((el) => {
      el.addEventListener("click", () => {
        state.engineMode = el.dataset.qrcMode;
        state.showLimit = 60;
        render();
      });
    });

    root.querySelectorAll("[data-qrc-k]").forEach((el) => {
      el.addEventListener("click", () => {
        const k = el.dataset.qrcK, v = el.dataset.qrcV;
        if (k === "period") state.ym = "ALL";
        state[k] = v;
        state.showLimit = 60;
        render();
      });
    });

    root.querySelectorAll("[data-qrc-ym]").forEach((el) => {
      el.addEventListener("click", () => {
        const ym = el.dataset.qrcYm;
        state.ym = (state.ym === ym) ? "ALL" : ym;
        render();
      });
    });

    root.querySelectorAll("[data-qrc-mo]").forEach((el) => {
      el.addEventListener("click", () => {
        const cm = el.dataset.qrcMo;
        state.ym = "ALL";
        state.calM = (state.calM === cm) ? "ALL" : cm;
        render();
      });
    });

    root.querySelectorAll("[data-qrc-yr]").forEach((el) => {
      el.addEventListener("click", () => {
        const yr = el.dataset.qrcYr;
        state.ym = "ALL";
        state.period = (yr === "ALL" || state.period === yr) ? "ALL" : yr;
        render();
      });
    });

    const ymSel = root.querySelector("#qrcYmSel");
    if (ymSel) ymSel.addEventListener("change", () => { state.ym = ymSel.value; render(); });

    const prevBtn = root.querySelector("#qrcPrevMo");
    if (prevBtn) prevBtn.addEventListener("click", () => {
      const idx = state.ym === "ALL" ? ALL_YMS.length - 1 : ALL_YMS.indexOf(state.ym) - 1;
      state.ym = ALL_YMS[Math.max(0, idx)];
      render();
    });

    const nextBtn = root.querySelector("#qrcNextMo");
    if (nextBtn) nextBtn.addEventListener("click", () => {
      const idx = state.ym === "ALL" ? 0 : ALL_YMS.indexOf(state.ym) + 1;
      state.ym = ALL_YMS[Math.min(ALL_YMS.length - 1, idx)];
      render();
    });

    const clrYm = root.querySelector("#qrcClearYm");
    if (clrYm) clrYm.addEventListener("click", () => { state.ym = "ALL"; render(); });

    const rstBtn = root.querySelector("#qrcResetAll");
    if (rstBtn) rstBtn.addEventListener("click", () => {
      state.period = "ALL"; state.ym = "ALL"; state.calM = "ALL";
      state.legFilter = "ALL"; state.side = "ALL"; state.dow = "ALL";
      state.hr = "ALL"; state.slBkt = "ALL"; state.outcome = "ALL";
      state.showLimit = 60;
      render();
    });

    const accEl = root.querySelector("#qrcAcc");
    if (accEl) accEl.addEventListener("change", () => { state.account = Number(accEl.value); render(); });
    const rskEl = root.querySelector("#qrcRisk");
    if (rskEl) rskEl.addEventListener("change", () => { state.riskPct = Number(rskEl.value); render(); });
    const oneEl = root.querySelector("#qrcOneDay");
    if (oneEl) oneEl.addEventListener("click", () => {
      if (state.engineMode === "PRIORITY") return;
      state.onePerDay = !state.onePerDay;
      state.showLimit = 60;
      render();
    });
    const cmpEl = root.querySelector("#qrcComp");
    if (cmpEl) cmpEl.addEventListener("click", () => { state.compound = !state.compound; render(); });
    const allEl = root.querySelector("#qrcShowAll");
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

  function openRevCont() {
    injectStyles();
    if (typeof window.__qbtClose === "function") window.__qbtClose(false);
    if (typeof window.__qbtQ3NasClose === "function") window.__qbtQ3NasClose(false);
    if (typeof window.__qbtTempModelClose === "function") window.__qbtTempModelClose(false);
    if (typeof window.__qbt4hClose === "function") window.__qbt4hClose(false);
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

    const btn = document.getElementById("btnRevContTab", "btnTempModelTab", "btnQ3NasTab");
    if (btn) btn.classList.add("active");

    state.open = true;
    const root = ensureRoot();
    root.style.display = "block";
    if (!state.data) loadData();
    else render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function closeRevCont(restoreMain) {
    if (!state.open) return;
    state.open = false;
    const root = document.getElementById("qtt-revcont-root");
    if (root) root.style.display = "none";
    const btn = document.getElementById("btnRevContTab");
    if (btn) btn.classList.remove("active");
    if (restoreMain) {
      const mainEl = document.querySelector("main");
      const ctrlEl = document.querySelector(".controls");
      if (mainEl) mainEl.style.display = "";
      if (ctrlEl) ctrlEl.style.display = "";
    }
  }
  window.__qbtRevContClose = closeRevCont;

  function mountTab(forceFallback) {
    if (document.getElementById("btnRevContTab")) return true;
    const c3Btn = document.getElementById("btnC3BacktestTab");
    const h4Btn = document.getElementById("btn4hBacktestTab");
    const btBtn = document.getElementById("btnBacktestTab");
    const subRow = document.querySelector(".v10-nav-secondary");
    const jBtn = document.getElementById("btnJournalTab");
    if (!c3Btn && !forceFallback) return false;
    const targetParent = (c3Btn && c3Btn.parentElement) || (h4Btn && h4Btn.parentElement) || (btBtn && btBtn.parentElement) || subRow || (jBtn && jBtn.parentElement);
    if (!targetParent) return false;

    const btn = document.createElement("button");
    btn.id = "btnRevContTab";
    btn.type = "button";
    btn.title = "RevCont · NAS100 10:00 NY Dual Continuation + Reversal Analyzer";
    btn.innerHTML = `<svg class="qnav-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17L17 7M17 7H9M17 7v8"/><path d="M7 7v6h6" opacity=".65"/></svg><span>RevCont</span>`;

    if (c3Btn && c3Btn.parentElement === targetParent) c3Btn.insertAdjacentElement("afterend", btn);
    else if (h4Btn && h4Btn.parentElement === targetParent) h4Btn.insertAdjacentElement("afterend", btn);
    else if (btBtn && btBtn.parentElement === targetParent) btBtn.insertAdjacentElement("afterend", btn);
    else if (jBtn && jBtn.parentElement === targetParent) jBtn.insertAdjacentElement("afterend", btn);
    else targetParent.appendChild(btn);

    btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openRevCont(); });
    document.addEventListener("click", (e) => {
      const b = e.target && e.target.closest ? e.target.closest("button") : null;
      if (!b || b.id === "btnRevContTab") return;
      if (KNOWN_NAV_IDS.has(b.id)) closeRevCont(MAIN_TABS.has(b.id));
    }, true);
    return true;
  }

  let tries = 0;
  const timer = setInterval(() => {
    tries++;
    if (mountTab(tries > 18) || tries > 70) clearInterval(timer);
  }, 150);
  if (document.readyState !== "loading") mountTab(false);
  else document.addEventListener("DOMContentLoaded", () => mountTab(false));
})();
