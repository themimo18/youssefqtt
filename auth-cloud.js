(function initXactoAuthCloud() {
  const SUPABASE_URL = 'https://mkhstlnhahszygibvqut.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_n1cQEB1M8vtI2PjjXr7iAg_VXJhgie5';
  const ADMIN_EMAIL  = 'youssefelmimouni97@gmail.com';

  const IS_GEO = /geo\.html/i.test(window.location.pathname);
  const THEME = IS_GEO
    ? {
        accent: '#00d4ff',
        accentRgb: '0, 212, 255',
        bg: 'radial-gradient(circle at 50% 25%, #0a2244 0%, #040915 55%, #02050c 100%)',
        cardBg: 'rgba(6, 13, 27, 0.96)',
        brandTop: 'XACTO',
        brandSub: 'GEO MACRO · RESTRICTED ACCESS'
      }
    : {
        accent: '#00ff9d',
        accentRgb: '0, 255, 157',
        bg: 'radial-gradient(circle at 50% 25%, #0d241c 0%, #05080b 55%, #020406 100%)',
        cardBg: 'rgba(8, 12, 16, 0.96)',
        brandTop: 'XACTO',
        brandSub: 'QT TERMINAL · RESTRICTED ACCESS'
      };

  // Lock page immediately before paint so terminal stays hidden until approved
  document.documentElement.classList.add('yq-auth-locked');

  const styleEl = document.createElement('style');
  styleEl.id = 'yqAuthCloudStyle';
  styleEl.textContent = `
    html.yq-auth-locked, html.yq-auth-locked body {
      overflow: hidden !important;
    }
    html.yq-auth-locked body > *:not(#yqAuthGate):not(#v101Splash):not(#v124GeoSplash):not(script):not(style) {
      filter: blur(14px) brightness(0.28) !important;
      pointer-events: none !important;
      user-select: none !important;
    }
    #yqAuthGate {
      position: fixed;
      inset: 0;
      z-index: 99990;
      background: ${THEME.bg};
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 18px;
      font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
      color: #eef5ff;
      transition: opacity 0.32s ease;
    }
    #yqAuthGate.yq-hidden {
      opacity: 0;
      pointer-events: none;
      display: none !important;
    }
    .yq-auth-card {
      width: 100%;
      max-width: 420px;
      background: ${THEME.cardBg};
      border: 1.5px solid rgba(${THEME.accentRgb}, 0.48);
      border-radius: 18px;
      padding: 26px 24px 22px;
      box-shadow: 0 24px 70px rgba(0, 0, 0, 0.72), 0 0 38px rgba(${THEME.accentRgb}, 0.16);
      position: relative;
      overflow: hidden;
    }
    .yq-auth-card::before {
      content: '';
      position: absolute;
      top: 0; left: 0; right: 0; height: 2px;
      background: linear-gradient(90deg, transparent, ${THEME.accent}, transparent);
    }
    .yq-auth-brand {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      margin-bottom: 20px;
    }
    .yq-auth-logo {
      width: 64px;
      height: 42px;
      border-radius: 9px;
      margin-bottom: 10px;
      filter: ${IS_GEO ? 'hue-rotate(48deg) saturate(1.35) drop-shadow(0 0 12px rgba(0,212,255,0.5))' : 'drop-shadow(0 0 12px rgba(0,255,157,0.45))'};
    }
    .yq-auth-brand h2 {
      margin: 0;
      font-size: 20px;
      font-weight: 800;
      letter-spacing: 0.2em;
      padding-left: 0.2em;
      color: #ffffff;
    }
    .yq-auth-brand h2 span {
      color: ${THEME.accent};
      text-shadow: 0 0 14px rgba(${THEME.accentRgb}, 0.6);
    }
    .yq-auth-brand .sub {
      margin-top: 5px;
      font-size: 10px;
      letter-spacing: 0.16em;
      color: #8b9bb4;
    }
    .yq-auth-tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      padding: 4px;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(${THEME.accentRgb}, 0.22);
      border-radius: 11px;
      margin-bottom: 16px;
    }
    .yq-auth-tab {
      background: transparent;
      border: 1px solid transparent;
      color: #8b9bb4;
      font-family: inherit;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.1em;
      padding: 8px;
      border-radius: 8px;
      cursor: pointer;
      transition: all 0.16s ease;
    }
    .yq-auth-tab.active {
      color: ${THEME.accent};
      background: rgba(${THEME.accentRgb}, 0.16);
      border-color: rgba(${THEME.accentRgb}, 0.55);
      box-shadow: 0 0 12px rgba(${THEME.accentRgb}, 0.18);
    }
    .yq-auth-field { margin-bottom: 12px; }
    .yq-auth-field label {
      display: block;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.1em;
      color: #93a7c2;
      margin-bottom: 5px;
    }
    .yq-auth-field input {
      width: 100%;
      box-sizing: border-box;
      background: rgba(2, 6, 12, 0.85);
      border: 1px solid rgba(${THEME.accentRgb}, 0.25);
      border-radius: 10px;
      color: #ffffff;
      font-family: inherit;
      font-size: 12.5px;
      padding: 10px 12px;
      outline: none;
      transition: border-color 0.16s ease, box-shadow 0.16s ease;
    }
    .yq-auth-field input:focus {
      border-color: ${THEME.accent};
      box-shadow: 0 0 0 3px rgba(${THEME.accentRgb}, 0.15);
    }
    .yq-auth-submit {
      width: 100%;
      margin-top: 6px;
      padding: 11px 16px;
      border-radius: 11px;
      background: linear-gradient(135deg, rgba(${THEME.accentRgb}, 0.24), rgba(6, 20, 26, 0.96));
      border: 1.5px solid ${THEME.accent};
      color: ${THEME.accent};
      font-family: inherit;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.14em;
      cursor: pointer;
      box-shadow: 0 0 18px rgba(${THEME.accentRgb}, 0.22);
      transition: all 0.18s ease;
    }
    .yq-auth-submit:hover:not(:disabled) {
      background: rgba(${THEME.accentRgb}, 0.34);
      color: #ffffff;
      box-shadow: 0 0 24px rgba(${THEME.accentRgb}, 0.45);
    }
    .yq-auth-submit:disabled { opacity: 0.55; cursor: wait; }
    .yq-auth-msg {
      margin-top: 12px;
      padding: 9px 11px;
      border-radius: 9px;
      font-size: 11.2px;
      line-height: 1.5;
      display: none;
    }
    .yq-auth-msg.show { display: block; }
    .yq-auth-msg.err {
      background: rgba(248, 113, 113, 0.14);
      border: 1px solid rgba(248, 113, 113, 0.5);
      color: #fecaca;
    }
    .yq-auth-msg.ok {
      background: rgba(${THEME.accentRgb}, 0.12);
      border: 1px solid rgba(${THEME.accentRgb}, 0.5);
      color: #e0fff4;
    }
    .yq-auth-link-row {
      margin-top: 12px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 10.5px;
      color: #7d91ad;
    }
    .yq-auth-link {
      background: none;
      border: none;
      color: ${THEME.accent};
      font-family: inherit;
      font-size: 10.5px;
      cursor: pointer;
      padding: 0;
      text-decoration: underline;
    }
    .yq-pending-box {
      text-align: center;
      padding: 10px 4px;
    }
    .yq-pending-ico {
      font-size: 34px;
      margin-bottom: 8px;
    }
    .yq-pending-title {
      font-size: 14px;
      font-weight: 800;
      letter-spacing: 0.1em;
      color: #fbbf24;
      margin-bottom: 8px;
    }
    .yq-pending-text {
      font-size: 11.5px;
      color: #bfd0e6;
      line-height: 1.6;
      margin-bottom: 16px;
    }
    .yq-pending-email {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 7px;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(${THEME.accentRgb}, 0.32);
      color: ${THEME.accent};
      font-size: 11px;
      margin-bottom: 14px;
    }
    .yq-btn-row {
      display: flex;
      gap: 8px;
    }
    .yq-btn-ghost {
      flex: 1;
      padding: 9px 12px;
      border-radius: 9px;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.16);
      color: #cbd5e1;
      font-family: inherit;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
    }
    .yq-btn-ghost:hover {
      border-color: ${THEME.accent};
      color: #ffffff;
    }

    /* Floating Cloud & Admin HUD Pill (Bottom-Right) */
    #yqCloudHud {
      position: fixed;
      right: 14px;
      bottom: 14px;
      z-index: 9500;
      display: flex;
      align-items: center;
      gap: 7px;
      padding: 6px 10px;
      border-radius: 12px;
      background: rgba(5, 10, 18, 0.9);
      backdrop-filter: blur(10px);
      border: 1px solid rgba(${THEME.accentRgb}, 0.42);
      box-shadow: 0 8px 26px rgba(0, 0, 0, 0.55), 0 0 16px rgba(${THEME.accentRgb}, 0.14);
      font-family: 'JetBrains Mono', monospace;
      font-size: 10.5px;
      color: #dbeafe;
    }
    .yq-hud-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: ${THEME.accent};
      box-shadow: 0 0 8px ${THEME.accent};
    }
    .yq-hud-email {
      max-width: 145px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: #cbd5e1;
    }
    .yq-hud-pill-btn {
      padding: 4px 8px;
      border-radius: 7px;
      background: rgba(${THEME.accentRgb}, 0.12);
      border: 1px solid rgba(${THEME.accentRgb}, 0.48);
      color: ${THEME.accent};
      font-family: inherit;
      font-size: 10px;
      font-weight: 800;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .yq-hud-pill-btn:hover {
      background: rgba(${THEME.accentRgb}, 0.26);
      color: #ffffff;
    }
    .yq-hud-pill-btn.danger {
      background: rgba(248, 113, 113, 0.1);
      border-color: rgba(248, 113, 113, 0.4);
      color: #f87171;
    }
    .yq-hud-pill-btn.danger:hover {
      background: rgba(248, 113, 113, 0.24);
      color: #ffffff;
    }
    .yq-pend-badge {
      background: #ef4444;
      color: #ffffff;
      border-radius: 99px;
      padding: 1px 5px;
      font-size: 9px;
      font-weight: 800;
    }

    /* Admin Approval Modal */
    #yqAdminModal {
      position: fixed;
      inset: 0;
      z-index: 99995;
      background: rgba(2, 5, 11, 0.82);
      backdrop-filter: blur(8px);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 16px;
      font-family: 'JetBrains Mono', monospace;
    }
    #yqAdminModal.open { display: flex; }
    .yq-adm-box {
      width: 100%;
      max-width: 680px;
      max-height: 82vh;
      display: flex;
      flex-direction: column;
      background: ${THEME.cardBg};
      border: 1.5px solid rgba(${THEME.accentRgb}, 0.55);
      border-radius: 16px;
      box-shadow: 0 24px 70px rgba(0, 0, 0, 0.78);
      overflow: hidden;
    }
    .yq-adm-hdr {
      padding: 14px 18px;
      border-bottom: 1px solid rgba(${THEME.accentRgb}, 0.2);
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
    }
    .yq-adm-hdr h3 {
      margin: 0;
      font-size: 14px;
      font-weight: 800;
      letter-spacing: 0.1em;
      color: #ffffff;
    }
    .yq-adm-hdr h3 span { color: ${THEME.accent}; }
    .yq-adm-list {
      padding: 14px 18px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .yq-adm-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid rgba(255, 255, 255, 0.09);
      border-radius: 10px;
      padding: 10px 12px;
    }
    .yq-adm-user {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .yq-adm-mail { font-size: 12px; font-weight: 700; color: #f8fafc; }
    .yq-adm-meta { font-size: 10px; color: #8b9bb4; }
    .yq-adm-st {
      font-size: 10px;
      font-weight: 800;
      padding: 3px 8px;
      border-radius: 6px;
    }
    .yq-adm-st.ok { background: rgba(${THEME.accentRgb}, 0.16); color: ${THEME.accent}; border: 1px solid rgba(${THEME.accentRgb}, 0.45); }
    .yq-adm-st.wait { background: rgba(251, 191, 36, 0.16); color: #fbbf24; border: 1px solid rgba(251, 191, 36, 0.45); }
    .yq-adm-act {
      padding: 6px 11px;
      border-radius: 8px;
      font-family: inherit;
      font-size: 10.5px;
      font-weight: 800;
      cursor: pointer;
    }
    .yq-adm-act.approve {
      background: rgba(0, 255, 157, 0.16);
      border: 1px solid rgba(0, 255, 157, 0.6);
      color: #00ff9d;
    }
    .yq-adm-act.approve:hover { background: rgba(0, 255, 157, 0.3); color: #fff; }
    .yq-adm-act.block {
      background: rgba(248, 113, 113, 0.14);
      border: 1px solid rgba(248, 113, 113, 0.55);
      color: #f87171;
    }
    .yq-adm-act.block:hover { background: rgba(248, 113, 113, 0.28); color: #fff; }
    @media (max-width: 600px) {
      #yqCloudHud { right: 8px; bottom: 8px; padding: 5px 8px; }
      .yq-hud-email { display: none; }
    }
  `;
  (document.head || document.documentElement).appendChild(styleEl);

  function esc(s) {
    return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // Wait for Supabase SDK + DOM
  function initWhenReady() {
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      console.error('[YQAuth] Supabase SDK failed to load.');
      return;
    }
    const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });

    let currentUser = null;
    let currentProfile = null;
    let cloudReadyResolvers = [];
    let isUnlocked = false;

    // Public Cloud Sync API used by index.html (Journal) & geo.html (Briefs)
    window.__yqSb = sb;
  window.YQCloud = {
      sb,
      getUser: () => currentUser,
      getProfile: () => currentProfile,
      whenApproved: () => isUnlocked ? Promise.resolve(currentUser) : new Promise(res => cloudReadyResolvers.push(res)),
      async pullTable(table) {
        if (!currentUser) return [];
        const { data, error } = await sb
          .from(table)
          .select('id, data, updated_at')
          .eq('user_id', currentUser.id)
          .order('updated_at', { ascending: false });
        if (error) {
          console.warn('[YQCloud] pull error:', table, error.message);
          return null;
        }
        return (data || []).map(r => r.data).filter(Boolean);
      },
      async upsertItem(table, item) {
        if (!currentUser || !item || !item.id) return;
        const { error } = await sb.from(table).upsert({
          user_id: currentUser.id,
          id: String(item.id),
          data: item,
          updated_at: new Date().toISOString()
        }, { onConflict: 'user_id,id' });
        if (error) console.warn('[YQCloud] upsert error:', table, error.message);
        else flashSyncStatus('SYNCED ✓');
      },
      async upsertMany(table, items) {
        if (!currentUser || !Array.isArray(items) || !items.length) return;
        const rows = items.filter(x => x && x.id).map(item => ({
          user_id: currentUser.id,
          id: String(item.id),
          data: item,
          updated_at: new Date().toISOString()
        }));
        if (!rows.length) return;
        const { error } = await sb.from(table).upsert(rows, { onConflict: 'user_id,id' });
        if (error) console.warn('[YQCloud] upsertMany error:', table, error.message);
        else flashSyncStatus('SYNCED ✓');
      },
      async deleteItem(table, id) {
        if (!currentUser || !id) return;
        const { error } = await sb.from(table).delete().eq('user_id', currentUser.id).eq('id', String(id));
        if (error) console.warn('[YQCloud] delete error:', table, error.message);
        else flashSyncStatus('SYNCED ✓');
      }
    };

    // Build Auth Gate DOM
    const gate = document.createElement('div');
    gate.id = 'yqAuthGate';
    gate.innerHTML = `
      <div class="yq-auth-card">
        <div class="yq-auth-brand">
          <img class="yq-auth-logo" src="logo.svg?v=130" alt="Logo" />
          <h2 style="margin:0 0 6px;display:flex;justify-content:center;"><img src="xacto-wm-black.png?v=1798666060" alt="XACTO" style="height:46px;width:auto;background:transparent;" /></h2>
          <div class="sub">${THEME.brandSub}</div>
        </div>
        <div id="yqGateBody">
          <div style="text-align:center;padding:24px 0;font-size:11.5px;color:#8b9bb4;">
            VERIFYING ENCRYPTED SESSION...
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(gate);

    // Build Admin Modal DOM
    const admModal = document.createElement('div');
    admModal.id = 'yqAdminModal';
    admModal.innerHTML = `
      <div class="yq-adm-box">
        <div class="yq-adm-hdr">
          <h3>👑 ADMIN <span>ACCESS CONTROL</span></h3>
          <div style="display:flex;gap:7px;">
            <button type="button" class="yq-hud-pill-btn" id="yqAdmRefresh">↻ REFRESH</button>
            <button type="button" class="yq-hud-pill-btn danger" id="yqAdmClose">✕ CLOSE</button>
          </div>
        </div>
        <div class="yq-adm-list" id="yqAdmList">
          <div style="color:#8b9bb4;font-size:11.5px;padding:12px;">Loading accounts...</div>
        </div>
      </div>
    `;
    document.body.appendChild(admModal);
    document.getElementById('yqAdmClose').addEventListener('click', () => admModal.classList.remove('open'));
    admModal.addEventListener('click', (e) => { if (e.target === admModal) admModal.classList.remove('open'); });
    document.getElementById('yqAdmRefresh').addEventListener('click', loadAdminUsers);

    function flashSyncStatus(txt) {
      const el = document.getElementById('yqCloudStatTxt');
      if (!el) return;
      el.textContent = txt;
      setTimeout(() => {
        if (el) el.textContent = 'CLOUD';
      }, 2200);
    }

    function renderAuthForms(defaultTab) {
      let mode = defaultTab || 'signin';
      const body = document.getElementById('yqGateBody');
      body.innerHTML = `
        <div class="yq-auth-tabs">
          <button type="button" class="yq-auth-tab ${mode === 'signin' ? 'active' : ''}" data-atab="signin">SIGN IN</button>
          <button type="button" class="yq-auth-tab ${mode === 'signup' ? 'active' : ''}" data-atab="signup">CREATE ACCOUNT</button>
        </div>
        <form id="yqAuthForm">
          <div class="yq-auth-field">
            <label>GMAIL / EMAIL ADDRESS</label>
            <input type="email" id="yqEmail" required autocomplete="email" placeholder="name@gmail.com" />
          </div>
          <div class="yq-auth-field">
            <label>PASSWORD (MIN 6 CHARS)</label>
            <input type="password" id="yqPass" required minlength="6" autocomplete="current-password" placeholder="••••••••" />
          </div>
          <button type="submit" class="yq-auth-submit" id="yqAuthSubmitBtn">
            ${mode === 'signin' ? 'UNLOCK TERMINAL →' : 'CREATE ACCOUNT & VERIFY GMAIL →'}
          </button>
        </form>
        <div class="yq-auth-msg" id="yqAuthMsg"></div>
        <div class="yq-auth-link-row">
          <span>Protected by Admin Approval</span>
          <button type="button" class="yq-auth-link" id="yqForgotBtn">Reset password?</button>
        </div>
      `;

      const msgEl = document.getElementById('yqAuthMsg');
      const btnEl = document.getElementById('yqAuthSubmitBtn');

      function showMsg(txt, isErr, extraHtml) {
        msgEl.className = 'yq-auth-msg show ' + (isErr ? 'err' : 'ok');
        msgEl.innerHTML = esc(txt) + (extraHtml || '');
      }

      body.querySelectorAll('[data-atab]').forEach(t => {
        t.addEventListener('click', () => {
          mode = t.dataset.atab;
          body.querySelectorAll('[data-atab]').forEach(x => x.classList.toggle('active', x.dataset.atab === mode));
          btnEl.textContent = mode === 'signin' ? 'UNLOCK TERMINAL →' : 'CREATE ACCOUNT & VERIFY GMAIL →';
          msgEl.className = 'yq-auth-msg';
        });
      });

      document.getElementById('yqForgotBtn').addEventListener('click', async () => {
        const email = (document.getElementById('yqEmail').value || '').trim();
        if (!email) {
          showMsg('Enter your Gmail above first, then click Reset password.', true);
          return;
        }
        const { error } = await sb.auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin + window.location.pathname
        });
        if (error) showMsg(error.message, true);
        else showMsg('Password reset link sent to ' + email + '. Check your Gmail inbox.', false);
      });

      document.getElementById('yqAuthForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = (document.getElementById('yqEmail').value || '').trim().toLowerCase();
        const password = document.getElementById('yqPass').value || '';
        if (!email || password.length < 6) {
          showMsg('Enter a valid email and a password of at least 6 characters.', true);
          return;
        }
        btnEl.disabled = true;
        msgEl.className = 'yq-auth-msg';

        try {
          if (mode === 'signup') {
            const { data, error } = await sb.auth.signUp({
              email,
              password,
              options: {
                emailRedirectTo: window.location.origin + window.location.pathname
              }
            });
            if (error) {
              showMsg(error.message, true);
            } else if (data && data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
              showMsg('This email already has an account. Switch to SIGN IN above.', true);
            } else if (data && data.session) {
              await handleSession(data.session);
            } else {
              showMsg('📧 Confirmation link sent to ' + email + '! Open Gmail, click the confirmation link, then return here.', false);
            }
          } else {
            const { data, error } = await sb.auth.signInWithPassword({ email, password });
            if (error) {
              if (/not confirmed/i.test(error.message)) {
                showMsg(
                  'Your Gmail is not confirmed yet. Check your inbox/spam or resend the link.',
                  true,
                  '<div style="margin-top:8px;"><button type="button" class="yq-auth-link" id="yqResendBtn">Resend Gmail confirmation link</button></div>'
                );
                const rb = document.getElementById('yqResendBtn');
                if (rb) {
                  rb.addEventListener('click', async () => {
                    const { error: rErr } = await sb.auth.resend({
                      type: 'signup',
                      email,
                      options: { emailRedirectTo: window.location.origin + window.location.pathname }
                    });
                    if (rErr) showMsg(rErr.message, true);
                    else showMsg('📧 Fresh confirmation link sent to ' + email + '!', false);
                  });
                }
              } else {
                showMsg(error.message, true);
              }
            } else if (data && data.session) {
              await handleSession(data.session);
            }
          }
        } catch (err) {
          showMsg(err && err.message ? err.message : 'Network error. Please retry.', true);
        } finally {
          btnEl.disabled = false;
        }
      });
    }

    function renderPendingScreen(email, note) {
      const body = document.getElementById('yqGateBody');
      body.innerHTML = `
        <div class="yq-pending-box">
          <div class="yq-pending-ico">⏳</div>
          <div class="yq-pending-title">ACCESS PENDING APPROVAL</div>
          <div class="yq-pending-email">${esc(email)}</div>
          <div class="yq-pending-text">
            ${esc(note || 'Your Gmail is verified! This private terminal requires manual approval from the administrator before unlocking.')}
          </div>
          <div class="yq-btn-row">
            <button type="button" class="yq-btn-ghost" id="yqRecheckBtn">↻ CHECK STATUS</button>
            <button type="button" class="yq-btn-ghost" id="yqSignoutPendBtn">⎋ SIGN OUT</button>
          </div>
        </div>
      `;
      document.getElementById('yqRecheckBtn').addEventListener('click', async () => {
        const { data } = await sb.auth.getSession();
        await handleSession(data ? data.session : null);
      });
      document.getElementById('yqSignoutPendBtn').addEventListener('click', async () => {
        await sb.auth.signOut();
        lockToLogin();
      });
    }

    function lockToLogin() {
      currentUser = null;
      currentProfile = null;
      isUnlocked = false;
      const hud = document.getElementById('yqCloudHud');
      if (hud) hud.remove();
      document.documentElement.classList.add('yq-auth-locked');
      gate.classList.remove('yq-hidden');
      renderAuthForms('signin');
    }

    async function loadAdminUsers() {
      const list = document.getElementById('yqAdmList');
      if (!list) return;
      list.innerHTML = '<div style="color:#8b9bb4;font-size:11.5px;padding:10px;">Loading registered accounts...</div>';
      const { data, error } = await sb
        .from('profiles')
        .select('id, email, role, approved, created_at')
        .order('approved', { ascending: true })
        .order('created_at', { ascending: false });

      if (error) {
        list.innerHTML = '<div style="color:#f87171;font-size:11.5px;padding:10px;">Error: ' + esc(error.message) + '</div>';
        return;
      }
      const rows = data || [];
      const pendingCount = rows.filter(r => !r.approved).length;
      const badge = document.getElementById('yqPendCountBadge');
      if (badge) {
        badge.textContent = String(pendingCount);
        badge.style.display = pendingCount > 0 ? 'inline-block' : 'none';
      }

      if (!rows.length) {
        list.innerHTML = '<div style="color:#8b9bb4;font-size:11.5px;padding:10px;">No accounts yet.</div>';
        return;
      }

      list.innerHTML = rows.map(r => {
        const isMe = r.email.toLowerCase() === ADMIN_EMAIL;
        const dt = r.created_at ? new Date(r.created_at).toLocaleDateString() : '';
        return `
          <div class="yq-adm-row">
            <div class="yq-adm-user">
              <span class="yq-adm-mail">${esc(r.email)} ${r.role === 'admin' ? '<span style="color:#fbbf24;">(ADMIN)</span>' : ''}</span>
              <span class="yq-adm-meta">Joined ${esc(dt)}</span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="yq-adm-st ${r.approved ? 'ok' : 'wait'}">${r.approved ? '✓ APPROVED' : '⏳ PENDING'}</span>
              ${isMe ? '' : (
                r.approved
                  ? `<button type="button" class="yq-adm-act block" data-adm-id="${esc(r.id)}" data-adm-next="false">✕ BLOCK</button>`
                  : `<button type="button" class="yq-adm-act approve" data-adm-id="${esc(r.id)}" data-adm-next="true">✓ APPROVE</button>`
              )}
            </div>
          </div>
        `;
      }).join('');

      list.querySelectorAll('[data-adm-id]').forEach(btn => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          const nextApproved = btn.dataset.admNext === 'true';
          const { error: uErr } = await sb
            .from('profiles')
            .update({ approved: nextApproved })
            .eq('id', btn.dataset.admId);
          if (uErr) alert('Update failed: ' + uErr.message);
          await loadAdminUsers();
        });
      });
    }

    function mountCloudHud(profile) {
      let hud = document.getElementById('yqCloudHud');
      if (hud) hud.remove();
      hud = document.createElement('div');
      hud.id = 'yqCloudHud';
      const isAdm = profile.role === 'admin';
      hud.innerHTML = `
        <span class="yq-hud-dot"></span>
        <span id="yqCloudStatTxt" style="font-weight:800;color:${THEME.accent};">CLOUD</span>
        <span class="yq-hud-email" title="${esc(profile.email)}">${esc(profile.email)}</span>
        ${isAdm ? `<button type="button" class="yq-hud-pill-btn" id="yqOpenAdminBtn">👑 ADMIN <span class="yq-pend-badge" id="yqPendCountBadge" style="display:none;">0</span></button>` : ''}
        <button type="button" class="yq-hud-pill-btn danger" id="yqLogoutBtn" title="Sign Out">⎋</button>
      `;
      document.body.appendChild(hud);

      if (isAdm) {
        document.getElementById('yqOpenAdminBtn').addEventListener('click', () => {
          admModal.classList.add('open');
          loadAdminUsers();
        });
        // Check pending badge silently on load
        sb.from('profiles').select('id', { count: 'exact', head: true }).eq('approved', false).then(({ count }) => {
          const b = document.getElementById('yqPendCountBadge');
          if (b && count > 0) {
            b.textContent = String(count);
            b.style.display = 'inline-block';
          }
        });
      }

      document.getElementById('yqLogoutBtn').addEventListener('click', async () => {
        await sb.auth.signOut();
        lockToLogin();
      });
    }

    // Automatic Cloud Sync Bridge for index.html Trade Journal (works in Safari Private too!)
    async function initIndexJournalCloudBridge() {
      if (IS_GEO) return;
      const JKEY = window.YQ_JOURNAL_KEY || 'youssefqtt_journal_v11';
      let lastMap = new Map();

      function readLocalArr() {
        try {
          const parsed = JSON.parse(localStorage.getItem(JKEY) || '[]');
          return Array.isArray(parsed) ? parsed : [];
        } catch (e) { return []; }
      }

      function normalizeItem(it, idx) {
        if (!it || typeof it !== 'object') return null;
        if (!it.id) it.id = 'tr_' + Date.now() + '_' + idx;
        return it;
      }

      // 1) Pull remote trades & merge with any local trades
      const remote = await window.YQCloud.pullTable('journal_trades');
      if (Array.isArray(remote)) {
        const localArr = readLocalArr().map(normalizeItem).filter(Boolean);
        const mergedMap = new Map();
        remote.forEach((it, idx) => {
          const norm = normalizeItem(it, idx);
          if (norm) mergedMap.set(String(norm.id), norm);
        });
        const toUpload = [];
        localArr.forEach(it => {
          if (!mergedMap.has(String(it.id))) {
            mergedMap.set(String(it.id), it);
            toUpload.push(it);
          }
        });
        const mergedArr = Array.from(mergedMap.values());
        lastMap = new Map(mergedArr.map(x => [String(x.id), JSON.stringify(x)]));

        if (toUpload.length) await window.YQCloud.upsertMany('journal_trades', toUpload);

        const hadLocal = localArr.length;
        try { localStorage.setItem(JKEY, JSON.stringify(mergedArr)); } catch (e) {}

        // Trigger in-page re-render hook if present
        if (typeof window.__yqHydrateJournal === 'function') {
          window.__yqHydrateJournal(mergedArr);
        } else if (mergedArr.length > hadLocal && !sessionStorage.getItem('yq_j_reloaded_v13')) {
          // One-time clean reload in fresh Private session if direct hook not found
          try { sessionStorage.setItem('yq_j_reloaded_v13', '1'); } catch (e) {}
          window.location.reload();
          return;
        }
      }

      // 2) Intercept future localStorage.setItem(JKEY, ...) calls to sync live to Supabase
      if (!window.__yqStorageHooked) {
        window.__yqStorageHooked = true;
        const origSet = Storage.prototype.setItem;
        Storage.prototype.setItem = function(k, v) {
          origSet.call(this, k, v);
          if (this === window.localStorage && k === JKEY && isUnlocked) {
            try {
              const nextArr = JSON.parse(v || '[]');
              if (!Array.isArray(nextArr)) return;
              const nextMap = new Map();
              const changed = [];
              nextArr.forEach((it, idx) => {
                const norm = normalizeItem(it, idx);
                if (!norm) return;
                const id = String(norm.id);
                const ser = JSON.stringify(norm);
                nextMap.set(id, ser);
                if (lastMap.get(id) !== ser) changed.push(norm);
              });
              const deletedIds = [];
              lastMap.forEach((_, id) => {
                if (!nextMap.has(id)) deletedIds.push(id);
              });
              lastMap = nextMap;
              if (changed.length) window.YQCloud.upsertMany('journal_trades', changed);
              deletedIds.forEach(id => window.YQCloud.deleteItem('journal_trades', id));
            } catch (e) {}
          }
        };
      }
    }

    async function fetchProfileWithRetry(userId) {
      let res = await sb.from('profiles').select('id, email, role, approved').eq('id', userId).maybeSingle();
      if (!res.data && !res.error) {
        await new Promise(r => setTimeout(r, 700));
        res = await sb.from('profiles').select('id, email, role, approved').eq('id', userId).maybeSingle();
      }
      return res;
    }

    async function handleSession(session) {
      if (!session || !session.user) {
        lockToLogin();
        return;
      }
      currentUser = session.user;
      const { data: profile, error } = await fetchProfileWithRetry(session.user.id);
      if (error || !profile) {
        renderPendingScreen(
          session.user.email,
          error
            ? ('Profile check error: ' + error.message)
            : 'Profile record not initialized yet. If you just created your account, wait 2 seconds and click CHECK STATUS.'
        );
        return;
      }
      currentProfile = profile;
      if (!profile.approved) {
        document.documentElement.classList.add('yq-auth-locked');
        gate.classList.remove('yq-hidden');
        renderPendingScreen(profile.email);
        return;
      }

      // APPROVED -> UNLOCK TERMINAL
      isUnlocked = true;
      document.documentElement.classList.remove('yq-auth-locked');
      gate.classList.add('yq-hidden');
      mountCloudHud(profile);

      // Clean URL hash tokens after Gmail confirmation redirect
      if (window.location.hash && /access_token=|type=signup|type=recovery/i.test(window.location.hash)) {
        try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e) {}
      }

      cloudReadyResolvers.forEach(fn => { try { fn(currentUser); } catch (e) {} });
      cloudReadyResolvers = [];
      window.dispatchEvent(new CustomEvent('yq:auth-approved', { detail: { user: currentUser, profile } }));

      initIndexJournalCloudBridge();
    }

    // Boot session check + live auth state listener
    sb.auth.getSession().then(({ data }) => handleSession(data ? data.session : null));
    sb.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') lockToLogin();
      else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        if (!isUnlocked) handleSession(session);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initWhenReady);
  } else {
    initWhenReady();
  }
})();
