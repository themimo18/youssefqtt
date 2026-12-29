(() => {
  "use strict";

  const DATA_URL = "qt-gold-backtest.json";
  const OTHER_VIEWS = [
    "qtt-bias-root", "qtt-backtest-root", "qtt-4h-backtest-root",
    "qtt-c3-backtest-root", "qtt-revcont-root", "qtt-tempmodel-root", "qtt-tempmodel-v2-root", "qtt-tempmodel-25-root", "qtt-tempmodel-25-v2-root", "qtt-abdov1-root",
    "v11JournalView", "v83NewsPlan", "v84LiveFeed", "v85ArFeed",
    "v89CalcView", "v90SmtView", "v12GeoMacro",
    "newsPlanView", "smtView", "calcView", "geoView"
  ];
  const YEARS = ["2022", "2023", "2024", "2025", "2026"];
  const MONTHS = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];

  const state = {
    open: false,
    loading: false,
    data: null,
    error: null,
    rrMode: "2R",      // 2R | 3R
    costMode: "REAL",  // REAL | GROSS | STRESS
    period: "ALL",     // ALL | 6M | 2M | 2026..2022
    ym: "ALL",
    side: "ALL",       // ALL | LONG | SHORT
    clsType: "ALL",    // ALL | CLS_IN | CLS_OUT
    outcome: "ALL",    // ALL | TP | EOD | SL
    account: 100000,
    riskPct: 0.5,
    compound: false,
    showLimit: 60,
  };

  const esc = (s) => String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");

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

  function injectStyles() {
    if (document.getElementById("qtt-gold-bt-style")) return;
    const st = document.createElement("style");
    st.id = "qtt-gold-bt-style";
    st.textContent = `
      #qtt-gold-bt-root {
        display: none; max-width: 1340px; margin: 0 auto;
        padding: 18px 16px 72px; color: #eef2ff; font-family: inherit;
      }
      .qgb-wrap {
        background: radial-gradient(120% 90% at 10% 0%, rgba(255,184,0,.16), transparent 52%),
                    radial-gradient(90% 80% at 90% 0%, rgba(0,255,157,.10), transparent 55%),
                    rgba(10, 14, 22, 0.96);
        border: 1px solid rgba(255,184,0,.35); border-radius: 18px;
        padding: 20px; box-shadow: 0 24px 60px rgba(0,0,0,.52);
      }
      .qgb-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 14px; padding-bottom: 16px; border-bottom: 1px solid rgba(255,255,255,.08); }
      .qgb-title { font-size: 21px; font-weight: 800; display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
      .qgb-badge { font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 999px; background: rgba(255,184,0,.18); border: 1px solid rgba(255,184,0,.55); color: #ffd166; text-transform: uppercase; }
      .qgb-badge.green { background: rgba(0,255,157,.15); border-color: rgba(0,255,157,.5); color: #00ff9d; }
      .qgb-sub { font-size: 12.5px; color: rgba(226,232,240,.68); margin-top: 5px; }
      .qgb-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; margin: 12px 0; padding: 11px 14px; border-radius: 12px; background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.07); }
      .qgb-filters { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
      .qgb-sep { width: 1px; height: 20px; background: rgba(255,255,255,.12); margin: 0 4px; }
      .qgb-btn { background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.12); color: rgba(241,245,249,.82); font-size: 11.5px; font-weight: 600; padding: 5px 10px; border-radius: 8px; cursor: pointer; }
      .qgb-btn:hover { background: rgba(255,255,255,.1); color: #fff; }
      .qgb-btn.active { background: linear-gradient(135deg, rgba(255,184,0,.24), rgba(0,255,157,.16)); border-color: #ffb800; color: #ffd166; }
      .qgb-sim { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; padding: 11px 14px; border-radius: 12px; margin-bottom: 16px; background: rgba(255,184,0,.07); border: 1px solid rgba(255,184,0,.25); font-size: 12px; }
      .qgb-sim select { background: rgba(10,14,22,.9); border: 1px solid rgba(255,255,255,.18); color: #fff; border-radius: 8px; padding: 5px 9px; font-size: 12px; font-weight: 700; }
      .qgb-sim-res { margin-left: auto; display: flex; flex-wrap: wrap; gap: 14px; align-items: center; font-family: ui-monospace, Menlo, monospace; font-size: 12.5px; }
      .qgb-kpis { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; margin-bottom: 16px; }
      @media (max-width: 1080px) { .qgb-kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
      @media (max-width: 600px)  { .qgb-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      .qgb-kpi { background: rgba(255,255,255,.03); border: 1px solid rgba(255,255,255,.08); border-radius: 13px; padding: 13px 14px; }
      .qgb-kpi-lbl { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: rgba(226,232,240,.58); font-weight: 700; }
      .qgb-kpi-val { font-size: 22px; font-weight: 800; margin-top: 5px; font-family: ui-monospace, Menlo, monospace; }
      .qgb-kpi-sub { font-size: 11px; color: rgba(226,232,240,.58); margin-top: 3px; }
      .qgb-pos { color: #00ff9d !important; }
      .qgb-neg { color: #ff5c7a !important; }
      .qgb-gold { color: #ffd166 !important; }
      .qgb-card { background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.08); border-radius: 14px; padding: 15px 16px; margin-bottom: 16px; }
      .qgb-card-h { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 11px; }
      .qgb-card-t { font-size: 13px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; color: #e2e8f0; }
      .qgb-tbl-wrap { overflow-x: auto; }
      .qgb-tbl { width: 100%; border-collapse: collapse; font-size: 12px; font-family: ui-monospace, Menlo, monospace; }
      .qgb-tbl th { text-align: left; font-size: 10.5px; text-transform: uppercase; color: rgba(226,232,240,.58); padding: 8px 9px; border-bottom: 1px solid rgba(255,255,255,.1); white-space: nowrap; }
      .qgb-tbl td { padding: 7px 9px; border-bottom: 1px solid rgba(255,255,255,.05); white-space: nowrap; }
      .qgb-pill { display: inline-block; padding: 2px 7px; border-radius: 6px; font-size: 10.5px; font-weight: 800; }
      .qgb-pill.long { background: rgba(0,255,157,.14); color: #00ff9d; border: 1px solid rgba(0,255,157,.35); }
      .qgb-pill.short { background: rgba(255,92,122,.14); color: #ff6b85; border: 1px solid rgba(255,92,122,.35); }
      .qgb-pill.tp { background: rgba(0,255,157,.18); color: #00ff9d; }
      .qgb-pill.sl { background: rgba(255,92,122,.18); color: #ff6b85; }
      .qgb-pill.eod { background: rgba(157,0,255,.22); color: #dfb0ff; }
      .qgb-hm { width: 100%; border-collapse: separate; border-spacing: 4px; font-family: ui-monospace, Menlo, monospace; font-size: 11px; }
      .qgb-hm th { color: rgba(226,232,240,.65); font-size: 10px; padding: 4px; text-align: center; }
      .qgb-hm td { text-align: center; padding: 6px 4px; border-radius: 7px; font-weight: 700; cursor: pointer; }
      .qgb-hm td.active { outline: 2px solid #ffd166; }
      .qgb-rules { margin: 0; padding-left: 18px; display: grid; gap: 6px; font-size: 12.5px; color: rgba(226,232,240,.84); }
    `;
    document.head.appendChild(st);
  }

  function ensureRoot() {
    let root = document.getElementById("qtt-gold-bt-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "qtt-gold-bt-root";
      const anchor = document.querySelector("main") || document.body;
      anchor.parentNode.insertBefore(root, anchor.nextSibling);
    }
    return root;
  }

  function filteredTrades() {
    const all = (state.data && state.data.trades) || [];
    const cut2m = (state.data && state.data.period && state.data.period.cut_2m) || "2026-10-24";
    const cut6m = (state.data && state.data.period && state.data.period.cut_6m) || "2026-06-24";
    return all.filter((t) => {
      if (state.ym !== "ALL" && t.month !== state.ym) return false;
      if (state.period === "2M" && t.date < cut2m) return false;
      if (state.period === "6M" && t.date < cut6m) return false;
      if (/^\d{4}$/.test(state.period) && t.year !== state.period) return false;
      if (state.side !== "ALL" && t.side !== state.side) return false;
      if (state.clsType !== "ALL" && t.cls_type !== state.clsType) return false;
      if (state.outcome !== "ALL" && legObj(t).status !== state.outcome) return false;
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
      slSum += t.risk_usd;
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
    const stroke = pos ? "#ffd166" : "#ff5c7a";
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
    if (state.loading) { root.innerHTML = `<div class="qgb-wrap">Loading Gold Backtest (XAUUSD 5Y)...</div>`; return; }
    if (state.error || !state.data) { root.innerHTML = `<div class="qgb-wrap">Error: ${esc(state.error || "No data")}</div>`; return; }

    const ts = filteredTrades();
    const st = computeStats(ts);
    const sim = simAccount(ts);
    const btn = (k, v, lbl) => `<button type="button" class="qgb-btn ${state[k] === v ? "active" : ""}" data-qgb-k="${k}" data-qgb-v="${v}">${lbl}</button>`;

    const byYm = {};
    for (const t of state.data.trades) byYm[t.month] = (byYm[t.month] || 0) + tradeR(t);
    const hmRows = YEARS.map((y) => {
      let yTot = 0;
      const cells = MONTHS.map((_, idx) => {
        const key = `${y}-${String(idx + 1).padStart(2, "0")}`;
        const v = byYm[key];
        if (v == null) return `<td style="background:rgba(255,255,255,.02);color:rgba(226,232,240,.25);">--</td>`;
        yTot += v;
        const bg = v > 0 ? `rgba(0,255,157,${Math.min(.42, .12 + Math.abs(v) * .05).toFixed(2)})`
                 : v < 0 ? `rgba(255,92,122,${Math.min(.42, .12 + Math.abs(v) * .05).toFixed(2)})` : "rgba(255,255,255,.04)";
        return `<td class="${state.ym === key ? "active" : ""}" data-qgb-ym="${key}" style="background:${bg};color:${v >= 0 ? "#00ff9d" : "#ff8aa0"};">${v >= 0 ? "+" : ""}${v.toFixed(1)}</td>`;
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
        <td><span class="qgb-pill ${t.side === "LONG" ? "long" : "short"}">${t.side}</span></td>
        <td>${t.cls_type}</td>
        <td>$${t.entry.toFixed(2)}</td>
        <td>$${t.sl.toFixed(2)}</td>
        <td>$${t.risk_usd.toFixed(2)}</td>
        <td>$${o.tp.toFixed(2)}</td>
        <td>${o.mfe_r.toFixed(2)}R</td>
        <td><span class="qgb-pill ${stCls}">${o.status}</span></td>
        <td class="${r >= 0 ? "qgb-pos" : "qgb-neg"}">${fmtR(r)}</td>
      </tr>`;
    }).join("");

    root.innerHTML = `
      <div class="qgb-wrap">
        <div class="qgb-head">
          <div>
            <div class="qgb-title">
              🥇 Gold Backtest · XAUUSD
              <span class="qgb-badge">10H REV + TWO · SL_06H</span>
              <span class="qgb-badge green">5/5 GREEN YEARS</span>
            </div>
            <div class="qgb-sub">${esc(state.data.period.start)} → ${esc(state.data.period.end)} · 10:00–13:30 NY · 3m CISD Reversal + Weekly Open · Forced EOD 16:00 NY</div>
          </div>
          <button type="button" class="qgb-btn" id="qgbClose">✕ Close</button>
        </div>

        <div class="qgb-bar">
          <div class="qgb-filters">
            ${btn("period", "ALL", "5Y ALL")}
            ${btn("period", "6M", "6M")}
            ${btn("period", "2M", "2M")}
            ${YEARS.slice().reverse().map((y) => btn("period", y, y)).join("")}
            <span class="qgb-sep"></span>
            ${btn("rrMode", "2R", "TP 1:2")}
            ${btn("rrMode", "3R", "TP 1:3")}
            <span class="qgb-sep"></span>
            ${btn("costMode", "REAL", "Real ($0.35)")}
            ${btn("costMode", "GROSS", "Gross ($0)")}
            ${btn("costMode", "STRESS", "Stress ($0.70)")}
            <span class="qgb-sep"></span>
            ${btn("side", "ALL", "All Sides")}
            ${btn("side", "LONG", "LONG")}
            ${btn("side", "SHORT", "SHORT")}
            <span class="qgb-sep"></span>
            ${btn("clsType", "ALL", "All 06H")}
            ${btn("clsType", "CLS_IN", "CLS_IN")}
            ${btn("clsType", "CLS_OUT", "CLS_OUT")}
            ${state.ym !== "ALL" ? `<button type="button" class="qgb-btn active" id="qgbClearYm">Month: ${esc(state.ym)} ✕</button>` : ""}
          </div>
        </div>

        <div class="qgb-sim">
          <label>Account</label>
          <select id="qgbAcc">${[10000,25000,50000,100000,200000].map(v => `<option value="${v}" ${state.account===v?"selected":""}>$${v.toLocaleString()}</option>`).join("")}</select>
          <label>Risk/Trade</label>
          <select id="qgbRisk">${[0.25,0.5,1,1.5,2].map(v => `<option value="${v}" ${state.riskPct===v?"selected":""}>${v}%</option>`).join("")}</select>
          <button type="button" class="qgb-btn ${state.compound ? "active" : ""}" id="qgbComp">Compound: ${state.compound ? "ON" : "OFF"}</button>
          <div class="qgb-sim-res">
            <span>Net: <strong class="${sim.pnl >= 0 ? "qgb-pos" : "qgb-neg"}">${fmtMoney(sim.pnl)} (${sim.roi >= 0 ? "+" : ""}${sim.roi.toFixed(1)}%)</strong></span>
            <span>Max DD: <strong class="qgb-neg">-${sim.maxDdPct.toFixed(1)}%</strong></span>
            <span>End: <strong class="qgb-gold">$${Math.round(sim.endBal).toLocaleString()}</strong></span>
          </div>
        </div>

        <div class="qgb-kpis">
          <div class="qgb-kpi"><div class="qgb-kpi-lbl">Net Return</div><div class="qgb-kpi-val ${st.tot >= 0 ? "qgb-pos" : "qgb-neg"}">${fmtR(st.tot)}</div><div class="qgb-kpi-sub">${st.n} trades (${(st.n/260).toFixed(1)}/wk)</div></div>
          <div class="qgb-kpi"><div class="qgb-kpi-lbl">Profit Factor</div><div class="qgb-kpi-val qgb-gold">${st.pf.toFixed(2)}</div><div class="qgb-kpi-sub">WR ${st.wr.toFixed(1)}%</div></div>
          <div class="qgb-kpi"><div class="qgb-kpi-lbl">Max Drawdown</div><div class="qgb-kpi-val qgb-neg">${st.dd.toFixed(2)}R</div><div class="qgb-kpi-sub">MaxL ${st.maxL}</div></div>
          <div class="qgb-kpi"><div class="qgb-kpi-lbl">Return / DD</div><div class="qgb-kpi-val qgb-pos">${st.rdd.toFixed(2)}</div><div class="qgb-kpi-sub">Avg SL $${st.avgSl.toFixed(2)}</div></div>
          <div class="qgb-kpi"><div class="qgb-kpi-lbl">TP / EOD / SL</div><div class="qgb-kpi-val">${st.tp}/${st.eod}/${st.sl}</div><div class="qgb-kpi-sub">16:00 NY EOD</div></div>
          <div class="qgb-kpi"><div class="qgb-kpi-lbl">Cost Mode</div><div class="qgb-kpi-val qgb-gold">${state.costMode}</div><div class="qgb-kpi-sub">Target ${state.rrMode}</div></div>
        </div>

        <div class="qgb-card">
          <div class="qgb-card-h"><span class="qgb-card-t">Cumulative Equity Curve (R)</span></div>
          ${buildEquitySvg(st.curve)}
        </div>

        <div class="qgb-card">
          <div class="qgb-card-h"><span class="qgb-card-t">60-Month Performance Heatmap (Click Month to Filter)</span></div>
          <div class="qgb-tbl-wrap">
            <table class="qgb-hm">
              <thead><tr><th>Year</th>${MONTHS.map(m => `<th>${m}</th>`).join("")}<th>Total</th></tr></thead>
              <tbody>${hmRows}</tbody>
            </table>
          </div>
        </div>

        <div class="qgb-card">
          <div class="qgb-card-h"><span class="qgb-card-t">Model Rules</span></div>
          <ul class="qgb-rules">${(state.data.rules || []).map(r => `<li>${esc(r)}</li>`).join("")}</ul>
        </div>

        <div class="qgb-card">
          <div class="qgb-card-h">
            <span class="qgb-card-t">Trade Log (${shown.length} of ${ts.length})</span>
            ${ts.length > state.showLimit ? `<button type="button" class="qgb-btn" id="qgbMore">Load More</button>` : ""}
          </div>
          <div class="qgb-tbl-wrap">
            <table class="qgb-tbl">
              <thead><tr><th>#</th><th>Entry (NY)</th><th>Exit</th><th>Hold</th><th>Side</th><th>06H</th><th>Entry</th><th>SL</th><th>Risk</th><th>TP</th><th>MFE</th><th>Status</th><th>Net R</th></tr></thead>
              <tbody>${rows || `<tr><td colspan="13" style="text-align:center;padding:20px;">No trades</td></tr>`}</tbody>
            </table>
          </div>
        </div>
      </div>`;

    root.querySelector("#qgbClose")?.addEventListener("click", () => closeView(true));
    root.querySelector("#qgbClearYm")?.addEventListener("click", () => { state.ym = "ALL"; render(); });
    root.querySelector("#qgbMore")?.addEventListener("click", () => { state.showLimit += 100; render(); });
    root.querySelector("#qgbComp")?.addEventListener("click", () => { state.compound = !state.compound; render(); });
    root.querySelector("#qgbAcc")?.addEventListener("change", (e) => { state.account = Number(e.target.value); render(); });
    root.querySelector("#qgbRisk")?.addEventListener("change", (e) => { state.riskPct = Number(e.target.value); render(); });
    root.querySelectorAll("[data-qgb-k]").forEach((b) => {
      b.addEventListener("click", () => {
        const k = b.getAttribute("data-qgb-k"), v = b.getAttribute("data-qgb-v");
        state[k] = v;
        if (k === "period") state.ym = "ALL";
        state.showLimit = 60;
        render();
      });
    });
    root.querySelectorAll("[data-qgb-ym]").forEach((td) => {
      td.addEventListener("click", () => {
        const ym = td.getAttribute("data-qgb-ym");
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
    const root = document.getElementById("qtt-gold-bt-root");
    if (root) root.style.display = "none";
    document.getElementById("btnGoldBacktestTab")?.classList.remove("active");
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
      if (b.id && b.id !== "btnGoldBacktestTab") b.classList.remove("active");
    });
    document.getElementById("btnGoldBacktestTab")?.classList.add("active");
    state.open = true;
    render();
    loadData();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function mountTab() {
    if (document.getElementById("btnGoldBacktestTab")) return true;
    const ref = document.getElementById("btnTempModelTab")
             || document.getElementById("btnRevContTab")
             || document.getElementById("btnC3BacktestTab")
             || document.getElementById("btnQtSignalsTab");
    if (!ref || !ref.parentElement) return false;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "btnGoldBacktestTab";
    btn.className = ref.className.replace(/\bactive\b/g, "").trim();
    btn.innerHTML = "🥇 Gold Backtest";
    btn.title = "XAUUSD 10H REV + TWO (SL_06H · 1:2 · 5/5 Green Years)";
    btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openView(); });
    ref.parentElement.insertBefore(btn, ref.nextSibling);
    // Hide Gold Backtest when another nav tab is clicked
    ref.parentElement.addEventListener("click", (e) => {
      const t = e.target.closest("button");
      if (t && t.id !== "btnGoldBacktestTab" && state.open) closeView(false);
    });
    return true;
  }

  let tries = 0;
  const timer = setInterval(() => {
    tries++;
    if (mountTab() || tries > 60) clearInterval(timer);
  }, 200);
})();
