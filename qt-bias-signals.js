(function () {
  const ADMIN_EMAIL = "youssefelmimouni97@gmail.com";
  const FX_REGEX = /(EUR|GBP|JPY|CHF|CAD|AUD|NZD|DXY|FX)/i;

  const state = {
    tab: "INDEXES",
    engine: null,
    manualBiases: [],
    manualSignals: [],
    isAdmin: false,
    showAdmin: false,
    sb: null
  };

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtDateShort(iso) {
    if (!iso) return "";
    try {
      return new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        weekday: "short", day: "numeric", month: "short"
      }).format(new Date(iso));
    } catch { return iso; }
  }

  function fmtDateFull(iso) {
    if (!iso) return "";
    try {
      return new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        weekday: "short", day: "numeric", month: "short",
        hour: "2-digit", minute: "2-digit", hour12: false
      }).format(new Date(iso)) + " NY";
    } catch { return iso; }
  }

  function fmtNum(val, key) {
    const n = Number(val);
    if (!isFinite(n)) return "--";
    const dec = (key === "EURUSD" || key === "GBPUSD") ? 4 : 2;
    return n.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function injectUI() {
    const root = document.getElementById("qtt-bias-root");
    if (!root || root.dataset.mounted === "2") return;
    root.dataset.mounted = "2";

    root.innerHTML = `
      <style>
        #qtt-bias-section {
          max-width: 1180px;
          margin: 22px auto 36px;
          padding: 22px;
          background: #090b0f;
          color: #f1f5f9;
          border: 1px solid rgba(255,255,255,0.09);
          border-radius: 20px;
          font-family: -apple-system, BlinkMacSystemFont, "Inter", "SF Pro Display", sans-serif;
          box-shadow: 0 18px 46px rgba(0,0,0,0.55);
        }
        .qtb-head {
          display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
          gap: 12px; padding-bottom: 14px; border-bottom: 1px solid rgba(255,255,255,0.08);
          margin-bottom: 18px;
        }
        .qtb-title { font-size: 17px; font-weight: 700; letter-spacing: -0.01em; color: #fff; }
        .qtb-sub { font-size: 12px; color: #94a3b8; font-family: ui-monospace, Menlo, monospace; margin-top: 3px; }
        .qtb-head-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
        .qtb-pill {
          font-size: 11px; font-family: ui-monospace, Menlo, monospace;
          padding: 5px 10px; border-radius: 999px;
          border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.04); color: #cbd5e1;
        }
        .qtb-pill.auto { color: #00ff9d; border-color: rgba(0,255,157,0.35); background: rgba(0,255,157,0.08); }
        .qtb-pill-btn {
          cursor: pointer; font-size: 11px; font-family: ui-monospace, Menlo, monospace;
          padding: 5px 10px; border-radius: 999px; display: none;
          border: 1px solid rgba(251,191,36,0.35); background: rgba(251,191,36,0.08); color: #fbbf24;
        }

        .qtb-grid { display: grid; grid-template-columns: 1.05fr 1.15fr; gap: 18px; }
        @media (max-width: 880px) { .qtb-grid { grid-template-columns: 1fr; } }

        .qtb-card {
          background: #101318; border: 1px solid rgba(255,255,255,0.08);
          border-radius: 16px; padding: 20px;
        }
        .qtb-switch {
          display: inline-flex; background: #07090d; border: 1px solid rgba(255,255,255,0.1);
          border-radius: 10px; padding: 3px; margin-bottom: 18px;
        }
        .qtb-switch button {
          border: none; background: transparent; color: #94a3b8; font-size: 13px; font-weight: 600;
          padding: 7px 18px; border-radius: 7px; cursor: pointer; transition: 0.15s;
        }
        .qtb-switch button.active { background: #fff; color: #05070a; }

        .qtb-bias-main { font-size: 32px; font-weight: 700; letter-spacing: -0.025em; margin: 2px 0 12px; }
        .qtb-bias-main.long { color: #ffffff; }
        .qtb-bias-main.short { color: #ff6b81; }
        .qtb-bias-main.neutral { color: #cbd5e1; }

        .qtb-active-tag {
          display: inline-block; font-size: 12px; font-family: ui-monospace, Menlo, monospace;
          padding: 6px 12px; border-radius: 9px; border: 1px solid rgba(255,255,255,0.14);
          color: #e2e8f0; margin-bottom: 14px;
        }
        .qtb-active-tag.long { border-color: rgba(0,255,157,0.35); color: #d1fae5; }
        .qtb-active-tag.short { border-color: rgba(255,77,109,0.35); color: #ffe4e6; }

        .qtb-desc { font-size: 14px; color: #cbd5e1; line-height: 1.55; margin: 0 0 10px; }
        .qtb-meta { font-size: 12px; color: #94a3b8; margin-bottom: 14px; }
        .qtb-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 16px; }
        .qtb-chip {
          font-size: 10px; font-family: ui-monospace, Menlo, monospace;
          padding: 3px 8px; border-radius: 6px;
          background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.09); color: #94a3b8;
        }

        .qtb-price-head {
          font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase;
          color: #94a3b8; font-family: ui-monospace, Menlo, monospace;
          margin: 14px 0 8px; padding-top: 14px; border-top: 1px solid rgba(255,255,255,0.08);
        }
        .qtb-price-row {
          display: grid; grid-template-columns: 1.2fr 1fr 0.75fr; align-items: center;
          padding: 9px 0; border-bottom: 1px solid rgba(255,255,255,0.06);
          font-size: 14px;
        }
        .qtb-price-row:last-child { border-bottom: none; }
        .qtb-price-val { text-align: right; font-family: ui-monospace, Menlo, monospace; color: #f8fafc; }
        .qtb-price-chg { text-align: right; font-family: ui-monospace, Menlo, monospace; font-weight: 600; }
        .qtb-price-chg.pos { color: #00ff9d; }
        .qtb-price-chg.neg { color: #ff4d6d; }

        .qtb-foot {
          font-size: 11px; color: #64748b; text-align: center;
          margin-top: 14px; padding-top: 12px; border-top: 1px solid rgba(255,255,255,0.06);
          line-height: 1.5;
        }

        .qtb-sig-list { display: flex; flex-direction: column; gap: 10px; }
        .qtb-sig-item {
          background: #090b0f; border: 1px solid rgba(255,255,255,0.08);
          border-radius: 12px; padding: 14px;
        }
        .qtb-sig-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
        .qtb-side {
          font-size: 11px; font-weight: 700; font-family: ui-monospace, Menlo, monospace;
          padding: 3px 9px; border-radius: 999px;
        }
        .qtb-side.long { background: rgba(0,255,157,0.14); color: #00ff9d; border: 1px solid rgba(0,255,157,0.35); }
        .qtb-side.short { background: rgba(255,77,109,0.14); color: #ff4d6d; border: 1px solid rgba(255,77,109,0.35); }
        .qtb-status {
          font-size: 10px; font-weight: 700; font-family: ui-monospace, Menlo, monospace;
          padding: 3px 8px; border-radius: 6px; background: rgba(255,255,255,0.07); color: #cbd5e1;
        }
        .qtb-status.tp { background: rgba(0,255,157,0.15); color: #00ff9d; }
        .qtb-status.inv { background: rgba(255,77,109,0.15); color: #ff4d6d; }
        .qtb-lvls {
          display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;
          margin-top: 10px; padding-top: 9px; border-top: 1px solid rgba(255,255,255,0.06);
          font-family: ui-monospace, Menlo, monospace; font-size: 12px;
        }
        .qtb-lvls span { display: block; font-size: 10px; color: #64748b; text-transform: uppercase; margin-bottom: 2px; }

        .qtb-admin {
          display: none; margin-top: 16px; padding: 16px;
          background: #0d131c; border: 1px solid rgba(251,191,36,0.3); border-radius: 14px;
        }
        .qtb-admin h4 { margin: 0 0 10px; font-size: 12px; font-family: ui-monospace, Menlo, monospace; color: #fbbf24; }
        .qtb-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(145px, 1fr)); gap: 8px; margin-bottom: 12px; }
        .qtb-in, .qtb-sel {
          background: #080b10; color: #f8fafc; border: 1px solid rgba(255,255,255,0.14);
          border-radius: 8px; padding: 8px 10px; font-size: 12px; width: 100%; box-sizing: border-box;
        }
        .qtb-btn {
          background: #00ff9d; color: #05080b; border: none; border-radius: 8px;
          padding: 8px 12px; font-size: 12px; font-weight: 700; cursor: pointer;
        }
        .qtb-msg { font-size: 11px; color: #00ff9d; font-family: ui-monospace, Menlo, monospace; margin-top: 6px; min-height: 15px; }
      </style>

      <section id="qtt-bias-section">
        <div class="qtb-head">
          <div>
            <div class="qtb-title">Short-Term Bias &amp; Algorithmic QT Signals</div>
            <div class="qtb-sub">S&amp;P 500 · Nasdaq 100 · Dow · 100% Automated Engine (~3 signals / week)</div>
          </div>
          <div class="qtb-head-right">
            <span class="qtb-pill auto">● AUTO ENGINE</span>
            <span id="qtb-week-quota" class="qtb-pill">0 / 3 this week</span>
            <span id="qtb-ny-clock" class="qtb-pill">NY --:--</span>
            <button id="qtb-toggle-admin" type="button" class="qtb-pill-btn">👑 Override</button>
          </div>
        </div>

        <div class="qtb-grid">
          <div class="qtb-card">
            <div class="qtb-switch">
              <button type="button" data-qtab="INDEXES" class="active">Indexes</button>
              <button type="button" data-qtab="FX">FX</button>
            </div>
            <div id="qtb-bias-title" class="qtb-bias-main neutral">Loading engine...</div>
            <div id="qtb-bias-tag" class="qtb-active-tag">S&amp;P 500 · Nasdaq 100</div>
            <p id="qtb-bias-desc" class="qtb-desc">Syncing live 1H/4H C2 &amp; NY session structure...</p>
            <div id="qtb-bias-since" class="qtb-meta"></div>
            <div id="qtb-bias-chips" class="qtb-chips"></div>

            <div class="qtb-price-head">PRICES NOW · CHANGE ON THE DAY</div>
            <div id="qtb-prices-box"></div>

            <div id="qtb-price-foot" class="qtb-foot">
              Updates automatically every 15 minutes. Direction only, not a trade signal.
            </div>
          </div>

          <div class="qtb-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
              <span style="font-size:11px;text-transform:uppercase;letter-spacing:0.06em;color:#94a3b8;font-family:ui-monospace,Menlo,monospace;">Algorithmic Selective Signals (Max 3 / Week)</span>
              <span id="qtb-active-count" style="font-size:11px;color:#94a3b8;font-family:ui-monospace,Menlo,monospace;">0 active</span>
            </div>
            <div id="qtb-sig-list" class="qtb-sig-list"></div>
            <div class="qtb-foot" style="text-align:left;margin-top:16px;">
              Triggers automatically only on confirmed 1H C2 closure + Swing Sweep or SMT Divergence aligned with Active Daily Bias during London/NY sessions. Quiet days are normal.
            </div>
          </div>
        </div>

        <div id="qtb-admin" class="qtb-admin">
          <h4>👑 OPTIONAL ADMIN OVERRIDE (Leaves Auto-Engine running unless overridden)</h4>
          <form id="qtb-sig-form" class="qtb-form">
            <input class="qtb-in" id="qtb-s-asset" value="NAS100" required />
            <input class="qtb-in" id="qtb-s-tf" value="1H C2" required />
            <select class="qtb-sel" id="qtb-s-side">
              <option value="LONG">LONG</option>
              <option value="SHORT">SHORT</option>
            </select>
            <input class="qtb-in" id="qtb-s-entry" placeholder="Entry zone" required />
            <input class="qtb-in" id="qtb-s-stop" placeholder="Invalidation" required />
            <input class="qtb-in" id="qtb-s-tp1" placeholder="TP1" required />
            <input class="qtb-in" id="qtb-s-tp2" placeholder="TP2 (opt)" />
            <input class="qtb-in" id="qtb-s-note" placeholder="Manual note" />
            <button class="qtb-btn" type="submit">Add Manual Signal</button>
          </form>
          <div id="qtb-admin-msg" class="qtb-msg"></div>
        </div>
      </section>
    `;

    root.querySelectorAll("[data-qtab]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.tab = btn.getAttribute("data-qtab");
        root.querySelectorAll("[data-qtab]").forEach(b => b.classList.toggle("active", b === btn));
        renderAll();
      });
    });

    document.getElementById("qtb-toggle-admin")?.addEventListener("click", () => {
      state.showAdmin = !state.showAdmin;
      const box = document.getElementById("qtb-admin");
      if (box) box.style.display = state.showAdmin ? "block" : "none";
    });
  }

  function updateClock() {
    const el = document.getElementById("qtb-ny-clock");
    if (!el) return;
    const ny = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hour: "2-digit", minute: "2-digit", hour12: false
    }).format(new Date());
    el.textContent = ny + " NY";
  }

  function renderAll() {
    const eng = state.engine;
    const titleEl = document.getElementById("qtb-bias-title");
    const tagEl = document.getElementById("qtb-bias-tag");
    const descEl = document.getElementById("qtb-bias-desc");
    const sinceEl = document.getElementById("qtb-bias-since");
    const chipsEl = document.getElementById("qtb-bias-chips");
    const pricesEl = document.getElementById("qtb-prices-box");
    const footEl = document.getElementById("qtb-price-foot");
    if (!titleEl) return;

    const b = eng?.bias?.[state.tab];
    if (b) {
      const dir = (b.direction || "NEUTRAL").toUpperCase();
      const cls = dir === "LONG" ? "long" : dir === "SHORT" ? "short" : "neutral";
      titleEl.textContent = b.headline || "Stand aside";
      titleEl.className = "qtb-bias-main " + cls;
      tagEl.textContent = b.tag || "";
      tagEl.className = "qtb-active-tag " + cls;
      descEl.textContent = b.description || "";
      sinceEl.textContent = b.active_since ? ("Active since " + fmtDateShort(b.active_since)) : "";
      chipsEl.innerHTML = (b.reasons || []).map(r => `<span class="qtb-chip">${esc(r)}</span>`).join("");
    }

    const priceRows = eng?.prices?.[state.tab] || [];
    if (priceRows.length) {
      pricesEl.innerHTML = priceRows.map(p => {
        const chg = Number(p.change_pct || 0);
        const sign = chg > 0 ? "+" : "";
        const cCls = chg >= 0 ? "pos" : "neg";
        return `
          <div class="qtb-price-row">
            <span style="color:#e2e8f0;">${esc(p.label)}</span>
            <span class="qtb-price-val">${esc(fmtNum(p.price, p.key))}</span>
            <span class="qtb-price-chg ${cCls}">${sign}${chg.toFixed(2)}%</span>
          </div>`;
      }).join("");
    } else {
      pricesEl.innerHTML = `<div style="font-size:12px;color:#64748b;padding:8px 0;">Syncing prices...</div>`;
    }

    if (eng?.updated_ny_display && footEl) {
      footEl.textContent = `Prices up to ${eng.updated_ny_display} · updates automatically every 15 min. Direction only, not a trade signal.`;
    }

    // Merge auto signals + any optional manual signals
    const autoSigs = Array.isArray(eng?.signals) ? eng.signals : [];
    const merged = [...autoSigs, ...state.manualSignals]
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

    const weekUsed = eng?.weekly_quota?.used ?? 0;
    const weekMax = eng?.weekly_quota?.max ?? 3;
    const activeCount = merged.filter(s => s.status === "ACTIVE").length;

    const weekEl = document.getElementById("qtb-week-quota");
    const cntEl = document.getElementById("qtb-active-count");
    if (weekEl) weekEl.textContent = `${weekUsed} / ${weekMax} this week`;
    if (cntEl) cntEl.textContent = `${activeCount} active`;

    const listEl = document.getElementById("qtb-sig-list");
    if (!merged.length) {
      listEl.innerHTML = `
        <div style="font-size:13px;color:#94a3b8;padding:14px;border:1px dashed rgba(255,255,255,0.1);border-radius:10px;line-height:1.5;">
          Engine is scanning 1H/4H C2 + SMT every 15 min. No high-conviction setup triggered yet — quiet days are normal.
        </div>`;
      return;
    }

    listEl.innerHTML = merged.slice(0, 6).map(s => {
      const isLong = s.side === "LONG";
      const stCls = s.status === "TP HIT" ? "tp" : s.status === "INVALIDATED" ? "inv" : "";
      const srcTag = s.source === "AUTO" ? "AUTO" : "MANUAL";
      return `
        <div class="qtb-sig-item">
          <div class="qtb-sig-top">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="qtb-side ${isLong ? "long" : "short"}">${esc(s.side)} ${isLong ? "▲" : "▼"}</span>
              <strong style="font-size:14px;color:#fff;">${esc(s.asset)}</strong>
              <span style="font-size:11px;color:#94a3b8;font-family:ui-monospace,Menlo,monospace;">${esc(s.timeframe)} · ${esc(s.ny_session || "NY")} · ${srcTag}</span>
            </div>
            <span class="qtb-status ${stCls}">${esc(s.status)}</span>
          </div>
          ${s.rationale ? `<div style="font-size:12px;color:#cbd5e1;margin-top:8px;">${esc(s.rationale)} · <span style="color:#64748b;">${esc(fmtDateFull(s.created_at))}</span></div>` : ""}
          <div class="qtb-lvls">
            <div><span>Entry</span><strong>${esc(s.entry_zone)}</strong></div>
            <div><span>Invalidation</span><strong>${esc(s.stop_level)}</strong></div>
            <div><span>Targets</span><strong>${esc(s.target_1)}${s.target_2 ? " / " + esc(s.target_2) : ""}</strong></div>
          </div>
        </div>`;
    }).join("");
  }

  async function fetchEngine() {
    try {
      const res = await fetch("qt-engine.json?t=" + Date.now(), { cache: "no-store" });
      if (res.ok) {
        state.engine = await res.json();
        renderAll();
      }
    } catch {}
  }

  async function syncSupabase() {
    if (!state.sb) return;
    const { data } = await state.sb.auth.getUser();
    const email = (data?.user?.email || "").toLowerCase();
    state.isAdmin = email === ADMIN_EMAIL;
    const btn = document.getElementById("qtb-toggle-admin");
    if (btn) btn.style.display = state.isAdmin ? "inline-block" : "none";

    const sRes = await state.sb.from("qt_signals").select("*").order("created_at", { ascending: false }).limit(6);
    if (!sRes.error && sRes.data) {
      state.manualSignals = sRes.data;
      renderAll();
    }
  }

  function bindForm() {
    document.getElementById("qtb-sig-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.sb) return;
      const payload = {
        asset: document.getElementById("qtb-s-asset").value.trim().toUpperCase(),
        timeframe: document.getElementById("qtb-s-tf").value.trim(),
        side: document.getElementById("qtb-s-side").value,
        status: "ACTIVE",
        entry_zone: document.getElementById("qtb-s-entry").value.trim(),
        stop_level: document.getElementById("qtb-s-stop").value.trim(),
        target_1: document.getElementById("qtb-s-tp1").value.trim(),
        target_2: document.getElementById("qtb-s-tp2").value.trim() || null,
        rationale: document.getElementById("qtb-s-note").value.trim() || null
      };
      const msg = document.getElementById("qtb-admin-msg");
      const { error } = await state.sb.from("qt_signals").insert(payload);
      if (error) {
        if (msg) { msg.style.color = "#ff4d6d"; msg.textContent = "Error: " + error.message; }
        return;
      }
      if (msg) { msg.style.color = "#00ff9d"; msg.textContent = "Manual signal added."; }
      e.target.reset();
      document.getElementById("qtb-s-asset").value = "NAS100";
      document.getElementById("qtb-s-tf").value = "1H C2";
      await syncSupabase();
    });
  }

  function boot() {
    injectUI();
    updateClock();
    setInterval(updateClock, 15000);
    bindForm();
    fetchEngine();
    setInterval(fetchEngine, 60000);

    let tries = 0;
    const timer = setInterval(async () => {
      tries++;
      if (window.__yqSb) {
        clearInterval(timer);
        state.sb = window.__yqSb;
        await syncSupabase();
        state.sb.auth.onAuthStateChange(() => syncSupabase());
      } else if (tries > 30) {
        clearInterval(timer);
      }
    }, 200);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
