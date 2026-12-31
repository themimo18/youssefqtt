(() => {
  if (window.__xactoGlobalAudioInit) return;
  window.__xactoGlobalAudioInit = true;

  const PLAYLIST = [{"file": "Personal.mp3", "title": "Personal"}, {"file": "Rose.mp3", "title": "Rose"}, {"file": "lana.mp3", "title": "Lana"}, {"file": "lovesong.mp3", "title": "Lovesong"}, {"file": "youssefqtt.mp3", "title": "XACTO THEME"}];
  const STATE_KEY = "xacto_global_audio_v3";
  const LAST_KEY = "xacto_last_random_track_v1";
  const path = window.location.pathname || "/";
  const isTerminal = /terminal\.html/i.test(path) || !!document.getElementById("v101Splash");
  const isLanding = !isTerminal && !/(?:about|reviews|geo|landing-old)\.html$/i.test(path);

  if (!document.getElementById("xacto-global-audio-css")) {
    const st = document.createElement("style");
    st.id = "xacto-global-audio-css";
    st.textContent = `
      .xaf-float {
        position: fixed;
        ${isTerminal ? "bottom: 18px; left: 18px;" : "top: 18px; left: 18px;"}
        z-index: 95000;
        display: inline-flex;
        align-items: center;
        padding: 5px;
        border-radius: 13px;
        background: rgba(10, 14, 18, 0.74);
        backdrop-filter: blur(14px);
        -webkit-backdrop-filter: blur(14px);
        border: 1px solid rgba(255, 255, 255, 0.13);
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.50);
      }
      .xaf-btn {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        border: 1px solid transparent;
        background: rgba(255, 255, 255, 0.05);
        color: #e2e8f0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
        transition: background 0.16s ease, color 0.16s ease, border-color 0.16s ease, transform 0.12s ease, box-shadow 0.16s ease;
      }
      .xaf-btn:hover {
        background: rgba(0, 255, 157, 0.16);
        color: #00ff9d;
        border-color: rgba(0, 255, 157, 0.48);
        box-shadow: 0 0 14px rgba(0, 255, 157, 0.25);
        transform: scale(1.04);
      }
      .xaf-btn.playing {
        color: #00ff9d;
        border-color: rgba(0, 255, 157, 0.45);
        background: rgba(0, 255, 157, 0.12);
        box-shadow: 0 0 14px rgba(0, 255, 157, 0.20);
      }
      @media (max-width: 520px) {
        .xaf-float {
          ${isTerminal ? "bottom: 12px; left: 12px;" : "top: 12px; left: 12px;"}
          padding: 4px;
        }
        .xaf-btn { width: 34px; height: 34px; }
      }
    `;
    document.head.appendChild(st);
  }

  let audio = document.getElementById("xactoGlobalAudio");
  if (!audio) {
    audio = document.createElement("audio");
    audio.id = "xactoGlobalAudio";
    audio.autoplay = true;
    audio.preload = "auto";
    audio.playsInline = true;
    audio.muted = false;
    audio.volume = 0.45;
    document.body.appendChild(audio);
  }

  function silenceDuplicates() {
    document.querySelectorAll("audio").forEach((el) => {
      if (el.id !== "xactoGlobalAudio") {
        try { el.pause(); el.muted = true; } catch (_) {}
      }
    });
  }

  // Single clean Mute/Unmute button — starts ACTIVE (green speaker ON) by default
  document.querySelectorAll(".audio-float, .xaf-float").forEach((n) => n.remove());
  const box = document.createElement("div");
  box.className = "xaf-float";
  box.setAttribute("aria-label", "XACTO Audio Mute Control");
  box.innerHTML = `
    <button type="button" class="xaf-btn playing" id="xafMuteBtn" aria-label="Mute or Unmute Audio" title="Mute / Unmute">
      <svg id="xafVolOn" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
        <path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>
        <path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>
      </svg>
      <svg id="xafVolOff" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:none;">
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
        <line x1="23" y1="9" x2="17" y2="15"/>
        <line x1="17" y1="9" x2="23" y2="15"/>
      </svg>
    </button>
  `;
  document.body.appendChild(box);

  const btnMute = document.getElementById("xafMuteBtn");
  const icoOn = document.getElementById("xafVolOn");
  const icoOff = document.getElementById("xafVolOff");

  let trackIdx = 0;
  let userMuted = false;
  let unlockAttached = false;

  function pickRandomIdx(excludeIdx) {
    if (PLAYLIST.length <= 1) return 0;
    let next = excludeIdx, guard = 0;
    while (next === excludeIdx && guard < 16) {
      next = Math.floor(Math.random() * PLAYLIST.length);
      guard++;
    }
    return next;
  }

  function pickFreshRandomIdx() {
    let lastIdx = -1;
    try {
      const lastFile = localStorage.getItem(LAST_KEY);
      if (lastFile) lastIdx = PLAYLIST.findIndex((t) => t.file === lastFile);
    } catch (_) {}
    return pickRandomIdx(lastIdx);
  }

  function readState() {
    try {
      const raw = sessionStorage.getItem(STATE_KEY);
      if (!raw) return null;
      const st = JSON.parse(raw);
      if (!st || !st.file) return null;
      if (Date.now() - (st.ts || 0) > 180000) return null;
      return st;
    } catch (_) { return null; }
  }

  function saveState(forcePlaying) {
    try {
      const tr = PLAYLIST[trackIdx];
      if (!tr) return;
      localStorage.setItem(LAST_KEY, tr.file);
      sessionStorage.setItem(STATE_KEY, JSON.stringify({
        file: tr.file,
        time: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
        playing: typeof forcePlaying === "boolean" ? forcePlaying : !userMuted,
        muted: userMuted,
        ts: Date.now()
      }));
    } catch (_) {}
  }

  // Show ACTIVE unless the user explicitly muted
  function syncIcon() {
    const active = !userMuted && !audio.muted;
    if (btnMute) btnMute.classList.toggle("playing", active);
    if (icoOn) icoOn.style.display = active ? "block" : "none";
    if (icoOff) icoOff.style.display = active ? "none" : "block";
  }

  function detachUnlock() {
    if (!unlockAttached) return;
    unlockAttached = false;
    ["pointerdown", "mousedown", "click", "touchstart", "keydown"].forEach((ev) => {
      document.removeEventListener(ev, onFirstGesture, true);
    });
  }

  function attemptPlay() {
    if (userMuted) return;
    audio.muted = false;
    silenceDuplicates();
    const p = audio.play();
    if (p && typeof p.then === "function") {
      p.then(() => {
        detachUnlock();
        syncIcon();
        saveState(true);
      }).catch(() => {
        attachUnlock();
        syncIcon();
      });
    }
  }

  function onFirstGesture(ev) {
    if (userMuted) { detachUnlock(); return; }
    if (ev && ev.target && ev.target.closest && ev.target.closest("#xafMuteBtn")) return;
    attemptPlay();
  }

  function attachUnlock() {
    if (unlockAttached || userMuted) return;
    unlockAttached = true;
    ["pointerdown", "mousedown", "click", "touchstart", "keydown"].forEach((ev) => {
      document.addEventListener(ev, onFirstGesture, true);
    });
  }

  function loadTrack(idx, opts) {
    const o = opts || {};
    trackIdx = ((idx % PLAYLIST.length) + PLAYLIST.length) % PLAYLIST.length;
    const tr = PLAYLIST[trackIdx];
    audio.src = "./" + encodeURIComponent(tr.file);
    audio.volume = 0.45;
    audio.muted = !!userMuted;
    try { localStorage.setItem(LAST_KEY, tr.file); } catch (_) {}

    const targetTime = Number(o.seekTo || 0);
    if (targetTime > 0.25) {
      const applySeek = () => {
        try {
          if (Number.isFinite(audio.duration) && audio.duration > 1) {
            audio.currentTime = Math.min(targetTime, Math.max(0, audio.duration - 0.8));
          } else {
            audio.currentTime = targetTime;
          }
        } catch (_) {}
      };
      audio.addEventListener("loadedmetadata", applySeek, { once: true });
      if (audio.readyState >= 1) applySeek();
    }

    if (o.play && !userMuted) {
      attemptPlay();
      audio.addEventListener("canplay", () => {
        if (!userMuted && audio.paused) attemptPlay();
      }, { once: true });
    }
    syncIcon();
  }

  const navEntry = (performance.getEntriesByType && performance.getEntriesByType("navigation")[0]) || null;
  const isReload = navEntry && navEntry.type === "reload";
  const sameOriginRef = document.referrer && document.referrer.indexOf(window.location.origin) === 0;
  const saved = readState();

  if (saved && (!isLanding || (sameOriginRef && !isReload))) {
    const foundIdx = PLAYLIST.findIndex((t) => t.file === saved.file);
    trackIdx = foundIdx !== -1 ? foundIdx : pickFreshRandomIdx();
    userMuted = !!saved.muted;
    const elapsed = (saved.playing && !userMuted) ? Math.min(2.2, Math.max(0, (Date.now() - saved.ts) / 1000)) : 0;
    loadTrack(trackIdx, { seekTo: (saved.time || 0) + elapsed, play: !userMuted });
  } else {
    // Fresh landing entry or reload: always start ACTIVE with a random track
    trackIdx = pickFreshRandomIdx();
    userMuted = false;
    loadTrack(trackIdx, { seekTo: 0, play: true });
  }

  audio.addEventListener("play", () => { silenceDuplicates(); detachUnlock(); syncIcon(); saveState(true); });
  audio.addEventListener("volumechange", () => { syncIcon(); saveState(!userMuted); });
  audio.addEventListener("ended", () => {
    loadTrack(pickRandomIdx(trackIdx), { seekTo: 0, play: !userMuted });
    saveState(!userMuted);
  });

  if (btnMute) {
    btnMute.addEventListener("click", (e) => {
      e.stopPropagation();
      if (userMuted) {
        userMuted = false;
        audio.muted = false;
        attemptPlay();
      } else if (audio.paused) {
        // Browser had blocked autoplay before first tap — clicking starts playback immediately
        userMuted = false;
        audio.muted = false;
        attemptPlay();
      } else {
        userMuted = true;
        audio.muted = true;
      }
      syncIcon();
      saveState(!userMuted);
    });
  }

  setInterval(() => { if (!audio.paused && !userMuted) saveState(true); }, 450);

  document.addEventListener("click", (e) => {
    const a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    if (a && !a.target) saveState(!userMuted);
  }, true);

  window.addEventListener("pagehide", () => saveState(!userMuted));
  window.addEventListener("beforeunload", () => saveState(!userMuted));
})();
