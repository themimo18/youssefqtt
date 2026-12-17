(function () {
  const ADMIN_EMAIL = "youssefelmimouni97@gmail.com";
  const FX_REGEX = /(EUR|GBP|JPY|CHF|CAD|AUD|NZD|DXY|FX)/i;

  const state = {
    tab: "INDEXES",
    biases: [],
    signals: [],
    isAdmin: false,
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

  function injectUI() {
    const root = document.getElementById("qtt-bias-root");
    if (!root || root.dataset.mounted) return;
    root.dataset.mounted = "1";

    root.innerHTML = `
      <style>
        #qtt-bias-section {
          max-width: 1180px;
          margin: 22px auto 34px;
          padding: 20px;
          background: #0a0d12;
          color: #f1f5f9;
          border: 1px solid rgba(255,255,255,0.09);
          border-radius: 18px;
          font-family: -apple-system, BlinkMacSystemFont, "Inter", "SF Pro Display", sans-serif;
          box-shadow: 0 14px 40px rgba(0,0,0,0.45);
        }
        .qtb-head {
          display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
          gap: 12px; padding-bottom: 14px; border-bottom: 1px solid rgba(255,255,255,0.08);
          margin-bottom: 18px;
        }
        .qtb-title { font-size: 16px; font-weight: 700; letter-spacing: -0.01em; color: #fff; }
        .qtb-sub { font-size: 12px; color: #94a3b8; font-family: ui-monospace, Menlo, monospace; margin-top: 3px; }
        .qtb-head-right { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
        .qtb-pill {
          font-size: 11px; font-family: ui-monospace, Menlo, monospace;
          padding: 5px 10px; border-radius: 999px;
          border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.04); color: #cbd5e1;
        }
        .qtb-pill.ny { color: #00ff9d; border-color: rgba(0,255,157,0.3); background: rgba(0,255,157,0.08); }

        .qtb-grid { display: grid; grid-template-columns: 1fr 1.25fr; gap: 16px; }
        @media (max-width: 880px) { .qtb-grid { grid-template-columns: 1fr; } }

        .qtb-card {
          background: #10151d; border: 1px solid rgba(255,255,255,0.08);
          border-radius: 14px; padding: 18px;
        }
        .qtb-switch {
          display: inline-flex; background: #080b0f; border: 1px solid rgba(255,255,255,0.1);
          border-radius: 10px; padding: 3px; margin-bottom: 16px;
        }
        .qtb-switch button {
          border: none; background: transparent; color: #94a3b8; font-size: 12px; font-weight: 600;
          padding: 6px 14px; border-radius: 7px; cursor: pointer; transition: 0.15s;
        }
        .qtb-switch button.active { background: #fff; color: #05070a; }

        .qtb-bias-main { font-size: 28px; font-weight: 700; letter-spacing: -0.02em; margin: 4px 0 10px; }
        .qtb-bias-main.long { color: #00ff9d; }
        .qtb-bias-main.short { color: #ff4d6d; }
        .qtb-bias-main.neutral { color: #e2e8f0; }

        .qtb-active-tag {
          display: inline-block; font-size: 11px; font-family: ui-monospace, Menlo, monospace;
          padding: 5px 11px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.14);
          color: #e2e8f0; margin-bottom: 12px;
        }
        .qtb-desc { font-size: 14px; color: #cbd5e1; line-height: 1.55; margin: 0 0 10px; }
        .qtb-meta { font-size: 12px; color: #64748b; margin-bottom: 12px; }
        .qtb-foot {
          font-size: 11px; color: #94a3b8; border-top: 1px solid rgba(255,255,255,0.07);
          padding-top: 12px; margin-top: 12px; line-height: 1.5;
        }

        .qtb-sig-list { display: flex; flex-direction: column; gap: 10px; }
        .qtb-sig-item {
          background: #0a0d12; border: 1px solid rgba(255,255,255,0.08);
          border-radius: 12px; padding: 13px 14px;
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
        .qtb-adm-acts { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 10px; }
        .qtb-adm-acts button {
          font-size: 10px; font-family: ui-monospace, Menlo, monospace; cursor: pointer;
          padding: 4px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.14);
          background: #141b26; color: #cbd5e1;
        }
        .qtb-adm-acts button:hover { border-color: #00ff9d; color: #fff; }

        .qtb-admin {
          display: none; margin-top: 16px; padding: 16px;
          background: #0d131c; border: 1px solid rgba(0,255,157,0.3); border-radius: 14px;
        }
        .qtb-admin h4 { margin: 0 0 10px; font-size: 12px; font-family: ui-monospace, Menlo, monospace; color: #00ff9d; }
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
            <div class="qtb-title">Short-Term Bias &amp; QT Signals</div>
            <div class="qtb-sub">NAS100 · S&amp;P 500 · Daily Bias + Selective Setups (~3 / week)</div>
          </div>
          <div class="qtb-head-right">
            <span id="qtb-week-quota" class="qtb-pill">0 / 3 this week</span>
            <span id="qtb-ny-clock" class="qtb-pill ny">NY --:-- ET</span>
          </div>
        </div>

        <div class="qtb-grid">
          <div class="qtb-card">
            <div class="qtb-switch">
              <button type="button" data-qtab="INDEXES" class="active">Indexes</button>
              <button type="button" data-qtab="FX">FX</button>
            </div>
            <div id="qtb-bias-title" class="qtb-bias-main neutral">No active bias</div>
            <div id="qtb-bias-tag" class="qtb-active-tag">NAS100 · S&amp;P 500 · Standby</div>
            <p id="qtb-bias-desc" class="qtb-desc">Daily directional bias will appear here once published before NY session.</p>
            <div id="qtb-bias-since" class="qtb-meta">Waiting for update</div>
            <div class="qtb-foot">
              Direction only, not a trade signal. Quiet days are normal — entries require 1H/4H C2 closure + LTF sweep &amp; shift.
            </div>
          </div>

          <div class="qtb-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
              <span style="font-size:11px;text-transform:uppercase;letter-spacing:0.06em;color:#94a3b8;font-family:ui-monospace,Menlo,monospace;">Selective Signals (Quality Only)</span>
              <span id="qtb-active-count" style="font-size:11px;color:#94a3b8;font-family:ui-monospace,Menlo,monospace;">0 active</span>
            </div>
            <div id="qtb-sig-list" class="qtb-sig-list"></div>
          </div>
        </div>

        <div id="qtb-admin" class="qtb-admin">
          <h4>👑 ADMIN PUBLISHER — DAILY BIAS</h4>
          <form id="qtb-bias-form" class="qtb-form">
            <input class="qtb-in" id="qtb-b-asset" value="NAS100 · S&P 500" placeholder="Asset (NAS100 or EURUSD)" required />
            <select class="qtb-sel" id="qtb-b-dir">
              <option value="LONG">Longs favoured</option>
              <option value="SHORT">Shorts favoured</option>
              <option value="NEUTRAL">Neutral / Stand aside</option>
            </select>
            <input class="qtb-in" id="qtb-b-head" placeholder="Headline (optional)" />
            <input class="qtb-in" id="qtb-b-notes" placeholder="Context (QT / NY Open / C2)" required />
            <button class="qtb-btn" type="submit">Update Bias</button>
          </form>

          <h4>👑 ADMIN PUBLISHER — SELECTIVE SIGNAL (MAX ~3/WEEK)</h4>
          <form id="qtb-sig-form" class="qtb-form">
            <input class="qtb-in" id="qtb-s-asset" value="NAS100" required />
            <input class="qtb-in" id="qtb-s-tf" value="1H C2" required />
            <select class="qtb-sel" id="qtb-s-side">
              <option value="LONG">LONG</option>
              <option value="SHORT">SHORT</option>
            </select>
            <input class="qtb-in" id="qtb-s-entry" placeholder="Entry zone" required />
            <input class="qtb-in" id="qtb-s-stop" placeholder="Invalidation / Sweep" required />
            <input class="qtb-in" id="qtb-s-tp1" placeholder="TP1" required />
            <input class="qtb-in" id="qtb-s-tp2" placeholder="TP2 (optional)" />
            <input class="qtb-in" id="qtb-s-note" placeholder="QT / C2 rationale" />
            <button class="qtb-btn" type="submit">Publish Signal</button>
          </form>
          <div id="qtb-admin-msg" class="qtb-msg"></div>
        </div>
      </section>
    `;

    root.querySelectorAll("[data-qtab]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.tab = btn.getAttribute("data-qtab");
        root.querySelectorAll("[data-qtab]").forEach(b => b.classList.toggle("active", b === btn));
        renderBias();
      });
    });
  }

  function updateClock() {
    const el = document.getElementById("qtb-ny-clock");
    if (!el) return;
    const ny = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      weekday: "short", month: "short", day: "numeric",
      hour: "2-digit", minute: "2-digit", hour12: false
    }).format(new Date());
    el.textContent = ny + " NY";
  }

  function fmtDate(iso) {
    if (!iso) return "";
    try {
      return new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        weekday: "short", day: "numeric", month: "short",
        hour: "2-digit", minute: "2-digit", hour12: false
      }).format(new Date(iso)) + " NY";
    } catch { return iso; }
  }

  function renderBias() {
    const titleEl = document.getElementById("qtb-bias-title");
    const tagEl = document.getElementById("qtb-bias-tag");
    const descEl = document.getElementById("qtb-bias-desc");
    const sinceEl = document.getElementById("qtb-bias-since");
    if (!titleEl) return;

    const match = state.biases.find(b => {
      const isFx = FX_REGEX.test(b.asset || "");
      return state.tab === "FX" ? isFx : !isFx;
    });

    if (!match) {
      titleEl.textContent = "Stand aside";
      titleEl.className = "qtb-bias-main neutral";
      tagEl.textContent = (state.tab === "FX" ? "FX Majors" : "NAS100 · S&P 500") + " · Quiet";
      descEl.textContent = "No high-conviction daily bias active for this market right now.";
      sinceEl.textContent = "Quiet days are normal.";
      return;
    }

    const dir = (match.direction || "NEUTRAL").toUpperCase();
    const defaultTitle = dir === "LONG" ? "Longs favoured" : dir === "SHORT" ? "Shorts favoured" : "Neutral / Range";
    titleEl.textContent = match.headline || defaultTitle;
    titleEl.className = "qtb-bias-main " + (dir === "LONG" ? "long" : dir === "SHORT" ? "short" : "neutral");
    tagEl.textContent = `${match.asset || "NAS100"} · ${dir === "NEUTRAL" ? "Standby" : "Active"}`;
    descEl.textContent = match.notes || "Bias active based on Quarterly Theory & 1H/4H C2 structure. Find your own LTF execution.";
    sinceEl.textContent = "Active since " + fmtDate(match.updated_at);
  }

  function renderSignals() {
    const list = document.getElementById("qtb-sig-list");
    const countEl = document.getElementById("qtb-active-count");
    const weekEl = document.getElementById("qtb-week-quota");
    if (!list) return;

    const now = new Date();
    const day = (now.getDay() + 6) % 7; // Mon=0
    const monday = new Date(now);
    monday.setHours(0, 0, 0, 0);
    monday.setDate(now.getDate() - day);

    const weekCount = state.signals.filter(s => new Date(s.created_at) >= monday).length;
    const activeCount = state.signals.filter(s => s.status === "ACTIVE").length;
    if (weekEl) weekEl.textContent = `${weekCount} / 3 this week`;
    if (countEl) countEl.textContent = `${activeCount} active`;

    if (!state.signals.length) {
      list.innerHTML = `<div style="font-size:13px;color:#64748b;padding:12px 0;">No selective signals published yet. Waiting for clean 1H/4H C2 + NY alignment.</div>`;
      return;
    }

    list.innerHTML = state.signals.slice(0, 6).map(s => {
      const isLong = s.side === "LONG";
      const stCls = s.status === "TP HIT" ? "tp" : s.status === "INVALIDATED" ? "inv" : "";
      const adminBtns = state.isAdmin ? `
        <div class="qtb-adm-acts">
          <button type="button" data-qst="ACTIVE" data-qid="${esc(s.id)}">ACTIVE</button>
          <button type="button" data-qst="TP HIT" data-qid="${esc(s.id)}">TP HIT</button>
          <button type="button" data-qst="INVALIDATED" data-qid="${esc(s.id)}">INVALIDATED</button>
          <button type="button" data-qst="CLOSED" data-qid="${esc(s.id)}">CLOSED</button>
          <button type="button" data-qdel="${esc(s.id)}" style="color:#ff4d6d;">DELETE</button>
        </div>` : "";

      return `
        <div class="qtb-sig-item">
          <div class="qtb-sig-top">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="qtb-side ${isLong ? "long" : "short"}">${esc(s.side)} ${isLong ? "▲" : "▼"}</span>
              <strong style="font-size:14px;color:#fff;">${esc(s.asset)}</strong>
              <span style="font-size:11px;color:#94a3b8;font-family:ui-monospace,Menlo,monospace;">${esc(s.timeframe)} · ${esc(fmtDate(s.created_at))}</span>
            </div>
            <span class="qtb-status ${stCls}">${esc(s.status)}</span>
          </div>
          ${s.rationale ? `<div style="font-size:12px;color:#cbd5e1;margin-top:8px;line-height:1.45;">${esc(s.rationale)}</div>` : ""}
          <div class="qtb-lvls">
            <div><span>Entry Zone</span><strong>${esc(s.entry_zone)}</strong></div>
            <div><span>Invalidation</span><strong>${esc(s.stop_level)}</strong></div>
            <div><span>Targets</span><strong>${esc(s.target_1)}${s.target_2 ? " / " + esc(s.target_2) : ""}</strong></div>
          </div>
          ${adminBtns}
        </div>`;
    }).join("");

    if (state.isAdmin) {
      list.querySelectorAll("[data-qst]").forEach(btn => {
        btn.addEventListener("click", async () => {
          const id = btn.getAttribute("data-qid");
          const status = btn.getAttribute("data-qst");
          await state.sb.from("qt_signals").update({ status }).eq("id", id);
          await loadData();
        });
      });
      list.querySelectorAll("[data-qdel]").forEach(btn => {
        btn.addEventListener("click", async () => {
          const id = btn.getAttribute("data-qdel");
          await state.sb.from("qt_signals").delete().eq("id", id);
          await loadData();
        });
      });
    }
  }

  function setMsg(text, isErr) {
    const el = document.getElementById("qtb-admin-msg");
    if (!el) return;
    el.style.color = isErr ? "#ff4d6d" : "#00ff9d";
    el.textContent = text;
  }

  async function loadData() {
    if (!state.sb) return;
    const [bRes, sRes] = await Promise.all([
      state.sb.from("qt_daily_bias").select("*").order("updated_at", { ascending: false }).limit(15),
      state.sb.from("qt_signals").select("*").order("created_at", { ascending: false }).limit(15)
    ]);
    if (!bRes.error && bRes.data) state.biases = bRes.data;
    if (!sRes.error && sRes.data) state.signals = sRes.data;
    renderBias();
    renderSignals();
  }

  async function syncAuth() {
    if (!state.sb) return;
    const { data } = await state.sb.auth.getUser();
    const email = (data?.user?.email || "").toLowerCase();
    state.isAdmin = email === ADMIN_EMAIL;
    const box = document.getElementById("qtb-admin");
    if (box) box.style.display = state.isAdmin ? "block" : "none";
    renderSignals();
  }

  function bindForms() {
    const bForm = document.getElementById("qtb-bias-form");
    const sForm = document.getElementById("qtb-sig-form");

    bForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.sb) return;
      const dir = document.getElementById("qtb-b-dir").value;
      const customHead = document.getElementById("qtb-b-head").value.trim();
      const headline = customHead || (dir === "LONG" ? "Longs favoured" : dir === "SHORT" ? "Shorts favoured" : "Neutral / Stand aside");
      const payload = {
        asset: document.getElementById("qtb-b-asset").value.trim(),
        direction: dir,
        headline,
        notes: document.getElementById("qtb-b-notes").value.trim(),
        updated_at: new Date().toISOString()
      };
      const { error } = await state.sb.from("qt_daily_bias").insert(payload);
      if (error) return setMsg("Bias error: " + error.message, true);
      setMsg("Daily bias updated & synced.", false);
      document.getElementById("qtb-b-head").value = "";
      document.getElementById("qtb-b-notes").value = "";
      await loadData();
    });

    sForm?.addEventListener("submit", async (e) => {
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
      const { error } = await state.sb.from("qt_signals").insert(payload);
      if (error) return setMsg("Signal error: " + error.message, true);
      setMsg("Selective signal published.", false);
      sForm.reset();
      document.getElementById("qtb-s-asset").value = "NAS100";
      document.getElementById("qtb-s-tf").value = "1H C2";
      await loadData();
    });
  }

  function boot() {
    injectUI();
    updateClock();
    setInterval(updateClock, 15000);
    bindForms();

    let tries = 0;
    const timer = setInterval(async () => {
      tries++;
      if (window.__yqSb) {
        clearInterval(timer);
        state.sb = window.__yqSb;
        await syncAuth();
        await loadData();
        state.sb.auth.onAuthStateChange(() => { syncAuth(); loadData(); });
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
