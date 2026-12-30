(function () {
  const ADMIN_EMAIL = "youssefelmimouni97@gmail.com";
  const NOTIF_PREF_KEY = "yq_qt_notif_enabled";
  const LAST_SIG_KEY = "yq_qt_last_sig_id";
  const LAST_BIAS_KEY = "yq_qt_last_asset_bias";

  const OTHER_VIEW_IDS = [
    "qtt-backtest-root", "qtt-q3nas-v2-root", "qtt-4h-backtest-root", "qtt-c3-backtest-root",
    "qtt-revcont-root", "qtt-tempmodel-root", "qtt-tempmodel-v2-root", "qtt-tempmodel-25-root", "qtt-tempmodel-25-v2-root", "qtt-xau-06h25-root", "qtt-abdov1-root", "qtt-gold-bt-root",
    "v90SmtView",
    "v89CalcView",
    "newsPlanOverlay",
    "v84LiveFeed",
    "v85ArFeed",
    "v11JournalView"
  ];

  const ASSET_GROUP_MAP = {
    NAS100: "INDEXES",
    SPX500: "INDEXES",
    US30:   "INDEXES",
    XAUUSD: "METALS",
    XAGUSD: "METALS",
    EURUSD: "FX",
    GBPUSD: "FX"
  };

  const LIVE_SYMBOLS = [
    { key: "NAS100", symbol: "NQ=F" },
    { key: "SPX500", symbol: "ES=F" },
    { key: "US30",   symbol: "YM=F" },
    { key: "XAUUSD", symbol: "GC=F" },
    { key: "XAGUSD", symbol: "SI=F" },
    { key: "EURUSD", symbol: "EURUSD=X" },
    { key: "GBPUSD", symbol: "GBPUSD=X" }
  ];

  const state = {
    isOpen: false,
    marketTab: "INDEXES",
    sigFilter: "ALL",
    modelFilter: "ALL",
    engine: null,
    liveMap: {},
    expandedKey: null,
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

  function sigGroup(s) {
    const raw = String(s.asset_key || s.asset || "").replace("/", "").toUpperCase();
    return ASSET_GROUP_MAP[raw] || "INDEXES";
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

  function fmtNum(val, key) {
    const n = Number(val);
    if (!isFinite(n)) return "--";
    const dec = (key === "EURUSD" || key === "GBPUSD") ? 5 : (key === "XAGUSD" ? 3 : 2);
    return n.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function parseFormatted(val) {
    const n = parseFloat(String(val || "").replace(/,/g, ""));
    return isFinite(n) ? n : null;
  }

  function getAllNavButtons() {
    const ids = [
      "tabDaily", "tabHeatmap", "btnSmtTab", "btnCalcTab",
      "btnJournalTab", "btnNewsPlan", "btnLiveFeed", "btnArFeed", "btnGeoMacro", "btnBacktestTab", "btnQtSignalsTab", "btnQ3NasTab", "btnQ3NasV2Tab", "btnBacktestTab"
    ];
    return ids.map(id => document.getElementById(id)).filter(Boolean);
  }

  function applyViewMode() {
    const sec = document.getElementById("qtt-bias-section");
    if (sec) {
      sec.classList.remove("mode-bias");
      sec.classList.add("mode-signals");
    }
    const titleEl = document.getElementById("qtb-main-title");
    const subEl = document.getElementById("qtb-main-sub");
    if (titleEl) titleEl.textContent = "Xacto Signals";
    if (subEl) subEl.textContent = "tempmodel25 v2 (1:3 · TG) + Q3 NAS (1:3 · Site Only) + Q3 NAS V2 (NY Q1+Q3 · 1:2 · Site Only) · NAS100 · EOD 16:00 NY";
  }

  function openQtView() {
    state.isOpen = true;
    state.viewMode = "signals";
    const root = document.getElementById("qtt-bias-root");
    const mainEl = document.querySelector("main");
    const ctrlEl = document.querySelector(".controls");

    OTHER_VIEW_IDS.forEach(id => {
      const el = document.getElementById(id);
      if (el) { el.classList.remove("open"); el.style.display = "none"; }
    });
    if (mainEl) mainEl.style.display = "none";
    if (ctrlEl) ctrlEl.style.display = "none";

    getAllNavButtons().forEach(b => b.classList.remove("active"));
    document.getElementById("btnQtSignalsTab")?.classList.add("active");

    if (root) { root.style.display = "block"; applyViewMode(); renderAll(); }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  window.__qtbClose = closeQtView;
  function closeQtView(restoreMain) {
    if (!state.isOpen) return;
    state.isOpen = false;
    const root = document.getElementById("qtt-bias-root");
    if (root) root.style.display = "none";
    document.getElementById("btnQtSignalsTab")?.classList.remove("active");
    if (restoreMain) {
      const mainEl = document.querySelector("main");
      const ctrlEl = document.querySelector(".controls");
      if (mainEl) mainEl.style.display = "";
      if (ctrlEl) ctrlEl.style.display = "";
    }
  }

  function mountBannerTab() {
    if (document.getElementById("btnQtSignalsTab")) return true;
    const calcTab = document.getElementById("btnCalcTab");
    const hmBtn = document.getElementById("tabHeatmap");
    if (!calcTab) return false;

    const baseCls = (calcTab.className || (hmBtn && hmBtn.className) || "page-tab")
      .replace(/\bactive\b/g, "").trim();

    const sigTab = document.createElement("button");
    sigTab.id = "btnQtSignalsTab";
    sigTab.type = "button";
    sigTab.title = "Xacto Signals · Intraday QT Setups & Cycle Map";
    sigTab.className = baseCls;
    sigTab.innerHTML = "<svg class=\"qnav-ico\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M4.9 19.1a10 10 0 0 1 0-14.2M7.8 16.2a6 6 0 0 1 0-8.4M19.1 4.9a10 10 0 0 1 0 14.2M16.2 7.8a6 6 0 0 1 0 8.4\"/><circle cx=\"12\" cy=\"12\" r=\"2\" fill=\"currentColor\" stroke=\"none\"/></svg><span>Xacto Signals</span>";

    calcTab.insertAdjacentElement("afterend", sigTab);
    sigTab.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openQtView(); });

    const mainTabs = new Set(["tabDaily", "tabHeatmap"]);
    document.addEventListener("click", (e) => {
      const btn = e.target && e.target.closest ? e.target.closest("button") : null;
      if (!btn || btn.id === "btnQtSignalsTab") return;
      const knownIds = new Set([
        "tabDaily", "tabHeatmap", "btnSmtTab", "btnCalcTab",
        "btnJournalTab", "btnNewsPlan", "btnLiveFeed", "btnArFeed", "btnGeoMacro"
      ]);
      if (knownIds.has(btn.id)) closeQtView(mainTabs.has(btn.id));
    }, true);

    return true;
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
        await reg.showNotification(title, { body, icon: "icon-192.png", badge: "icon-192.png", tag: "yq-qt", renotify: true });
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
      btn.textContent = "🔕 Blocked";
      btn.classList.remove("on");
      if (testBtn) testBtn.style.display = "none";
    } else {
      btn.textContent = "🔔 Alerts";
      btn.classList.remove("on");
      if (testBtn) testBtn.style.display = "none";
    }
  }

  async function toggleNotifications() {
    if (state.notifEnabled) {
      state.notifEnabled = false;
      localStorage.setItem(NOTIF_PREF_KEY, "0");
      updateNotifButtons();
      showToast("Alerts Paused", "Live bias & signal notifications paused.");
      return;
    }
    if ("Notification" in window) {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        state.notifEnabled = false;
        localStorage.setItem(NOTIF_PREF_KEY, "0");
        updateNotifButtons();
        showToast("Permission Needed", "Allow notifications in browser settings for popups.", "short");
        return;
      }
    }
    state.notifEnabled = true;
    localStorage.setItem(NOTIF_PREF_KEY, "1");
    updateNotifButtons();
    await fireNotification("Xacto Alerts ON", "Instant alerts active for TempModel NAS100 Intraday Signals.", "long");
  }

  function checkForAlerts(eng) {
    if (!eng) return;
    const sigs = Array.isArray(eng.signals) ? eng.signals : [];
    const latestSig = sigs[0];
    const prevSigId = localStorage.getItem(LAST_SIG_KEY);

    if (latestSig && latestSig.id) {
      if (prevSigId && prevSigId !== latestSig.id && state.notifEnabled) {
        fireNotification(
          `QT ${latestSig.side} · ${latestSig.asset} (${latestSig.timeframe})`,
          `Entry ${latestSig.entry_zone} (${latestSig.time_ny || "NY"}) | SL ${latestSig.stop_level} | TP1 ${latestSig.target_1}`,
          latestSig.side === "SHORT" ? "short" : "long"
        );
      }
      localStorage.setItem(LAST_SIG_KEY, latestSig.id);
    }


  }

  function injectUI() {
    const root = document.getElementById("qtt-bias-root");
    if (!root || root.dataset.mounted === "12") return;
    root.dataset.mounted = "12";

    root.innerHTML = `
      <style>
        #qtt-bias-section {
          max-width: 1140px;
          margin: 18px auto 64px;
          padding: 20px 22px;
          background: #090c11;
          color: #f1f5f9;
          border: 1px solid rgba(255,255,255,0.09);
          border-radius: 16px;
          font-family: -apple-system, BlinkMacSystemFont, "Inter", "SF Pro Display", sans-serif;
          box-shadow: 0 14px 36px rgba(0,0,0,0.48);
        }
        .qtb-head {
          display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
          gap: 10px; padding-bottom: 14px; border-bottom: 1px solid rgba(255,255,255,0.07);
          margin-bottom: 14px;
        }
        .qtb-title { font-size: 18px; font-weight: 700; color: #fff; letter-spacing: -0.01em; }
        .qtb-sub { font-size: 11px; color: #64748b; font-family: ui-monospace, Menlo, monospace; margin-top: 3px; }
        .qtb-head-right { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
        .qtb-pill {
          font-size: 11px; font-family: ui-monospace, Menlo, monospace;
          padding: 4px 10px; border-radius: 999px;
          border: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.03); color: #cbd5e1;
        }
        .qtb-pill.qt { color: #00ff9d; border-color: rgba(0,255,157,0.3); background: rgba(0,255,157,0.07); }
        .qtb-notif-btn {
          cursor: pointer; font-size: 11px; font-weight: 600; font-family: ui-monospace, Menlo, monospace;
          padding: 4px 10px; border-radius: 999px;
          border: 1px solid rgba(157,0,255,0.45); background: rgba(157,0,255,0.14); color: #e9d5ff;
        }
        .qtb-notif-btn.on { border-color: rgba(0,255,157,0.45); background: rgba(0,255,157,0.14); color: #00ff9d; }
        .qtb-pill-btn {
          cursor: pointer; font-size: 11px; font-family: ui-monospace, Menlo, monospace;
          padding: 4px 10px; border-radius: 999px; display: none;
          border: 1px solid rgba(251,191,36,0.35); background: rgba(251,191,36,0.08); color: #fbbf24;
        }

        .qtb-mkt-bar {
          display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;
          margin-bottom: 16px;
        }
        .qtb-mkt-tabs {
          display: inline-flex; flex-wrap: wrap; gap: 4px;
          background: #06080c; border: 1px solid rgba(255,255,255,0.09);
          border-radius: 11px; padding: 4px;
        }
        .qtb-mkt-btn {
          border: 1px solid transparent; background: transparent; color: #94a3b8;
          font-size: 12px; font-weight: 600; font-family: ui-monospace, Menlo, monospace;
          padding: 7px 14px; border-radius: 8px; cursor: pointer;
          display: inline-flex; align-items: center; gap: 7px; transition: 0.14s;
        }
        .qtb-mkt-btn:hover { color: #f8fafc; background: rgba(255,255,255,0.04); }
        .qtb-mkt-btn.active {
          background: rgba(0,255,157,0.13); color: #00ff9d;
          border-color: rgba(0,255,157,0.38);
          box-shadow: 0 0 14px rgba(0,255,157,0.12);
        }
        .qtb-mkt-dot {
          font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 999px;
          background: rgba(0,255,157,0.18); color: #00ff9d; border: 1px solid rgba(0,255,157,0.4);
        }
        .qtb-mkt-hint {
          font-size: 11px; color: #64748b; font-family: ui-monospace, Menlo, monospace;
        }

        .qtb-grid { display: grid; grid-template-columns: 1.05fr 1.05fr; gap: 16px; align-items: start; }
        @media (max-width: 880px) { .qtb-grid { grid-template-columns: 1fr; } }

        .qtb-panel {
          background: #0e1218; border: 1px solid rgba(255,255,255,0.07);
          border-radius: 13px; padding: 16px 18px;
        }
        .qtb-panel-hd {
          display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;
          font-size: 10.5px; letter-spacing: 0.08em; text-transform: uppercase;
          color: #64748b; font-family: ui-monospace, Menlo, monospace;
          margin-bottom: 10px;
        }
        .qtb-grp-box {
          background: #0a0d13; border: 1px solid rgba(255,255,255,0.06);
          border-radius: 10px; padding: 8px 10px; margin-bottom: 10px;
        }
        .qtb-grp-box:last-child { margin-bottom: 0; }
        .qtb-grp-lbl {
          font-size: 10px; letter-spacing: 0.09em; text-transform: uppercase;
          color: #64748b; font-family: ui-monospace, Menlo, monospace;
          margin: 2px 4px 6px;
        }

        .qtb-row {
          border-bottom: 1px solid rgba(255,255,255,0.05);
          padding: 10px 6px; border-radius: 8px; cursor: pointer; transition: background 0.12s;
        }
        .qtb-row:hover { background: rgba(255,255,255,0.03); }
        .qtb-row:last-child { border-bottom: none; }
        .qtb-row-main {
          display: grid; grid-template-columns: 1.25fr 1fr auto; align-items: center; gap: 10px;
        }
        .qtb-sym { font-size: 14.5px; font-weight: 700; color: #f8fafc; letter-spacing: 0.01em; }
        .qtb-sym-sub { font-size: 10.5px; color: #64748b; font-family: ui-monospace, Menlo, monospace; margin-top: 2px; }
        .qtb-px-col { text-align: right; font-family: ui-monospace, Menlo, monospace; }
        .qtb-px { font-size: 13.5px; color: #e2e8f0; font-weight: 600; }
        .qtb-chg { font-size: 11px; margin-top: 1px; }
        .qtb-chg.pos { color: #00ff9d; }
        .qtb-chg.neg { color: #ff4d6d; }

        .qtb-badge {
          font-size: 11px; font-weight: 700; font-family: ui-monospace, Menlo, monospace;
          padding: 5px 12px; border-radius: 8px; min-width: 98px; text-align: center;
          letter-spacing: 0.03em;
        }
        .qtb-badge.BULLISH { background: rgba(0,255,157,0.12); color: #00ff9d; border: 1px solid rgba(0,255,157,0.32); }
        .qtb-badge.BEARISH { background: rgba(255,77,109,0.12); color: #ff4d6d; border: 1px solid rgba(255,77,109,0.32); }
        .qtb-badge.NEUTRAL { background: rgba(148,163,184,0.1); color: #94a3b8; border: 1px solid rgba(148,163,184,0.22); }

        /* === QTB_ACTION_BTNS_CSS_START === */
.qtb-actions { display: flex; gap: 8px; margin-top: 9px; padding-top: 8px; border-top: 1px solid rgba(148,163,184,0.12); flex-wrap: wrap; }
.qtb-act-btn { flex: 1; min-width: 120px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 7px 10px; border-radius: 8px; font-size: 11px; font-weight: 700; letter-spacing: 0.02em; cursor: pointer; border: 1px solid rgba(148,163,184,0.22); background: rgba(15,23,42,0.85); color: #e2e8f0; transition: transform 0.12s ease, border-color 0.15s ease, background 0.15s ease, color 0.15s ease; }
.qtb-act-btn:hover { transform: translateY(-1px); border-color: #38bdf8; background: rgba(56,189,248,0.14); color: #fff; }
.qtb-act-btn.jrn:hover { border-color: #a855f7; background: rgba(168,85,247,0.16); color: #fff; }
.qtb-act-btn:active { transform: translateY(0); }
.qtb-flash { outline: 2px solid #38bdf8 !important; outline-offset: 2px; transition: outline 0.3s ease; }
/* === QTB_ACTION_BTNS_CSS_END === */
.qtb-drawer {
          margin-top: 10px; padding: 10px 11px;
          background: #07090d; border: 1px solid rgba(255,255,255,0.07); border-radius: 9px;
          display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;
          font-family: ui-monospace, Menlo, monospace; font-size: 11px;
        }
        .qtb-drawer span { display: block; font-size: 9px; color: #64748b; text-transform: uppercase; margin-bottom: 2px; }
        .qtb-drawer strong { color: #f8fafc; font-size: 11.5px; }
        .pos-up { color: #00ff9d; }
        .pos-dn { color: #ff4d6d; }
        .pos-nt { color: #64748b; }

        .qtb-sig-tabs {
          display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
          margin-bottom: 10px;
        }
        .qtb-filter-grp {
          display: inline-flex; background: #07090d; border: 1px solid rgba(255,255,255,0.09);
          border-radius: 8px; padding: 2px; gap: 2px;
        }
        .qtb-filter-grp button {
          border: none; background: transparent; color: #94a3b8; font-size: 11px; font-weight: 600;
          font-family: ui-monospace, Menlo, monospace; padding: 4px 10px; border-radius: 6px; cursor: pointer;
        }
        .qtb-filter-grp button.active { background: #fff; color: #05070a; }
        .qtb-stats-bar {
          display: flex; gap: 8px; font-family: ui-monospace, Menlo, monospace; font-size: 11px; color: #94a3b8;
        }

        .qtb-sig-list {
          display: flex; flex-direction: column; gap: 9px;
          max-height: 460px; overflow-y: auto; padding-right: 3px;
        }
        .qtb-sig-empty {
          font-size: 12.5px; color: #94a3b8; padding: 16px;
          border: 1px dashed rgba(255,255,255,0.1); border-radius: 10px; line-height: 1.5;
        }
        .qtb-sig-item {
          background: #080a0f; border: 1px solid rgba(255,255,255,0.08);
          border-radius: 10px; padding: 12px 13px;
        }
        .qtb-sig-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
        .qtb-side {
          font-size: 10.5px; font-weight: 700; font-family: ui-monospace, Menlo, monospace;
          padding: 3px 8px; border-radius: 999px;
        }
        .qtb-side.long { background: rgba(0,255,157,0.14); color: #00ff9d; border: 1px solid rgba(0,255,157,0.35); }
        .qtb-side.short { background: rgba(255,77,109,0.14); color: #ff4d6d; border: 1px solid rgba(255,77,109,0.35); }
        .qtb-status {
          font-size: 10px; font-weight: 700; font-family: ui-monospace, Menlo, monospace;
          padding: 3px 7px; border-radius: 6px; background: rgba(255,255,255,0.07); color: #cbd5e1;
        }
        .qtb-status.tp { background: rgba(0,255,157,0.15); color: #00ff9d; }
        .qtb-status.inv { background: rgba(255,77,109,0.15); color: #ff4d6d; }
        .qtb-lvls {
          display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;
          margin-top: 9px; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.06);
          font-family: ui-monospace, Menlo, monospace; font-size: 11.5px;
        }
        .qtb-lvls span { display: block; font-size: 9.5px; color: #64748b; text-transform: uppercase; margin-bottom: 2px; }

        .qtb-mini-foot {
          font-size: 10.5px; color: #475569; font-family: ui-monospace, Menlo, monospace;
          margin-top: 12px; padding-top: 9px; border-top: 1px solid rgba(255,255,255,0.05);
          display: flex; justify-content: space-between; flex-wrap: wrap; gap: 6px;
        }

        .qtb-admin {
          display: none; margin-top: 14px; padding: 14px;
          background: #0d131c; border: 1px solid rgba(251,191,36,0.3); border-radius: 12px;
        }
        .qtb-admin h4 { margin: 0 0 9px; font-size: 11px; font-family: ui-monospace, Menlo, monospace; color: #fbbf24; }
        .qtb-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; }
        .qtb-in, .qtb-sel {
          background: #080b10; color: #f8fafc; border: 1px solid rgba(255,255,255,0.14);
          border-radius: 8px; padding: 7px 9px; font-size: 12px; width: 100%; box-sizing: border-box;
        }
        .qtb-btn {
          background: #00ff9d; color: #05080b; border: none; border-radius: 8px;
          padding: 7px 12px; font-size: 12px; font-weight: 700; cursor: pointer;
        }
        .qtb-msg { font-size: 11px; color: #00ff9d; font-family: ui-monospace, Menlo, monospace; margin-top: 6px; min-height: 14px; }
        #qtt-bias-section.mode-bias .qtb-grid, #qtt-bias-section.mode-signals .qtb-grid { grid-template-columns: 1fr; }
        #qtt-bias-section.mode-bias #qtb-panel-signals, #qtt-bias-section.mode-signals #qtb-panel-bias { display: none; }
        #qtt-bias-section.mode-bias #qtb-toggle-admin, #qtt-bias-section.mode-bias #qtb-admin, #qtt-bias-section.mode-bias #qtb-record-pill { display: none !important; }

/* QTB_INST_WIDGETS */
#qtt-bias-section .qtb-mkt-bar,#qtt-bias-section #qtb-panel-bias{display:none!important}
.qtb-icard{background:#090b0f;border:1px solid rgba(255,255,255,.08);border-radius:16px;padding:18px 20px;margin-bottom:14px}
.qtb-icard-hd{display:flex;justify-content:space-between;align-items:baseline;gap:10px;padding-bottom:12px;margin-bottom:14px;border-bottom:1px solid rgba(255,255,255,.06);flex-wrap:wrap}
.qtb-icard-title{font-size:15px;font-weight:700;color:#f8fafc;letter-spacing:-.01em}
.qtb-icard-sub{font-size:11px;color:#64748b;font-family:ui-monospace,Menlo,monospace}
.qtb-cycle-body{display:grid;grid-template-columns:230px 1fr;gap:20px;align-items:center}
@media(max-width:760px){.qtb-cycle-body{grid-template-columns:1fr;justify-items:center}}
.qtb-cycle-dial{width:220px;height:220px;display:block}
.qtb-sess-list{display:flex;flex-direction:column;gap:8px;width:100%}
.qtb-sess-row{display:flex;justify-content:space-between;align-items:center;padding:12px 15px;border-radius:11px;background:#0d1016;border:1px solid rgba(255,255,255,.05);color:#64748b;font-size:13.5px;transition:.15s}
.qtb-sess-row.now{background:#121720;border-color:rgba(255,255,255,.22);color:#fff;font-weight:700}
.qtb-sess-now{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;color:#f8fafc;font-weight:600}
.qtb-sess-now i{width:6px;height:6px;border-radius:50%;background:#00ff9d;box-shadow:0 0 8px #00ff9d;display:inline-block}
.qtb-perf-grid{display:grid;grid-template-columns:1fr 1.15fr;gap:14px;margin-bottom:14px}
@media(max-width:860px){.qtb-perf-grid{grid-template-columns:1fr}}
.qtb-perf-rows{display:flex;flex-direction:column;gap:7px}
.qtb-perf-row{display:flex;justify-content:space-between;align-items:center;padding:10px 13px;border-radius:10px;background:#0d1016;border:1px solid rgba(255,255,255,.05);font-size:12.5px}
.qtb-perf-row span{color:#cbd5e1}
.qtb-perf-row strong{color:#fff;font-family:ui-monospace,Menlo,monospace;font-size:13px}
.qtb-perf-row strong.up{color:#00ff9d}.qtb-perf-row strong.dn{color:#fb7185}.qtb-perf-row strong.mid{color:#fbbf24}
.qtb-eq-box{background:#06080b;border:1px solid rgba(255,255,255,.06);border-radius:12px;padding:14px 14px 10px}
.qtb-eq-top{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px}
.qtb-eq-big{font-size:28px;font-weight:800;color:#fff;letter-spacing:-.02em;font-family:ui-monospace,Menlo,monospace}
.qtb-eq-big.up{color:#00ff9d}.qtb-eq-big.dn{color:#fb7185}
.qtb-eq-svg{width:100%;height:150px;display:block}
.qtb-hist-row{background:#0b0e14;border:1px solid rgba(255,255,255,.06);border-radius:11px;padding:10px 13px;cursor:pointer;transition:.15s}
.qtb-hist-row:hover{border-color:rgba(255,255,255,.16);background:#0f131b}
.qtb-hist-main{display:grid;grid-template-columns:22px 92px 60px 76px 46px 1fr auto;align-items:center;gap:8px;font-size:12.5px}
@media(max-width:680px){.qtb-hist-main{grid-template-columns:20px 74px 52px 68px 1fr auto}.qtb-hist-side{display:none}}
.qtb-hist-arr{font-size:13px;color:#64748b;text-align:center}.qtb-hist-arr.up{color:#00ff9d}.qtb-hist-arr.dn{color:#fb7185}
.qtb-hist-dt{font-family:ui-monospace,Menlo,monospace;font-size:11px;color:#64748b}
.qtb-hist-tf{font-family:ui-monospace,Menlo,monospace;font-weight:700;color:#f8fafc;font-size:11.5px}
.qtb-hist-sym{font-weight:700;color:#e2e8f0}
.qtb-hist-side{font-family:ui-monospace,Menlo,monospace;font-size:11px;color:#94a3b8}
.qtb-hist-px{font-family:ui-monospace,Menlo,monospace;font-size:12px;color:#94a3b8;text-align:right}
.qtb-hist-r{font-family:ui-monospace,Menlo,monospace;font-weight:700;font-size:12.5px;min-width:54px;text-align:right;color:#94a3b8}
.qtb-hist-r.up{color:#fff}.qtb-hist-r.dn{color:#64748b}
.qtb-hist-exp{display:none;margin-top:9px;padding-top:9px;border-top:1px solid rgba(255,255,255,.06)}
.qtb-hist-row.open .qtb-hist-exp{display:block}

/* === QTB MULTI-MODEL BAR === */
.qtb-model-bar{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:14px 0 14px}
@media(max-width:860px){.qtb-model-bar{grid-template-columns:repeat(2,minmax(0,1fr))}}
.qtb-model-btn{
  display:flex;flex-direction:column;align-items:flex-start;gap:4px;
  padding:11px 13px;border-radius:12px;cursor:pointer;text-align:left;
  background:rgba(255,255,255,.025);border:1px solid rgba(255,255,255,.10);
  color:#cbd5e1;transition:all .16s ease;font-family:inherit;
}
.qtb-model-btn:hover{border-color:rgba(0,255,157,.42);background:rgba(0,255,157,.05)}
.qtb-model-btn.active{border-color:#00ff9d;background:linear-gradient(135deg,rgba(0,255,157,.14),rgba(56,189,248,.07));box-shadow:0 0 0 1px rgba(0,255,157,.28) inset}
.qtb-model-btn.m-q3v1.active{border-color:#38bdf8;background:linear-gradient(135deg,rgba(56,189,248,.16),rgba(14,165,233,.06));box-shadow:0 0 0 1px rgba(56,189,248,.3) inset}
.qtb-model-btn.m-q3v2.active{border-color:#a855f7;background:linear-gradient(135deg,rgba(168,85,247,.18),rgba(0,255,157,.08));box-shadow:0 0 0 1px rgba(168,85,247,.32) inset}
.qtb-mb-top{width:100%;display:flex;align-items:center;justify-content:space-between;gap:6px}
.qtb-mb-name{font-size:12.5px;font-weight:800;color:#fff;letter-spacing:.01em}
.qtb-mb-tag{font-size:9.5px;font-weight:800;padding:2px 6px;border-radius:999px;text-transform:uppercase;letter-spacing:.04em}
.qtb-mb-tag.tg{background:rgba(0,255,157,.16);color:#00ff9d;border:1px solid rgba(0,255,157,.4)}
.qtb-mb-tag.site{background:rgba(168,85,247,.16);color:#d8b4fe;border:1px solid rgba(168,85,247,.42)}
.qtb-mb-tag.site-sky{background:rgba(56,189,248,.16);color:#7dd3fc;border:1px solid rgba(56,189,248,.42)}
.qtb-mb-tag.all{background:rgba(255,255,255,.10);color:#e2e8f0;border:1px solid rgba(255,255,255,.2)}
.qtb-mb-meta{font-size:10.5px;color:#94a3b8;font-family:ui-monospace,Menlo,monospace}
.qtb-mb-stat{font-size:11px;font-weight:700;color:#e2e8f0;font-family:ui-monospace,Menlo,monospace}
.qtb-sig-mtag{font-size:10px;font-weight:800;padding:2px 7px;border-radius:999px;letter-spacing:.03em;text-transform:uppercase}
.qtb-sig-mtag.tm{background:rgba(0,255,157,.14);color:#00ff9d;border:1px solid rgba(0,255,157,.38)}
.qtb-sig-mtag.q3{background:rgba(56,189,248,.14);color:#7dd3fc;border:1px solid rgba(56,189,248,.4)}
.qtb-sig-mtag.q3v2{background:rgba(168,85,247,.18);color:#d8b4fe;border:1px solid rgba(168,85,247,.45)}

      </style>

      <section id="qtt-bias-section" class="mode-signals">
        <div class="qtb-head">
          <div>
            <div id="qtb-main-title" class="qtb-title">Xacto Signals</div>
            <div id="qtb-main-sub" class="qtb-sub">tempmodel25 v2 (1:3 · TG) + Q3 NAS (1:3 · Site Only) + Q3 NAS V2 (NY Q1+Q3 · 1:2 · Site Only) · NAS100 · EOD 16:00 NY</div>
          </div>
          <div class="qtb-head-right">
            <span id="qtb-quarter-pill" class="qtb-pill qt">● QT ENGINE</span>
            <span id="qtb-record-pill" class="qtb-pill">0 logged</span>
            <span id="qtb-ny-clock" class="qtb-pill">NY --:--</span>
            <button id="qtb-notif-btn" type="button" class="qtb-notif-btn">🔔 Alerts</button>
            <button id="qtb-notif-test" type="button" class="qtb-pill-btn" style="border-color:rgba(255,255,255,0.18);color:#cbd5e1;background:rgba(255,255,255,0.05);">Test</button>
            <button id="qtb-toggle-admin" type="button" class="qtb-pill-btn">👑 Override</button>
          </div>
        </div>

        <div id="qtb-cycle-wrap"></div>
        <div id="qtb-model-bar" class="qtb-model-bar"></div>
        <div id="qtb-perf-grid" class="qtb-perf-grid"></div>
        <div class="qtb-grid">

          <div id="qtb-panel-signals" class="qtb-panel">
            <div class="qtb-panel-hd">
              <span id="qtb-right-title">Xacto Signals · Indexes</span>
              <span id="qtb-active-count">0 active</span>
            </div>

            <div class="qtb-sig-tabs">
              <div class="qtb-filter-grp" id="qtb-sig-filters">
                <button type="button" data-sfilter="ALL" class="active">All (0)</button>
                <button type="button" data-sfilter="ACTIVE">Active (0)</button>
                <button type="button" data-sfilter="HISTORY">History (0)</button>
              </div>
              <div id="qtb-stats-bar" class="qtb-stats-bar">WR --</div>
            </div>

            <div id="qtb-sig-list" class="qtb-sig-list"></div>
            <div class="qtb-mini-foot">
              <span id="qtb-mini-foot-txt">TempModel 25 v2 (1:3 · TG) · Q3 NAS (09:00–10:27 · 1:3 · Site) · Q3 NAS V2 (06:00 &amp; 09:00 · 1:2 · Site) · EOD 16:00 NY</span>
            </div>
          </div>
        </div>

        <div id="qtb-admin" class="qtb-admin">
          <h4>👑 MANUAL SIGNAL OVERRIDE</h4>
          <form id="qtb-sig-form" class="qtb-form">
            <select class="qtb-sel" id="qtb-s-asset">
              <option value="NAS100">NAS100</option>
              <option value="SPX500">SPX500</option>
              <option value="US30">US30</option>
              <option value="XAUUSD">XAUUSD</option>
              <option value="XAGUSD">XAGUSD</option>
              <option value="EURUSD">EURUSD</option>
              <option value="GBPUSD">GBPUSD</option>
            </select>
            <input class="qtb-in" id="qtb-s-tf" value="TempModel CONT · 3m" required />
            <select class="qtb-sel" id="qtb-s-side">
              <option value="LONG">LONG</option>
              <option value="SHORT">SHORT</option>
            </select>
            <input class="qtb-in" id="qtb-s-entry" placeholder="Entry zone" required />
            <input class="qtb-in" id="qtb-s-stop" placeholder="Invalidation" required />
            <input class="qtb-in" id="qtb-s-tp1" placeholder="TP1" required />
            <input class="qtb-in" id="qtb-s-tp2" placeholder="TP2 (opt)" />
            <input class="qtb-in" id="qtb-s-note" placeholder="SSMT / True Open note" />
            <button class="qtb-btn" type="submit">Publish</button>
          </form>
          <div id="qtb-admin-msg" class="qtb-msg"></div>
        </div>
      </section>
    `;

    root.querySelectorAll("[data-mkt]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.marketTab = btn.getAttribute("data-mkt");
        state.expandedKey = null;
        root.querySelectorAll("[data-mkt]").forEach(b => b.classList.toggle("active", b === btn));
        const sel = document.getElementById("qtb-s-asset");
        if (sel) {
          if (state.marketTab === "INDEXES") sel.value = "NAS100";
          else if (state.marketTab === "METALS") sel.value = "XAUUSD";
          else if (state.marketTab === "FX") sel.value = "EURUSD";
        }
        renderAll();
      });
    });

    root.querySelectorAll("[data-sfilter]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.sigFilter = btn.getAttribute("data-sfilter");
        root.querySelectorAll("[data-sfilter]").forEach(b => b.classList.toggle("active", b === btn));
        renderAll();
      });
    });

    document.getElementById("qtb-notif-btn")?.addEventListener("click", toggleNotifications);
    document.getElementById("qtb-notif-test")?.addEventListener("click", () => {
      fireNotification("Xacto Signals · NAS100", "Notifications & chime are active on Xacto.", "long");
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

  function ssmtHtml(val) {
    if (val === "BULLISH") return '<strong class="pos-up">BULL ▲</strong>';
    if (val === "BEARISH") return '<strong class="pos-dn">BEAR ▼</strong>';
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
        const dec = (item.key === "EURUSD" || item.key === "GBPUSD") ? 5 : (item.key === "XAGUSD" ? 3 : 2);
        return { key: item.key, price: Number(price.toFixed(dec)), change_pct: Number(chg.toFixed(2)) };
      } catch {}
    }
    return null;
  }

  async function fetchLiveAll() {
    const results = await Promise.all(LIVE_SYMBOLS.map(fetchLiveQuote));
    let any = false;
    results.forEach(r => { if (r) { state.liveMap[r.key] = r; any = true; } });
    if (any && state.isOpen) renderAll();
  }

  function renderAssetRow(a) {
    const live = state.liveMap[a.key];
    const px = live ? live.price : a.price;
    const chg = Number(live ? live.change_pct : a.change_pct || 0);
    const sign = chg > 0 ? "+" : "";
    const cCls = chg >= 0 ? "pos" : "neg";
    const bCls = a.bias || "NEUTRAL";
    const bLabel = bCls === "BULLISH" ? "BULLISH ▲" : bCls === "BEARISH" ? "BEARISH ▼" : "NEUTRAL";

    let drawer = "";
    if (state.expandedKey === a.key) {
      const to = a.true_opens || {};
      const sm = a.ssmt || {};
      const twoN = parseFormatted(to.two), tdoN = parseFormatted(to.tdo), tsoN = parseFormatted(to.tso);
      const twoP = (px != null && twoN != null) ? (px >= twoN ? "ABOVE" : "BELOW") : (to.two_pos || "--");
      const tdoP = (px != null && tdoN != null) ? (px >= tdoN ? "ABOVE" : "BELOW") : (to.tdo_pos || "--");
      const tsoP = (px != null && tsoN != null) ? (px >= tsoN ? "ABOVE" : "BELOW") : (to.tso_pos || "--");
      drawer = `
        <div class="qtb-drawer">
          <div><span>TWO</span><strong>${esc(to.two || "--")}</strong> <em class="${twoP === "ABOVE" ? "pos-up" : "pos-dn"}" style="font-style:normal;font-size:9.5px;">${twoP}</em></div>
          <div><span>TDO</span><strong>${esc(to.tdo || "--")}</strong> <em class="${tdoP === "ABOVE" ? "pos-up" : "pos-dn"}" style="font-style:normal;font-size:9.5px;">${tdoP}</em></div>
          <div><span>TSO</span><strong>${esc(to.tso || "--")}</strong> <em class="${tsoP === "ABOVE" ? "pos-up" : "pos-dn"}" style="font-style:normal;font-size:9.5px;">${tsoP}</em></div>
          <div><span>6H DC SSMT</span>${ssmtHtml(sm.dc_6h)}</div>
          <div><span>90m SSMT</span>${ssmtHtml(sm.m90)}</div>
          <div><span>1H SSMT</span>${ssmtHtml(sm.h1)}</div>
        </div>`;
    }

    return `
      <div class="qtb-row" data-asset-row="${esc(a.key)}">
        <div class="qtb-row-main">
          <div>
            <div class="qtb-sym">${esc(a.label)}</div>
            <div class="qtb-sym-sub">${esc(a.summary || a.mode || "")}</div>
          </div>
          <div class="qtb-px-col">
            <div class="qtb-px">${esc(fmtNum(px, a.key))}</div>
            <div class="qtb-chg ${cCls}">${sign}${chg.toFixed(2)}%</div>
          </div>
          <div class="qtb-badge ${bCls}">${bLabel}</div>
        </div>
        ${drawer}
      </div>`;
  }

  function renderAll() {
    const eng = state.engine;
    const listCheck = document.getElementById("qtb-sig-list");
    const qPill = document.getElementById("qtb-quarter-pill");
    if (!listCheck) return;

    if (eng?.current_quarter && qPill) {
      qPill.textContent = `● ${eng.current_quarter.q6_label} · ${eng.current_quarter.q90_label}`;
    }

    // All signals (for global record pill + active badges on each market tab)
    const autoSigs = Array.isArray(eng?.signals) ? eng.signals : [];
    const allMerged = [...autoSigs, ...state.manualSignals]
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

    const activeByGroup = { INDEXES: 0, METALS: 0, FX: 0 };
    allMerged.forEach(s => {
      if (s.status === "ACTIVE") {
        const g = sigGroup(s);
        if (activeByGroup[g] != null) activeByGroup[g]++;
      }
    });
    const totalActiveAll = activeByGroup.INDEXES + activeByGroup.METALS + activeByGroup.FX;

    const btnLabels = {
      INDEXES: { name: "Indexes", cnt: activeByGroup.INDEXES },
      METALS:  { name: "Metals",  cnt: activeByGroup.METALS },
      FX:      { name: "Forex",   cnt: activeByGroup.FX },
      ALL:     { name: "All Markets", cnt: totalActiveAll }
    };
    document.querySelectorAll("[data-mkt]").forEach(btn => {
      const k = btn.getAttribute("data-mkt");
      const info = btnLabels[k];
      if (!info) return;
      btn.innerHTML = info.cnt > 0
        ? `${info.name} <span class="qtb-mkt-dot">${info.cnt}</span>`
        : info.name;
    });

    // Global record pill in top header
    const gWins = allMerged.filter(s => ["TP HIT", "TP1 HIT", "TP2 HIT"].includes(s.status)).length;
    const gLosses = allMerged.filter(s => s.status === "INVALIDATED").length;
    const gClosed = gWins + gLosses;
    const gWr = gClosed > 0 ? ((gWins / gClosed) * 100).toFixed(0) + "%" : "--";
    const recEl = document.getElementById("qtb-record-pill");
    if (recEl) recEl.textContent = gClosed > 0 ? `${gWins}W · ${gLosses}L (${gWr})` : `${allMerged.length} logged`;

    // Multi-Engine Signals: NAS100 (TempModel 25 v2 + Q3 NAS + Q3 NAS V2)
    const sigModelKey = (s) => {
      const m = String(s.model || "").toUpperCase();
      const src = String(s.source || "").toUpperCase();
      const tf = String(s.timeframe || "").toUpperCase();
      if (m === "Q3NASV2" || src === "Q3NASV2-AUTO" || tf.includes("Q3 NAS V2")) return "Q3NASV2";
      if (m === "Q3NAS" || src === "Q3NAS-AUTO" || tf.includes("Q3 NAS")) return "Q3NAS";
      return "TEMPMODEL";
    };
    const MODEL_META = {
      ALL:       { label: "All Engines",     short: "NAS100 · All 3 Engines",   rr: "1:2 / 1:3", tag: "3 MODELS", tagCls: "all",      btnCls: "",       meta: "TempModel + Q3 NAS + V2",       empty: "No active signals across TempModel 25 v2, Q3 NAS, or Q3 NAS V2 right now. Live scanning runs every 3m on NY sessions." },
      TEMPMODEL: { label: "TempModel 25 v2", short: "NAS100 · TempModel 25 v2", rr: "Fixed 1:3", tag: "TG + SITE", tagCls: "tg",      btnCls: "",       meta: "10:00–13:45 NY · 1:3",          empty: "No active TempModel 25 v2 setup right now. Window 10:00–13:45 NY · ALL 06H Cont + REV Sniper · Fixed 1:3 · Telegram ON." },
      Q3NAS:     { label: "Q3 NAS",          short: "NAS100 · Q3 NAS",          rr: "Fixed 1:3", tag: "SITE ONLY", tagCls: "site-sky", btnCls: "m-q3v1", meta: "09:00–10:27 NY · 1:3",          empty: "No Q3 NAS signal logged yet. Live scanner active 09:00–10:27 NY (Q2 07:30–08:59 SSMT · NAS_SWP · Fixed 1:3 · Site Only · 0 TG)." },
      Q3NASV2:   { label: "Q3 NAS V2",       short: "NAS100 · Q3 NAS V2",       rr: "Fixed 1:2", tag: "SITE ONLY", tagCls: "site",     btnCls: "m-q3v2", meta: "06:00 & 09:00 NY · 1:2",        empty: "No Q3 NAS V2 signal logged yet. Live scanner active NY Q1 (06:00–07:27 NY) + NY Q3 (09:00–10:27 NY) · Fixed 1:2 · Site Only · 0 TG." },
    };

    const allNas = allMerged.filter(s => String(s.asset_key || s.asset || "").toUpperCase() === "NAS100");
    const byModel = {
      ALL: allNas,
      TEMPMODEL: allNas.filter(s => sigModelKey(s) === "TEMPMODEL"),
      Q3NAS: allNas.filter(s => sigModelKey(s) === "Q3NAS"),
      Q3NASV2: allNas.filter(s => sigModelKey(s) === "Q3NASV2"),
    };

    // Render 4-engine switcher bar
    const mbEl = document.getElementById("qtb-model-bar");
    if (mbEl) {
      mbEl.innerHTML = ["ALL", "TEMPMODEL", "Q3NAS", "Q3NASV2"].map(k => {
        const meta = MODEL_META[k];
        const arr = byModel[k];
        const actN = arr.filter(s => s.status === "ACTIVE").length;
        const clsArr = arr.filter(s => s.status !== "ACTIVE");
        const sumR = clsArr.reduce((a, s) => a + parseSigR(s), 0);
        const rTxt = clsArr.length ? `${sumR >= 0 ? "+" : ""}${sumR.toFixed(1).replace(/\.0$/, "")}R · ${clsArr.length}T` : (actN ? `${actN} active` : "Ready · 0T");
        return `<button type="button" class="qtb-model-btn ${meta.btnCls} ${state.modelFilter === k ? "active" : ""}" data-mfilter="${k}">
          <div class="qtb-mb-top"><span class="qtb-mb-name">${meta.label}</span><span class="qtb-mb-tag ${meta.tagCls}">${meta.tag}</span></div>
          <div class="qtb-mb-meta">${meta.meta}</div>
          <div class="qtb-mb-stat">${actN ? `<span style="color:#00ff9d;">● ${actN} LIVE</span> · ` : ""}${rTxt}</div>
        </button>`;
      }).join("");
      mbEl.querySelectorAll("[data-mfilter]").forEach(btn => {
        btn.addEventListener("click", () => {
          state.modelFilter = btn.getAttribute("data-mfilter") || "ALL";
          renderAll();
        });
      });
    }

    const activeMeta = MODEL_META[state.modelFilter] || MODEL_META.ALL;
    const scoped = byModel[state.modelFilter] || allNas;
    const rightHdEl = document.getElementById("qtb-right-title");
    if (rightHdEl) rightHdEl.textContent = `Xacto Signals · ${activeMeta.short}`;
    const footEl = document.getElementById("qtb-mini-foot-txt");
    if (footEl) footEl.textContent = `${activeMeta.label} · ${activeMeta.meta} · ${activeMeta.tag} · EOD 16:00 NY`;

    const activeList = scoped.filter(s => s.status === "ACTIVE");
    const historyList = scoped.filter(s => s.status !== "ACTIVE");
    const wins = scoped.filter(s => ["TP HIT", "TP1 HIT", "TP2 HIT"].includes(s.status)).length;
    const losses = scoped.filter(s => s.status === "INVALIDATED").length;
    const closed = wins + losses;
    const wr = closed > 0 ? ((wins / closed) * 100).toFixed(0) + "%" : "--";

    const cntEl = document.getElementById("qtb-active-count");
    const statsEl = document.getElementById("qtb-stats-bar");
    if (cntEl) cntEl.textContent = `${activeList.length} active · ${historyList.length} history`;
    if (statsEl) statsEl.innerHTML = `<span class="pos-up">${wins}W</span><span class="pos-dn">${losses}L</span><span>WR ${wr}</span>`;

    const fAll = document.querySelector('[data-sfilter="ALL"]');
    const fAct = document.querySelector('[data-sfilter="ACTIVE"]');
    const fHis = document.querySelector('[data-sfilter="HISTORY"]');
    if (fAll) fAll.textContent = `All (${scoped.length})`;
    if (fAct) fAct.textContent = `Active (${activeList.length})`;
    if (fHis) fHis.textContent = `History (${historyList.length})`;

    const shown = state.sigFilter === "ACTIVE" ? activeList
                : state.sigFilter === "HISTORY" ? historyList
                : scoped;

    renderCycleMap();
    renderPerfAndEquity(scoped, activeMeta.short, state.modelFilter, activeMeta);

    const listEl = document.getElementById("qtb-sig-list");
    if (!shown.length) {
      const msg = state.sigFilter === "HISTORY"
        ? `No closed ${activeMeta.label} setups in history yet.`
        : activeMeta.empty;
      listEl.innerHTML = `<div class="qtb-sig-empty">${msg}</div>`;
      return;
    }

    const livePxMap = {};
    (Array.isArray(eng?.assets) ? eng.assets : []).forEach(a => {
      if (a && a.key && Number.isFinite(Number(a.price))) {
        livePxMap[String(a.key).toUpperCase()] = Number(a.price);
      }
    });

    listEl.innerHTML = shown.map(s => {
      const sideStr = String(s.side || s.direction || "LONG").toUpperCase();
      const isLong = sideStr === "LONG";
      const mk = sigModelKey(s);
      const mBadge = mk === "Q3NASV2"
        ? `<span class="qtb-sig-mtag q3v2">Q3 NAS V2 · SITE</span>`
        : mk === "Q3NAS"
        ? `<span class="qtb-sig-mtag q3">Q3 NAS · SITE</span>`
        : `<span class="qtb-sig-mtag tm">TEMPMODEL · TG</span>`;
      const isWin = ["TP HIT", "TP1 HIT", "TP2 HIT"].includes(s.status);
      const stCls = isWin ? "tp" : s.status === "INVALIDATED" ? "inv" : "";
      const resTxt = (s.result_r != null && s.result_r !== "")
        ? (typeof s.result_r === "number" ? `${s.result_r >= 0 ? "+" : ""}${s.result_r.toFixed(1)}R` : String(s.result_r))
        : "";
      const stTxt = s.status === "ACTIVE" && s.tp1_reached ? "ACTIVE · TP1 ✓"
                  : resTxt ? `${s.status} (${resTxt})`
                  : s.status;
      const closedNote = s.closed_at ? ` · Closed ${fmtDateFull(s.closed_at)}` : (s.closed_ny ? ` · Closed ${s.closed_ny}` : "");
      const openedTxt = s.created_at ? fmtDateFull(s.created_at) : (s.entry_ny || s.entry_time || "--");
      const tpLbl = s.target_2 ? "TP1 / TP2" : (s.rr ? `TP (${s.rr})` : (mk === "Q3NASV2" ? "TP (1:2)" : "TP (1:3)"));

      let liveRBadge = "";
      if (s.status === "ACTIVE") {
        const aKey = String(s.asset_key || s.asset || "").toUpperCase();
        const livePx = livePxMap[aKey];
        const entryV = Number(s.entry_num) || parseFloat(String(s.entry_zone || "").replace(/[^0-9.\-]/g, ""));
        const stopV  = Number(s.stop_num)  || parseFloat(String(s.stop_level || "").replace(/[^0-9.\-]/g, ""));
        const riskV  = (Number.isFinite(entryV) && Number.isFinite(stopV)) ? Math.abs(entryV - stopV) : 0;
        if (Number.isFinite(livePx) && Number.isFinite(entryV) && riskV > 0) {
          const flR = isLong ? (livePx - entryV) / riskV : (entryV - livePx) / riskV;
          const rStr = `${flR >= 0 ? "+" : ""}${flR.toFixed(2)}R`;
          const bg = flR > 0.01 ? "rgba(0,255,157,.16)" : flR < -0.01 ? "rgba(255,92,122,.16)" : "rgba(148,163,184,.16)";
          const bd = flR > 0.01 ? "rgba(0,255,157,.45)" : flR < -0.01 ? "rgba(255,92,122,.45)" : "rgba(148,163,184,.35)";
          const fg = flR > 0.01 ? "#00ff9d" : flR < -0.01 ? "#ff6b85" : "#cbd5e1";
          liveRBadge = `<span title="Live Price: ${livePx}" style="font-size:11px;font-weight:800;font-family:ui-monospace,Menlo,monospace;padding:3px 8px;border-radius:999px;background:${bg};border:1px solid ${bd};color:${fg};">LIVE ${rStr}</span>`;
        }
      }

      return `
        <div class="qtb-sig-item">
          <div class="qtb-sig-top">
            <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
              <span class="qtb-side ${isLong ? "long" : "short"}">${esc(sideStr)} ${isLong ? "▲" : "▼"}</span>
              <strong style="font-size:13.5px;color:#fff;">${esc(s.asset)}</strong>
              ${mBadge}
              <span style="font-size:10.5px;color:#94a3b8;font-family:ui-monospace,Menlo,monospace;">${esc(s.timeframe)} · ${esc(s.ny_session || "NY")}</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              ${liveRBadge}
              <span class="qtb-status ${stCls}">${esc(stTxt)}</span>
            </div>
          </div>
          ${s.rationale ? `<div style="font-size:11.5px;color:#cbd5e1;margin-top:6px;">${esc(s.rationale)}</div>` : ""}
          <div style="font-size:10.5px;color:#64748b;font-family:ui-monospace,Menlo,monospace;margin-top:3px;">Opened ${esc(openedTxt)}${esc(closedNote)}</div>
          <div class="qtb-lvls">
            <div><span>Entry · ${esc(s.entry_time || s.time_ny || (s.created_at ? new Date(s.created_at).toLocaleTimeString("en-US",{timeZone:"America/New_York",hour:"2-digit",minute:"2-digit",hour12:false}) + " NY" : "--"))}</span><strong>${esc(s.entry_zone)}</strong></div>
            <div><span>Invalidation</span><strong>${esc(s.stop_level)}</strong></div>
            <div><span>${esc(tpLbl)}</span><strong>${esc(s.target_1)}${s.target_2 ? " / " + esc(s.target_2) : ""}</strong></div>
          </div>
<!-- QTB_ACT_BTNS -->
<div class="qtb-actions">
  <button type="button" class="qtb-act-btn calc" data-qtb-action="calc" data-qtb-sig="${encodeURIComponent(JSON.stringify({asset:s.asset,side:sideStr,timeframe:s.timeframe,entry:s.entry_zone,stop:s.stop_level,tp1:s.target_1}))}">Calc</button>
  <button type="button" class="qtb-act-btn jrn" data-qtb-action="journal" data-qtb-sig="${encodeURIComponent(JSON.stringify({asset:s.asset,side:sideStr,timeframe:s.timeframe,entry:s.entry_zone,stop:s.stop_level,tp1:s.target_1}))}">Journal</button>
</div>
<!-- /QTB_ACT_BTNS -->
        </div>`;
    }).join("");
  }


  /* QTB_INST_HELPERS */
  function parseSigR(s) {
    if (s && s.result_r) {
      const n = parseFloat(String(s.result_r).replace(/[^0-9.\-+]/g, ""));
      if (Number.isFinite(n)) return n;
    }
    if (s?.status === "TP2 HIT") return 2.5;
    if (s?.status === "TP HIT") return 2.0;
    if (s?.status === "TP1 HIT") return 1.5;
    if (s?.status === "INVALIDATED") return -1.0;
    return 0;
  }

  function renderCycleMap() {
    const el = document.getElementById("qtb-cycle-wrap");
    if (!el) return;
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hour12: false
    }).formatToParts(new Date());
    const h = parseInt(parts.find(p => p.type === "hour")?.value || "0", 10) % 24;
    const m = parseInt(parts.find(p => p.type === "minute")?.value || "0", 10);
    const mins = ((h * 60 + m) - 1080 + 1440) % 1440;
    const frac = mins / 1440;
    const R = 78, C = 2 * Math.PI * R;
    const arc = Math.max(4, frac * C);
    const rad = frac * 2 * Math.PI - Math.PI / 2;
    const dx = (110 + R * Math.cos(rad)).toFixed(1);
    const dy = (110 + R * Math.sin(rad)).toFixed(1);
    const activeIdx = h >= 18 ? 0 : h < 6 ? 1 : h < 12 ? 2 : 3;
    const sessions = [
      ["Asian · 18–00", "Q1"],
      ["London · 00–06", "Q2"],
      ["New York · 06–12", "Q3"],
      ["PM · 12–18", "Q4"]
    ];
    const hhmm = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")} NY`;
    el.innerHTML = `
      <div class="qtb-icard">
        <div class="qtb-icard-hd">
          <div class="qtb-icard-title">Cycle Map</div>
          <div class="qtb-icard-sub">TempModel Window 10:00–13:30 NY · EOD 16:00 NY · Now ${hhmm}</div>
        </div>
        <div class="qtb-cycle-body">
          <svg class="qtb-cycle-dial" viewBox="0 0 220 220" aria-label="24H Quarterly Cycle Map">
            <text x="110" y="16" text-anchor="middle" fill="#64748b" font-size="9.5" font-family="ui-monospace,Menlo,monospace">18:00</text>
            <text x="205" y="113" text-anchor="middle" fill="#64748b" font-size="9.5" font-family="ui-monospace,Menlo,monospace">00:00</text>
            <text x="110" y="211" text-anchor="middle" fill="#64748b" font-size="9.5" font-family="ui-monospace,Menlo,monospace">06:00</text>
            <text x="15" y="113" text-anchor="middle" fill="#64748b" font-size="9.5" font-family="ui-monospace,Menlo,monospace">12:00</text>
            <circle cx="110" cy="110" r="${R}" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="1.5"/>
            <circle cx="110" cy="110" r="56" fill="none" stroke="rgba(255,255,255,0.07)" stroke-width="1"/>
            <circle cx="110" cy="110" r="${R}" fill="none" stroke="#f8fafc" stroke-width="2" stroke-linecap="round"
              stroke-dasharray="${arc.toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 110 110)"/>
            <circle cx="${dx}" cy="${dy}" r="5.5" fill="rgba(255,255,255,0.2)"/>
            <circle cx="${dx}" cy="${dy}" r="3.2" fill="#fff"/>
            <circle cx="110" cy="110" r="36" fill="#0d1117" stroke="rgba(0,255,157,0.35)" stroke-width="1.2"/>
            <g transform="translate(86,86) scale(0.48)" fill="none" stroke="#00ff9d" stroke-width="2.6" stroke-linecap="round">
              <rect x="6" y="14" width="88" height="56" rx="4" stroke="rgba(255,255,255,0.22)" stroke-width="1.8"/>
              <path d="M6 70 A56 56 0 0 1 62 14 A32 32 0 0 1 94 46 A24 24 0 0 1 70 70 A16 16 0 0 1 54 54 A10 10 0 0 1 64 44 A6 6 0 0 1 70 50"/>
            </g>
          </svg>
          <div class="qtb-sess-list">
            ${sessions.map(([label, q], idx) => `
              <div class="qtb-sess-row ${idx === activeIdx ? "now" : ""}">
                <span>${label}</span>
                ${idx === activeIdx ? `<span class="qtb-sess-now"><i></i>now · ${q}</span>` : `<span style="font-size:11px;font-family:ui-monospace,Menlo,monospace;opacity:.55;">${q}</span>`}
              </div>`).join("")}
          </div>
        </div>
      </div>`;
  }
  window.__qtbRenderCycle = renderCycleMap;

  function renderPerfAndEquity(scoped, tabLabel, modelKey, activeMeta) {
    const el = document.getElementById("qtb-perf-grid");
    if (!el) return;
    const openCnt = scoped.filter(s => s.status === "ACTIVE").length;
    const closed = scoped.filter(s => s.status !== "ACTIVE")
      .slice().sort((a, b) => new Date(a.closed_at || a.created_at || 0) - new Date(b.closed_at || b.created_at || 0));
    const n = closed.length;
    const rs = closed.map(parseSigR);
    const totalR = rs.reduce((a, b) => a + b, 0);
    const winCnt = rs.filter(r => r > 0).length;
    const acc = n ? (winCnt / n) * 100 : null;
    const avgR = n ? totalR / n : null;
    const fmtR = (v) => (v > 0 ? "+" : "") + v.toFixed(1).replace(/\.0$/, "") + "R";
    const bucket = (sub) => {
      const arr = closed.filter(s => String(s.timeframe || "").includes(sub));
      if (!arr.length) return "0 trades";
      const br = arr.reduce((a, s) => a + parseSigR(s), 0);
      const bw = arr.filter(s => parseSigR(s) > 0).length;
      return `${fmtR(br)} · ${((bw / arr.length) * 100).toFixed(0)}%`;
    };
    const [healthTxt, healthCls] = n < 5 ? ["Warming Up", "mid"]
      : (totalR > 0 && acc >= 40) ? ["Healthy", "up"]
      : totalR >= 0 ? ["Stable", "mid"] : ["Drawdown", "dn"];

    const pts = [0];
    let run = 0;
    rs.forEach(r => { run += r; pts.push(Number(run.toFixed(2))); });
    const W = 360, H = 148, padL = 10, padR = 10, padT = 16, padB = 22;
    const minV = Math.min(0, ...pts), maxV = Math.max(1, ...pts);
    const span = Math.max(1, maxV - minV);
    const sx = (i) => pts.length <= 1 ? padL : padL + (i / (pts.length - 1)) * (W - padL - padR);
    const sy = (v) => pts.length <= 1 ? H / 2 : (H - padB) - ((v - minV) / span) * (H - padT - padB);
    const poly = pts.map((v, i) => `${sx(i).toFixed(1)},${sy(v).toFixed(1)}`).join(" ");
    const area = pts.length > 1
      ? `M ${sx(0).toFixed(1)},${H - padB} L ${poly.replace(/ /g, " L ")} L ${sx(pts.length - 1).toFixed(1)},${H - padB} Z`
      : "";
    const lastX = sx(pts.length - 1).toFixed(1), lastY = sy(pts[pts.length - 1]).toFixed(1);
    const rCls = totalR > 0 ? "up" : totalR < 0 ? "dn" : "";

    el.innerHTML = `
      <div class="qtb-icard" style="margin-bottom:0;">
        <div class="qtb-icard-hd">
          <div>
            <div class="qtb-icard-title">Performance · ${esc(tabLabel)}</div>
            <div class="qtb-icard-sub">${n} closed · ${openCnt} open</div>
          </div>
          <div class="qtb-icard-sub">${esc((activeMeta && activeMeta.label) || "All Engines")} · NAS100</div>
        </div>
        <div class="qtb-perf-rows">
          <div class="qtb-perf-row"><span>Forward Live R</span><strong class="${rCls}">${n ? fmtR(totalR) : "0R"}</strong></div>
          <div class="qtb-perf-row"><span>Accuracy</span><strong>${acc == null ? "--" : acc.toFixed(1) + "%"}</strong></div>
          <div class="qtb-perf-row"><span>Avg R Per Trade</span><strong class="${rCls}">${avgR == null ? "--" : (avgR >= 0 ? "+" : "") + avgR.toFixed(2) + "R"}</strong></div>
          ${modelKey === "Q3NASV2"
            ? `<div class="qtb-perf-row"><span>NY Q1 (06:00–07:27)</span><strong>${bucket("NYQ1")}</strong></div>
               <div class="qtb-perf-row"><span>NY Q3 (09:00–10:27)</span><strong>${bucket("NYQ3")}</strong></div>`
            : modelKey === "Q3NAS"
            ? `<div class="qtb-perf-row"><span>Q3 NAS (09:00–10:27)</span><strong>${bucket("Q3 NAS")}</strong></div>
               <div class="qtb-perf-row"><span>Delivery Mode</span><strong>Site Only · 0 TG</strong></div>`
            : modelKey === "ALL"
            ? `<div class="qtb-perf-row"><span>TempModel 25 v2 (TG)</span><strong>${bucket("TempModel")}</strong></div>
               <div class="qtb-perf-row"><span>Q3 NAS + V2 (Site)</span><strong>${bucket("Q3 NAS")}</strong></div>`
            : `<div class="qtb-perf-row"><span>CONT (ALL 06H)</span><strong>${bucket("CONT")}</strong></div>
               <div class="qtb-perf-row"><span>REV SNIPER (PO3)</span><strong>${bucket("REV")}</strong></div>`
          }
          <div class="qtb-perf-row"><span>Edge Health</span><strong class="${healthCls}">${healthTxt}</strong></div>
        </div>
      </div>
      <div class="qtb-icard" style="margin-bottom:0;display:flex;flex-direction:column;justify-content:space-between;">
        <div class="qtb-icard-hd">
          <div>
            <div class="qtb-icard-title">Forward Growth · Live</div>
            <div class="qtb-icard-sub">real-time cumulative R</div>
          </div>
          <div class="qtb-icard-sub">${esc((activeMeta && activeMeta.rr) || "Fixed 1:2 / 1:3")} · EOD 16:00 NY</div>
        </div>
        <div class="qtb-eq-box">
          <div class="qtb-eq-top">
            <div class="qtb-eq-big ${rCls}">${n ? fmtR(totalR) : "0R"}</div>
            <div class="qtb-icard-sub">${n ? `${n} trade${n > 1 ? "s" : ""} tracked` : "Starts at 0R"}</div>
          </div>
          <svg class="qtb-eq-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
            <defs>
              <linearGradient id="qtbEqGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="${totalR < 0 ? "#fb7185" : "#00ff9d"}" stop-opacity="0.28"/>
                <stop offset="100%" stop-color="${totalR < 0 ? "#fb7185" : "#00ff9d"}" stop-opacity="0"/>
              </linearGradient>
            </defs>
            ${[0.25, 0.5, 0.75].map(f => `<line x1="0" y1="${(H * f).toFixed(0)}" x2="${W}" y2="${(H * f).toFixed(0)}" stroke="rgba(255,255,255,0.05)" stroke-width="1"/>`).join("")}
            ${pts.length > 1
              ? `<path d="${area}" fill="url(#qtbEqGrad)"/><polyline points="${poly}" fill="none" stroke="${totalR < 0 ? "#fb7185" : "#f8fafc"}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${lastX}" cy="${lastY}" r="3.5" fill="${totalR < 0 ? "#fb7185" : "#00ff9d"}"/>`
              : `<line x1="${padL}" y1="${H / 2}" x2="${W - padR}" y2="${H / 2}" stroke="rgba(255,255,255,0.18)" stroke-dasharray="4 4" stroke-width="1.5"/><circle cx="${padL}" cy="${H / 2}" r="3.2" fill="#00ff9d"/><text x="${W / 2}" y="${H / 2 - 12}" text-anchor="middle" fill="#64748b" font-size="11" font-family="ui-monospace,Menlo,monospace">Awaiting first closed trade · 0.0R baseline</text>`
            }
          </svg>
        </div>
      </div>`;
  }

  async function fetchEngine() {
    try {
      const res = await fetch("qt-engine.json?t=" + Date.now(), { cache: "no-store" });
      if (res.ok) {
        state.engine = await res.json();
        checkForAlerts(state.engine);
        if (state.isOpen) renderAll();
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

    const sRes = await state.sb.from("qt_signals").select("*").order("created_at", { ascending: false }).limit(100);
    if (!sRes.error && sRes.data) {
      state.manualSignals = sRes.data;
      if (state.isOpen) renderAll();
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
      if (msg) { msg.style.color = "#00ff9d"; msg.textContent = "Signal published."; }
      e.target.reset();
      document.getElementById("qtb-s-tf").value = "TempModel CONT · 3m";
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

    let navTries = 0;
    const navTimer = setInterval(() => {
      navTries++;
      if (mountBannerTab() || navTries > 40) clearInterval(navTimer);
    }, 100);

    let sbTries = 0;
    const sbTimer = setInterval(async () => {
      sbTries++;
      if (window.__yqSb) {
        clearInterval(sbTimer);
        state.sb = window.__yqSb;
        await syncSupabase();
        state.sb.auth.onAuthStateChange(() => syncSupabase());
      } else if (sbTries > 30) {
        clearInterval(sbTimer);
      }
    }, 200);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();

// === QTB_ACTION_HANDLERS_START ===
(function initQtbActionHandlers() {
  if (window.__qtbActionHandlersReady) return;
  window.__qtbActionHandlersReady = true;

  const J_OPEN_IDS = ["btnJournalTab"];
  const QTB_CLOSE_IDS = [];

  function parsePrice(val) {
    if (val == null) return NaN;
    const nums = String(val).replace(/,/g, "").match(/-?\d+(?:\.\d+)?/g);
    if (!nums || !nums.length) return NaN;
    if (nums.length >= 2) return (parseFloat(nums[0]) + parseFloat(nums[1])) / 2;
    return parseFloat(nums[0]);
  }

  function closeQtbOverlayIfModal() {
    if (typeof window.__qtbClose === "function") { try { window.__qtbClose(true); return; } catch (_) {} }
    for (const id of QTB_CLOSE_IDS) {
      const el = document.getElementById(id);
      if (el && el.offsetParent !== null) { el.click(); return; }
    }
    const closeBtn = document.querySelector("#qtbModal .qtb-close, .qtb-modal .qtb-close, [data-qtb-close]");
    if (closeBtn && closeBtn.offsetParent !== null) closeBtn.click();
  }

  function matchSelectOption(sel, assetRaw) {
    if (!sel || !sel.options) return false;
    const a = String(assetRaw || "").toUpperCase().trim();
    const aliases = {
      NAS100: ["NAS100", "US100", "NQ", "NDX", "NASDAQ"],
      SPX500: ["SPX500", "US500", "ES", "SPX", "SP500"],
      US30:   ["US30", "YM", "DJI", "DOW"],
      XAUUSD: ["XAUUSD", "XAU", "GOLD", "GC"],
      XAGUSD: ["XAGUSD", "XAG", "SILVER", "SI"],
      EURUSD: ["EURUSD", "EUR/USD", "6E"],
      GBPUSD: ["GBPUSD", "GBP/USD", "6B"]
    };
    const list = aliases[a] || [a];
    const opts = Array.from(sel.options);
    for (const key of list) {
      const hit = opts.find(o => o.value.toUpperCase() === key || o.textContent.toUpperCase().includes(key));
      if (hit) {
        sel.value = hit.value;
        sel.dispatchEvent(new Event("change", { bubbles: true }));
        sel.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      }
    }
    return false;
  }

  function flashEl(el) {
    if (!el) return;
    el.classList.add("qtb-flash");
    setTimeout(() => el.classList.remove("qtb-flash"), 1400);
  }

  function openRiskWithSignal(sig) {
    closeQtbOverlayIfModal();
    if (typeof window.v89OpenCalc === "function") {
      window.v89OpenCalc();
    } else if (typeof window.openRiskCalcTab === "function") {
      window.openRiskCalcTab();
    } else {
      const tabBtn = document.getElementById("v87BtnTabRisk");
      if (tabBtn) tabBtn.click();
    }

    setTimeout(() => {
      const symEl = document.getElementById("v87RcSym");
      const slEl  = document.getElementById("v87RcSl");
      /* QTB_CALC_VIS_GUARD */
      if (symEl && symEl.offsetParent === null) {
        for (let p = symEl; p && p !== document.body; p = p.parentElement) {
          if (p.style && p.style.display === "none") p.style.display = "";
        }
      }
      if (symEl) matchSelectOption(symEl, sig.asset);

      const entry = parsePrice(sig.entry_zone);
      const stop  = parsePrice(sig.stop_level);
      if (slEl && Number.isFinite(entry) && Number.isFinite(stop)) {
        let dist = Math.abs(entry - stop);
        const a = String(sig.asset || "").toUpperCase();
        const isFx = a === "EURUSD" || a === "GBPUSD" || (a.endsWith("USD") && dist > 0 && dist < 0.25 && a !== "XAGUSD");
        const ptLbl = (document.getElementById("v87RcPerLotLbl")?.textContent || "").toLowerCase();
        const ptVal = parseFloat(document.getElementById("v87RcPtVal")?.value || "0");
        if (isFx && (ptLbl.includes("pip") || ptVal >= 1 || dist < 0.1)) {
          dist = dist * 10000;
        }
        const dec = dist >= 100 ? 1 : (dist >= 10 ? 1 : 2);
        slEl.value = Number(dist.toFixed(dec));
        slEl.dispatchEvent(new Event("input", { bubbles: true }));
        slEl.dispatchEvent(new Event("change", { bubbles: true }));
      }

      if (typeof window.computeRisk === "function") {
        try { window.computeRisk(); } catch (_) {}
      }
      const lotsEl = document.getElementById("v87RcLots") || slEl;
      if (lotsEl) {
        lotsEl.scrollIntoView({ behavior: "smooth", block: "center" });
        flashEl(lotsEl);
      }
    }, 120);
  }

  function openJournalWithSignal(sig) {
    closeQtbOverlayIfModal();
    const jView = document.getElementById("v11JournalView");
    if (jView && !jView.classList.contains("open")) {
      if (typeof window.__qtbOpenJournal === "function") { window.__qtbOpenJournal(); } else {
      let opened = false;
      for (const id of J_OPEN_IDS) {
        const btn = document.getElementById(id);
        if (btn) { btn.click(); opened = true; break; }
      }
      if (!opened) {
        const guess = Array.from(document.querySelectorAll("button, a")).find(el => /journal/i.test(el.textContent || "") && !/log to|import|export|close|save|clear/i.test(el.textContent || ""));
        if (guess) guess.click();
      }
      }
    }

    setTimeout(() => {
      /* QTB_JRN_VIS_GUARD */
      const jv = document.getElementById("v11JournalView");
      if (jv) { if (jv.style.display === "none") jv.style.display = ""; jv.classList.add("open"); }
      const dateEl  = document.getElementById("j11Date");
      const assetEl = document.getElementById("j11Asset");
      const notesEl = document.getElementById("j11Notes");

      if (dateEl) {
        const d = sig.created_at ? new Date(sig.created_at) : new Date();
        const iso = Number.isNaN(d.getTime()) ? new Date().toISOString().slice(0, 10) : d.toISOString().slice(0, 10);
        dateEl.value = iso;
        dateEl.dispatchEvent(new Event("change", { bubbles: true }));
      }

      if (assetEl) {
        if (assetEl.tagName === "SELECT") {
          matchSelectOption(assetEl, sig.asset);
        } else {
          assetEl.value = sig.asset || "";
          assetEl.dispatchEvent(new Event("input", { bubbles: true }));
          assetEl.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }

      const side = String(sig.side || "LONG").toUpperCase();
      const dirBtn = document.querySelector(`#v11JournalView [data-dir="${side}"]`);
      if (dirBtn) dirBtn.click();

      const st = String(sig.status || "").toUpperCase();
      let resKey = null;
      if (st.includes("TP")) resKey = "WIN";
      else if (st.includes("INVALID") || st.includes("SL") || st.includes("LOSS")) resKey = "LOSS";
      else if (st === "BE" || st.includes("BREAK")) resKey = "BE";
      if (resKey) {
        const resBtn = document.querySelector(`#v11JournalView [data-res="${resKey}"]`);
        if (resBtn) resBtn.click();
      }

      if (notesEl) {
        const lines = [
          `[QT ${sig.timeframe || ""} · Pepperstone] ${sig.asset || ""} ${side} (${sig.ny_session || "NY"})`,
          `Entry: ${sig.entry_zone || "--"} (${sig.time_ny || "NY"}) | SL: ${sig.stop_level || "--"} | TP1: ${sig.target_1 || "--"} | TP2: ${sig.target_2 || "--"}`,
        ];
        if (sig.result_r) lines.push(`Status: ${sig.status} (${sig.result_r})`);
        if (sig.rationale) lines.push(sig.rationale);
        notesEl.value = lines.join("\n");
        notesEl.dispatchEvent(new Event("input", { bubbles: true }));
        notesEl.scrollIntoView({ behavior: "smooth", block: "center" });
        flashEl(notesEl);
      }
    }, 140);
  }

  document.addEventListener("click", (ev) => {
    const btn = ev.target && ev.target.closest ? ev.target.closest("[data-qtb-action]") : null;
    if (!btn) return;
    ev.preventDefault();
    ev.stopPropagation();
    let sig = {};
    try { sig = JSON.parse(decodeURIComponent(btn.getAttribute("data-qtb-sig") || "%7B%7D")); } catch (_) {}
    const act = btn.getAttribute("data-qtb-action");
    if (act === "calc") openRiskWithSignal(sig);
    else if (act === "journal") openJournalWithSignal(sig);
  });
})();
// === QTB_ACTION_HANDLERS_END ===

