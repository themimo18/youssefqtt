(() => {
  "use strict";

  const DATA_URL = "qt-abdov1-backtest.json";
  const OTHER_VIEWS = [
    "qtt-bias-root", "qtt-backtest-root", "qtt-4h-backtest-root",
    "qtt-c3-backtest-root", "qtt-revcont-root", "qtt-tempmodel-root", "qtt-tempmodel-v2-root", "qtt-tempmodel-25-root", "qtt-tempmodel-25-v2-root",
    "qtt-gold-bt-root", "v11JournalView", "v83NewsPlan", "v84LiveFeed",
    "v85ArFeed", "v89CalcView", "v90SmtView", "v12GeoMacro",
    "newsPlanView", "newsPlanOverlay", "smtView", "calcView", "geoView"
  ];
  const YEARS = ["2022", "2023", "2024", "2025", "2026"];
  const MONTHS = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];

  const state = {
    open: false,
    loading: false,
    data: null,
    error: null,
    modelKey: "BASE",  // BASE | SNIPER (100% separate standalone models)
    rrMode: "2R",      // 2R | 3R
    costMode: "REAL",  // REAL | GROSS | STRESS
    period: "ALL",     // ALL | 6M | 2M | 2026..2022
    ym: "ALL",
    side: "ALL",       // ALL | LONG | SHORT
    clsType: "ALL",    // ALL | CLS_IN | CLS_OUT
    account: 100000,
    riskPct: 0.5,
    compound: false,
    showLimit: 60,
  };

  const esc = (s) => String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const activeModel = () => (state.data && state.data.models && state.data.models[state.modelKey]) || null;
  const legObj = (t) => (state.rrMode === "3R" ? t.r3 : t.r2);
  const tradeR = (t) => {
    const o = legObj(t);
    if (state.costMode === "GROSS") return o.raw_r;
    if (state.costMode === "STRESS") return o.stress_r;
    return o.net_r;
  };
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
    if (document.getElementById("qtt-abdov1-style")) return;
    const st = document.createElement("style");
    st.id = "qtt-abdov1-style";
    st.textContent = `
      #qtt-abdov1-root {
        display: none; max-width: 1340px; margin: 0 auto;
        padding: 18px 16px 72px; color: #eef2ff; font-family: inherit;
      }
      .qav-wrap {
        background: radial-gradient(120% 90% at 10% 0%, rgba(56,189,248,.16), transparent 52%),
                    radial-gradient(90% 80% at 90% 0%, rgba(0,255,157,.12), transparent 55%),
                    rgba(10, 14, 22, 0.96);
        border: 1px solid rgba(56,189,248,.35); border-radius: 18px;
        padding: 20px; box-shadow: 0 24px 60px rgba(0,0,0,.52);
      }
      .qav-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 14px; padding-bottom: 14px; border-bottom: 1px solid rgba(255,255,255,.08); }
      .qav-title { font-size: 21px; font-weight: 800; display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
      .qav-badge { font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 999px; background: rgba(56,189,248,.18); border: 1px solid rgba(56,189,248,.55); color: #7dd3fc; text-transform: uppercase; }
      .qav-badge.green { background: rgba(0,255,157,.15); border-color: rgba(0,255,157,.5); color: #00ff9d; }
      .qav-sub { font-size: 12.5px; color: rgba(226,232,240,.68); margin-top: 5px; }
      .qav-models { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin: 14px 0 12px; }
      @media (max-width: 720px) { .qav-models { grid-template-columns: 1fr; } }
      .qav-mbtn {
        text-align: left; padding: 12px 15px; border-radius: 12px; cursor: pointer;
        background: rgba(255,255,255,.03); border: 1px solid rgba(255,255,255,.12);
        color: rgba(241,245,249,.82); transition: .15s;
      }
      .qav-mbtn:hover { background: rgba(255,255,255,.07); border-color: rgba(255,255,255,.28); }
      .qav-mbtn.active {
        background: linear-gradient(135deg, rgba(56,189,248,.22), rgba(0,255,157,.14));
        border-color: #38bdf8; box-shadow: 0 0 22px rgba(56,189,248,.18); color: #fff;
      }
      .qav-mbtn-t { font-size: 14px; font-weight: 800; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .qav-mbtn-s { font-size: 11.5px; color: rgba(226,232,240,.65); margin-top: 4px; font-family: ui-monospace, Menlo, monospace; }
      .qav-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; margin: 10px 0 12px; padding: 11px 14px; border-radius: 12px; background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.07); }
      .qav-filters { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
      .qav-sep { width: 1px; height: 20px; background: rgba(255,255,255,.12); margin: 0 4px; }
      .qav-btn { background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.12); color: rgba(241,245,249,.82); font-size: 11.5px; font-weight: 600; padding: 5px 10px; border-radius: 8px; cursor: pointer; }
      .qav-btn:hover { background: rgba(255,255,255,.1); color: #fff; }
      .qav-btn.active { background: linear-gradient(135deg, rgba(56,189,248,.24), rgba(0,255,157,.16)); border-color: #38bdf8; color: #7dd3fc; }
      .qav-sim { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; padding: 11px 14px; border-radius: 12px; margin-bottom: 16px; background: rgba(56,189,248,.07); border: 1px solid rgba(56,189,248,.25); font-size: 12px; }
      .qav-sim select { background: rgba(10,14,22,.9); border: 1px solid rgba(255,255,255,.18); color: #fff; border-radius: 8px; padding: 5px 9px; font-size: 12px; font-weight: 700; }
      .qav-sim-res { margin-left: auto; display: flex; flex-wrap: wrap; gap: 14px; align-items: center; font-family: ui-monospace, Menlo, monospace; font-size: 12.5px; }
      .qav-kpis { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; margin-bottom: 16px; }
      @media (max-width: 1080px) { .qav-kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
      @media (max-width: 600px)  { .qav-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      .qav-kpi { background: rgba(255,255,255,.03); border: 1px solid rgba(255,255,255,.08); border-radius: 13px; padding: 13px 14px; }
      .qav-kpi-lbl { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: rgba(226,232,240,.58); font-weight: 700; }
      .qav-kpi-val { font-size: 22px; font-weight: 800; margin-top: 5px; font-family: ui-monospace, Menlo, monospace; }
      .qav-kpi-sub { font-size: 11px; color: rgba(226,232,240,.58); margin-top: 3px; }
      .qav-pos { color: #00ff9d !important; }
      .qav-neg { color: #ff5c7a !important; }
      .qav-cyan { color: #7dd3fc !important; }
      .qav-card { background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.08); border-radius: 14px; padding: 15px 16px; margin-bottom: 16px; }
      .qav-card-h { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 11px; }
      .qav-card-t { font-size: 13px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; color: #e2e8f0; }
      .qav-tbl-wrap { overflow-x: auto; }
      .qav-tbl { width: 100%; border-collapse: collapse; font-size: 12px; font-family: ui-monospace, Menlo, monospace; }
      .qav-tbl th { text-align: left; font-size: 10.5px; text-transform: uppercase; color: rgba(226,232,240,.58); padding: 8px 9px; border-bottom: 1px solid rgba(255,255,255,.1); white-space: nowrap; }
      .qav-tbl td { padding: 7px 9px; border-bottom: 1px solid rgba(255,255,255,.05); white-space: nowrap; }
      .qav-pill { display: inline-block; padding: 2px 7px; border-radius: 6px; font-size: 10.5px; font-weight: 800; }
      .qav-pill.long { background: rgba(0,255,157,.14); color: #00ff9d; border: 1px solid rgba(0,255,157,.35); }
      .qav-pill.short { background: rgba(255,92,122,.14); color: #ff6b85; border: 1px solid rgba(255,92,122,.35); }
      .qav-pill.tp { background: rgba(0,255,157,.18); color: #00ff9d; }
      .qav-pill.sl { background: rgba(255,92,122,.18); color: #ff6b85; }
      .qav-pill.eod { background: rgba(157,0,255,.22); color: #dfb0ff; }
      .qav-hm { width: 100%; border-collapse: separate; border-spacing: 4px; font-family: ui-monospace, Menlo, monospace; font-size: 11px; }
      .qav-hm th { color: rgba(226,232,240,.65); font-size: 10px; padding: 4px; text-align: center; }
      .qav-hm td { text-align: center; padding: 6px 4px; border-radius: 7px; font-weight: 700; cursor: pointer; }
      .qav-hm td.active { outline: 2px solid #7dd3fc; }
      .qav-rules { margin: 0; padding-left: 18px; display: grid; gap: 6px; font-size: 12.5px; color: rgba(226,232,240,.84); }
    `;
    document.head.appendChild(st);
  }

  function ensureRoot() {
    let root = document.getElementById("qtt-abdov1-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "qtt-abdov1-root";
      const anchor = document.querySelector("main") || document.body;
      anchor.parentNode.insertBefore(root, anchor.nextSibling);
    }
    return root;
  }

  function filteredTrades() {
    const mod = activeModel();
    const all = (mod && mod.trades) || [];
    const cut2m = (state.data && state.data.period && state.data.period.cut_2m) || "2026-10-24";
    const cut6m = (state.data && state.data.period && state.data.period.cut_6m) || "2026-06-24";
    return all.filter((t) => {
      if (state.ym !== "ALL" && t.month !== state.ym) return false;
      if (state.period === "2M" && t.date < cut2m) return false;
      if (state.period === "6M" && t.date < cut6m) return false;
      if (/^\d{4}$/.test(state.period) && t.year !== state.period) return false;
      if (state.side !== "ALL" && t.side !== state.side) return false;
      if (state.clsType !== "ALL" && t.cls_type !== state.clsType) return false;
      return true;
    });
  }

  function computeStats(ts) {
    const n = ts.length;
    if (!n) return { n: 0, wr: 0, tot: 0, pf: 0, dd: 0, rdd: 0, maxL: 0, avgSl: 0, tp: 0, eod: 0, sl: 0, curve: [0] };
    let tot = 0, gw = 0, gl = 0, pk = 0, dd = 0, cl = 0, maxL = 0, w = 0, slSum = 0, tp = 0, eod = 0, sl = 0;
    const curve = [0];
    for (const t of ts) {
      const r = tradeR(t);
      const st = legObj(t).status;
      if (st === "TP") tp++; else if (st === "SL") sl++; else eod++;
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
      dd: -dd, rdd: dd > 0 ? tot / dd : tot, maxL, avgSl: slSum / n, tp, eod, sl, curve,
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
    const W = 920, H = 200, PL = 46, PR = 18, PT = 14, PB = 22;
    const minV = Math.min(0, ...curve), maxV = Math.max(1, ...curve);
    const span = Math.max(1, maxV - minV);
    const sx = (i) => PL + (i / (curve.length - 1)) * (W - PL - PR);
    const sy = (v) => (H - PB) - ((v - minV) / span) * (H - PT - PB);
    const pts = curve.map((v, i) => `${sx(i).toFixed(1)},${sy(v).toFixed(1)}`).join(" ");
    const pos = curve[curve.length - 1] >= 0;
    const stroke = pos ? "#38bdf8" : "#ff5c7a";
    const y0 = sy(0).toFixed(1);
    return `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:200px;display:block;">
        <line x1="${PL}" y1="${y0}" x2="${W - PR}" y2="${y0}" stroke="rgba(255,255,255,.18)" stroke-dasharray="4 4"/>
        <text x="${PL - 6}" y="${Number(y0) + 3}" text-anchor="end" font-size="10" fill="rgba(226,232,240,.6)">0R</text>
        <text x="${PL - 6}" y="${PT + 6}" text-anchor="end" font-size="10" fill="#00ff9d">+${maxV.toFixed(0)}R</text>
        <polyline points="${pts}" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="round"/>
      </svg>`;
  }

  function render() {
    const root = ensureRoot();
    if (!state.open) { root.style.display = "none"; return; }
    root.style.display = "block";
    if (state.loading) { root.innerHTML = `<div class="qav-wrap">Loading abdoV1 Backtest (NAS100 5Y)...</div>`; return; }
    const mod = activeModel();
    if (state.error || !state.data || !mod) { root.innerHTML = `<div class="qav-wrap">Error: ${esc(state.error || "No data")}</div>`; return; }

    const baseMod = state.data.models.BASE;
    const snipMod = state.data.models.SNIPER;
    const base5y = computeStats(baseMod.trades);
    const snip5y = computeStats(snipMod.trades);

    const ts = filteredTrades();
    const st = computeStats(ts);
    const sim = simAccount(ts);
    const wks = periodWeeks();
    const btn = (k, v, lbl) => `<button type="button" class="qav-btn ${state[k] === v ? "active" : ""}" data-qav-k="${k}" data-qav-v="${v}">${lbl}</button>`;

    const byYm = {};
    for (const t of mod.trades) byYm[t.month] = (byYm[t.month] || 0) + tradeR(t);
    const hmRows = YEARS.map((y) => {
      let yTot = 0;
      const cells = MONTHS.map((_, idx) => {
        const key = `${y}-${String(idx + 1).padStart(2, "0")}`;
        const v = byYm[key];
        if (v == null) return `<td style="background:rgba(255,255,255,.02);color:rgba(226,232,240,.25);">--</td>`;
        yTot += v;
        const bg = v > 0 ? `rgba(0,255,157,${Math.min(.42, .12 + Math.abs(v) * .05).toFixed(2)})`
                 : v < 0 ? `rgba(255,92,122,${Math.min(.42, .12 + Math.abs(v) * .05).toFixed(2)})` : "rgba(255,255,255,.04)";
        return `<td class="${state.ym === key ? "active" : ""}" data-qav-ym="${key}" style="background:${bg};color:${v >= 0 ? "#00ff9d" : "#ff8aa0"};">${v >= 0 ? "+" : ""}${v.toFixed(1)}</td>`;
      }).join("");
      return `<tr><th style="text-align:left;">${y}</th>${cells}<td style="background:${yTot >= 0 ? "rgba(0,255,157,.18)" : "rgba(255,92,122,.18)"};color:${yTot >= 0 ? "#00ff9d" : "#ff8aa0"};">${yTot >= 0 ? "+" : ""}${yTot.toFixed(1)}R</td></tr>`;
    }).join("");

    const shown = ts.slice().reverse().slice(0, state.showLimit);
    const rows = shown.map((t, idx) => {
      const o = legObj(t), r = tradeR(t);
      const stCls = o.status === "TP" ? "tp" : o.status === "SL" ? "sl" : "eod";
      return `<tr>
        <td>${ts.length - idx}</td>
        <td>${esc(t.entry_ny)}</td>
        <td>${esc(o.exit_ny)}</td>
        <td>${fmtHold(o.hold_min)}</td>
        <td><span class="qav-pill ${t.side === "LONG" ? "long" : "short"}">${t.side}</span></td>
        <td>${t.cls_type}</td>
        <td>${t.entry.toFixed(1)}</td>
        <td>${t.sl.toFixed(1)}</td>
        <td>${t.risk_pts.toFixed(1)}p</td>
        <td>${o.tp.toFixed(1)}</td>
        <td>${o.mfe_r.toFixed(2)}R</td>
        <td><span class="qav-pill ${stCls}">${o.status}</span></td>
        <td class="${r >= 0 ? "qav-pos" : "qav-neg"}">${fmtR(r)}</td>
      </tr>`;
    }).join("");

    root.innerHTML = `
      <div class="qav-wrap">
        <div class="qav-head">
          <div>
            <div class="qav-title">
              ⚡ abdoV1 · ${esc(mod.name)}
              <span class="qav-badge">${esc(mod.tag)}</span>
              <span class="qav-badge green">${esc(mod.badge)}</span>
            </div>
            <div class="qav-sub">${esc(state.data.period.start)} → ${esc(state.data.period.end)} · ${esc(mod.sub)}</div>
          </div>
          <button type="button" class="qav-btn" id="qavClose">✕ Close</button>
        </div>

        <div class="qav-models">
          <button type="button" class="qav-mbtn ${state.modelKey === "BASE" ? "active" : ""}" data-qav-model="BASE">
            <div class="qav-mbtn-t">
              <span>🛡 #1 BASE 3m · SL_06H (10:00–13:30 NY)</span>
              <span class="${base5y.tot >= 0 ? "qav-pos" : "qav-neg"}">${fmtR(base5y.tot)}</span>
            </div>
            <div class="qav-mbtn-s">${base5y.n}t · PF ${base5y.pf.toFixed(2)} · DD ${base5y.dd.toFixed(1)}R · R/DD ${base5y.rdd.toFixed(2)} · Standalone</div>
          </button>
          <button type="button" class="qav-mbtn ${state.modelKey === "SNIPER" ? "active" : ""}" data-qav-model="SNIPER">
            <div class="qav-mbtn-t">
              <span>🎯 #2 SNIPER 3m · SL_10H (10:13–10:30 NY)</span>
              <span class="${snip5y.tot >= 0 ? "qav-pos" : "qav-neg"}">${fmtR(snip5y.tot)}</span>
            </div>
            <div class="qav-mbtn-s">${snip5y.n}t · PF ${snip5y.pf.toFixed(2)} · DD ${snip5y.dd.toFixed(1)}R · R/DD ${snip5y.rdd.toFixed(2)} · Standalone</div>
          </button>
        </div>

        <div class="qav-bar">
          <div class="qav-filters">
            ${btn("period", "ALL", "5Y ALL")}
            ${btn("period", "6M", "6M")}
            ${btn("period", "2M", "2M")}
            ${YEARS.slice().reverse().map((y) => btn("period", y, y)).join("")}
            <span class="qav-sep"></span>
            ${btn("rrMode", "2R", "TP 1:2")}
            ${btn("rrMode", "3R", "TP 1:3")}
            <span class="qav-sep"></span>
            ${btn("costMode", "REAL", "Real (1.5p)")}
            ${btn("costMode", "GROSS", "Gross (0p)")}
            ${btn("costMode", "STRESS", "Stress (3.0p)")}
            <span class="qav-sep"></span>
            ${btn("side", "ALL", "All Sides")}
            ${btn("side", "LONG", "LONG")}
            ${btn("side", "SHORT", "SHORT")}
            <span class="qav-sep"></span>
            ${btn("clsType", "ALL", "All 06H")}
            ${btn("clsType", "CLS_IN", "CLS_IN")}
            ${btn("clsType", "CLS_OUT", "CLS_OUT")}
            ${state.ym !== "ALL" ? `<button type="button" class="qav-btn active" id="qavClearYm">Month: ${esc(state.ym)} ✕</button>` : ""}
          </div>
        </div>

        <div class="qav-sim">
          <label>Account</label>
          <select id="qavAcc">${[10000,25000,50000,100000,200000].map(v => `<option value="${v}" ${state.account===v?"selected":""}>$${v.toLocaleString()}</option>`).join("")}</select>
          <label>Risk/Trade</label>
          <select id="qavRisk">${[0.25,0.5,1,1.5,2].map(v => `<option value="${v}" ${state.riskPct===v?"selected":""}>${v}%</option>`).join("")}</select>
          <button type="button" class="qav-btn ${state.compound ? "active" : ""}" id="qavComp">Compound: ${state.compound ? "ON" : "OFF"}</button>
          <div class="qav-sim-res">
            <span>Net: <strong class="${sim.pnl >= 0 ? "qav-pos" : "qav-neg"}">${fmtMoney(sim.pnl)} (${sim.roi >= 0 ? "+" : ""}${sim.roi.toFixed(1)}%)</strong></span>
            <span>Max DD: <strong class="qav-neg">-${sim.maxDdPct.toFixed(1)}%</strong></span>
            <span>End: <strong class="qav-cyan">$${Math.round(sim.endBal).toLocaleString()}</strong></span>
          </div>
        </div>

        <div class="qav-kpis">
          <div class="qav-kpi"><div class="qav-kpi-lbl">Net Return</div><div class="qav-kpi-val ${st.tot >= 0 ? "qav-pos" : "qav-neg"}">${fmtR(st.tot)}</div><div class="qav-kpi-sub">${st.n} trades (${(st.n / wks).toFixed(1)}/wk)</div></div>
          <div class="qav-kpi"><div class="qav-kpi-lbl">Profit Factor</div><div class="qav-kpi-val qav-cyan">${st.pf.toFixed(2)}</div><div class="qav-kpi-sub">WR ${st.wr.toFixed(1)}%</div></div>
          <div class="qav-kpi"><div class="qav-kpi-lbl">Max Drawdown</div><div class="qav-kpi-val qav-neg">${st.dd.toFixed(2)}R</div><div class="qav-kpi-sub">MaxL ${st.maxL}</div></div>
          <div class="qav-kpi"><div class="qav-kpi-lbl">Return / DD</div><div class="qav-kpi-val qav-pos">${st.rdd.toFixed(2)}</div><div class="qav-kpi-sub">Avg SL ${st.avgSl.toFixed(1)}p</div></div>
          <div class="qav-kpi"><div class="qav-kpi-lbl">TP / EOD / SL</div><div class="qav-kpi-val">${st.tp}/${st.eod}/${st.sl}</div><div class="qav-kpi-sub">16:00 NY EOD</div></div>
          <div class="qav-kpi"><div class="qav-kpi-lbl">Cost Mode</div><div class="qav-kpi-val qav-cyan">${state.costMode}</div><div class="qav-kpi-sub">Target ${state.rrMode}</div></div>
        </div>

        <div class="qav-card">
          <div class="qav-card-h"><span class="qav-card-t">Cumulative Equity Curve (R) — ${esc(mod.name)}</span></div>
          ${buildEquitySvg(st.curve)}
        </div>

        <div class="qav-card">
          <div class="qav-card-h"><span class="qav-card-t">60-Month Performance Heatmap — ${esc(mod.name)} (Click Month to Filter)</span></div>
          <div class="qav-tbl-wrap">
            <table class="qav-hm">
              <thead><tr><th>Year</th>${MONTHS.map(m => `<th>${m}</th>`).join("")}<th>Total</th></tr></thead>
              <tbody>${hmRows}</tbody>
            </table>
          </div>
        </div>

        <div class="qav-card">
          <div class="qav-card-h"><span class="qav-card-t">${esc(mod.name)} — Rules</span></div>
          <ul class="qav-rules">${(mod.rules || []).map(r => `<li>${esc(r)}</li>`).join("")}</ul>
        </div>

        <div class="qav-card">
          <div class="qav-card-h">
            <span class="qav-card-t">Trade Log (${shown.length} of ${ts.length})</span>
            ${ts.length > state.showLimit ? `<button type="button" class="qav-btn" id="qavMore">Load More</button>` : ""}
          </div>
          <div class="qav-tbl-wrap">
            <table class="qav-tbl">
              <thead><tr><th>#</th><th>Entry (NY)</th><th>Exit</th><th>Hold</th><th>Side</th><th>06H</th><th>Entry</th><th>SL</th><th>Risk</th><th>TP</th><th>MFE</th><th>Status</th><th>Net R</th></tr></thead>
              <tbody>${rows || `<tr><td colspan="13" style="text-align:center;padding:20px;">No trades</td></tr>`}</tbody>
            </table>
          </div>
        </div>
      </div>`;

    root.querySelector("#qavClose")?.addEventListener("click", () => closeView(true));
    root.querySelector("#qavClearYm")?.addEventListener("click", () => { state.ym = "ALL"; render(); });
    root.querySelector("#qavMore")?.addEventListener("click", () => { state.showLimit += 100; render(); });
    root.querySelector("#qavComp")?.addEventListener("click", () => { state.compound = !state.compound; render(); });
    root.querySelector("#qavAcc")?.addEventListener("change", (e) => { state.account = Number(e.target.value); render(); });
    root.querySelector("#qavRisk")?.addEventListener("change", (e) => { state.riskPct = Number(e.target.value); render(); });
    root.querySelectorAll("[data-qav-model]").forEach((b) => {
      b.addEventListener("click", () => {
        state.modelKey = b.getAttribute("data-qav-model");
        state.ym = "ALL";
        state.showLimit = 60;
        render();
      });
    });
    root.querySelectorAll("[data-qav-k]").forEach((b) => {
      b.addEventListener("click", () => {
        const k = b.getAttribute("data-qav-k"), v = b.getAttribute("data-qav-v");
        state[k] = v;
        if (k === "period") state.ym = "ALL";
        state.showLimit = 60;
        render();
      });
    });
    root.querySelectorAll("[data-qav-ym]").forEach((td) => {
      td.addEventListener("click", () => {
        const ym = td.getAttribute("data-qav-ym");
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
    const root = document.getElementById("qtt-abdov1-root");
    if (root) root.style.display = "none";
    document.getElementById("btnAbdoV1Tab")?.classList.remove("active");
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
      if (b.id && b.id !== "btnAbdoV1Tab") b.classList.remove("active");
    });
    document.getElementById("btnAbdoV1Tab")?.classList.add("active");
    state.open = true;
    render();
    loadData();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function mountTab() {
    if (document.getElementById("btnAbdoV1Tab")) return true;
    const ref = document.getElementById("btnGoldBacktestTab")
             || document.getElementById("btnTempModelTab")
             || document.getElementById("btnRevContTab")
             || document.getElementById("btnC3BacktestTab")
             || document.getElementById("btnQtSignalsTab");
    if (!ref || !ref.parentElement) return false;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "btnAbdoV1Tab";
    btn.className = ref.className.replace(/\bactive\b/g, "").trim();
    btn.innerHTML = "⚡ abdoV1";
    btn.title = "abdoV1 · Standalone BASE 3m (SL_06H) & SNIPER 3m (SL_10H)";
    btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openView(); });
    ref.parentElement.insertBefore(btn, ref.nextSibling);
    ref.parentElement.addEventListener("click", (e) => {
      const t = e.target.closest("button");
      if (t && t.id !== "btnAbdoV1Tab" && state.open) closeView(false);
    });
    return true;
  }

  let tries = 0;
  const timer = setInterval(() => {
    tries++;
    if (mountTab() || tries > 60) clearInterval(timer);
  }, 200);
})();
