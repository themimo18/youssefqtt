(() => {
  "use strict";

  const DATA_URL = "qt-q3nas-v2-backtest.json";
  const OTHER_VIEWS = [
    "qtt-bias-root", "qtt-q3nas-root", "qtt-backtest-root", "qtt-4h-backtest-root",
    "qtt-c3-backtest-root", "qtt-revcont-root", "qtt-tempmodel-root", "qtt-tempmodel-v2-root", "qtt-tempmodel-25-root", "qtt-tempmodel-25-v2-root", "qtt-xau-06h25-root",
    "v11JournalView", "v83NewsPlan", "v84LiveFeed", "v85ArFeed",
    "v89CalcView", "v90SmtView", "v12GeoMacro",
    "newsPlanView", "smtView", "calcView", "geoView"
  ];
  const KNOWN_NAV_IDS = new Set([
    "tabDaily", "tabHeatmap", "btnSmtTab", "btnCalcTab",
    "btnJournalTab", "btnNewsPlan", "btnLiveFeed", "btnArFeed",
    "btnGeoMacro", "btnQtBiasTab", "btnQtSignalsTab",
    "btnBacktestTab", "btn4hBacktestTab", "btnC3BacktestTab",
    "btnRevContTab", "btnTempModelTab"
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
    rrMode: "2R",        // 3R (default) | 25R | 2R
    costMode: "REAL",    // REAL | STRESS | GROSS
    period: "ALL",       // ALL | 6M | 2M | 2026..2022
    ym: "ALL",           // ALL | YYYY-MM
    calM: "ALL",         // ALL | 01..12
    winBkt: "ALL",       // ALL | 0900_0929 | 0930_0959 | 1000_1027
    side: "ALL",         // ALL | LONG | SHORT
    dow: "ALL",          // ALL | MON..FRI
    slBkt: "ALL",        // ALL | LT25 | 25_50 | 50_100 | GT100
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
  const legObjBy = (t, rr) => (rr === "5R" ? (t.r5 || t.r4 || t.r3) : rr === "4R" ? (t.r4 || t.r3) : rr === "2R" ? t.r2 : rr === "25R" ? t.r25 : t.r3);
  const legObj = (t) => legObjBy(t, state.rrMode);
  const tradeRBy = (t, rr) => {
    const x = legObjBy(t, rr);
    return state.costMode === "REAL" ? x.net_r : state.costMode === "STRESS" ? x.stress_r : x.raw_r;
  };
  const tradeR = (t) => tradeRBy(t, state.rrMode);

  function injectStyles() {
    if (document.getElementById("qtt-q3nas-v2-style")) return;
    const st = document.createElement("style");
    st.id = "qtt-q3nas-v2-style";
    st.textContent = `
      
      /* Q3 NAS V2: 1:2 RR ONLY */
      #qtt-q3nas-v2-root .qq3v2-cmp { display: none !important; }
      #qtt-q3nas-v2-root [data-qq3v2-k="rrMode"]:not([data-qq3v2-v="2R"]) { display: none !important; }

      #qtt-q3nas-v2-root {
        display: none; max-width: 1340px; margin: 0 auto;
        padding: 18px 16px 72px; color: #eef2ff; font-family: inherit;
      }
      .qq3v2-wrap {
        background: radial-gradient(120% 90% at 10% 0%, rgba(0,255,157,.16), transparent 52%),
                    radial-gradient(90% 80% at 90% 0%, rgba(56,189,248,.14), transparent 55%),
                    rgba(10, 14, 22, 0.96);
        border: 1px solid rgba(0,255,157,.32); border-radius: 18px;
        padding: 20px; box-shadow: 0 24px 60px rgba(0,0,0,.52);
      }
      .qq3v2-head {
        display: flex; flex-wrap: wrap; align-items: flex-start;
        justify-content: space-between; gap: 14px;
        padding-bottom: 16px; border-bottom: 1px solid rgba(255,255,255,.08);
      }
      .qq3v2-title {
        font-size: 21px; font-weight: 800; letter-spacing: -.01em;
        display: flex; align-items: center; gap: 9px; flex-wrap: wrap;
      }
      .qq3v2-badge {
        font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 999px;
        background: rgba(0,255,157,.16); border: 1px solid rgba(0,255,157,.55);
        color: #00ff9d; letter-spacing: .04em; text-transform: uppercase;
      }
      .qq3v2-badge.sky  { background: rgba(56,189,248,.16); border-color: rgba(56,189,248,.5); color: #7dd3fc; }
      .qq3v2-badge.gold { background: rgba(255,184,0,.16); border-color: rgba(255,184,0,.55); color: #ffd166; }
      .qq3v2-sub { font-size: 12.5px; color: rgba(226,232,240,.68); margin-top: 5px; }
      .qq3v2-cmp { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 9px; margin: 14px 0 10px; }
      @media (max-width: 860px) { .qq3v2-cmp { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      .qq3v2-cmp-card {
        text-align: left; cursor: pointer; padding: 10px 12px; border-radius: 12px;
        background: rgba(255,255,255,.03); border: 1px solid rgba(255,255,255,.10);
        color: #e2e8f0; transition: .15s;
      }
      .qq3v2-cmp-card:hover { border-color: rgba(0,255,157,.5); background: rgba(0,255,157,.06); }
      .qq3v2-cmp-card.active {
        border-color: #00ff9d;
        background: linear-gradient(135deg, rgba(0,255,157,.14), rgba(56,189,248,.10));
        box-shadow: 0 0 16px rgba(0,255,157,.16);
      }
      .qq3v2-cmp-h { display: flex; justify-content: space-between; align-items: center; font-size: 12px; font-weight: 800; color: #7dd3fc; }
      .qq3v2-cmp-v { font-size: 17px; font-weight: 800; margin-top: 4px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .qq3v2-cmp-s { font-size: 11px; color: rgba(226,232,240,.68); margin-top: 3px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .qq3v2-monthbar {
        display: flex; flex-wrap: wrap; gap: 8px; align-items: center;
        margin: 14px 0 10px; padding: 11px 14px; border-radius: 12px;
        background: linear-gradient(135deg, rgba(0,255,157,.08), rgba(56,189,248,.09));
        border: 1px solid rgba(0,255,157,.28);
      }
      .qq3v2-monthbar-lbl { font-size: 11px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: #00ff9d; margin-right: 4px; }
      .qq3v2-select {
        background: rgba(10,14,22,.94); border: 1px solid rgba(255,255,255,.22);
        color: #fff; border-radius: 9px; padding: 6px 10px;
        font-size: 12px; font-weight: 700; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      }
      .qq3v2-bar {
        display: flex; flex-wrap: wrap; gap: 8px; align-items: center;
        justify-content: space-between; margin: 10px 0 14px;
        padding: 11px 14px; border-radius: 12px;
        background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.07);
      }
      .qq3v2-filters { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
      .qq3v2-sep { width: 1px; height: 20px; background: rgba(255,255,255,.12); margin: 0 4px; }
      .qq3v2-btn {
        background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.12);
        color: rgba(241,245,249,.82); font-size: 11.5px; font-weight: 600;
        padding: 5px 10px; border-radius: 8px; cursor: pointer; transition: .15s;
      }
      .qq3v2-btn:hover { background: rgba(255,255,255,.1); color: #fff; }
      .qq3v2-btn.active {
        background: linear-gradient(135deg, rgba(0,255,157,.2), rgba(56,189,248,.18));
        border-color: rgba(0,255,157,.65); color: #00ff9d;
      }
      .qq3v2-btn.purp.active { background: rgba(157,0,255,.28); border-color: #9D00FF; color: #e8c4ff; }
      .qq3v2-btn.warn { border-color: rgba(255,92,122,.45); color: #ff8aa0; }
      .qq3v2-sim {
        display: flex; flex-wrap: wrap; gap: 10px; align-items: center;
        padding: 11px 14px; border-radius: 12px; margin-bottom: 16px;
        background: rgba(0,255,157,.07); border: 1px solid rgba(0,255,157,.22);
        font-size: 12px;
      }
      .qq3v2-sim label { color: rgba(226,232,240,.75); font-weight: 600; }
      .qq3v2-sim select {
        background: rgba(10,14,22,.9); border: 1px solid rgba(255,255,255,.18);
        color: #fff; border-radius: 8px; padding: 5px 9px; font-size: 12px; font-weight: 700;
      }
      .qq3v2-sim-res {
        margin-left: auto; display: flex; flex-wrap: wrap; gap: 14px; align-items: center;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px;
      }
      .qq3v2-kpis { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; margin-bottom: 16px; }
      @media (max-width: 1080px) { .qq3v2-kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
      @media (max-width: 600px)  { .qq3v2-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      .qq3v2-kpi {
        background: rgba(255,255,255,.03); border: 1px solid rgba(255,255,255,.08);
        border-radius: 13px; padding: 13px 14px;
      }
      .qq3v2-kpi-lbl { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: rgba(226,232,240,.58); font-weight: 700; }
      .qq3v2-kpi-val { font-size: 22px; font-weight: 800; margin-top: 5px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .qq3v2-kpi-sub { font-size: 11px; color: rgba(226,232,240,.58); margin-top: 3px; }
      .qq3v2-pos { color: #00ff9d !important; }
      .qq3v2-neg { color: #ff5c7a !important; }
      .qq3v2-sky { color: #7dd3fc !important; }
      .qq3v2-card {
        background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.08);
        border-radius: 14px; padding: 15px 16px; margin-bottom: 16px;
      }
      .qq3v2-card-h { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 11px; }
      .qq3v2-card-t { font-size: 13px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; color: #e2e8f0; }
      .qq3v2-grid2 { display: grid; grid-template-columns: 1.25fr 1fr; gap: 14px; margin-bottom: 16px; }
      @media (max-width: 960px) { .qq3v2-grid2 { grid-template-columns: 1fr; } }
      .qq3v2-grid3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
      @media (max-width: 960px) { .qq3v2-grid3 { grid-template-columns: 1fr; } }
      .qq3v2-splits { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; }
      .qq3v2-split {
        background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.07);
        border-radius: 11px; padding: 11px 12px; cursor: pointer; transition: .15s;
      }
      .qq3v2-split:hover { border-color: rgba(0,255,157,.45); background: rgba(0,255,157,.06); }
      .qq3v2-split.active { border-color: #00ff9d; background: rgba(0,255,157,.12); }
      .qq3v2-split-t { font-size: 10.5px; font-weight: 800; letter-spacing: .05em; color: #7dd3fc; text-transform: uppercase; }
      .qq3v2-split-v { font-size: 17px; font-weight: 800; margin-top: 4px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .qq3v2-split-s { font-size: 11px; color: rgba(226,232,240,.65); margin-top: 3px; }
      .qq3v2-tbl-wrap { overflow-x: auto; }
      .qq3v2-tbl { width: 100%; border-collapse: collapse; font-size: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .qq3v2-tbl th {
        text-align: left; padding: 7px 8px; font-size: 10.5px; text-transform: uppercase;
        letter-spacing: .05em; color: rgba(226,232,240,.58);
        border-bottom: 1px solid rgba(255,255,255,.1); white-space: nowrap;
      }
      .qq3v2-tbl td { padding: 6.5px 8px; border-bottom: 1px solid rgba(255,255,255,.05); white-space: nowrap; }
      .qq3v2-tbl tr:hover td { background: rgba(0,255,157,.06); }
      .qq3v2-tbl tr.qq3v2-click { cursor: pointer; }
      .qq3v2-tbl tr.qq3v2-click.active td { background: rgba(0,255,157,.14); }
      .qq3v2-pill { display: inline-block; padding: 2px 6px; border-radius: 6px; font-size: 10px; font-weight: 800; letter-spacing: .04em; }
      .qq3v2-pill.long  { background: rgba(0,255,157,.14); color: #00ff9d; border: 1px solid rgba(0,255,157,.35); }
      .qq3v2-pill.short { background: rgba(255,92,122,.14); color: #ff6b85; border: 1px solid rgba(255,92,122,.35); }
      .qq3v2-pill.tp    { background: rgba(0,255,157,.18); color: #00ff9d; }
      .qq3v2-pill.sl    { background: rgba(255,92,122,.18); color: #ff6b85; }
      .qq3v2-pill.eod   { background: rgba(157,0,255,.22); color: #dfb0ff; }
      .qq3v2-hm { width: 100%; border-collapse: separate; border-spacing: 3px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; }
      .qq3v2-hm th { color: rgba(226,232,240,.65); font-size: 10px; padding: 5px 4px; text-align: center; cursor: pointer; border-radius: 6px; }
      .qq3v2-hm th:hover { background: rgba(255,255,255,.08); color: #fff; }
      .qq3v2-hm th.active { background: rgba(0,255,157,.2); color: #00ff9d; }
      .qq3v2-hm td { text-align: center; padding: 6px 4px; border-radius: 6px; font-weight: 700; transition: .12s; }
      .qq3v2-hm td.qq3v2-hm-cell { cursor: pointer; border: 1px solid transparent; }
      .qq3v2-hm td.qq3v2-hm-cell:hover { border-color: rgba(255,255,255,.55); transform: translateY(-1px); }
      .qq3v2-hm td.qq3v2-hm-cell.active { border: 2px solid #00ff9d; box-shadow: 0 0 12px rgba(0,255,157,.45); }
      .qq3v2-hm td.qq3v2-hm-yr { text-align: left; color: #e2e8f0; cursor: pointer; padding: 6px 8px; }
      .qq3v2-hm td.qq3v2-hm-yr:hover { background: rgba(255,255,255,.08); }
      .qq3v2-hm td.qq3v2-hm-yr.active { color: #00ff9d; background: rgba(0,255,157,.16); }
      .qq3v2-hm-cnt { display: block; font-size: 9px; font-weight: 500; opacity: .72; margin-top: 1px; }
      .qq3v2-rules { margin: 0; padding-left: 18px; display: grid; gap: 6px; font-size: 12.5px; color: rgba(226,232,240,.84); }
    `;
    document.head.appendChild(st);
  }

  function ensureRoot() {
    let root = document.getElementById("qtt-q3nas-v2-root");
    if (!root) {
      root = document.createElement("section");
      root.id = "qtt-q3nas-v2-root";
      const mainEl = document.querySelector("main");
      if (mainEl && mainEl.parentNode) mainEl.parentNode.insertBefore(root, mainEl.nextSibling);
      else document.body.appendChild(root);
    }
    return root;
  }

  function computeStats(list, rrOverride) {
    const rr = rrOverride || state.rrMode;
    const n = list.length;
    if (!n) return { n: 0, tp: 0, eod: 0, sl: 0, wins: 0, wr: 0, tot: 0, exp: 0, pf: 0, dd: 0, rdd: 0, maxL: 0, avgSl: 0, avgHold: 0, curve: [0], gy: 0 };
    let tp = 0, eod = 0, sl = 0, wins = 0, tot = 0, gw = 0, gl = 0;
    let peak = 0, cur = 0, dd = 0, curL = 0, maxL = 0, slSum = 0, hSum = 0;
    const curve = [0];
    const byYr = {};
    for (const t of list) {
      const lg = legObjBy(t, rr);
      const r = tradeRBy(t, rr);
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
      n, tp, eod, sl, wins,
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
    const fillId = lastV >= 0 ? "qq3GradPos" : "qq3GradNeg";
    const areaPts = `${xAt(0).toFixed(1)},${zeroY.toFixed(1)} ${pts} ${xAt(curve.length - 1).toFixed(1)},${zeroY.toFixed(1)}`;
    const ticks = [mx, (mx + mn) / 2, 0, mn];
    return `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;">
        <defs>
          <linearGradient id="qq3v2GradPos" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#00ff9d" stop-opacity="0.30"/>
            <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.02"/>
          </linearGradient>
          <linearGradient id="qq3v2GradNeg" x1="0" y1="0" x2="0" y2="1">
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
    const all = (state.data && state.data.trades) || [];
    const cut2m = (state.data && state.data.period && state.data.period.cut_2m) || "2026-10-24";
    const cut6m = (state.data && state.data.period && state.data.period.cut_6m) || "2026-06-24";
    return all.filter((t) => {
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
      if (!opts.ignoreWin && state.winBkt !== "ALL" && t.win_bkt !== state.winBkt) return false;
      if (!opts.ignoreSide && state.side !== "ALL" && t.side !== state.side) return false;
      if (!opts.ignoreDow && state.dow !== "ALL" && t.dow !== state.dow) return false;
      if (!opts.ignoreSl && state.slBkt !== "ALL" && t.sl_bkt !== state.slBkt) return false;
      if (!opts.ignoreOutcome && state.outcome !== "ALL" && legObj(t).status !== state.outcome) return false;
      return true;
    });
  }

  function hasActiveFilter() {
    return state.period !== "ALL" || state.ym !== "ALL" || state.calM !== "ALL" ||
           state.winBkt !== "ALL" || state.side !== "ALL" || state.dow !== "ALL" ||
           state.slBkt !== "ALL" || state.outcome !== "ALL";
  }

  function render() {
    const root = ensureRoot();
    if (!state.open) return;
    if (state.loading) {
      root.innerHTML = `<div class="qq3v2-wrap" style="text-align:center;padding:48px;">Loading Q3 NAS V2 (NY AM Q1+Q3 · 1:2 RR) Backtest...</div>`;
      return;
    }
    if (state.error || !state.data) {
      root.innerHTML = `<div class="qq3v2-wrap" style="text-align:center;padding:48px;color:#ff6b85;">Failed to load qt-q3nas-v2-backtest.json: ${esc(state.error || "Unknown error")}</div>`;
      return;
    }

    const filtered = filterTrades();
    const allForMatrix = filterTrades({ ignoreTime: true });
    const s = computeStats(filtered);
    const m = simMoney(filtered);

    const rrLbl = state.rrMode === "5R" ? "Fixed 1:5" : state.rrMode === "4R" ? "Fixed 1:4" : state.rrMode === "2R" ? "Fixed 1:2" : state.rrMode === "25R" ? "Fixed 1:2.5" : "Fixed 1:3";
    const cmpCardsHtml = [
      ["2R",  "TP 1:2",   "Safe"],
      ["25R", "TP 1:2.5", "Smoothest"],
      ["3R",  "TP 1:3",   "Model"],
      ["4R",  "TP 1:4",   "Max Profit"],
      ["5R",  "TP 1:5",   "Runners"],
    ].map(([rk, lbl, tag]) => {
      const sc = computeStats(filtered, rk);
      return `<button type="button" class="qq3v2-cmp-card ${state.rrMode === rk ? "active" : ""}" data-qq3v2-k="rrMode" data-qq3v2-v="${rk}">
        <div class="qq3v2-cmp-h"><span>${lbl} <span style="opacity:.65;font-weight:600;">· ${tag}</span></span><span>R/DD ${sc.rdd.toFixed(2)}</span></div>
        <div class="qq3v2-cmp-v ${sc.tot >= 0 ? "qq3v2-pos" : "qq3v2-neg"}">${fmtR(sc.tot)} <span style="font-size:12px;color:#e2e8f0;">· PF ${sc.pf.toFixed(2)}</span></div>
        <div class="qq3v2-cmp-s">WR ${sc.wr.toFixed(1)}% · DD ${sc.dd.toFixed(1)}R · MaxL ${sc.maxL}</div>
      </button>`;
    }).join("");
    const costLbl = state.costMode === "REAL" ? "1.5pt Real" : state.costMode === "STRESS" ? "3.0pt Stress" : "0pt Gross";
    const scopeLbl = state.ym !== "ALL"
      ? `Month: ${ymPretty(state.ym)}`
      : `${state.period === "ALL" ? "ALL 5Y" : state.period}${state.calM !== "ALL" ? ` · ${MONTHS[Number(state.calM) - 1]} Only` : ""}`;

    const btn = (group, val, label, extra = "") => {
      const isAct = (group === "period" ? (state.ym === "ALL" && state.period === val) : state[group] === val);
      return `<button type="button" class="qq3v2-btn ${extra} ${isAct ? "active" : ""}" data-qq3v2-k="${group}" data-qq3v2-v="${val}">${label}</button>`;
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
      return `<button type="button" class="qq3v2-btn ${act ? "active" : ""}" data-qq3v2-mo="${cm}">${mo}</button>`;
    }).join("");

    const baseSide = filterTrades({ ignoreSide: true });
    const sLong  = computeStats(baseSide.filter((t) => t.side === "LONG"));
    const sShort = computeStats(baseSide.filter((t) => t.side === "SHORT"));

    const baseWin = filterTrades({ ignoreWin: true });
    const winRows = [
      ["0600_0644", "NY Q1 · 06:00–06:44"],
      ["0645_0727", "NY Q1 · 06:45–07:27"],
      ["0900_0929", "NY Q3 · 09:00–09:29 (Pre-Open)"],
      ["0930_0959", "NY Q3 · 09:30–09:59 (NY Open)"],
      ["1000_1027", "NY Q3 · 10:00–10:27 (Silver B)"],
    ].map(([k, lbl]) => {
      const sw = computeStats(baseWin.filter((t) => t.win_bkt === k));
      return `<tr class="qq3v2-click ${state.winBkt === k ? "active" : ""}" data-qq3v2-k="winBkt" data-qq3v2-v="${state.winBkt === k ? "ALL" : k}">
        <td><strong>${lbl}</strong></td><td>${sw.n}</td><td>${sw.wr.toFixed(0)}%</td>
        <td class="${sw.tot >= 0 ? "qq3v2-pos" : "qq3v2-neg"}"><strong>${fmtR(sw.tot)}</strong></td>
        <td>${sw.pf.toFixed(2)}</td>
      </tr>`;
    }).join("");

    const baseDow = filterTrades({ ignoreDow: true });
    const dowRows = DOWS.map((d) => {
      const sd = computeStats(baseDow.filter((t) => t.dow === d));
      return `<tr class="qq3v2-click ${state.dow === d ? "active" : ""}" data-qq3v2-k="dow" data-qq3v2-v="${state.dow === d ? "ALL" : d}">
        <td><strong>${d}</strong></td><td>${sd.n}</td><td>${sd.wr.toFixed(0)}%</td>
        <td class="${sd.tot >= 0 ? "qq3v2-pos" : "qq3v2-neg"}"><strong>${fmtR(sd.tot)}</strong></td>
        <td>${sd.pf.toFixed(2)}</td>
      </tr>`;
    }).join("");

    const baseSl = filterTrades({ ignoreSl: true });
    const slRows = [["LT25","SL < 25p"],["25_50","SL 25–50p"],["50_100","SL 50–100p"],["GT100","SL > 100p"]].map(([k, lbl]) => {
      const ss = computeStats(baseSl.filter((t) => t.sl_bkt === k));
      return `<tr class="qq3v2-click ${state.slBkt === k ? "active" : ""}" data-qq3v2-k="slBkt" data-qq3v2-v="${state.slBkt === k ? "ALL" : k}">
        <td><strong>${lbl}</strong></td><td>${ss.n}</td><td>${ss.wr.toFixed(0)}%</td>
        <td class="${ss.tot >= 0 ? "qq3v2-pos" : "qq3v2-neg"}"><strong>${fmtR(ss.tot)}</strong></td>
        <td>${ss.pf.toFixed(2)}</td>
      </tr>`;
    }).join("");

    const yrRows = YEARS.map((y) => {
      const sy = computeStats(allForMatrix.filter((t) => t.year === y));
      const act = state.ym === "ALL" && state.period === y;
      return `<tr class="qq3v2-click ${act ? "active" : ""}" data-qq3v2-yr="${y}">
        <td><strong>${y}</strong></td>
        <td>${sy.n}</td>
        <td>${sy.tp}/${sy.eod}/${sy.sl}</td>
        <td>${sy.wr.toFixed(1)}%</td>
        <td class="${sy.tot >= 0 ? "qq3v2-pos" : "qq3v2-neg"}"><strong>${fmtR(sy.tot)}</strong></td>
        <td>${sy.pf.toFixed(2)}</td>
        <td class="qq3v2-neg">${sy.dd.toFixed(2)}R</td>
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
          return `<td class="qq3v2-hm-cell ${isSel ? "active" : ""}" data-qq3v2-ym="${key}" style="background:rgba(255,255,255,.02);color:rgba(226,232,240,.28);">--<span class="qq3v2-hm-cnt">0t</span></td>`;
        }
        const mr = info.r;
        yTot += mr; yCnt += info.n;
        const alpha = Math.min(0.45, 0.11 + Math.abs(mr) * 0.055);
        const bg = mr > 0 ? `rgba(0,255,157,${alpha.toFixed(2)})` : mr < 0 ? `rgba(255,92,122,${alpha.toFixed(2)})` : "rgba(255,255,255,.06)";
        const col = mr > 0 ? "#00ff9d" : mr < 0 ? "#ff7a92" : "#cbd5e1";
        return `<td class="qq3v2-hm-cell ${isSel ? "active" : ""}" data-qq3v2-ym="${key}" title="Inspect ${ymPretty(key)} (${info.n} trades)" style="background:${bg};color:${col};">${mr >= 0 ? "+" : ""}${mr.toFixed(1)}<span class="qq3v2-hm-cnt">${info.n}t</span></td>`;
      }).join("");
      const yrAct = state.ym === "ALL" && state.period === y;
      return `<tr>
        <td class="qq3v2-hm-yr ${yrAct ? "active" : ""}" data-qq3v2-yr="${y}">${y}</td>
        ${cells}
        <td style="background:${yTot >= 0 ? "rgba(0,255,157,.16)" : "rgba(255,92,122,.16)"};color:${yTot >= 0 ? "#00ff9d" : "#ff7a92"};">${yTot >= 0 ? "+" : ""}${yTot.toFixed(1)}R<span class="qq3v2-hm-cnt">${yCnt}t</span></td>
      </tr>`;
    }).join("");

    const seasCells = MONTHS.map((_, idx) => {
      const cm = String(idx + 1).padStart(2, "0");
      const tm = allForMatrix.filter((t) => t.cal_m === cm);
      const mr = tm.reduce((a, t) => a + tradeR(t), 0);
      const col = mr > 0 ? "#00ff9d" : mr < 0 ? "#ff7a92" : "#cbd5e1";
      return `<td style="background:rgba(255,255,255,.04);color:${col};font-size:10.5px;">${mr >= 0 ? "+" : ""}${mr.toFixed(1)}<span class="qq3v2-hm-cnt">${tm.length}t</span></td>`;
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
      <td>${esc(t.entry_ny)}</td>
      <td>${esc(t._lg.exit_ny)}</td>
      <td>${fmtHold(t._lg.hold_min)}</td>
      <td>${esc(t.dow)}</td>
      <td><span class="qq3v2-pill ${t.side === "LONG" ? "long" : "short"}">${esc(t.side)}</span></td>
      <td>${t.q2_lvl.toFixed(1)}</td>
      <td>${t.entry.toFixed(1)}</td>
      <td>${t.sl.toFixed(1)}</td>
      <td>${t._lg.tp.toFixed(1)}</td>
      <td>${t.risk_pts.toFixed(1)}p</td>
      <td style="color:#ff94a7;">-${t._lg.mae_r.toFixed(2)}R</td>
      <td style="color:#7dffcc;">+${t._lg.mfe_r.toFixed(2)}R</td>
      <td><span class="qq3v2-pill ${t._lg.status.toLowerCase()}">${esc(t._lg.status)}</span></td>
      <td class="${t._r >= 0 ? "qq3v2-pos" : "qq3v2-neg"}"><strong>${fmtR(t._r)}</strong></td>
      <td class="${t._cum >= 0 ? "qq3v2-pos" : "qq3v2-neg"}">${fmtR(t._cum)}</td>
    </tr>`).join("");

    root.innerHTML = `
      <div class="qq3v2-wrap">
        <div class="qq3v2-head">
          <div>
            <div class="qq3v2-title">
              <span>Q3 NAS V2 · NY AM Q1+Q3 (1:2 RR)</span>
              <span class="qq3v2-badge">NAS100 vs SPX500</span>
              <span class="qq3v2-badge sky">NY Q1+Q3 · 06:00 & 09:00 · SL_LEG</span>
              <span class="qq3v2-badge gold">${computeStats(allForMatrix).gy}/5 GREEN YEARS</span>
            </div>
            <div class="qq3v2-sub">
              ${esc(state.data.period.start)} → ${esc(state.data.period.end)} · Scope: <strong style="color:#00ff9d;">${esc(scopeLbl)}</strong> · <strong>${esc(rrLbl)} · ${esc(costLbl)}</strong>
            </div>
          </div>
          <div class="qq3v2-filters">
            ${btn("rrMode", "5R", "TP 1:5")}
            ${btn("rrMode", "4R", "TP 1:4")}
            ${btn("rrMode", "3R", "TP 1:3")}
            ${btn("rrMode", "25R", "TP 1:2.5")}
            ${btn("rrMode", "2R", "TP 1:2")}
            <span class="qq3v2-sep"></span>
            ${btn("costMode", "REAL", "1.5pt Real", "purp")}
            ${btn("costMode", "STRESS", "3.0pt Stress", "purp")}
            ${btn("costMode", "GROSS", "Gross", "purp")}
          </div>
        </div>

        <div class="qq3v2-cmp">${cmpCardsHtml}</div>

        <div class="qq3v2-monthbar">
          <span class="qq3v2-monthbar-lbl">Month Inspector:</span>
          <button type="button" class="qq3v2-btn" id="qq3v2PrevMo">◀ Prev</button>
          <select id="qq3v2YmSel" class="qq3v2-select">${ymOpts}</select>
          <button type="button" class="qq3v2-btn" id="qq3v2NextMo">Next ▶</button>
          ${state.ym !== "ALL" ? `<button type="button" class="qq3v2-btn warn" id="qq3v2ClearYm">× All Months</button>` : ""}
          <span class="qq3v2-sep"></span>
          <div class="qq3v2-filters">${calPills}</div>
        </div>

        <div class="qq3v2-bar">
          <div class="qq3v2-filters">
            ${btn("period", "ALL", "ALL 5Y")}
            ${btn("period", "6M", "Last 6M")}
            ${btn("period", "2M", "Last 2M")}
            ${YEARS.slice().reverse().map((y) => btn("period", y, y)).join("")}
            <span class="qq3v2-sep"></span>
            ${btn("side", "ALL", "Both")}
            ${btn("side", "LONG", "LONG")}
            ${btn("side", "SHORT", "SHORT")}
            <span class="qq3v2-sep"></span>
            ${btn("outcome", "ALL", "All")}
            ${btn("outcome", "TP", "TP")}
            ${btn("outcome", "EOD", "EOD")}
            ${btn("outcome", "SL", "SL")}
            ${hasActiveFilter() ? `<button type="button" class="qq3v2-btn warn" id="qq3v2ResetAll">Reset</button>` : ""}
          </div>
        </div>

        <div class="qq3v2-sim">
          <label>Account:</label>
          <select id="qq3v2Acc">
            ${[10000, 25000, 50000, 100000, 200000].map((v) => `<option value="${v}" ${state.account === v ? "selected" : ""}>${fmtBal(v)}</option>`).join("")}
          </select>
          <label>Risk / Trade:</label>
          <select id="qq3v2Risk">
            ${[0.25, 0.5, 0.75, 1.0].map((v) => `<option value="${v}" ${state.riskPct === v ? "selected" : ""}>${v.toFixed(2)}%</option>`).join("")}
          </select>
          <button type="button" class="qq3v2-btn ${state.compound ? "active" : ""}" id="qq3v2Comp">Compound: ${state.compound ? "ON" : "OFF"}</button>
          <div class="qq3v2-sim-res">
            <span>Net PnL: <strong class="${m.netUsd >= 0 ? "qq3v2-pos" : "qq3v2-neg"}">${fmtUsd(m.netUsd)} (${m.netPct >= 0 ? "+" : ""}${m.netPct.toFixed(1)}%)</strong></span>
            <span>End Bal: <strong>${fmtBal(m.bal)}</strong></span>
            <span>Max DD: <strong class="qq3v2-neg">-${m.maxDdPct.toFixed(1)}% (${fmtUsd(-m.maxDdUsd)})</strong></span>
          </div>
        </div>

        <div class="qq3v2-kpis">
          <div class="qq3v2-kpi">
            <div class="qq3v2-kpi-lbl">Net Return</div>
            <div class="qq3v2-kpi-val ${s.tot >= 0 ? "qq3v2-pos" : "qq3v2-neg"}">${fmtR(s.tot)}</div>
            <div class="qq3v2-kpi-sub">Exp: ${s.exp >= 0 ? "+" : ""}${s.exp.toFixed(2)}R / trade</div>
          </div>
          <div class="qq3v2-kpi">
            <div class="qq3v2-kpi-lbl">Profit Factor</div>
            <div class="qq3v2-kpi-val ${s.pf >= 1.2 ? "qq3v2-pos" : s.pf >= 1 ? "" : "qq3v2-neg"}">${s.pf.toFixed(2)}</div>
            <div class="qq3v2-kpi-sub">R / DD: ${s.rdd.toFixed(2)}</div>
          </div>
          <div class="qq3v2-kpi">
            <div class="qq3v2-kpi-lbl">Win Rate</div>
            <div class="qq3v2-kpi-val">${s.wr.toFixed(1)}%</div>
            <div class="qq3v2-kpi-sub">${s.tp} TP · ${s.eod} EOD · ${s.sl} SL</div>
          </div>
          <div class="qq3v2-kpi">
            <div class="qq3v2-kpi-lbl">Max Drawdown</div>
            <div class="qq3v2-kpi-val qq3v2-neg">${s.dd.toFixed(2)}R</div>
            <div class="qq3v2-kpi-sub">Max Loss Streak: ${s.maxL}</div>
          </div>
          <div class="qq3v2-kpi">
            <div class="qq3v2-kpi-lbl">Trades</div>
            <div class="qq3v2-kpi-val qq3v2-sky">${s.n}</div>
            <div class="qq3v2-kpi-sub">Avg Hold: ${fmtHold(s.avgHold)}</div>
          </div>
          <div class="qq3v2-kpi">
            <div class="qq3v2-kpi-lbl">Avg Stop Loss</div>
            <div class="qq3v2-kpi-val">${s.avgSl.toFixed(1)} pt</div>
            <div class="qq3v2-kpi-sub">SL_LEG · ${esc(rrLbl)}</div>
          </div>
        </div>

        <div class="qq3v2-card">
          <div class="qq3v2-card-h">
            <span class="qq3v2-card-t">60-Month Interactive Heatmap (Click ANY Month to Analyze · Click Header for Seasonality)</span>
            <span style="font-size:11px;color:rgba(226,232,240,.6);">Selected: <strong style="color:#00ff9d;">${esc(scopeLbl)}</strong></span>
          </div>
          <div class="qq3v2-tbl-wrap">
            <table class="qq3v2-hm">
              <thead>
                <tr>
                  <th style="text-align:left;" data-qq3v2-yr="ALL">YEAR</th>
                  ${MONTHS.map((mo, i) => {
                    const cm = String(i + 1).padStart(2, "0");
                    return `<th class="${state.ym === "ALL" && state.calM === cm ? "active" : ""}" data-qq3v2-mo="${cm}">${mo}</th>`;
                  }).join("")}
                  <th>TOTAL</th>
                </tr>
              </thead>
              <tbody>
                ${hmRows}
                <tr>
                  <td style="text-align:left;color:#7dd3fc;font-size:10px;">5Y SUM</td>
                  ${seasCells}
                  <td style="background:rgba(0,255,157,.18);color:#00ff9d;">${allTot >= 0 ? "+" : ""}${allTot.toFixed(1)}R</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="qq3v2-card">
          <div class="qq3v2-card-h">
            <span class="qq3v2-card-t">Cumulative Equity Curve (${esc(scopeLbl)})</span>
            <span style="font-size:11.5px;color:rgba(226,232,240,.6);">Q3 NAS V2 (NY Q1+Q3) · 3m CISD · SL_LEG · ${esc(rrLbl)}</span>
          </div>
          ${renderCurveSvg(s.curve)}
        </div>

        <div class="qq3v2-grid3">
          <div class="qq3v2-card" style="margin-bottom:0;">
            <div class="qq3v2-card-h"><span class="qq3v2-card-t">Q3 Sub-Window NY (Click to Filter)</span></div>
            <table class="qq3v2-tbl">
              <thead><tr><th>Window</th><th>T</th><th>WR</th><th>Net R</th><th>PF</th></tr></thead>
              <tbody>${winRows}</tbody>
            </table>
          </div>
          <div class="qq3v2-card" style="margin-bottom:0;">
            <div class="qq3v2-card-h"><span class="qq3v2-card-t">Day of Week (Click to Filter)</span></div>
            <table class="qq3v2-tbl">
              <thead><tr><th>Day</th><th>T</th><th>WR</th><th>Net R</th><th>PF</th></tr></thead>
              <tbody>${dowRows}</tbody>
            </table>
          </div>
          <div class="qq3v2-card" style="margin-bottom:0;">
            <div class="qq3v2-card-h"><span class="qq3v2-card-t">SL Size Bucket (Click to Filter)</span></div>
            <table class="qq3v2-tbl">
              <thead><tr><th>SL Pts</th><th>T</th><th>WR</th><th>Net R</th><th>PF</th></tr></thead>
              <tbody>${slRows}</tbody>
            </table>
          </div>
        </div>

        <div class="qq3v2-grid2">
          <div class="qq3v2-card" style="margin-bottom:0;">
            <div class="qq3v2-card-h"><span class="qq3v2-card-t">Year-by-Year Breakdown (Click Row to Filter)</span></div>
            <div class="qq3v2-tbl-wrap">
              <table class="qq3v2-tbl">
                <thead><tr><th>Year</th><th>T</th><th>TP/EOD/SL</th><th>WR%</th><th>Net R</th><th>PF</th><th>DD</th><th>ML</th></tr></thead>
                <tbody>${yrRows}</tbody>
              </table>
            </div>
          </div>
          <div class="qq3v2-card" style="margin-bottom:0;">
            <div class="qq3v2-card-h"><span class="qq3v2-card-t">Direction Balance (Click to Filter)</span></div>
            <div class="qq3v2-splits">
              <div class="qq3v2-split ${state.side === "LONG" ? "active" : ""}" data-qq3v2-k="side" data-qq3v2-v="${state.side === "LONG" ? "ALL" : "LONG"}">
                <div class="qq3v2-split-t" style="color:#00ff9d;">LONG (Q2 Low Sweep)</div>
                <div class="qq3v2-split-v ${sLong.tot >= 0 ? "qq3v2-pos" : "qq3v2-neg"}">${fmtR(sLong.tot)}</div>
                <div class="qq3v2-split-s">${sLong.n}t · WR ${sLong.wr.toFixed(1)}% · PF ${sLong.pf.toFixed(2)} · DD ${sLong.dd.toFixed(1)}R</div>
              </div>
              <div class="qq3v2-split ${state.side === "SHORT" ? "active" : ""}" data-qq3v2-k="side" data-qq3v2-v="${state.side === "SHORT" ? "ALL" : "SHORT"}">
                <div class="qq3v2-split-t" style="color:#ff8aa0;">SHORT (Q2 High Sweep)</div>
                <div class="qq3v2-split-v ${sShort.tot >= 0 ? "qq3v2-pos" : "qq3v2-neg"}">${fmtR(sShort.tot)}</div>
                <div class="qq3v2-split-s">${sShort.n}t · WR ${sShort.wr.toFixed(1)}% · PF ${sShort.pf.toFixed(2)} · DD ${sShort.dd.toFixed(1)}R</div>
              </div>
            </div>
            <div style="margin-top:12px;">
              <div class="qq3v2-card-t" style="margin-bottom:7px;font-size:11.5px;color:#7dd3fc;">Checklist & Rules</div>
              <ul class="qq3v2-rules">
                ${(state.data.rules || []).map((r) => `<li>${esc(r)}</li>`).join("")}
              </ul>
            </div>
          </div>
        </div>

        <div class="qq3v2-card" style="margin-bottom:0;">
          <div class="qq3v2-card-h">
            <span class="qq3v2-card-t">Trade-by-Trade Replay Log — ${esc(scopeLbl)} (${filtered.length} trades · Newest First)</span>
            ${filtered.length > limit ? `<button type="button" class="qq3v2-btn" id="qq3v2ShowAll">Show All ${filtered.length} Trades</button>` : ""}
          </div>
          <div class="qq3v2-tbl-wrap">
            <table class="qq3v2-tbl">
              <thead>
                <tr>
                  <th>#</th><th>Entry (NY)</th><th>Exit</th><th>Hold</th><th>Day</th><th>Side</th>
                  <th>Q2 Lvl</th><th>Entry</th><th>SL</th><th>TP</th><th>SL pt</th><th>MAE</th><th>MFE</th><th>Sts</th><th>Net R</th><th>Cum R</th>
                </tr>
              </thead>
              <tbody>${trRows || `<tr><td colspan="16" style="text-align:center;padding:24px;color:rgba(226,232,240,.5);">No trades in ${esc(scopeLbl)} with current filters.</td></tr>`}</tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll("[data-qq3v2-k]").forEach((el) => {
      el.addEventListener("click", () => {
        const k = el.dataset.qq3v2K, v = el.dataset.qq3v2V;
        if (k === "period") state.ym = "ALL";
        state[k] = v;
        state.showLimit = 60;
        render();
      });
    });

    root.querySelectorAll("[data-qq3v2-ym]").forEach((el) => {
      el.addEventListener("click", () => {
        const ym = el.dataset.qq3v2Ym;
        state.ym = (state.ym === ym) ? "ALL" : ym;
        render();
      });
    });

    root.querySelectorAll("[data-qq3v2-mo]").forEach((el) => {
      el.addEventListener("click", () => {
        const cm = el.dataset.qq3v2Mo;
        state.ym = "ALL";
        state.calM = (state.calM === cm) ? "ALL" : cm;
        render();
      });
    });

    root.querySelectorAll("[data-qq3v2-yr]").forEach((el) => {
      el.addEventListener("click", () => {
        const yr = el.dataset.qq3v2Yr;
        state.ym = "ALL";
        state.period = (yr === "ALL" || state.period === yr) ? "ALL" : yr;
        render();
      });
    });

    const ymSel = root.querySelector("#qq3v2YmSel");
    if (ymSel) ymSel.addEventListener("change", () => { state.ym = ymSel.value; render(); });

    const prevBtn = root.querySelector("#qq3v2PrevMo");
    if (prevBtn) prevBtn.addEventListener("click", () => {
      const idx = state.ym === "ALL" ? ALL_YMS.length - 1 : ALL_YMS.indexOf(state.ym) - 1;
      state.ym = ALL_YMS[Math.max(0, idx)];
      render();
    });

    const nextBtn = root.querySelector("#qq3v2NextMo");
    if (nextBtn) nextBtn.addEventListener("click", () => {
      const idx = state.ym === "ALL" ? 0 : ALL_YMS.indexOf(state.ym) + 1;
      state.ym = ALL_YMS[Math.min(ALL_YMS.length - 1, idx)];
      render();
    });

    const clrYm = root.querySelector("#qq3v2ClearYm");
    if (clrYm) clrYm.addEventListener("click", () => { state.ym = "ALL"; render(); });

    const rstBtn = root.querySelector("#qq3v2ResetAll");
    if (rstBtn) rstBtn.addEventListener("click", () => {
      state.period = "ALL"; state.ym = "ALL"; state.calM = "ALL";
      state.winBkt = "ALL"; state.side = "ALL"; state.dow = "ALL";
      state.slBkt = "ALL"; state.outcome = "ALL"; state.showLimit = 60;
      render();
    });

    const accEl = root.querySelector("#qq3v2Acc");
    if (accEl) accEl.addEventListener("change", () => { state.account = Number(accEl.value); render(); });
    const rskEl = root.querySelector("#qq3v2Risk");
    if (rskEl) rskEl.addEventListener("change", () => { state.riskPct = Number(rskEl.value); render(); });
    const cmpEl = root.querySelector("#qq3v2Comp");
    if (cmpEl) cmpEl.addEventListener("click", () => { state.compound = !state.compound; render(); });
    const allEl = root.querySelector("#qq3v2ShowAll");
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

  function openQ3Nas() {
    injectStyles();
    if (typeof window.__qbtClose === "function") window.__qbtClose(false);
    if (typeof window.__qbt4hClose === "function") window.__qbt4hClose(false);
    if (typeof window.__qbtC3Close === "function") window.__qbtC3Close(false);
    if (typeof window.__qbtRevContClose === "function") window.__qbtRevContClose(false);
    if (typeof window.__qbtTempModelClose === "function") window.__qbtTempModelClose(false);
    if (typeof window.__qbtQ3NasClose === "function") window.__qbtQ3NasClose(false);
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

    const btn = document.getElementById("btnQ3NasV2Tab");
    if (btn) btn.classList.add("active");

    state.open = true;
    const root = ensureRoot();
    root.style.display = "block";
    if (!state.data) loadData();
    else render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function closeQ3Nas(restoreMain) {
    if (!state.open) return;
    state.open = false;
    const root = document.getElementById("qtt-q3nas-v2-root");
    if (root) root.style.display = "none";
    const btn = document.getElementById("btnQ3NasV2Tab");
    if (btn) btn.classList.remove("active");
    if (restoreMain) {
      const mainEl = document.querySelector("main");
      const ctrlEl = document.querySelector(".controls");
      if (mainEl) mainEl.style.display = "";
      if (ctrlEl) ctrlEl.style.display = "";
    }
  }
  window.__qbtQ3NasV2Close = closeQ3Nas;

  function mountTab(forceFallback) {
    if (document.getElementById("btnQ3NasV2Tab")) return true;
    const q3v1Btn = document.getElementById("btnQ3NasTab");
    const tmBtn = q3v1Btn || document.getElementById("btnTempModelTab");
    const rcBtn = document.getElementById("btnRevContTab");
    const c3Btn = document.getElementById("btnC3BacktestTab");
    const btBtn = document.getElementById("btnBacktestTab");
    const subRow = document.querySelector(".v10-nav-secondary");
    const jBtn = document.getElementById("btnJournalTab");
    if (!tmBtn && !forceFallback) return false;
    const targetParent = (tmBtn && tmBtn.parentElement) || (rcBtn && rcBtn.parentElement) || (c3Btn && c3Btn.parentElement) || (btBtn && btBtn.parentElement) || subRow || (jBtn && jBtn.parentElement);
    if (!targetParent) return false;

    const btn = document.createElement("button");
    btn.id = "btnQ3NasV2Tab";
    btn.type = "button";
    btn.title = "Q3 NAS V2 · NY AM Q1+Q3 Live 90m SSMT (NAS_SWP · 1:2 RR)";
    btn.innerHTML = `<svg class="qnav-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/></svg><span>Q3 NAS V2</span>`;

    if (tmBtn && tmBtn.parentElement === targetParent) tmBtn.insertAdjacentElement("afterend", btn);
    else if (rcBtn && rcBtn.parentElement === targetParent) rcBtn.insertAdjacentElement("afterend", btn);
    else if (c3Btn && c3Btn.parentElement === targetParent) c3Btn.insertAdjacentElement("afterend", btn);
    else if (btBtn && btBtn.parentElement === targetParent) btBtn.insertAdjacentElement("afterend", btn);
    else if (jBtn && jBtn.parentElement === targetParent) jBtn.insertAdjacentElement("afterend", btn);
    else targetParent.appendChild(btn);

    btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openQ3Nas(); });
    document.addEventListener("click", (e) => {
      const b = e.target && e.target.closest ? e.target.closest("button") : null;
      if (!b || b.id === "btnQ3NasV2Tab") return;
      if (KNOWN_NAV_IDS.has(b.id)) closeQ3Nas(MAIN_TABS.has(b.id));
    }, true);
    return true;
  }

  let tries = 0;
  const timer = setInterval(() => {
    tries++;
    if (mountTab(tries > 22) || tries > 80) clearInterval(timer);
  }, 150);
  if (document.readyState !== "loading") mountTab(false);
  else document.addEventListener("DOMContentLoaded", () => mountTab(false));

  document.addEventListener("click", (ev) => {
    if (!state.open) return;
    const b = ev.target && ev.target.closest ? ev.target.closest("button") : null;
    if (!b || b.id === "btnQ3NasV2Tab") return;
    if (
      (b.id && (KNOWN_NAV_IDS.has(b.id) || /^btn.*Tab$/i.test(b.id))) ||
      b.classList.contains("v10-nav-btn") ||
      (b.closest && b.closest(".v10-nav-secondary"))
    ) {
      if (typeof window.__qbtQ3NasV2Close === "function") window.__qbtQ3NasV2Close(false);
    }
  });
})();
