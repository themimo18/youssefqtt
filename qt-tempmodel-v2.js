(() => {
  "use strict";

  const DATA_URL = "qt-tempmodel-v2.json";
  const OTHER_VIEWS = [
    "qtt-bias-root", "qtt-q3nas-root", "qtt-backtest-root", "qtt-4h-backtest-root",
    "qtt-c3-backtest-root", "qtt-revcont-root", "qtt-tempmodel-root",
    "qtt-gold-bt-root", "qtt-abdov1-root",
    "v11JournalView", "v83NewsPlan", "v84LiveFeed", "v85ArFeed",
    "v89CalcView", "v90SmtView", "v12GeoMacro",
    "newsPlanView", "newsPlanOverlay", "smtView", "calcView", "geoView"
  ];
  const MAIN_TABS = new Set(["tabDaily", "tabHeatmap"]);
  const YEARS = ["2022", "2023", "2024", "2025", "2026"];
  const MONTHS = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];

  const state = {
    open: false,
    loading: false,
    data: null,
    error: null,
    rrMode: "3R",      // 3R (TempModel V2 Default) | 2R
    costMode: "REAL",  // REAL | GROSS | STRESS
    period: "ALL",     // ALL | 6M | 2M | 2026..2022
    ym: "ALL",
    legFilter: "ALL",  // ALL | CONT | REV_SN
    side: "ALL",       // ALL | LONG | SHORT
    clsType: "ALL",    // ALL | CLS_IN | CLS_OUT
    depth06: "GE40",   // ALL | GE40 | GE50 | GE60 | W40
    account: 100000,
    riskPct: 0.5,
    compound: false,
    showLimit: 60,
  };

  const esc = (s) => String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const activeVariant = () => (state.data && state.data.variants && state.data.variants[state.rrMode]) || null;
  const tradeR = (t) => (state.costMode === "GROSS" ? t.raw_r : state.costMode === "STRESS" ? t.stress_r : t.net_r);
  const fmtR = (v) => `${v >= 0 ? "+" : ""}${Number(v).toFixed(2)}R`;
  const fmtMoney = (v) => `${v >= 0 ? "+" : "-"}$${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  const fmtHold = (m) => (m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}m` : `${m}m`);

  function periodWeeks() {
    if (state.ym !== "ALL") return 4.33;
    if (state.period === "2M") return 8.7;
    if (state.period === "6M") return 26.0;
    if (/^\d{4}$/.test(state.period)) return 52.0;
    return 260.0;
  }

  function injectStyles() {
    if (document.getElementById("qtt-tmv2-style")) return;
    const st = document.createElement("style");
    st.id = "qtt-tmv2-style";
    st.textContent = `
      #qtt-tempmodel-v2-root {
        display: none; max-width: 1340px; margin: 0 auto;
        padding: 18px 16px 72px; color: #eef2ff; font-family: inherit;
      }
      .qtv2-wrap {
        background: radial-gradient(120% 90% at 8% 0%, rgba(0,255,157,.16), transparent 52%),
                    radial-gradient(90% 80% at 92% 0%, rgba(168,85,247,.16), transparent 55%),
                    rgba(10, 14, 22, 0.96);
        border: 1px solid rgba(0,255,157,.36); border-radius: 18px;
        padding: 20px; box-shadow: 0 24px 60px rgba(0,0,0,.52);
      }
      .qtv2-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 14px; padding-bottom: 15px; border-bottom: 1px solid rgba(255,255,255,.08); }
      .qtv2-title { font-size: 21px; font-weight: 800; display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
      .qtv2-badge { font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 999px; background: rgba(0,255,157,.16); border: 1px solid rgba(0,255,157,.5); color: #00ff9d; text-transform: uppercase; }
      .qtv2-badge.purp { background: rgba(168,85,247,.18); border-color: rgba(168,85,247,.55); color: #d8b4fe; }
      .qtv2-sub { font-size: 12.5px; color: rgba(226,232,240,.68); margin-top: 5px; }
      .qtv2-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; margin: 12px 0; padding: 11px 14px; border-radius: 12px; background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.07); }
      .qtv2-filters { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
      .qtv2-sep { width: 1px; height: 20px; background: rgba(255,255,255,.12); margin: 0 4px; }
      .qtv2-btn { background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.12); color: rgba(241,245,249,.82); font-size: 11.5px; font-weight: 600; padding: 5px 10px; border-radius: 8px; cursor: pointer; }
      .qtv2-btn:hover { background: rgba(255,255,255,.1); color: #fff; }
      .qtv2-btn.active { background: linear-gradient(135deg, rgba(0,255,157,.22), rgba(168,85,247,.18)); border-color: #00ff9d; color: #00ff9d; }
      .qtv2-sim { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; padding: 11px 14px; border-radius: 12px; margin-bottom: 16px; background: rgba(0,255,157,.06); border: 1px solid rgba(0,255,157,.24); font-size: 12px; }
      .qtv2-sim select { background: rgba(10,14,22,.9); border: 1px solid rgba(255,255,255,.18); color: #fff; border-radius: 8px; padding: 5px 9px; font-size: 12px; font-weight: 700; }
      .qtv2-sim-res { margin-left: auto; display: flex; flex-wrap: wrap; gap: 14px; align-items: center; font-family: ui-monospace, Menlo, monospace; font-size: 12.5px; }
      .qtv2-kpis { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; margin-bottom: 16px; }
      @media (max-width: 1080px) { .qtv2-kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
      @media (max-width: 600px)  { .qtv2-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      .qtv2-kpi { background: rgba(255,255,255,.03); border: 1px solid rgba(255,255,255,.08); border-radius: 13px; padding: 13px 14px; }
      .qtv2-kpi-lbl { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: rgba(226,232,240,.58); font-weight: 700; }
      .qtv2-kpi-val { font-size: 22px; font-weight: 800; margin-top: 5px; font-family: ui-monospace, Menlo, monospace; }
      .qtv2-kpi-sub { font-size: 11px; color: rgba(226,232,240,.58); margin-top: 3px; }
      .qtv2-pos { color: #00ff9d !important; }
      .qtv2-neg { color: #ff5c7a !important; }
      .qtv2-purp { color: #d8b4fe !important; }
      .qtv2-grid2 { display: grid; grid-template-columns: 1.15fr 1fr; gap: 14px; margin-bottom: 16px; }
      @media (max-width: 880px) { .qtv2-grid2 { grid-template-columns: 1fr; } }
      .qtv2-splits { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
      .qtv2-split { background: rgba(255,255,255,.03); border: 1px solid rgba(255,255,255,.08); border-radius: 11px; padding: 11px 13px; }
      .qtv2-split-t { font-size: 10.5px; text-transform: uppercase; color: rgba(226,232,240,.6); font-weight: 700; letter-spacing: .05em; }
      .qtv2-split-v { font-size: 19px; font-weight: 800; margin-top: 4px; font-family: ui-monospace, Menlo, monospace; }
      .qtv2-split-s { font-size: 11px; color: rgba(226,232,240,.58); margin-top: 2px; font-family: ui-monospace, Menlo, monospace; }
      .qtv2-card { background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.08); border-radius: 14px; padding: 15px 16px; margin-bottom: 16px; }
      .qtv2-card-h { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 11px; }
      .qtv2-card-t { font-size: 13px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; color: #e2e8f0; }
      .qtv2-tbl-wrap { overflow-x: auto; }
      .qtv2-tbl { width: 100%; border-collapse: collapse; font-size: 12px; font-family: ui-monospace, Menlo, monospace; }
      .qtv2-tbl th { text-align: left; font-size: 10.5px; text-transform: uppercase; color: rgba(226,232,240,.58); padding: 8px 9px; border-bottom: 1px solid rgba(255,255,255,.1); white-space: nowrap; }
      .qtv2-tbl td { padding: 7px 9px; border-bottom: 1px solid rgba(255,255,255,.05); white-space: nowrap; }
      .qtv2-pill { display: inline-block; padding: 2px 7px; border-radius: 6px; font-size: 10.5px; font-weight: 800; }
      .qtv2-pill.long { background: rgba(0,255,157,.14); color: #00ff9d; border: 1px solid rgba(0,255,157,.35); }
      .qtv2-pill.short { background: rgba(255,92,122,.14); color: #ff6b85; border: 1px solid rgba(255,92,122,.35); }
      .qtv2-pill.cont { background: rgba(0,229,255,.15); color: #67e8f9; border: 1px solid rgba(0,229,255,.35); }
      .qtv2-pill.rev { background: rgba(255,184,0,.18); color: #ffd166; border: 1px solid rgba(255,184,0,.45); }
      .qtv2-pill.tp { background: rgba(0,255,157,.18); color: #00ff9d; }
      .qtv2-pill.sl { background: rgba(255,92,122,.18); color: #ff6b85; }
      .qtv2-pill.eod { background: rgba(157,0,255,.22); color: #dfb0ff; }
      .qtv2-hm { width: 100%; border-collapse: separate; border-spacing: 4px; font-family: ui-monospace, Menlo, monospace; font-size: 11px; }
      .qtv2-hm th { color: rgba(226,232,240,.65); font-size: 10px; padding: 4px; text-align: center; }
      .qtv2-hm td { text-align: center; padding: 6px 4px; border-radius: 7px; font-weight: 700; cursor: pointer; }
      .qtv2-hm td.active { outline: 2px solid #00ff9d; }
      .qtv2-rules { margin: 0; padding-left: 18px; display: grid; gap: 6px; font-size: 12.5px; color: rgba(226,232,240,.84); }
    `;
    document.head.appendChild(st);
  }

  function ensureRoot() {
    let root = document.getElementById("qtt-tempmodel-v2-root", "qtt-tempmodel-25-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "qtt-tempmodel-v2-root";
      const anchor = document.querySelector("main") || document.body;
      anchor.parentNode.insertBefore(root, anchor.nextSibling);
    }
    return root;
  }

  function matchDepth06(t) {
    if (state.depth06 === "GE40") return Number(t.ret06 ?? -999) >= 40;
    if (state.depth06 === "GE50") return Number(t.ret06 ?? -999) >= 50;
    if (state.depth06 === "GE60") return Number(t.ret06 ?? -999) >= 60;
    if (state.depth06 === "W40")  return Number(t.wick06 ?? -999) >= 40;
    return true;
  }
  const depthLabel = () => ({ ALL: "ALL 06H", GE40: "≥40% IN 06H", GE50: "≥50% EQ 06H", GE60: "≥60% DEEP 06H", W40: "WICK ≥40% 06H" }[state.depth06] || "ALL");

  function filteredTrades() {
    const v = activeVariant();
    const all = (v && v.trades) || [];
    const cut2m = (state.data && state.data.period && state.data.period.cut_2m) || "2026-10-24";
    const cut6m = (state.data && state.data.period && state.data.period.cut_6m) || "2026-06-24";
    return all.filter((t) => {
      if (state.ym !== "ALL" && t.month !== state.ym) return false;
      if (state.period === "2M" && t.date < cut2m) return false;
      if (state.period === "6M" && t.date < cut6m) return false;
      if (/^\d{4}$/.test(state.period) && t.year !== state.period) return false;
      if (state.legFilter !== "ALL" && t.leg !== state.legFilter) return false;
      if (state.side !== "ALL" && t.side !== state.side) return false;
      if (state.clsType !== "ALL" && t.cls_type !== state.clsType) return false;
      if (!matchDepth06(t)) return false;
      return true;
    });
  }

  function computeStats(ts) {
    const n = ts.length;
    if (!n) return { n: 0, wr: 0, tot: 0, pf: 0, dd: 0, rdd: 0, maxL: 0, avgSl: 0, tp: 0, eod: 0, sl: 0, cN: 0, rN: 0, curve: [0] };
    let tot = 0, gw = 0, gl = 0, pk = 0, dd = 0, cl = 0, maxL = 0, w = 0, slSum = 0, tp = 0, eod = 0, sl = 0, cN = 0, rN = 0;
    const curve = [0];
    for (const t of ts) {
      const r = tradeR(t);
      if (t.status === "TP") tp++; else if (t.status === "SL") sl++; else eod++;
      if (t.leg === "CONT") cN++; else rN++;
      slSum += t.risk_pts;
      tot += r;
      if (r > 0) { w++; gw += r; cl = 0; }
      else if (r < 0) { gl += Math.abs(r); cl++; if (cl > maxL) maxL = cl; }
      if (tot > pk) pk = tot;
      if (pk - tot > dd) dd = pk - tot;
      curve.push(Number(tot.toFixed(2)));
    }
    return {
      n, wr: (w / n) * 100, tot, pf: gl > 0 ? gw / gl : 99,
      dd: -dd, rdd: dd > 0 ? tot / dd : tot, maxL, avgSl: slSum / n, tp, eod, sl, cN, rN, curve,
    };
  }

  function simAccount(ts) {
    let bal = state.account, pk = bal, maxDdPct = 0;
    const riskFrac = state.riskPct / 100;
    for (const t of ts) {
      const riskUsd = state.compound ? bal * riskFrac : state.account * riskFrac;
      bal += riskUsd * tradeR(t);
      if (bal > pk) pk = bal;
      const ddp = pk > 0 ? ((pk - bal) / pk) * 100 : 0;
      if (ddp > maxDdPct) maxDdPct = ddp;
    }
    return { pnl: bal - state.account, roi: ((bal - state.account) / state.account) * 100, maxDdPct, endBal: bal };
  }

  function buildEquitySvg(curve) {
    if (curve.length < 2) return `<div style="padding:24px;text-align:center;color:rgba(226,232,240,.5);">No trades match filter.</div>`;
    const W = 920, H = 205, PL = 48, PR = 18, PT = 14, PB = 22;
    const minV = Math.min(0, ...curve), maxV = Math.max(1, ...curve);
    const span = Math.max(1, maxV - minV);
    const sx = (i) => PL + (i / (curve.length - 1)) * (W - PL - PR);
    const sy = (v) => (H - PB) - ((v - minV) / span) * (H - PT - PB);
    const pts = curve.map((v, i) => `${sx(i).toFixed(1)},${sy(v).toFixed(1)}`).join(" ");
    const lastV = curve[curve.length - 1];
    const stroke = lastV >= 0 ? "#00ff9d" : "#ff5c7a";
    const y0 = sy(0).toFixed(1);
    return `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:205px;display:block;">
        <line x1="${PL}" y1="${y0}" x2="${W - PR}" y2="${y0}" stroke="rgba(255,255,255,.18)" stroke-dasharray="4 4"/>
        <text x="${PL - 6}" y="${Number(y0) + 3}" text-anchor="end" font-size="10" fill="rgba(226,232,240,.6)">0R</text>
        <text x="${PL - 6}" y="${PT + 6}" text-anchor="end" font-size="10" fill="#00ff9d">+${maxV.toFixed(0)}R</text>
        <text x="${W - PR}" y="${PT + 8}" text-anchor="end" font-size="11" font-weight="700" fill="${stroke}" font-family="ui-monospace,Menlo,monospace">END: ${fmtR(lastV)} (${curve.length - 1}t)</text>
        <polyline points="${pts}" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="round"/>
      </svg>`;
  }

  function render() {
    const root = ensureRoot();
    if (!state.open) { root.style.display = "none"; return; }
    root.style.display = "block";
    if (state.loading) { root.innerHTML = `<div class="qtv2-wrap">Loading TempModel V2 (RET CISD Line OB · 1:3)...</div>`; return; }
    const v = activeVariant();
    if (state.error || !state.data || !v) { root.innerHTML = `<div class="qtv2-wrap">Error: ${esc(state.error || "No data")}</div>`; return; }

    const ts = filteredTrades();
    const st = computeStats(ts);
    const sim = simAccount(ts);
    const wks = periodWeeks();
    const fillPct = v.opps > 0 ? Math.round((v.trades.length / v.opps) * 100) : 0;
    const btn = (k, val, lbl) => `<button type="button" class="qtv2-btn ${state[k] === val ? "active" : ""}" data-qtv2-k="${k}" data-qtv2-v="${val}">${lbl}</button>`;

    const sCont  = computeStats(ts.filter((t) => t.leg === "CONT"));
    const sRev   = computeStats(ts.filter((t) => t.leg === "REV_SN"));
    const sLong  = computeStats(ts.filter((t) => t.side === "LONG"));
    const sShort = computeStats(ts.filter((t) => t.side === "SHORT"));

    const yrRows = YEARS.map((y) => {
      const sy = computeStats(v.trades.filter((t) => {
        if (t.year !== y) return false;
        if (state.legFilter !== "ALL" && t.leg !== state.legFilter) return false;
        if (state.side !== "ALL" && t.side !== state.side) return false;
        if (state.clsType !== "ALL" && t.cls_type !== state.clsType) return false;
        if (!matchDepth06(t)) return false;
        return true;
      }));
      return `<tr>
        <td><strong>${y}</strong></td>
        <td>${sy.n}</td>
        <td>${sy.tp}/${sy.eod}/${sy.sl}</td>
        <td>${sy.wr.toFixed(1)}%</td>
        <td class="${sy.tot >= 0 ? "qtv2-pos" : "qtv2-neg"}"><strong>${fmtR(sy.tot)}</strong></td>
        <td>${sy.pf.toFixed(2)}</td>
        <td class="qtv2-neg">${sy.dd.toFixed(2)}R</td>
        <td>${sy.maxL}</td>
      </tr>`;
    }).join("");

    const byYm = {};
    for (const t of v.trades) { if (!matchDepth06(t)) continue; byYm[t.month] = (byYm[t.month] || 0) + tradeR(t); }
    const hmRows = YEARS.map((y) => {
      let yTot = 0;
      const cells = MONTHS.map((_, idx) => {
        const key = `${y}-${String(idx + 1).padStart(2, "0")}`;
        const val = byYm[key];
        if (val == null) return `<td style="background:rgba(255,255,255,.02);color:rgba(226,232,240,.25);">--</td>`;
        yTot += val;
        const bg = val > 0 ? `rgba(0,255,157,${Math.min(.42, .12 + Math.abs(val) * .05).toFixed(2)})`
                 : val < 0 ? `rgba(255,92,122,${Math.min(.42, .12 + Math.abs(val) * .05).toFixed(2)})` : "rgba(255,255,255,.04)";
        return `<td class="${state.ym === key ? "active" : ""}" data-qtv2-ym="${key}" style="background:${bg};color:${val >= 0 ? "#00ff9d" : "#ff8aa0"};">${val >= 0 ? "+" : ""}${val.toFixed(1)}</td>`;
      }).join("");
      return `<tr><th style="text-align:left;">${y}</th>${cells}<td style="background:${yTot >= 0 ? "rgba(0,255,157,.18)" : "rgba(255,92,122,.18)"};color:${yTot >= 0 ? "#00ff9d" : "#ff8aa0"};">${yTot >= 0 ? "+" : ""}${yTot.toFixed(1)}R</td></tr>`;
    }).join("");

    const shown = ts.slice().reverse().slice(0, state.showLimit);
    const rows = shown.map((t, idx) => {
      const r = tradeR(t);
      const stCls = t.status === "TP" ? "tp" : t.status === "SL" ? "sl" : "eod";
      return `<tr>
        <td>${ts.length - idx}</td>
        <td><span class="qtv2-pill ${t.leg === "CONT" ? "cont" : "rev"}">${t.leg === "CONT" ? "CONT" : "REV"}</span></td>
        <td>${esc(t.entry_ny)} <span style="opacity:.5;">(sig ${esc(t.sig_ny)})</span></td>
        <td>${esc(t.exit_ny)}</td>
        <td>${fmtHold(t.hold_min)}</td>
        <td><span class="qtv2-pill ${t.side === "LONG" ? "long" : "short"}">${t.side}</span></td>
        <td>${t.ret06 != null ? Number(t.ret06).toFixed(0) + "%" : "--"}</td>
        <td>${t.entry.toFixed(1)}</td>
        <td>${t.sl.toFixed(1)}</td>
        <td>${t.risk_pts.toFixed(1)}p</td>
        <td>${t.tp.toFixed(1)}</td>
        <td>${t.mfe_r.toFixed(2)}R</td>
        <td><span class="qtv2-pill ${stCls}">${t.status}</span></td>
        <td class="${r >= 0 ? "qtv2-pos" : "qtv2-neg"}">${fmtR(r)}</td>
      </tr>`;
    }).join("");

    root.innerHTML = `
      <div class="qtv2-wrap">
        <div class="qtv2-head">
          <div>
            <div class="qtv2-title">
              🧪 TempModel V2 · NAS100
              <span class="qtv2-badge">RET CISD LINE (OB) · ${state.rrMode === "3R" ? "1:3" : "1:2"} · ${depthLabel()}</span>
              <span class="qtv2-badge purp">5/5 GREEN YEARS · FILL ${fillPct}%</span>
            </div>
            <div class="qtv2-sub">${esc(state.data.period.start)} → ${esc(state.data.period.end)} · ALL 06H Cont + REV Sniper · Retracement Limit at CISD OB Open · Zero Hedging · EOD 16:00 NY</div>
          </div>
          <button type="button" class="qtv2-btn" id="qtv2Close">✕ Close</button>
        </div>

        <div class="qtv2-bar">
          <div class="qtv2-filters">
            ${btn("period", "ALL", "5Y ALL")}
            ${btn("period", "6M", "6M")}
            ${btn("period", "2M", "2M")}
            ${YEARS.slice().reverse().map((y) => btn("period", y, y)).join("")}
            <span class="qtv2-sep"></span>
            ${btn("rrMode", "3R", "TP 1:3 (V2)")}
            ${btn("rrMode", "2R", "TP 1:2")}
            <span class="qtv2-sep"></span>
            ${btn("costMode", "REAL", "Real (1.5p)")}
            ${btn("costMode", "GROSS", "Gross (0p)")}
            ${btn("costMode", "STRESS", "Stress (3.0p)")}
            <span class="qtv2-sep"></span>
            ${btn("legFilter", "ALL", "All Legs")}
            ${btn("legFilter", "CONT", "CONT")}
            ${btn("legFilter", "REV_SN", "REV SN")}
            <span class="qtv2-sep"></span>
            ${btn("side", "ALL", "All Sides")}
            ${btn("side", "LONG", "LONG")}
            ${btn("side", "SHORT", "SHORT")}
            <span class="qtv2-sep"></span>
            ${btn("clsType", "ALL", "All 06H")}
            ${btn("clsType", "CLS_IN", "CLS_IN")}
            ${btn("clsType", "CLS_OUT", "CLS_OUT")}
            <span class="qtv2-sep"></span>
            ${btn("depth06", "ALL", "06H: ALL")}
            ${btn("depth06", "GE40", "06H ≥40%")}
            ${btn("depth06", "GE50", "06H ≥50%")}
            ${btn("depth06", "GE60", "06H ≥60%")}
            ${btn("depth06", "W40", "Wick ≥40%")}
            ${state.ym !== "ALL" ? `<button type="button" class="qtv2-btn active" id="qtv2ClearYm">Month: ${esc(state.ym)} ✕</button>` : ""}
          </div>
        </div>

        <div class="qtv2-sim">
          <label>Account</label>
          <select id="qtv2Acc">${[10000,25000,50000,100000,200000].map(a => `<option value="${a}" ${state.account===a?"selected":""}>$${a.toLocaleString()}</option>`).join("")}</select>
          <label>Risk/Trade</label>
          <select id="qtv2Risk">${[0.25,0.5,1,1.5,2].map(r => `<option value="${r}" ${state.riskPct===r?"selected":""}>${r}%</option>`).join("")}</select>
          <button type="button" class="qtv2-btn ${state.compound ? "active" : ""}" id="qtv2Comp">Compound: ${state.compound ? "ON" : "OFF"}</button>
          <div class="qtv2-sim-res">
            <span>Net: <strong class="${sim.pnl >= 0 ? "qtv2-pos" : "qtv2-neg"}">${fmtMoney(sim.pnl)} (${sim.roi >= 0 ? "+" : ""}${sim.roi.toFixed(1)}%)</strong></span>
            <span>Max DD: <strong class="qtv2-neg">-${sim.maxDdPct.toFixed(1)}%</strong></span>
            <span>End: <strong class="qtv2-purp">$${Math.round(sim.endBal).toLocaleString()}</strong></span>
          </div>
        </div>

        <div class="qtv2-kpis">
          <div class="qtv2-kpi"><div class="qtv2-kpi-lbl">Net Return</div><div class="qtv2-kpi-val ${st.tot >= 0 ? "qtv2-pos" : "qtv2-neg"}">${fmtR(st.tot)}</div><div class="qtv2-kpi-sub">${st.n}t (${(st.n / wks).toFixed(1)}/wk · Fill ${fillPct}%)</div></div>
          <div class="qtv2-kpi"><div class="qtv2-kpi-lbl">Profit Factor</div><div class="qtv2-kpi-val qtv2-purp">${st.pf.toFixed(2)}</div><div class="qtv2-kpi-sub">WR ${st.wr.toFixed(1)}%</div></div>
          <div class="qtv2-kpi"><div class="qtv2-kpi-lbl">Max Drawdown</div><div class="qtv2-kpi-val qtv2-neg">${st.dd.toFixed(2)}R</div><div class="qtv2-kpi-sub">MaxL ${st.maxL}</div></div>
          <div class="qtv2-kpi"><div class="qtv2-kpi-lbl">Return / DD</div><div class="qtv2-kpi-val qtv2-pos">${st.rdd.toFixed(2)}</div><div class="qtv2-kpi-sub">Avg SL ${st.avgSl.toFixed(1)}p</div></div>
          <div class="qtv2-kpi"><div class="qtv2-kpi-lbl">TP / EOD / SL</div><div class="qtv2-kpi-val">${st.tp}/${st.eod}/${st.sl}</div><div class="qtv2-kpi-sub">${st.cN} CONT · ${st.rN} REV</div></div>
          <div class="qtv2-kpi"><div class="qtv2-kpi-lbl">Cost Mode</div><div class="qtv2-kpi-val qtv2-purp">${state.costMode}</div><div class="qtv2-kpi-sub">Limit OB · ${state.rrMode}</div></div>
        </div>

        <div class="qtv2-card">
          <div class="qtv2-card-h"><span class="qtv2-card-t">Cumulative Equity Curve (R) — TempModel V2 (RET CISD Line OB · ${state.rrMode})</span></div>
          ${buildEquitySvg(st.curve)}
        </div>

        <div class="qtv2-grid2">
          <div class="qtv2-card" style="margin-bottom:0;">
            <div class="qtv2-card-h"><span class="qtv2-card-t">Year-by-Year Breakdown</span></div>
            <div class="qtv2-tbl-wrap">
              <table class="qtv2-tbl">
                <thead><tr><th>Year</th><th>Trades</th><th>TP/EOD/SL</th><th>WR%</th><th>Net R</th><th>PF</th><th>DD</th><th>ML</th></tr></thead>
                <tbody>${yrRows}</tbody>
              </table>
            </div>
          </div>
          <div class="qtv2-card" style="margin-bottom:0;">
            <div class="qtv2-card-h"><span class="qtv2-card-t">Leg &amp; Direction Splits</span></div>
            <div class="qtv2-splits">
              <div class="qtv2-split"><div class="qtv2-split-t">CONT Leg</div><div class="qtv2-split-v ${sCont.tot >= 0 ? "qtv2-pos" : "qtv2-neg"}">${fmtR(sCont.tot)}</div><div class="qtv2-split-s">${sCont.n}t · WR ${sCont.wr.toFixed(1)}% · PF ${sCont.pf.toFixed(2)}</div></div>
              <div class="qtv2-split"><div class="qtv2-split-t" style="color:#ffd166;">REV Sniper</div><div class="qtv2-split-v ${sRev.tot >= 0 ? "qtv2-pos" : "qtv2-neg"}">${fmtR(sRev.tot)}</div><div class="qtv2-split-s">${sRev.n}t · WR ${sRev.wr.toFixed(1)}% · PF ${sRev.pf.toFixed(2)}</div></div>
              <div class="qtv2-split"><div class="qtv2-split-t">LONG Side</div><div class="qtv2-split-v ${sLong.tot >= 0 ? "qtv2-pos" : "qtv2-neg"}">${fmtR(sLong.tot)}</div><div class="qtv2-split-s">${sLong.n}t · WR ${sLong.wr.toFixed(1)}% · PF ${sLong.pf.toFixed(2)}</div></div>
              <div class="qtv2-split"><div class="qtv2-split-t">SHORT Side</div><div class="qtv2-split-v ${sShort.tot >= 0 ? "qtv2-pos" : "qtv2-neg"}">${fmtR(sShort.tot)}</div><div class="qtv2-split-s">${sShort.n}t · WR ${sShort.wr.toFixed(1)}% · PF ${sShort.pf.toFixed(2)}</div></div>
            </div>
          </div>
        </div>

        <div class="qtv2-card">
          <div class="qtv2-card-h"><span class="qtv2-card-t">60-Month Performance Heatmap (Click Month to Filter)</span></div>
          <div class="qtv2-tbl-wrap">
            <table class="qtv2-hm">
              <thead><tr><th>Year</th>${MONTHS.map(m => `<th>${m}</th>`).join("")}<th>Total</th></tr></thead>
              <tbody>${hmRows}</tbody>
            </table>
          </div>
        </div>

        <div class="qtv2-card">
          <div class="qtv2-card-h"><span class="qtv2-card-t">TempModel V2 Rules (Retracement Entry)</span></div>
          <ul class="qtv2-rules">${(state.data.rules || []).map(r => `<li>${esc(r)}</li>`).join("")}</ul>
        </div>

        <div class="qtv2-card">
          <div class="qtv2-card-h">
            <span class="qtv2-card-t">Trade Log (${shown.length} of ${ts.length} · Newest First)</span>
            ${ts.length > state.showLimit ? `<button type="button" class="qtv2-btn" id="qtv2More">Load More</button>` : ""}
          </div>
          <div class="qtv2-tbl-wrap">
            <table class="qtv2-tbl">
              <thead><tr><th>#</th><th>Leg</th><th>Limit Fill (NY)</th><th>Exit</th><th>Hold</th><th>Side</th><th>06H%</th><th>Entry</th><th>SL</th><th>Risk</th><th>TP</th><th>MFE</th><th>Status</th><th>Net R</th></tr></thead>
              <tbody>${rows || `<tr><td colspan="14" style="text-align:center;padding:20px;">No trades</td></tr>`}</tbody>
            </table>
          </div>
        </div>
      </div>`;

    root.querySelector("#qtv2Close")?.addEventListener("click", () => closeView(true));
    root.querySelector("#qtv2ClearYm")?.addEventListener("click", () => { state.ym = "ALL"; render(); });
    root.querySelector("#qtv2More")?.addEventListener("click", () => { state.showLimit += 100; render(); });
    root.querySelector("#qtv2Comp")?.addEventListener("click", () => { state.compound = !state.compound; render(); });
    root.querySelector("#qtv2Acc")?.addEventListener("change", (e) => { state.account = Number(e.target.value); render(); });
    root.querySelector("#qtv2Risk")?.addEventListener("change", (e) => { state.riskPct = Number(e.target.value); render(); });
    root.querySelectorAll("[data-qtv2-k]").forEach((b) => {
      b.addEventListener("click", () => {
        const k = b.getAttribute("data-qtv2-k"), val = b.getAttribute("data-qtv2-v");
        state[k] = val;
        if (k === "period") state.ym = "ALL";
        state.showLimit = 60;
        render();
      });
    });
    root.querySelectorAll("[data-qtv2-ym]").forEach((td) => {
      td.addEventListener("click", () => {
        const ym = td.getAttribute("data-qtv2-ym");
        state.ym = state.ym === ym ? "ALL" : ym;
        render();
      });
    });
  }

  async function loadData() {
    if (state.data || state.loading) return;
    state.loading = true; render();
    try {
      const res = await fetch(`${DATA_URL}?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.data = await res.json();
    } catch (e) {
      state.error = String(e.message || e);
    } finally {
      state.loading = false; render();
    }
  }

  function closeView(restoreMain) {
    state.open = false;
    const root = document.getElementById("qtt-tempmodel-v2-root");
    if (root) root.style.display = "none";
    document.getElementById("btnTempModelV2Tab")?.classList.remove("active");
    if (restoreMain) {
      const mainEl = document.querySelector("main"), ctrlEl = document.querySelector(".controls");
      if (mainEl) mainEl.style.display = "";
      if (ctrlEl) ctrlEl.style.display = "";
    }
  }

  function openView() {
    injectStyles();
    OTHER_VIEWS.forEach((id) => {
      const el = document.getElementById(id);
      if (el) { el.classList.remove("open"); el.style.display = "none"; }
    });
    const mainEl = document.querySelector("main"), ctrlEl = document.querySelector(".controls");
    if (mainEl) mainEl.style.display = "none";
    if (ctrlEl) ctrlEl.style.display = "none";
    document.querySelectorAll(".nav-tab, .tab-btn, button.active").forEach((b) => {
      if (b.id && b.id !== "btnTempModelV2Tab") b.classList.remove("active");
    });
    document.getElementById("btnTempModelV2Tab")?.classList.add("active");
    state.open = true;
    render();
    loadData();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function mountTab() {
    if (document.getElementById("btnTempModelV2Tab")) return true;
    const ref = document.getElementById("btnTempModelTab")
             || document.getElementById("btnAbdoV1Tab")
             || document.getElementById("btnGoldBacktestTab")
             || document.getElementById("btnRevContTab")
             || document.getElementById("btnQtSignalsTab");
    if (!ref || !ref.parentElement) return false;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "btnTempModelV2Tab";
    btn.className = ref.className.replace(/\bactive\b/g, "").trim();
    btn.innerHTML = "🧪 TempModel V2";
    btn.title = "TempModel V2 · NAS100 RET CISD Line (OB) · TP 1:3";
    btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openView(); });
    ref.parentElement.insertBefore(btn, ref.nextSibling);

    document.addEventListener("click", (e) => {
      const t = e.target && e.target.closest ? e.target.closest("button") : null;
      if (!t || !state.open || t.id === "btnTempModelV2Tab") return;
      if (t.closest && t.closest("#qtt-tempmodel-v2-root")) return;
      if (MAIN_TABS.has(t.id)) closeView(true);
      else if (t.id && /^(btn|tab)/.test(t.id)) closeView(false);
    }, true);
    return true;
  }

  let tries = 0;
  const timer = setInterval(() => {
    tries++;
    if (mountTab() || tries > 60) clearInterval(timer);
  }, 200);
})();