/* QNAV_SVG_ICONS */
(() => {
  const MAP = {"tabDaily": ["DAILY RADAR", "<circle cx=\"12\" cy=\"12\" r=\"9\"/><circle cx=\"12\" cy=\"12\" r=\"5\"/><circle cx=\"12\" cy=\"12\" r=\"1.6\" fill=\"currentColor\" stroke=\"none\"/><path d=\"M12 12l6.3-6.3\"/>"], "tabHeatmap": ["WEEKLY HEATMAP", "<rect x=\"3\" y=\"3\" width=\"7\" height=\"7\" rx=\"1.5\"/><rect x=\"14\" y=\"3\" width=\"7\" height=\"7\" rx=\"1.5\"/><rect x=\"3\" y=\"14\" width=\"7\" height=\"7\" rx=\"1.5\"/><rect x=\"14\" y=\"14\" width=\"7\" height=\"7\" rx=\"1.5\"/>"], "btnSmtTab": ["INDICES CHART", "<path d=\"M7 4v16M17 4v16\"/><rect x=\"5\" y=\"8\" width=\"4\" height=\"7\" rx=\"1\" fill=\"currentColor\" fill-opacity=\"0.22\"/><rect x=\"15\" y=\"6\" width=\"4\" height=\"9\" rx=\"1\" fill=\"currentColor\" fill-opacity=\"0.22\"/>"], "btnCalcTab": ["CALCULATOR", "<rect x=\"4\" y=\"2\" width=\"16\" height=\"20\" rx=\"2\"/><path d=\"M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h.01M12 19h4\"/>"], "btnQtSignalsTab": ["Xacto Signals", "<path d=\"M4.9 19.1a10 10 0 0 1 0-14.2M7.8 16.2a6 6 0 0 1 0-8.4M19.1 4.9a10 10 0 0 1 0 14.2M16.2 7.8a6 6 0 0 1 0 8.4\"/><circle cx=\"12\" cy=\"12\" r=\"2\" fill=\"currentColor\" stroke=\"none\"/>"], "btnJournalTab": ["JOURNAL", "<path d=\"M2 5.5A2.5 2.5 0 0 1 4.5 3H10a2 2 0 0 1 2 2v16a2 2 0 0 0-2-2H4.5A2.5 2.5 0 0 1 2 16.5zM22 5.5A2.5 2.5 0 0 0 19.5 3H14a2 2 0 0 0-2 2v16a2 2 0 0 1 2-2h5.5a2.5 2.5 0 0 0 2.5-2.5z\"/>"], "btnNewsPlan": ["NEWS PLAN", "<path d=\"M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2M10 6h8M10 10h8M10 14h5\"/>"], "btnGeoMacro": ["GEO-MACRO", "<circle cx=\"12\" cy=\"12\" r=\"9.5\"/><path d=\"M2.5 12h19M12 2.5a14 14 0 0 1 0 19M12 2.5a14 14 0 0 0 0 19\"/>"]};
  const apply = () => {
    let ok = 0;
    for (const [id, [label, path]] of Object.entries(MAP)) {
      const el = document.getElementById(id);
      if (!el) continue;
      if (el.dataset.svgIcon !== "1") {
        el.innerHTML = `<svg class="qnav-ico" viewBox="0 0 24 24" aria-hidden="true">${path}</svg><span>${label}</span>`;
        el.dataset.svgIcon = "1";
      }
      ok++;
    }
    return ok === Object.keys(MAP).length;
  };
  let n = 0;
  const t = setInterval(() => { if (apply() || ++n > 50) clearInterval(t); }, 150);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply);
  else apply();
})();

/* QTB_CYCLE_TICK */
setInterval(() => { if (window.__qtbRenderCycle) window.__qtbRenderCycle(); }, 30000);
