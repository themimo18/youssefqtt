(() => {
  "use strict";

  const DATA_URL = "qt-backtest.json";
  const OTHER_VIEWS = [
    "qtt-bias-root", "qtt-q3nas-root", "qtt-tempmodel-root", "qtt-tempmodel-v2-root", "qtt-tempmodel-25-root", "qtt-tempmodel-25-v2-root", "qtt-revcont-root", "qtt-c3-backtest-root", "qtt-4h-backtest-root", "v11JournalView", "v83NewsPlan", "v84LiveFeed",
    "v85ArFeed", "v89CalcView", "v90SmtView", "v12GeoMacro",
    "newsPlanView", "smtView", "calcView", "geoView"
  ];
  const KNOWN_NAV_IDS = new Set([
    "tabDaily", "tabHeatmap", "btnSmtTab", "btnCalcTab",
    "btnJournalTab", "btnNewsPlan", "btnLiveFeed", "btnArFeed",
    "btnGeoMacro", "btnQtBiasTab", "btnQtSignalsTab", "btnC3BacktestTab", "btn4hBacktestTab", "btnRevContTab", "btnTempModelTab", "btnQ3NasTab"
  ]);
  const MAIN_TABS = new Set(["tabDaily", "tabHeatmap"]);

  const state = {
    open: false,
    loading: false,
    data: null,
    error: null,
    period: "FULL",        // FULL | 30D
    group: "ALL",          // ALL | INDEXES | METALS | FX
    asset: "ALL",          // ALL | SPX500 | XAGUSD | NAS100 | US30 | EURUSD | XAUUSD
    session: "ALL",        // ALL | Q2 London | Q3 NY AM
    side: "ALL",           // ALL | LONG | SHORT
    spreadCost: true,      // true = -0.08R realistic Pepperstone cost | false = Gross
    outcome: "ALL",        // ALL | WIN | LOSS | TP2 | TP1 | EOD
    account: 10000,
    riskPct: 1.0,
    compound: false,
    showLimit: 40,
  };

  const esc = (s) => String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const fmtUsd = (n) => {
    const sign = n < 0 ? "-" : "+";
    return sign + "$" + Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
  };
  const fmtBal = (n) => "$" + Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
  const fmtR = (r) => (r > 0 ? `+${r.toFixed(2)}R` : `${r.toFixed(2)}R`);

  function injectStyles() {
    if (document.getElementById("qtt-bt-style")) return;
    const st = document.createElement("style");
    st.id = "qtt-bt-style";
    st.textContent = `
      #qtt-backtest-root {
        display: none; max-width: 1320px; margin: 0 auto;
        padding: 18px 16px 72px; color: #eef2ff; font-family: inherit;
      }
      .qbt-wrap {
        background: radial-gradient(120% 90% at 15% 0%, rgba(157,0,255,.12), transparent 55%),
                    radial-gradient(90% 80% at 85% 0%, rgba(0,255,157,.08), transparent 55%),
                    rgba(10, 14, 22, 0.92);
        border: 1px solid rgba(255,255,255,.09); border-radius: 18px;
        padding: 20px; box-shadow: 0 24px 60px rgba(0,0,0,.45);
      }
      .qbt-head {
        display: flex; flex-wrap: wrap; align-items: flex-start;
        justify-content: space-between; gap: 14px;
        padding-bottom: 16px; border-bottom: 1px solid rgba(255,255,255,.08);
      }
      .qbt-title {
        font-size: 21px; font-weight: 800; letter-spacing: -.01em;
        display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
      }
      .qbt-badge {
        font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 999px;
        background: rgba(157,0,255,.18); border: 1px solid rgba(157,0,255,.5);
        color: #d8a6ff; letter-spacing: .04em; text-transform: uppercase;
      }
      .qbt-sub { font-size: 12.5px; color: rgba(226,232,240,.65); margin-top: 4px; }
      .qbt-period-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .qbt-btn {
        background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.12);
        color: rgba(241,245,249,.82); font-size: 12px; font-weight: 600;
        padding: 7px 12px; border-radius: 9px; cursor: pointer; transition: .16s;
      }
      .qbt-btn:hover { background: rgba(255,255,255,.09); color: #fff; }
      .qbt-btn.active {
        background: linear-gradient(135deg, rgba(0,255,157,.18), rgba(157,0,255,.18));
        border-color: rgba(0,255,157,.55); color: #00ff9d;
      }
      .qbt-btn.warn.active {
        background: rgba(157,0,255,.22); border-color: #9D00FF; color: #e2b8ff;
      }
      .qbt-bar {
        display: flex; flex-wrap: wrap; gap: 10px; align-items: center;
        justify-content: space-between; margin: 14px 0 14px;
        padding: 12px 14px; border-radius: 12px;
        background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.07);
      }
      .qbt-filters { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
      .qbt-sep { width: 1px; height: 22px; background: rgba(255,255,255,.1); margin: 0 4px; }
      .qbt-sim {
        display: flex; flex-wrap: wrap; gap: 10px; align-items: center;
        font-size: 12px; color: rgba(226,232,240,.75);
      }
      .qbt-sim label { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; }
      .qbt-input {
        background: rgba(5,8,15,.85); border: 1px solid rgba(255,255,255,.15);
        color: #fff; border-radius: 7px; padding: 5px 8px; font-size: 12px;
        width: 82px; font-variant-numeric: tabular-nums;
      }
      .qbt-input.sm { width: 60px; }
      .qbt-note {
        font-size: 11px; color: rgba(226,232,240,.5); padding: 4px 9px;
        border: 1px dashed rgba(255,255,255,.14); border-radius: 8px;
      }
      .qbt-kpis {
        display: grid; grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 12px; margin-bottom: 16px;
      }
      @media (max-width: 900px) { .qbt-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      @media (max-width: 520px) { .qbt-kpis { grid-template-columns: 1fr; } }
      .qbt-kpi {
        background: rgba(15, 20, 32, .85); border: 1px solid rgba(255,255,255,.08);
        border-radius: 14px; padding: 14px 16px;
      }
      .qbt-kpi-lbl { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: rgba(226,232,240,.58); }
      .qbt-kpi-val { font-size: 26px; font-weight: 800; margin-top: 4px; font-variant-numeric: tabular-nums; }
      .qbt-kpi-sub { font-size: 12px; color: rgba(226,232,240,.68); margin-top: 4px; font-variant-numeric: tabular-nums; }
      .qbt-pos { color: #00ff9d; }
      .qbt-neg { color: #ff5c7c; }
      .qbt-neu { color: #e2e8f0; }
      .qbt-card {
        background: rgba(15, 20, 32, .82); border: 1px solid rgba(255,255,255,.08);
        border-radius: 14px; padding: 16px; margin-bottom: 16px;
      }
      .qbt-card-head {
        display: flex; align-items: center; justify-content: space-between;
        gap: 10px; margin-bottom: 12px; flex-wrap: wrap;
      }
      .qbt-card-title { font-size: 14px; font-weight: 700; color: #f8fafc; }
      .qbt-card-meta { font-size: 11.5px; color: rgba(226,232,240,.58); }
      .qbt-chart-wrap { position: relative; width: 100%; height: 250px; }
      .qbt-chart-svg { width: 100%; height: 100%; display: block; overflow: visible; }
      .qbt-tip {
        position: absolute; pointer-events: none; display: none;
        background: rgba(8, 12, 20, .96); border: 1px solid rgba(0,255,157,.45);
        border-radius: 10px; padding: 8px 11px; font-size: 11.5px; line-height: 1.45;
        box-shadow: 0 10px 28px rgba(0,0,0,.55); z-index: 20; white-space: nowrap;
      }
      .qbt-grid2 {
        display: grid; grid-template-columns: 1.25fr 1fr; gap: 14px; margin-bottom: 16px;
      }
      @media (max-width: 920px) { .qbt-grid2 { grid-template-columns: 1fr; } }
      .qbt-tbl-wrap { width: 100%; overflow-x: auto; }
      .qbt-tbl { width: 100%; border-collapse: collapse; font-size: 12px; font-variant-numeric: tabular-nums; }
      .qbt-tbl th {
        text-align: left; padding: 8px 10px; font-size: 10.5px;
        text-transform: uppercase; letter-spacing: .05em;
        color: rgba(226,232,240,.55); border-bottom: 1px solid rgba(255,255,255,.08);
        white-space: nowrap;
      }
      .qbt-tbl td { padding: 9px 10px; border-bottom: 1px solid rgba(255,255,255,.05); white-space: nowrap; }
      .qbt-tbl tr.clickable { cursor: pointer; }
      .qbt-tbl tr.clickable:hover td { background: rgba(157,0,255,.10); }
      .qbt-tbl tr.selected td { background: rgba(0,255,157,.09); }
      .qbt-tbl td.wrap { white-space: normal; min-width: 220px; color: rgba(226,232,240,.72); font-size: 11.5px; }
      .qbt-pill {
        display: inline-block; padding: 2px 8px; border-radius: 6px;
        font-size: 11px; font-weight: 700; letter-spacing: .02em;
      }
      .qbt-pill.long { background: rgba(0,255,157,.14); color: #00ff9d; border: 1px solid rgba(0,255,157,.35); }
      .qbt-pill.short { background: rgba(255,92,124,.14); color: #ff6b8a; border: 1px solid rgba(255,92,124,.35); }
      .qbt-pill.win { background: rgba(0,255,157,.16); color: #00ff9d; }
      .qbt-pill.loss { background: rgba(255,92,124,.16); color: #ff6b8a; }
      .qbt-pill.be { background: rgba(148,163,184,.16); color: #cbd5e1; }
      .qbt-bar-mini {
        width: 66px; height: 6px; border-radius: 99px; background: rgba(255,255,255,.08);
        overflow: hidden; display: inline-block; vertical-align: middle; margin-left: 6px;
      }
      .qbt-bar-fill { height: 100%; border-radius: 99px; }
      .qbt-empty { text-align: center; padding: 38px 16px; color: rgba(226,232,240,.6); font-size: 13px; }
      .qbt-more { display: block; margin: 14px auto 0; padding: 8px 18px; }
      .v10-nav-secondary > #btnBacktestTab.active {
        background: linear-gradient(135deg, rgba(157,0,255,.28), rgba(0,255,157,.20)) !important;
        border-color: rgba(0,255,157,.55) !important;
        color: #00ff9d !important;
      }
    `;
    document.head.appendChild(st);
  }

  function ensureRoot() {
    let root = document.getElementById("qtt-backtest-root");
    if (root) return root;
    root = document.createElement("div");
    root.id = "qtt-backtest-root";
    const biasRoot = document.getElementById("qtt-bias-root");
    const jView = document.getElementById("v11JournalView");
    const mainEl = document.querySelector("main");
    if (biasRoot && biasRoot.parentNode) biasRoot.parentNode.insertBefore(root, biasRoot.nextSibling);
    else if (jView && jView.parentNode) jView.parentNode.insertBefore(root, jView.nextSibling);
    else if (mainEl && mainEl.parentNode) mainEl.parentNode.insertBefore(root, mainEl);
    else document.body.appendChild(root);
    return root;
  }

  function getCostR() {
    if (!state.spreadCost) return 0.0;
    const def = (state.data && typeof state.data.default_cost_r === "number") ? state.data.default_cost_r : 0.08;
    return def;
  }

  function getFilteredTrades() {
    const all = (state.data && Array.isArray(state.data.trades)) ? state.data.trades : [];
    const closed = all.filter(t => t.status !== "ACTIVE");
    const chrono = closed.slice().sort((a, b) => (a.entry_ts || 0) - (b.entry_ts || 0));

    let maxTs = 0;
    for (const t of chrono) if ((t.entry_ts || 0) > maxTs) maxTs = t.entry_ts || 0;
    const cutoff30 = maxTs - 30 * 86400;

    return chrono.filter(t => {
      if (state.period === "30D" && (t.entry_ts || 0) < cutoff30) return false;
      if (state.group !== "ALL" && t.group !== state.group) return false;
      if (state.asset !== "ALL" && t.asset !== state.asset) return false;
      if (state.session !== "ALL" && t.ny_session !== state.session) return false;
      if (state.side !== "ALL" && t.side !== state.side) return false;
      return true;
    });
  }

  function computeMetrics(trades) {
    const acc0 = Math.max(100, Number(state.account) || 10000);
    const riskP = Math.max(0.1, Math.min(20, Number(state.riskPct) || 1.0)) / 100;
    const cost = getCostR();

    let cumR = 0, peakR = 0, maxDdR = 0;
    let bal = acc0, peakBal = acc0, maxDdUsd = 0, maxDdPct = 0;
    let wins = 0, losses = 0, be = 0, grossW = 0, grossL = 0;
    let curW = 0, maxW = 0, curL = 0, maxL = 0;

    const points = [{ idx: 0, label: "Start", asset: "START", side: "", r: 0, cumR: 0, bal: acc0, pnl: 0 }];
    const enriched = [];

    for (let i = 0; i < trades.length; i++) {
      const t = trades[i];
      const r = Math.round(((Number(t.r_val) || 0) - cost) * 100) / 100;
      const riskUsd = (state.compound ? bal : acc0) * riskP;
      const pnl = r * riskUsd;
      bal += pnl;
      cumR = Math.round((cumR + r) * 100) / 100;

      if (r > 0) { wins++; grossW += r; curW++; curL = 0; if (curW > maxW) maxW = curW; }
      else if (r < 0) { losses++; grossL += Math.abs(r); curL++; curW = 0; if (curL > maxL) maxL = curL; }
      else { be++; curW = 0; curL = 0; }

      if (cumR > peakR) peakR = cumR;
      const ddR = peakR - cumR;
      if (ddR > maxDdR) maxDdR = ddR;

      if (bal > peakBal) peakBal = bal;
      const ddUsd = peakBal - bal;
      if (ddUsd > maxDdUsd) maxDdUsd = ddUsd;
      const ddPct = peakBal > 0 ? (ddUsd / peakBal) * 100 : 0;
      if (ddPct > maxDdPct) maxDdPct = ddPct;

      points.push({
        idx: i + 1, label: t.entry_time || "", asset: t.asset, side: t.side,
        tf: String(t.timeframe || "").split(" ")[0], status: t.status,
        r, cumR, bal, pnl,
      });
      enriched.push({ ...t, netR: r, simPnl: pnl, simBal: bal, cumR });
    }

    const n = trades.length;
    const wr = n ? (wins / n) * 100 : 0;
    const pf = grossL > 0 ? (grossW / grossL) : (grossW > 0 ? 99 : 0);
    const avgR = n ? cumR / n : 0;
    const netUsd = bal - acc0;
    const roiPct = (netUsd / acc0) * 100;
    const rToDd = maxDdR > 0 ? (cumR / maxDdR) : cumR;

    return {
      n, wins, losses, be, wr, pf, avgR, rToDd,
      totalR: cumR, maxDdR: -maxDdR,
      acc0, bal, netUsd, roiPct, maxDdUsd: -maxDdUsd, maxDdPct: -maxDdPct,
      maxW, maxL, points, enriched
    };
  }

  function groupStats(trades, keyFn, order) {
    const cost = getCostR();
    const map = {};
    for (const t of trades) {
      const k = keyFn(t);
      if (!map[k]) map[k] = [];
      map[k].push(t);
    }
    const keys = order ? order : Object.keys(map);
    return keys.map(k => {
      const arr = map[k] || [];
      let w = 0, l = 0, r = 0, gw = 0, gl = 0;
      for (const x of arr) {
        const rv = Math.round(((Number(x.r_val) || 0) - cost) * 100) / 100;
        r += rv;
        if (rv > 0) { w++; gw += rv; }
        else if (rv < 0) { l++; gl += Math.abs(rv); }
      }
      const wr = arr.length ? (w / arr.length) * 100 : 0;
      const pf = gl > 0 ? gw / gl : (gw > 0 ? 99 : 0);
      return { key: k, n: arr.length, w, l, wr, r: Math.round(r * 100) / 100, pf };
    });
  }

  function buildEquitySvg(points, totalR) {
    if (!points || points.length < 2) {
      return `<div class="qbt-empty">No closed trades match the current filters.</div>`;
    }
    const W = 960, H = 230, padL = 54, padR = 16, padT = 16, padB = 26;
    const cw = W - padL - padR, ch = H - padT - padB;
    const vals = points.map(p => p.cumR);
    let minV = Math.min(0, ...vals), maxV = Math.max(0, ...vals);
    if (maxV - minV < 1) { maxV += 1; minV -= 1; }
    const padY = (maxV - minV) * 0.10;
    minV -= padY; maxV += padY;

    const xOf = (i) => padL + (i / (points.length - 1)) * cw;
    const yOf = (v) => padT + ((maxV - v) / (maxV - minV)) * ch;

    const isPos = totalR >= 0;
    const stroke = isPos ? "#00ff9d" : "#ff5c7c";
    const fillId = isPos ? "qbtGradPos" : "qbtGradNeg";

    const dLine = points.map((p, i) => `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(p.cumR).toFixed(1)}`).join(" ");
    const yZero = yOf(0);
    const dArea = `${dLine} L${xOf(points.length - 1).toFixed(1)},${(padT + ch).toFixed(1)} L${padL},${(padT + ch).toFixed(1)} Z`;

    const ticks = 4;
    let gridHtml = "";
    for (let i = 0; i <= ticks; i++) {
      const v = minV + ((maxV - minV) * i) / ticks;
      const y = yOf(v);
      gridHtml += `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.06)" stroke-dasharray="3 4"/>
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="rgba(226,232,240,0.52)" font-size="11">${v >= 0 ? "+" : ""}${v.toFixed(0)}R</text>
      `;
    }

    const lastP = points[points.length - 1];
    return `
      <div class="qbt-chart-wrap" id="qbt-chart-wrap">
        <svg class="qbt-chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" id="qbt-eq-svg">
          <defs>
            <linearGradient id="qbtGradPos" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#00ff9d" stop-opacity="0.30"/>
              <stop offset="100%" stop-color="#00ff9d" stop-opacity="0.00"/>
            </linearGradient>
            <linearGradient id="qbtGradNeg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#ff5c7c" stop-opacity="0.28"/>
              <stop offset="100%" stop-color="#ff5c7c" stop-opacity="0.00"/>
            </linearGradient>
          </defs>
          ${gridHtml}
          <line x1="${padL}" y1="${yZero.toFixed(1)}" x2="${W - padR}" y2="${yZero.toFixed(1)}" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
          <path d="${dArea}" fill="url(#${fillId})"/>
          <path d="${dLine}" fill="none" stroke="${stroke}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
          <circle cx="${xOf(points.length - 1).toFixed(1)}" cy="${yOf(lastP.cumR).toFixed(1)}" r="4.5" fill="${stroke}" stroke="#0a0e16" stroke-width="2"/>
          <line id="qbt-hover-line" x1="0" y1="${padT}" x2="0" y2="${padT + ch}" stroke="rgba(157,0,255,0.65)" stroke-width="1.2" stroke-dasharray="3 3" style="display:none"/>
          <circle id="qbt-hover-dot" cx="0" cy="0" r="5" fill="#9D00FF" stroke="#fff" stroke-width="1.5" style="display:none"/>
        </svg>
        <div class="qbt-tip" id="qbt-tip"></div>
      </div>
    `;
  }

  function wireChartHover(points) {
    const wrap = document.getElementById("qbt-chart-wrap");
    const svg = document.getElementById("qbt-eq-svg");
    const tip = document.getElementById("qbt-tip");
    const hLine = document.getElementById("qbt-hover-line");
    const hDot = document.getElementById("qbt-hover-dot");
    if (!wrap || !svg || !tip || !points || points.length < 2) return;

    const W = 960, H = 230, padL = 54, padR = 16, padT = 16, padB = 26;
    const cw = W - padL - padR, ch = H - padT - padB;
    const vals = points.map(p => p.cumR);
    let minV = Math.min(0, ...vals), maxV = Math.max(0, ...vals);
    if (maxV - minV < 1) { maxV += 1; minV -= 1; }
    const padY = (maxV - minV) * 0.10;
    minV -= padY; maxV += padY;
    const xOf = (i) => padL + (i / (points.length - 1)) * cw;
    const yOf = (v) => padT + ((maxV - v) / (maxV - minV)) * ch;

    wrap.addEventListener("mousemove", (e) => {
      const rect = wrap.getBoundingClientRect();
      const relX = ((e.clientX - rect.left) / rect.width) * W;
      const ratio = Math.max(0, Math.min(1, (relX - padL) / cw));
      const idx = Math.round(ratio * (points.length - 1));
      const p = points[idx];
      if (!p) return;

      const cx = xOf(idx), cy = yOf(p.cumR);
      hLine.setAttribute("x1", cx.toFixed(1));
      hLine.setAttribute("x2", cx.toFixed(1));
      hLine.style.display = "";
      hDot.setAttribute("cx", cx.toFixed(1));
      hDot.setAttribute("cy", cy.toFixed(1));
      hDot.style.display = "";

      const rCls = p.r > 0 ? "qbt-pos" : (p.r < 0 ? "qbt-neg" : "qbt-neu");
      tip.innerHTML = idx === 0
        ? `<b>Start Balance</b><br>0.00R · ${fmtBal(p.bal)}`
        : `<b>#${idx} · ${esc(p.asset)} ${esc(p.side)} (${esc(p.tf)})</b><br>`
          + `<span style="color:rgba(226,232,240,.65)">${esc(p.label)} · ${esc(p.status)}</span><br>`
          + `Trade: <b class="${rCls}">${fmtR(p.r)}</b> (${fmtUsd(p.pnl)})<br>`
          + `Equity: <b>${fmtR(p.cumR)}</b> · <b>${fmtBal(p.bal)}</b>`;
      tip.style.display = "block";
      const tx = Math.min(rect.width - tip.offsetWidth - 8, Math.max(8, (e.clientX - rect.left) + 14));
      const ty = Math.max(8, (e.clientY - rect.top) - 64);
      tip.style.left = tx + "px";
      tip.style.top = ty + "px";
    });
    wrap.addEventListener("mouseleave", () => {
      tip.style.display = "none";
      hLine.style.display = "none";
      hDot.style.display = "none";
    });
  }

  function render() {
    const root = ensureRoot();
    if (!state.open) return;

    if (state.loading && !state.data) {
      root.innerHTML = `<div class="qbt-wrap"><div class="qbt-empty">Loading Pepperstone v9.4 Pure 1H backtest data...</div></div>`;
      return;
    }
    if (state.error && !state.data) {
      root.innerHTML = `<div class="qbt-wrap"><div class="qbt-empty">Could not load qt-backtest.json (${esc(state.error)}).</div></div>`;
      return;
    }

    const periodInfo = (state.data && state.data.period) || {};
    const filtered = getFilteredTrades();
    const m = computeMetrics(filtered);

    const byAsset = groupStats(filtered, t => t.asset, ["SPX500", "XAGUSD", "NAS100", "US30", "EURUSD", "XAUUSD"]);
    const bySession = groupStats(filtered, t => t.ny_session, ["Q3 NY AM", "Q2 London"]);
    const bySide = groupStats(filtered, t => t.side, ["LONG", "SHORT"]);

    const logRows = m.enriched.slice().reverse().filter(t => {
      if (state.outcome === "WIN") return t.netR > 0;
      if (state.outcome === "LOSS") return t.netR < 0;
      if (state.outcome === "TP2") return t.status === "TP2 HIT";
      if (state.outcome === "TP1") return t.status === "TP1 HIT";
      if (state.outcome === "EOD") return t.status === "EOD CLOSE";
      return true;
    });
    const visibleLog = logRows.slice(0, state.showLimit);

    const assetChips = ["ALL", "SPX500", "XAGUSD", "NAS100", "US30", "EURUSD", "XAUUSD"];
    const totalCls = m.totalR >= 0 ? "qbt-pos" : "qbt-neg";
    const pfCls = m.pf >= 1.5 ? "qbt-pos" : (m.pf >= 1.0 ? "qbt-neu" : "qbt-neg");
    const modeTag = state.spreadCost ? "Net (-0.08R)" : "Gross (0R)";

    root.innerHTML = `
      <div class="qbt-wrap">
        <div class="qbt-head">
          <div>
            <div class="qbt-title">
              <span>YoussefQTt Backtest</span>
              <span class="qbt-badge">v9.4 Pure 1H · Pepperstone Replay</span>
            </div>
            <div class="qbt-sub">
              AM Trades Pre-Day + 7H Profile + ADR · Pure 1H C2 CISD + 6H/90m SSMT · London & NY AM · GroupCap · -2R Daily Cap
              ${periodInfo.start ? ` · <b>${esc(periodInfo.start)} → ${esc(periodInfo.end)}</b> (~${esc(periodInfo.days)}d)` : ""}
            </div>
          </div>
          <div class="qbt-period-row">
            <button type="button" class="qbt-btn ${state.period === "FULL" ? "active" : ""}" data-period="FULL">Full (${esc(periodInfo.days || 65)}d)</button>
            <button type="button" class="qbt-btn ${state.period === "30D" ? "active" : ""}" data-period="30D">Last 30 Days (1M)</button>
            <button type="button" class="qbt-btn warn ${state.spreadCost ? "active" : ""}" id="qbt-spread">${state.spreadCost ? "✓ Spread -0.08R (Net)" : "Spread 0R (Gross)"}</button>
            <button type="button" class="qbt-btn" id="qbt-reset">Reset</button>
          </div>
        </div>

        <div class="qbt-bar">
          <div class="qbt-filters">
            ${["ALL", "INDEXES", "METALS", "FX"].map(g =>
              `<button type="button" class="qbt-btn ${state.group === g && state.asset === "ALL" ? "active" : ""}" data-group="${g}">${g === "ALL" ? "All Markets" : g}</button>`
            ).join("")}
            <span class="qbt-sep"></span>
            ${["ALL", "Q2 London", "Q3 NY AM"].map(s =>
              `<button type="button" class="qbt-btn ${state.session === s ? "active" : ""}" data-sess="${s}">${s === "ALL" ? "All Sessions" : s.replace(/^Q\d\s/, "")}</button>`
            ).join("")}
            <span class="qbt-sep"></span>
            ${["ALL", "LONG", "SHORT"].map(sd =>
              `<button type="button" class="qbt-btn ${state.side === sd ? "active" : ""}" data-side="${sd}">${sd === "ALL" ? "Long + Short" : sd}</button>`
            ).join("")}
          </div>

          <div class="qbt-sim">
            <label>Account $<input type="number" class="qbt-input" id="qbt-acc" min="100" step="1000" value="${state.account}"></label>
            <label>Risk %<input type="number" class="qbt-input sm" id="qbt-risk" min="0.1" max="10" step="0.25" value="${state.riskPct}"></label>
            <button type="button" class="qbt-btn ${state.compound ? "active" : ""}" id="qbt-comp">${state.compound ? "Compounding ON" : "Fixed Risk"}</button>
          </div>
        </div>

        <div class="qbt-filters" style="margin-bottom:14px;">
          ${assetChips.map(a =>
            `<button type="button" class="qbt-btn ${state.asset === a ? "active" : ""}" data-asset="${a}">${a === "ALL" ? "All 6 Traded Pairs" : a}</button>`
          ).join("")}
          <span class="qbt-note">GBPUSD: SSMT-Only Filter</span>
        </div>

        <div class="qbt-kpis">
          <div class="qbt-kpi">
            <div class="qbt-kpi-lbl">Return · ${modeTag}</div>
            <div class="qbt-kpi-val ${totalCls}">${fmtR(m.totalR)}</div>
            <div class="qbt-kpi-sub">${fmtUsd(m.netUsd)} (${m.roiPct >= 0 ? "+" : ""}${m.roiPct.toFixed(1)}%) · Bal <b>${fmtBal(m.bal)}</b></div>
          </div>
          <div class="qbt-kpi">
            <div class="qbt-kpi-lbl">Win Rate · Expectancy</div>
            <div class="qbt-kpi-val ${m.wr >= 45 ? "qbt-pos" : "qbt-neu"}">${m.wr.toFixed(1)}%</div>
            <div class="qbt-kpi-sub">${m.n} trades · <b>${m.wins}W</b> - ${m.losses}L · Avg ${fmtR(m.avgR)}</div>
          </div>
          <div class="qbt-kpi">
            <div class="qbt-kpi-lbl">Profit Factor · R/DD</div>
            <div class="qbt-kpi-val ${pfCls}">${m.pf.toFixed(2)}</div>
            <div class="qbt-kpi-sub">Return/DD: <b>${m.rToDd.toFixed(2)}x</b> · Streaks ${m.maxW}W / ${m.maxL}L</div>
          </div>
          <div class="qbt-kpi">
            <div class="qbt-kpi-lbl">Max Drawdown</div>
            <div class="qbt-kpi-val qbt-neg">${m.maxDdR.toFixed(2)}R</div>
            <div class="qbt-kpi-sub">${fmtUsd(m.maxDdUsd)} (${m.maxDdPct.toFixed(1)}% peak-to-valley)</div>
          </div>
        </div>

        <div class="qbt-card">
          <div class="qbt-card-head">
            <div class="qbt-card-title">Equity Curve · Cumulative R (${modeTag})</div>
            <div class="qbt-card-meta">${m.n} closed 1H trades · Hover chart for trade details</div>
          </div>
          ${buildEquitySvg(m.points, m.totalR)}
        </div>

        <div class="qbt-grid2">
          <div class="qbt-card" style="margin-bottom:0">
            <div class="qbt-card-head">
              <div class="qbt-card-title">Performance by Asset (${modeTag})</div>
              <div class="qbt-card-meta">Click any row to filter</div>
            </div>
            <div class="qbt-tbl-wrap">
              <table class="qbt-tbl">
                <thead><tr><th>Asset</th><th>Trades</th><th>W-L</th><th>Win Rate</th><th>Total R</th><th>PF</th></tr></thead>
                <tbody>
                  ${byAsset.map(x => `
                    <tr class="clickable ${state.asset === x.key ? "selected" : ""}" data-row-asset="${x.key}">
                      <td><b>${x.key}</b></td>
                      <td>${x.n}</td>
                      <td>${x.w}W-${x.l}L</td>
                      <td>${x.wr.toFixed(1)}%<span class="qbt-bar-mini"><span class="qbt-bar-fill" style="width:${Math.min(100, x.wr)}%;background:${x.r >= 0 ? "#00ff9d" : "#ff5c7c"}"></span></span></td>
                      <td class="${x.r >= 0 ? "qbt-pos" : "qbt-neg"}"><b>${fmtR(x.r)}</b></td>
                      <td>${x.pf.toFixed(2)}</td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          </div>

          <div class="qbt-card" style="margin-bottom:0">
            <div class="qbt-card-head">
              <div class="qbt-card-title">Session & Direction Breakdown (${modeTag})</div>
              <div class="qbt-card-meta">Click to filter</div>
            </div>
            <div class="qbt-tbl-wrap">
              <table class="qbt-tbl">
                <thead><tr><th>Session / Side</th><th>Trades</th><th>W-L</th><th>Win Rate</th><th>Total R</th></tr></thead>
                <tbody>
                  ${bySession.map(x => `
                    <tr class="clickable ${state.session === x.key ? "selected" : ""}" data-row-sess="${x.key}">
                      <td><b>${x.key}</b></td>
                      <td>${x.n}</td>
                      <td>${x.w}W-${x.l}L</td>
                      <td>${x.wr.toFixed(1)}%</td>
                      <td class="${x.r >= 0 ? "qbt-pos" : "qbt-neg"}"><b>${fmtR(x.r)}</b></td>
                    </tr>
                  `).join("")}
                  <tr><td colspan="5" style="padding:4px 0;border-bottom:1px solid rgba(255,255,255,.12)"></td></tr>
                  ${bySide.map(x => `
                    <tr class="clickable ${state.side === x.key ? "selected" : ""}" data-row-side="${x.key}">
                      <td><span class="qbt-pill ${x.key === "LONG" ? "long" : "short"}">${x.key}</span></td>
                      <td>${x.n}</td>
                      <td>${x.w}W-${x.l}L</td>
                      <td>${x.wr.toFixed(1)}%</td>
                      <td class="${x.r >= 0 ? "qbt-pos" : "qbt-neg"}"><b>${fmtR(x.r)}</b></td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="qbt-card" style="margin-top:16px;margin-bottom:0">
          <div class="qbt-card-head">
            <div class="qbt-card-title">Verified v9.4 Trade Log (${logRows.length})</div>
            <div class="qbt-filters">
              ${[["ALL","All"],["WIN","Wins"],["LOSS","Losses"],["TP2","TP2 (+2.5R)"],["TP1","TP1 (+1.5R)"],["EOD","EOD"]].map(([k, lbl]) =>
                `<button type="button" class="qbt-btn ${state.outcome === k ? "active" : ""}" data-out="${k}">${lbl}</button>`
              ).join("")}
            </div>
          </div>
          <div class="qbt-tbl-wrap">
            ${visibleLog.length ? `
              <table class="qbt-tbl">
                <thead>
                  <tr>
                    <th>Entry (NY)</th><th>Asset</th><th>Side</th>
                    <th>Entry / SL / TP2</th><th>Result (${state.spreadCost ? "Net" : "Gross"})</th><th>Sim PnL</th><th>AM Daily Bias & QT Rationale</th>
                  </tr>
                </thead>
                <tbody>
                  ${visibleLog.map(t => {
                    const resCls = t.netR > 0 ? "win" : (t.netR < 0 ? "loss" : "be");
                    const pnlCls = t.simPnl > 0 ? "qbt-pos" : (t.simPnl < 0 ? "qbt-neg" : "qbt-neu");
                    return `
                      <tr>
                        <td>${esc(t.entry_time)}</td>
                        <td><b>${esc(t.asset)}</b></td>
                        <td><span class="qbt-pill ${t.side === "LONG" ? "long" : "short"}">${esc(t.side)}</span></td>
                        <td>${esc(t.entry_zone)} <span style="opacity:.45">/</span> ${esc(t.stop_level)} <span style="opacity:.45">/</span> ${esc(t.target_2)}</td>
                        <td><span class="qbt-pill ${resCls}">${esc(t.status)} (${fmtR(t.netR)})</span></td>
                        <td class="${pnlCls}"><b>${fmtUsd(t.simPnl)}</b></td>
                        <td class="wrap"><span style="color:#d8a6ff">${esc(t.bias_mode || "")}</span> · ${esc(t.rationale || "")}</td>
                      </tr>
                    `;
                  }).join("")}
                </tbody>
              </table>
              ${logRows.length > state.showLimit
                ? `<button type="button" class="qbt-btn qbt-more" id="qbt-more">Show More (${logRows.length - state.showLimit} remaining)</button>`
                : ""}
            ` : `<div class="qbt-empty">No trades match this filter.</div>`}
          </div>
        </div>
      </div>
    `;

    wireChartHover(m.points);
    wireControls(root);
  }

  function wireControls(root) {
    root.querySelectorAll("[data-period]").forEach(b => b.addEventListener("click", () => {
      state.period = b.dataset.period; state.showLimit = 40; render();
    }));
    root.querySelectorAll("[data-group]").forEach(b => b.addEventListener("click", () => {
      state.group = b.dataset.group; state.asset = "ALL"; state.showLimit = 40; render();
    }));
    root.querySelectorAll("[data-asset]").forEach(b => b.addEventListener("click", () => {
      state.asset = b.dataset.asset;
      if (state.asset !== "ALL") state.group = "ALL";
      state.showLimit = 40; render();
    }));
    root.querySelectorAll("[data-sess]").forEach(b => b.addEventListener("click", () => {
      state.session = b.dataset.sess; state.showLimit = 40; render();
    }));
    root.querySelectorAll("[data-side]").forEach(b => b.addEventListener("click", () => {
      state.side = b.dataset.side; state.showLimit = 40; render();
    }));
    root.querySelectorAll("[data-out]").forEach(b => b.addEventListener("click", () => {
      state.outcome = b.dataset.out; state.showLimit = 40; render();
    }));
    root.querySelectorAll("[data-row-asset]").forEach(r => r.addEventListener("click", () => {
      const k = r.dataset.rowAsset;
      state.asset = (state.asset === k) ? "ALL" : k;
      state.group = "ALL"; render();
    }));
    root.querySelectorAll("[data-row-sess]").forEach(r => r.addEventListener("click", () => {
      const k = r.dataset.rowSess;
      state.session = (state.session === k) ? "ALL" : k; render();
    }));
    root.querySelectorAll("[data-row-side]").forEach(r => r.addEventListener("click", () => {
      const k = r.dataset.rowSide;
      state.side = (state.side === k) ? "ALL" : k; render();
    }));

    const spBtn = document.getElementById("qbt-spread");
    if (spBtn) spBtn.addEventListener("click", () => { state.spreadCost = !state.spreadCost; render(); });
    const resetBtn = document.getElementById("qbt-reset");
    if (resetBtn) resetBtn.addEventListener("click", () => {
      Object.assign(state, { period: "FULL", group: "ALL", asset: "ALL", session: "ALL", side: "ALL", spreadCost: true, outcome: "ALL", showLimit: 40 });
      render();
    });
    const compBtn = document.getElementById("qbt-comp");
    if (compBtn) compBtn.addEventListener("click", () => { state.compound = !state.compound; render(); });

    const accEl = document.getElementById("qbt-acc");
    if (accEl) accEl.addEventListener("change", () => { state.account = Math.max(100, Number(accEl.value) || 10000); render(); });
    const riskEl = document.getElementById("qbt-risk");
    if (riskEl) riskEl.addEventListener("change", () => { state.riskPct = Math.max(0.1, Math.min(10, Number(riskEl.value) || 1)); render(); });

    const moreBtn = document.getElementById("qbt-more");
    if (moreBtn) moreBtn.addEventListener("click", () => { state.showLimit += 60; render(); });
  }

  async function loadData(force = false) {
    if (state.data && !force) return;
    state.loading = true;
    state.error = null;
    render();
    try {
      const res = await fetch(`${DATA_URL}?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.data = await res.json();
    } catch (e) {
      state.error = e.message || String(e);
    } finally {
      state.loading = false;
      render();
    }
  }

  function openBacktest() {
    injectStyles();
    const root = ensureRoot();
    state.open = true;

    if (typeof window.__qtbClose === "function") {
      try { window.__qtbClose(false); } catch {}
    }
    OTHER_VIEWS.forEach(id => {
      const el = document.getElementById(id);
      if (el) { el.classList.remove("open"); el.style.display = "none"; }
    });
    const mainEl = document.querySelector("main");
    const ctrlEl = document.querySelector(".controls");
    if (mainEl) mainEl.style.display = "none";
    if (ctrlEl) ctrlEl.style.display = "none";

    document.querySelectorAll(".v10-nav-primary button, .v10-nav-secondary button, .page-tab").forEach(b => b.classList.remove("active"));
    const btBtn = document.getElementById("btnBacktestTab");
    if (btBtn) btBtn.classList.add("active");

    root.style.display = "block";
    render();
    loadData();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function closeBacktest(restoreMain) {
    if (!state.open) return;
    state.open = false;
    const root = document.getElementById("qtt-backtest-root");
    if (root) root.style.display = "none";
    const btBtn = document.getElementById("btnBacktestTab");
    if (btBtn) btBtn.classList.remove("active");
    if (restoreMain) {
      const mainEl = document.querySelector("main");
      const ctrlEl = document.querySelector(".controls");
      if (mainEl) mainEl.style.display = "";
      if (ctrlEl) ctrlEl.style.display = "";
    }
  }
  window.__qbtClose = closeBacktest;

  function mountTab() {
    if (document.getElementById("btnBacktestTab")) return true;
    const subRow = document.querySelector(".v10-nav-secondary");
    const jBtn = document.getElementById("btnJournalTab");
    const sigBtn = document.getElementById("btnQtSignalsTab");
    const targetParent = subRow || (jBtn && jBtn.parentElement) || (sigBtn && sigBtn.parentElement);
    if (!targetParent) return false;

    const btn = document.createElement("button");
    btn.id = "btnBacktestTab";
    btn.type = "button";
    btn.title = "YoussefQTt v9.4 Pure 1H Backtest · Pepperstone Replay";
    btn.innerHTML = `<svg class="qnav-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 6-7"/></svg><span>BACKTEST</span>`;

    if (jBtn && jBtn.parentElement === targetParent) jBtn.insertAdjacentElement("afterend", btn);
    else targetParent.appendChild(btn);

    btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openBacktest(); });
    document.addEventListener("click", (e) => {
      const b = e.target && e.target.closest ? e.target.closest("button") : null;
      if (!b || b.id === "btnBacktestTab") return;
      if (KNOWN_NAV_IDS.has(b.id)) closeBacktest(MAIN_TABS.has(b.id));
    }, true);

    return true;
  }

  let tries = 0;
  const timer = setInterval(() => {
    tries++;
    if (mountTab() || tries > 50) clearInterval(timer);
  }, 150);
  if (document.readyState !== "loading") mountTab();
  else document.addEventListener("DOMContentLoaded", mountTab);
})();
