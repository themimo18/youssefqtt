(() => {
  if (window.__xactoGlobalAudioInit) return;
  window.__xactoGlobalAudioInit = true;

  const PLAYLIST = [{"file": "Personal.mp3", "title": "Personal"}, {"file": "Rose.mp3", "title": "Rose"}, {"file": "lana.mp3", "title": "Lana"}, {"file": "lovesong.mp3", "title": "Lovesong"}, {"file": "youssefqtt.mp3", "title": "XACTO THEME"}];
  const STATE_KEY = "xacto_global_audio_v1";
  const isTerminal = /terminal\.html/i.test(window.location.pathname) || !!document.getElementById("v101Splash");

  // Inject floating mute/skip control styles (top-left on hub/pages, bottom-left on terminal)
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
        gap: 6px;
        padding: 6px;
        border-radius: 14px;
        background: rgba(10, 14, 18, 0.74);
        backdrop-filter: blur(14px);
        -webkit-backdrop-filter: blur(14px);
        border: 1px solid rgba(255, 255, 255, 0.13);
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.50);
      }
      .xaf-btn {
        width: 34px;
        height: 34px;
        border-radius: 10px;
        border: 1px solid transparent;
        background: rgba(255, 255, 255, 0.05);
        color: #e2e8f0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
        transition: background 0.16s ease, color 0.16s ease, border-color 0.16s ease, transform 0.12s ease;
      }
      .xaf-btn:hover {
        background: rgba(0, 255, 157, 0.14);
        color: #00ff9d;
        border-color: rgba(0, 255, 157, 0.42);
        transform: scale(1.04);
      }
      .xaf-btn.playing {
        color: #00ff9d;
        border-color: rgba(0, 255, 157, 0.36);
        background: rgba(0, 255, 157, 0.11);
      }
      .xaf-btn.skip { width: 28px; opacity: 0.76; }
      .xaf-btn.skip:hover { opacity: 1; }
      .xaf-track {
        max-width: 0;
        overflow: hidden;
        white-space: nowrap;
        opacity: 0;
        font-family: 'JetBrains Mono', ui-monospace, monospace;
        font-size: 10.5px;
        color: #cbd5e1;
        transition: max-width 0.24s ease, opacity 0.2s ease, padding 0.24s ease;
      }
      .xaf-float:hover .xaf-track {
        max-width: 130px;
        opacity: 1;
        padding: 0 5px;
      }
      @media (max-width: 520px) {
        .xaf-float {
          ${isTerminal ? "bottom: 12px; left: 12px;" : "top: 12px; left: 12px;"}
          padding: 5px;
        }
      }
    `;
    document.head.appendChild(st);
  }

  // Create audio element
  let audio = document.getElementById("xactoGlobalAudio");
  if (!audio) {
    audio = document.createElement("audio");
    audio.id = "xactoGlobalAudio";
    audio.preload = "auto";
    audio.playsInline = true;
    audio.volume = 0.42;
    document.body.appendChild(audio);
  }

  // Silence any legacy duplicate audio tags on terminal.html so two tracks never overlap
  function silenceDuplicates() {
    document.querySelectorAll("audio").forEach((el) => {
      if (el.id !== "xactoGlobalAudio") {
        try { el.pause(); el.muted = true; } catch (_) {}
      }
    });
  }

  // Mount floating corner control
  document.querySelectorAll(".audio-float, .xaf-float").forEach((n) => n.remove());
  const box = document.createElement("div");
  box.className = "xaf-float";
  box.setAttribute("aria-label", "XACTO Audio Controls");
  box.innerHTML = `
    <button type="button" class="xaf-btn" id="xafMuteBtn" aria-label="Mute or Unmute Audio" title="Mute / Unmute">
      <svg id="xafVolOn" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
        <path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>
        <path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>
      </svg>
      <svg id="xafVolOff" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:none;">
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
        <line x1="23" y1="9" x2="17" y2="15"/>
        <line x1="17" y1="9" x2="23" y2="15"/>
      </svg>
    </button>
    <span class="xaf-track" id="xafTrackName">XACTO</span>
    <button type="button" class="xaf-btn skip" id="xafSkipBtn" aria-label="Random Next Track" title="Next Random Track">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M6 18l8.5-6L6 6v12zm10-12v12h2V6h-2z"/></svg>
    </button>
  `;
  document.body.appendChild(box);

  const btnMute = document.getElementById("xafMuteBtn");
  const btnSkip = document.getElementById("xafSkipBtn");
  const icoOn = document.getElementById("xafVolOn");
  const icoOff = document.getElementById("xafVolOff");
  const trackEl = document.getElementById("xafTrackName");

  let trackIdx = Math.floor(Math.random() * PLAYLIST.length);
  let userMuted = false;

  function pickRandomIdx(exclude) {
    if (PLAYLIST.length <= 1) return 0;
    let next = exclude;
    let guard = 0;
    while (next === exclude && guard < 12) {
      next = Math.floor(Math.random() * PLAYLIST.length);
      guard++;
    }
    return next;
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
      sessionStorage.setItem(STATE_KEY, JSON.stringify({
        file: tr.file,
        time: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
        playing: typeof forcePlaying === "boolean" ? forcePlaying : (!audio.paused && !userMuted),
        muted: userMuted || audio.muted,
        ts: Date.now()
      }));
    } catch (_) {}
  }

  function syncIcon() {
    const active = !!(audio && !audio.paused && !audio.muted);
    if (btnMute) btnMute.classList.toggle("playing", active);
    if (icoOn) icoOn.style.display = active ? "block" : "none";
    if (icoOff) icoOff.style.display = active ? "none" : "block";
  }

  function loadTrack(idx, opts) {
    const o = opts || {};
    trackIdx = ((idx % PLAYLIST.length) + PLAYLIST.length) % PLAYLIST.length;
    const tr = PLAYLIST[trackIdx];
    audio.src = "./" + encodeURIComponent(tr.file);
    audio.volume = 0.42;
    if (trackEl) trackEl.textContent = tr.title;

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

    if (o.play) {
      audio.muted = !!userMuted;
      silenceDuplicates();
      const p = audio.play();
      if (p && typeof p.catch === "function") p.catch(() => syncIcon());
    }
    syncIcon();
  }

  // Restore seamlessly from previous page OR pick random track on fresh visit
  const saved = readState();
  if (saved) {
    const foundIdx = PLAYLIST.findIndex((t) => t.file === saved.file);
    trackIdx = foundIdx !== -1 ? foundIdx : pickRandomIdx(-1);
    userMuted = !!saved.muted;
    const elapsed = (saved.playing && !userMuted) ? Math.min(2.2, Math.max(0, (Date.now() - saved.ts) / 1000)) : 0;
    loadTrack(trackIdx, { seekTo: (saved.time || 0) + elapsed, play: !userMuted });
  } else {
    trackIdx = pickRandomIdx(-1);
    userMuted = false;
    loadTrack(trackIdx, { seekTo: 0, play: true });
  }

  // Unlock automatically on first interaction if Safari/browser blocked autoplay
  const unlock = (ev) => {
    if (userMuted || !audio.paused) return;
    if (ev && ev.target && ev.target.closest && ev.target.closest("#xafMuteBtn")) return;
    audio.muted = false;
    silenceDuplicates();
    audio.play().then(() => {
      syncIcon();
      saveState(true);
    }).catch(() => {});
  };
  document.addEventListener("pointerdown", unlock, { passive: true });
  document.addEventListener("keydown", unlock, { passive: true });

  audio.addEventListener("play", () => {
    silenceDuplicates();
    syncIcon();
    saveState(true);
  });
  audio.addEventListener("pause", () => {
    syncIcon();
    saveState(false);
  });
  audio.addEventListener("volumechange", () => {
    syncIcon();
    saveState();
  });
  audio.addEventListener("ended", () => {
    loadTrack(pickRandomIdx(trackIdx), { seekTo: 0, play: !userMuted });
    saveState(!userMuted);
  });

  if (btnMute) {
    btnMute.addEventListener("click", (e) => {
      e.stopPropagation();
      if (audio.paused) {
        userMuted = false;
        audio.muted = false;
        silenceDuplicates();
        audio.play().catch(() => {});
      } else {
        audio.muted = !audio.muted;
        userMuted = audio.muted;
      }
      syncIcon();
      saveState(!audio.paused && !userMuted);
    });
  }

  if (btnSkip) {
    btnSkip.addEventListener("click", (e) => {
      e.stopPropagation();
      userMuted = false;
      audio.muted = false;
      loadTrack(pickRandomIdx(trackIdx), { seekTo: 0, play: true });
      saveState(true);
    });
  }

  // Persist playback position continuously & immediately before navigating to another page
  setInterval(() => {
    if (!audio.paused) saveState(true);
  }, 450);

  document.addEventListener("click", (e) => {
    const a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    if (a && !a.target) {
      // If user clicked a link to terminal/about/reviews and hasn't muted, hand off as active
      saveState(!userMuted);
    }
  }, true);

  window.addEventListener("pagehide", () => saveState(!userMuted && (!audio.paused || !saved)));
  window.addEventListener("beforeunload", () => saveState(!userMuted && (!audio.paused || !saved)));
})();
