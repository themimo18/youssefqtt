(function () {
  const ADMIN_EMAIL = "youssefelmimouni97@gmail.com";
  const NOTIF_PREF_KEY = "yq_qt_notif_enabled";
  const LAST_SIG_KEY = "yq_qt_last_sig_id";
  const LAST_BIAS_KEY = "yq_qt_last_bias_map";

  const LIVE_SYMBOLS = {
    INDEXES: [
      { key: "NAS100", label: "NAS100", symbol: "NQ=F" },
      { key: "SPX500", label: "SPX500", symbol: "ES=F" },
      { key: "US30",   label: "US30",   symbol: "YM=F" }
    ],
    METALS: [
      { key: "XAUUSD", label: "XAUUSD", symbol: "GC=F" },
      { key: "XAGUSD", label: "XAGUSD", symbol: "SI=F" }
    ]
  };

  const state = {
    tab: "INDEXES",
    engine: null,
    livePrices: { INDEXES: [], METALS: [] },
    liveUpdatedNy: "",
    manualSignals: [],
    isAdmin: false,
    showAdmin: false,
    notifEnabled: localStorage.getItem(NOTIF_PREF_KEY) === "1",
    sb: null
  };

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function fmtDateShort(iso) {
    if (!iso) return "";
    try {
      return new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York", weekday: "short", day: "numeric", month: "short"
      }).format(new Date(iso));
    } catch { return iso; }
  }

  function fmtDateFull(iso) {
    if (!iso) return "";
    try {
      return new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York", weekday: "short", day: "numeric", month: "short",
        hour: "2-digit", minute: "2-digit", hour12: false
      }).format(new Date(iso)) + " NY";
    } catch { return iso; }
  }

  function nowNyDisplay() {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", weekday: "short", day: "numeric", month: "short",
      hour: "2-digit", minute: "2-digit", hour12: false
    }).format(new Date()) + " New York";
  }

  function fmtNum(val, key) {
    const n = Number(val);
    if (!isFinite(n)) return "--";
    const dec = key === "XAGUSD" ? 3 : 2;
    return n.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function parseFormatted(val) {
    const n = parseFloat(String(val || "").replace(/,/g, ""));
    return isFinite(n) ? n : null;
  }

  function playAlertSound() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const now = ctx.currentTime;
      [660, 880].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + idx * 0.14);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.14 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.14);
        osc.stop(now + idx * 0.14 + 0.24);
      });
    } catch {}
  }

  function showToast(title, body, accent) {
    let wrap = document.getElementById("qtb-toast-wrap");
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.id = "qtb-toast-wrap";
      wrap.style.cssText = "position:fixed;top:18px;right:18px;z-index:99999;display:flex;flex-direction:column;gap:10px;max-width:340px;";
      document.body.appendChild(wrap);
    }
    const toast = document.createElement("div");
    const borderCol = accent === "short" ? "rgba(255,77,109,0.55)" : "rgba(0,255,157,0.55)";
    toast.style.cssText = `background:#0b1018;color:#f8fafc;border:1px solid ${borderCol};border-radius:12px;padding:12px 14px;box-shadow:0 12px 32px rgba(0,0,0,0.65);font-family:-apple-system,BlinkMacSystemFont,Inter,sans-serif;`;
    toast.innerHTML = `<div style="font-size:12px;font-weight:700;margin-bottom:4px;">${esc(title)}</div><div style="font-size:12px;color:#cbd5e1;line-height:1.4;">${esc(body)}</div>`;
    wrap.appendChild(toast);
    setTimeout(() => { toast.style.opacity = "0"; toast.style.transition = "opacity .3s"; setTimeout(() => toast.remove(), 320); }, 7000);
  }

  async function fireNotification(title, body, accent) {
    playAlertSound();
    showToast(title, body, accent);
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    try {
      const reg = navigator.serviceWorker ? await navigator.serviceWorker.getRegistration() : null;
      if (reg && reg.showNotification) {
        await reg.showNotification(title, {
          body,
          icon: "icon-192.png",
          badge: "icon-192.png",
          tag: "youssefqtt-qt-alert",
          renotify: true
        });
      } else {
        new Notification(title, { body, icon: "icon-192.png" });
      }
    } catch {
      try { new Notification(title, { body, icon: "icon-192.png" }); } catch {}
    }
  }

  function updateNotifButtons() {
    const btn = document.getElementById("qtb-notif-btn");
    const testBtn = document.getElementById("qtb-notif-test");
    if (!btn) return;
    const perm = ("Notification" in window) ? Notification.permission : "unsupported";
    const active = state.notifEnabled && (perm === "granted" || perm === "unsupported");
    if (active) {
      btn.textContent = "🔔 Alerts ON";
      btn.classList.add("on");
      if (testBtn) testBtn.style.display = "inline-block";
    } else if (perm === "denied") {
      btn.textContent = "🔕 Blocked in Browser";
      btn.classList.remove("on");
      if (testBtn) testBtn.style.display = "none";
    } else {
      btn.textContent = "🔔 Enable Alerts";
      btn.classList.remove("on");
      if (testBtn) testBtn.style.display = "none";
    }
  }

  async function toggleNotifications() {
    if (state.notifEnabled) {
      state.notifEnabled = false;
      localStorage.setItem(NOTIF_PREF_KEY, "0");
      updateNotifButtons();
      showToast("QT Alerts Paused", "You won't receive live bias or signal chimes until re-enabled.");
      return;
    }
    if ("Notification" in window) {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        state.notifEnabled = false;
        localStorage.setItem(NOTIF_PREF_KEY, "0");
        updateNotifButtons();
        showToast("Permission Required", "Allow notifications in Safari/Brave settings for system popups. In-app alerts still work.", "short");
        return;
      }
    }
    state.notifEnabled = true;
    localStorage.setItem(NOTIF_PREF_KEY, "1");
    updateNotifButtons();
    await fireNotification("YoussefQTT Alerts Active", "You'll be notified instantly on new QT Signals & Daily Bias shifts.", "long");
  }

  function checkForAlerts(eng) {
    if (!eng) return;
    const sigs = Array.isArray(eng.signals) ? eng.signals : [];
    const latestSig = sigs[0];
    const prevSigId = localStorage.getItem(LAST_SIG_KEY);

    if (latestSig && latestSig.id) {
      if (prevSigId && prevSigId !== latestSig.id && state.notifEnabled) {
        const title = `QT ${latestSig.side} SIGNAL · ${latestSig.asset}`;
        const body = `Entry ${latestSig.entry_zone} | SL ${latestSig.stop_level} | TP1 ${latestSig.target_1} (${latestSig.rationale || "1H C2"})`;
        fireNotification(title, body, latestSig.side === "SHORT" ? "short" : "long");
      }
      localStorage.setItem(LAST_SIG_KEY, latestSig.id);
    }

    let prevBiasMap = null;
    try { prevBiasMap = JSON.parse(localStorage.getItem(LAST_BIAS_KEY) || "null"); } catch {}
    const currBiasMap = {
      INDEXES: eng?.bias?.INDEXES?.direction || "NEUTRAL",
      METALS: eng?.bias?.METALS?.direction || "NEUTRAL"
    };

    if (prevBiasMap && state.notifEnabled) {
      ["INDEXES", "METALS"].forEach(group => {
        if (prevBiasMap[group] && prevBiasMap[group] !== currBiasMap[group]) {
          const b = eng?.bias?.[group];
          const label = group === "INDEXES" ? "NAS100 / SPX500 / US30" : "XAUUSD / XAGUSD";
          fireNotification(
            `QT BIAS SHIFT · ${label}`,
            `${b?.headline || currBiasMap[group]} (${eng?.current_quarter?.q6_label || "NY"})`,
            currBiasMap[group] === "SHORT" ? "short" : "long"
          );
        }
      });
    }
    localStorage.setItem(LAST_BIAS_KEY, JSON.stringify(currBiasMap));
  }

  function injectUI() {
    const root = document.getElementById("qtt-bias-root");
    if (!root || root.dataset.mounted === "5") return;
    root.dataset.mounted = "5";

    root.innerHTML = `
      <style>
        #qtt-bias-section {
          max-width: 1220px;
          margin: 14px auto 24px;
          padding: 20px 22px;
          background: linear-gradient(180deg, #0b0e14 0%, #080a0f 100%);
          color: #f1f5f9;
          border: 1px solid rgba(255,255,255,0.1);
          border-radius: 18px;
          font-family: -apple-system, BlinkMacSystemFont, "Inter", "SF Pro Display", sans-serif;
          box-shadow: 0 16px 44px rgba(0,0,0,0.5);
        }
        .qtb-head {
          display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
          gap: 12px; padding-bottom: 14px; border-bottom: 1px solid rgba(255,255,255,0.08);
          margin-bottom: 16px;
        }
        .qtb-title { font-size: 17px; font-weight: 700; letter-spacing: -0.01em; color: #fff; }
        .qtb-sub { font-size: 11.5px; color: #94a3b8; font-family: ui-monospace, Menlo, monospace; margin-top: 3px; }
        .qtb-head-right { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
        .qtb-pill {
          font-size: 11px; font-family: ui-monospace, Menlo, monospace;
          padding: 5px 10px; border-radius: 999px;
          border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.04); color: #cbd5e1;
        }
        .qtb-pill.qt { color: #00ff9d; border-color: rgba(0,255,157,0.35); background: rgba(0,255,157,0.08); }
        .qtb-notif-btn {
          cursor: pointer; font-size: 11px; font-weight: 600; font-family: ui-monospace, Menlo, monospace;
          padding: 5px 11px; border-radius: 999px; transition: 0.15s;
          border: 1px solid rgba(157,0,255,0.45); background: rgba(157,0,255,0.14); color: #e9d5ff;
        }
        .qtb-notif-btn.on {
          border-color: rgba(0,255,157,0.45); background: rgba(0,255,157,0.14); color: #00ff9d;
        }
        .qtb-pill-btn {
          cursor: pointer; font-size: 11px; font-family: ui-monospace, Menlo, monospace;
          padding: 5px 10px; border-radius: 999px; display: none;
          border: 1px solid rgba(251,191,36,0.35); background: rgba(251,191,36,0.08); color: #fbbf24;
        }

        .qtb-grid { display: grid; grid-template-columns: 1.08fr 1.12fr; gap: 16px; }
        @media (max-width: 880px) { .qtb-grid { grid-template-columns: 1fr; } }

        .qtb-card {
          background: #10141b; border: 1px solid rgba(255,255,255,0.08);
          border-radius: 15px; padding: 18px;
        }
        .qtb-top-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
        .qtb-switch {
          display: inline-flex; background: #07090d; border: 1px solid rgba(255,255,255,0.1);
          border-radius: 10px; padding: 3px;
        }
        .qtb-switch button {
          border: none; background: transparent; color: #94a3b8; font-size: 12.5px; font-weight: 600;
          padding: 6px 16px; border-radius: 7px; cursor: pointer; transition: 0.15s;
        }
        .qtb-switch button.active { background: #fff; color: #05070a; }

        .qtb-bias-main { font-size: 30px; font-weight: 700; letter-spacing: -0.025em; margin: 2px 0 8px; }
        .qtb-bias-main.long { color: #ffffff; }
        .qtb-bias-main.short { color: #ff6b81; }
        .qtb-bias-main.neutral { color: #cbd5e1; }

        .qtb-active-tag {
          display: inline-block; font-size: 11.5px; font-family: ui-monospace, Menlo, monospace;
          padding: 5px 11px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.14);
          color: #e2e8f0; margin-bottom: 10px;
        }
        .qtb-active-tag.long { border-color: rgba(0,255,157,0.35); color: #d1fae5; }
        .qtb-active-tag.short { border-color: rgba(255,77,109,0.35); color: #ffe4e6; }

        .qtb-desc { font-size: 13.5px; color: #cbd5e1; line-height: 1.5; margin: 0 0 6px; }
        .qtb-meta { font-size: 11.5px; color: #94a3b8; margin-bottom: 12px; }

        .qtb-qt-box {
          display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;
          margin: 10px 0; padding: 10px;
          background: #090b0f; border: 1px solid rgba(255,255,255,0.08); border-radius: 11px;
          font-family: ui-monospace, Menlo, monospace;
        }
        .qtb-qt-cell span { display: block; font-size: 9.5px; color: #64748b; text-transform: uppercase; margin-bottom: 3px; }
        .qtb-qt-cell strong { font-size: 12px; color: #f8fafc; }
        .qtb-qt-cell em { display: block; font-style: normal; font-size: 10px; margin-top: 2px; }
        .pos-up { color: #00ff9d; }
        .pos-dn { color: #ff4d6d; }
        .pos-nt { color: #64748b; }

        .qtb-chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 12px; }
        .qtb-chip {
          font-size: 10px; font-family: ui-monospace, Menlo, monospace;
          padding: 3.5px 8px; border-radius: 6px;
          background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); color: #cbd5e1;
        }
        .qtb-chip.long { border-color: rgba(0,255,157,0.35); color: #00ff9d; background: rgba(0,255,157,0.07); }
        .qtb-chip.short { border-color: rgba(255,77,109,0.35); color: #ff4d6d; background: rgba(255,77,109,0.07); }

        .qtb-price-head {
          display: flex; justify-content: space-between; align-items: center;
          font-size: 10.5px; letter-spacing: 0.06em; text-transform: uppercase;
          color: #94a3b8; font-family: ui-monospace, Menlo, monospace;
          margin: 12px 0 6px; padding-top: 12px; border-top: 1px solid rgba(255,255,255,0.08);
        }
        .qtb-live-dot { color: #00ff9d; font-size: 10px; }
        .qtb-price-row {
          display: grid; grid-template-columns: 1.1fr 1fr 0.75fr; align-items: center;
          padding: 8px 0; border-bottom: 1px solid rgba(255,255,255,0.06);
          font-size: 13.5px;
        }
        .qtb-price-row:last-child { border-bottom: none; }
        .qtb-price-val { text-align: right; font-family: ui-monospace, Menlo, monospace; color: #f8fafc; }
        .qtb-price-chg { text-align: right; font-family: ui-monospace, Menlo, monospace; font-weight: 600; }
        .qtb-price-chg.pos { color: #00ff9d; }
        .qtb-price-chg.neg { color: #ff4d6d; }

        .qtb-foot {
          font-size: 11px; color: #64748b; text-align: center;
          margin-top: 12px; padding-top: 10px; border-top: 1px solid rgba(255,255,255,0.06);
          line-height: 1.45;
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
          display: none; margin-top: 14px; padding: 14px;
          background: #0d131c; border: 1px solid rgba(251,191,36,0.3); border-radius: 13px;
        }
        .qtb-admin h4 { margin: 0 0 10px; font-size: 11.5px; font-family: ui-monospace, Menlo, monospace; color: #fbbf24; }
        .qtb-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(135px, 1fr)); gap: 8px; }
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
            <div class="qtb-title">QT Daily Bias &amp; Selective Signals</div>
            <div class="qtb-sub">NAS100 · SPX500 · US30 · XAUUSD · XAGUSD · Pure Quarterly Theory</div>
          </div>
          <div class="qtb-head-right">
            <span id="qtb-quarter-pill" class="qtb-pill qt">● QT ENGINE</span>
            <span id="qtb-week-quota" class="qtb-pill">0 / 3 this week</span>
            <span id="qtb-ny-clock" class="qtb-pill">NY --:--</span>
            <button id="qtb-notif-btn" type="button" class="qtb-notif-btn">🔔 Enable Alerts</button>
            <button id="qtb-notif-test" type="button" class="qtb-pill-btn" style="border-color:rgba(255,255,255,0.18);color:#cbd5e1;background:rgba(255,255,255,0.05);">Test</button>
            <button id="qtb-toggle-admin" type="button" class="qtb-pill-btn">👑 Override</button>
          </div>
        </div>

        <div class="qtb-grid">
          <div class="qtb-card">
            <div class="qtb-top-row">
              <div class="qtb-switch">
                <button type="button" data-qtab="INDEXES" class="active">Indexes (NAS100 · SPX500 · US30)</button>
                <button type="button" data-qtab="METALS">Metals (XAUUSD · XAGUSD)</button>
              </div>
            </div>

            <div id="qtb-bias-title" class="qtb-bias-main neutral">Loading QT engine...</div>
            <div id="qtb-bias-tag" class="qtb-active-tag">NAS100 · SPX500 · US30</div>
            <p id="qtb-bias-desc" class="qtb-desc">Syncing 6H/90m Quarters, True Opens &amp; Sequential SMT...</p>
            <div id="qtb-bias-since" class="qtb-meta"></div>

            <div id="qtb-true-opens" class="qtb-qt-box"></div>
            <div id="qtb-ssmt-box" class="qtb-qt-box"></div>
            <div id="qtb-bias-chips" class="qtb-chips"></div>

            <div class="qtb-price-head">
              <span>PRICES NOW · CHANGE ON THE DAY</span>
              <span id="qtb-live-badge" class="qtb-live-dot">● 1m LIVE</span>
            </div>
            <div id="qtb-prices-box"></div>

            <div id="qtb-price-foot" class="qtb-foot">
              Updates every minute. Direction only, not a trade signal.
            </div>
          </div>

          <div class="qtb-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
              <span style="font-size:11px;text-transform:uppercase;letter-spacing:0.06em;color:#94a3b8;font-family:ui-monospace,Menlo,monospace;">Pure QT Selective Signals (Max 3 / Week)</span>
              <span id="qtb-active-count" style="font-size:11px;color:#94a3b8;font-family:ui-monospace,Menlo,monospace;">0 active</span>
            </div>
            <div id="qtb-sig-list" class="qtb-sig-list"></div>
            <div class="qtb-foot" style="text-align:left;margin-top:14px;">
              100% Algorithmic Quarterly Theory: triggers on NAS100 or XAUUSD only in Q2/Q3 (London / NY) on confirmed 1H C2 Closure + 6H DC / 90m / 1H SSMT aligned with Active Daily Bias. Enable Alerts above for instant chimes &amp; popups.
            </div>
          </div>
        </div>

        <div id="qtb-admin" class="qtb-admin">
          <h4>👑 OPTIONAL MANUAL SIGNAL OVERRIDE</h4>
          <form id="qtb-sig-form" class="qtb-form">
            <select class="qtb-sel" id="qtb-s-asset">
              <option value="NAS100">NAS100</option>
              <option value="SPX500">SPX500</option>
              <option value="US30">US30</option>
              <option value="XAUUSD">XAUUSD</option>
              <option value="XAGUSD">XAGUSD</option>
            </select>
            <input class="qtb-in" id="qtb-s-tf" value="1H C2 · QT" required />
            <select class="qtb-sel" id="qtb-s-side">
              <option value="LONG">LONG</option>
              <option value="SHORT">SHORT</option>
            </select>
            <input class="qtb-in" id="qtb-s-entry" placeholder="Entry zone" required />
            <input class="qtb-in" id="qtb-s-stop" placeholder="Invalidation" required />
            <input class="qtb-in" id="qtb-s-tp1" placeholder="TP1" required />
            <input class="qtb-in" id="qtb-s-tp2" placeholder="TP2 (opt)" />
            <input class="qtb-in" id="qtb-s-note" placeholder="SSMT / True Open note" />
            <button class="qtb-btn" type="submit">Add Signal</button>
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

    document.getElementById("qtb-notif-btn")?.addEventListener("click", toggleNotifications);
    document.getElementById("qtb-notif-test")?.addEventListener("click", () => {
      fireNotification("QT Test Alert · NAS100", "Notifications & chime are working properly on YoussefQTT.", "long");
    });

    document.getElementById("qtb-toggle-admin")?.addEventListener("click", () => {
      state.showAdmin = !state.showAdmin;
      const box = document.getElementById("qtb-admin");
      if (box) box.style.display = state.showAdmin ? "block" : "none";
    });

    updateNotifButtons();
  }

  function updateClock() {
    const el = document.getElementById("qtb-ny-clock");
    if (!el) return;
    const ny = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hour12: false
    }).format(new Date());
    el.textContent = ny + " NY";
  }

  function ssmtBadge(val) {
    if (val === "LONG") return '<strong class="pos-up">BULLISH ▲</strong>';
    if (val === "SHORT") return '<strong class="pos-dn">BEARISH ▼</strong>';
    return '<strong class="pos-nt">NONE</strong>';
  }

  async function fetchLiveQuote(item) {
    const yahooUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(item.symbol)}?interval=1m&range=1d&includePrePost=true`;
    const proxies = [
      `https://api.allorigins.win/raw?url=${encodeURIComponent(yahooUrl)}`,
      `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(yahooUrl)}`
    ];
    for (const url of proxies) {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) continue;
        const data = await res.json();
        const r0 = data?.chart?.result?.[0];
        if (!r0) continue;
        const meta = r0.meta || {};
        const closes = r0?.indicators?.quote?.[0]?.close || [];
        let lastC = null;
        for (let i = closes.length - 1; i >= 0; i--) {
          if (closes[i] != null) { lastC = closes[i]; break; }
        }
        const price = Number(meta.regularMarketPrice || lastC);
        const prev = Number(meta.previousClose || meta.chartPreviousClose);
        if (!isFinite(price)) continue;
        const chg = (isFinite(prev) && prev > 0) ? ((price - prev) / prev) * 100 : 0;
        const dec = item.key === "XAGUSD" ? 3 : 2;
        return { key: item.key, label: item.label, price: Number(price.toFixed(dec)), change_pct: Number(chg.toFixed(2)) };
      } catch {}
    }
    return null;
  }

  async function fetchLivePricesAll() {
    const [idxRes, metRes] = await Promise.all([
      Promise.all(LIVE_SYMBOLS.INDEXES.map(fetchLiveQuote)),
      Promise.all(LIVE_SYMBOLS.METALS.map(fetchLiveQuote))
    ]);
    const idxClean = idxRes.filter(Boolean);
    const metClean = metRes.filter(Boolean);
    if (idxClean.length) state.livePrices.INDEXES = idxClean;
    if (metClean.length) state.livePrices.METALS = metClean;
    if (idxClean.length || metClean.length) {
      state.liveUpdatedNy = nowNyDisplay();
      renderAll();
    }
  }

  function renderAll() {
    const eng = state.engine;
    const titleEl = document.getElementById("qtb-bias-title");
    const tagEl = document.getElementById("qtb-bias-tag");
    const descEl = document.getElementById("qtb-bias-desc");
    const sinceEl = document.getElementById("qtb-bias-since");
    const toEl = document.getElementById("qtb-true-opens");
    const ssmtEl = document.getElementById("qtb-ssmt-box");
    const chipsEl = document.getElementById("qtb-bias-chips");
    const pricesEl = document.getElementById("qtb-prices-box");
    const footEl = document.getElementById("qtb-price-foot");
    const qPill = document.getElementById("qtb-quarter-pill");
    const liveBadge = document.getElementById("qtb-live-badge");
    if (!titleEl) return;

    if (eng?.current_quarter && qPill) {
      qPill.textContent = `● ${eng.current_quarter.q6_label} · ${eng.current_quarter.q90_label}`;
    }

    const activePrices = (state.livePrices[state.tab]?.length ? state.livePrices[state.tab] : (eng?.prices?.[state.tab] || []));
    const primKey = state.tab === "METALS" ? "XAUUSD" : "NAS100";
    const livePrim = activePrices.find(p => p.key === primKey)?.price ?? null;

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

      const to = b.true_opens || {};
      const twoNum = parseFormatted(to.two);
      const tdoNum = parseFormatted(to.tdo);
      const tsoNum = parseFormatted(to.tso);

      const twoPos = (livePrim != null && twoNum != null) ? (livePrim >= twoNum ? "ABOVE" : "BELOW") : (to.two_pos || "--");
      const tdoPos = (livePrim != null && tdoNum != null) ? (livePrim >= tdoNum ? "ABOVE" : "BELOW") : (to.tdo_pos || "--");
      const tsoPos = (livePrim != null && tsoNum != null) ? (livePrim >= tsoNum ? "ABOVE" : "BELOW") : (to.tso_pos || "--");

      toEl.innerHTML = `
        <div class="qtb-qt-cell"><span>${primKey} TWO</span><strong>${esc(to.two || "--")}</strong><em class="${twoPos === "ABOVE" ? "pos-up" : "pos-dn"}">${esc(twoPos)}</em></div>
        <div class="qtb-qt-cell"><span>${primKey} TDO</span><strong>${esc(to.tdo || "--")}</strong><em class="${tdoPos === "ABOVE" ? "pos-up" : "pos-dn"}">${esc(tdoPos)}</em></div>
        <div class="qtb-qt-cell"><span>${primKey} TSO</span><strong>${esc(to.tso || "--")}</strong><em class="${tsoPos === "ABOVE" ? "pos-up" : "pos-dn"}">${esc(tsoPos)}</em></div>
      `;

      const sm = b.ssmt || {};
      ssmtEl.innerHTML = `
        <div class="qtb-qt-cell"><span>6H DC SSMT</span>${ssmtBadge(sm.dc_6h)}</div>
        <div class="qtb-qt-cell"><span>90m SSMT</span>${ssmtBadge(sm.m90)}</div>
        <div class="qtb-qt-cell"><span>1H SSMT</span>${ssmtBadge(sm.h1)}</div>
      `;

      chipsEl.innerHTML = (b.reasons || []).map(r => {
        const c = /Bullish|Above/i.test(r) ? "long" : /Bearish|Below/i.test(r) ? "short" : "";
        return `<span class="qtb-chip ${c}">${esc(r)}</span>`;
      }).join("");
    }

    if (activePrices.length) {
      pricesEl.innerHTML = activePrices.map(p => {
        const chg = Number(p.change_pct || 0);
        const sign = chg > 0 ? "+" : "";
        const cCls = chg >= 0 ? "pos" : "neg";
        return `
          <div class="qtb-price-row">
            <span style="color:#e2e8f0;font-weight:600;">${esc(p.label)}</span>
            <span class="qtb-price-val">${esc(fmtNum(p.price, p.key))}</span>
            <span class="qtb-price-chg ${cCls}">${sign}${chg.toFixed(2)}%</span>
          </div>`;
      }).join("");
    }

    const usingLive = Boolean(state.livePrices[state.tab]?.length && state.liveUpdatedNy);
    if (liveBadge) liveBadge.textContent = usingLive ? "● 1m LIVE" : "● 5m ENGINE";
    if (footEl) {
      const ts = usingLive ? state.liveUpdatedNy : (eng?.updated_ny_display || "");
      if (ts) footEl.textContent = `Prices up to ${ts} · 1m live quotes, 5m QT scan. Direction only, not a trade signal.`;
    }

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
          Scanning NAS100 &amp; XAUUSD (6H/90m Quarters, True Opens &amp; SSMT) every 5 min. Waiting for clean Q2/Q3 SSMT + 1H C2 alignment — quiet days are normal.
        </div>`;
      return;
    }

    listEl.innerHTML = merged.slice(0, 6).map(s => {
      const isLong = s.side === "LONG";
      const stCls = s.status === "TP HIT" ? "tp" : s.status === "INVALIDATED" ? "inv" : "";
      const srcTag = s.source === "QT-AUTO" || s.source === "AUTO" ? "QT-AUTO" : "MANUAL";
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
        checkForAlerts(state.engine);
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
        asset: document.getElementById("qtb-s-asset").value,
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
      if (msg) { msg.style.color = "#00ff9d"; msg.textContent = "Manual signal published."; }
      e.target.reset();
      document.getElementById("qtb-s-tf").value = "1H C2 · QT";
      await syncSupabase();
    });
  }

  function boot() {
    injectUI();
    updateClock();
    setInterval(updateClock, 15000);
    bindForm();
    fetchEngine();
    fetchLivePricesAll();
    setInterval(fetchEngine, 60000);
    setInterval(fetchLivePricesAll, 60000);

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
