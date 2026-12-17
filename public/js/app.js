(() => {
  let appData = null;
  let adminFinancials = null;
  let currentCity = 'Puerto La Cruz / Lechería';
  let currentRole = 'student';
  let vapidPublicKey = null;
  let pushSubscription = null;
  const ADMIN_TOKEN_KEY = 'saived_admin_session_token';

  // Detección de plataforma para reglas de iOS Safari
  const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
  const supportsPush = 'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

  // Helpers Base64URL <-> ArrayBuffer / Uint8Array
  function base64UrlToBuffer(base64url) {
    const pad = base64url.length % 4 === 0 ? '' : '='.repeat(4 - (base64url.length % 4));
    const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/') + pad;
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }

  function urlBase64ToUint8Array(base64url) {
    return new Uint8Array(base64UrlToBuffer(base64url));
  }

  function bufferToBase64Url(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function showToast(title, msg) {
    const toast = document.getElementById('saived-toast');
    if (!toast) return;
    document.getElementById('toast-title').textContent = title;
    document.getElementById('toast-msg').textContent = msg;
    toast.classList.remove('hidden');
    clearTimeout(window._toastTimer);
    window._toastTimer = setTimeout(() => toast.classList.add('hidden'), 4000);
  }

  // =========================================================
  // GESTIÓN DE NOTIFICACIONES PUSH (ANDROID + iOS STANDALONE)
  // =========================================================
  async function loadVapidPublicKey() {
    try {
      const res = await fetch('/api/push/public-key', { cache: 'no-store' });
      if (!res.ok) return null;
      const data = await res.json();
      vapidPublicKey = data.publicKey || null;
      return vapidPublicKey;
    } catch {
      return null;
    }
  }

  function syncPushButtonUI() {
    const btn = document.getElementById('btn-enable-push');
    if (!btn) return;

    if (isIOS && !isStandalone) {
      btn.textContent = '📲 Instalar para alertas';
      btn.classList.remove('is-active');
      return;
    }

    if (!supportsPush) {
      btn.textContent = 'Alertas no soportadas';
      btn.classList.remove('is-active');
      return;
    }

    if (pushSubscription) {
      btn.textContent = '🔔 Alertas activas';
      btn.classList.add('is-active');
      btn.title = 'Toca para desactivar las alertas en este dispositivo';
    } else if (Notification.permission === 'denied') {
      btn.textContent = '🔕 Alertas bloqueadas';
      btn.classList.remove('is-active');
    } else {
      btn.textContent = '🔔 Activar alertas';
      btn.classList.remove('is-active');
    }
  }

  async function syncSubscriptionToServer(sub) {
    if (!sub) return null;
    const token = sessionStorage.getItem(ADMIN_TOKEN_KEY);
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    const studentId = appData && appData.studentProfile ? appData.studentProfile.id : null;
    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        subscription: sub.toJSON ? sub.toJSON() : sub,
        role: currentRole,
        city: currentCity,
        studentId
      })
    });
    return res.json();
  }

  async function initPushState() {
    if (isIOS && !isStandalone) {
      const hint = document.getElementById('ios-install-hint');
      if (hint) hint.classList.remove('hidden');
      syncPushButtonUI();
      return;
    }

    if (!supportsPush) {
      syncPushButtonUI();
      return;
    }

    // Pre-cargar llave VAPID para no perder el gesto del usuario en iOS al pulsar el botón
    loadVapidPublicKey();

    try {
      const reg = await navigator.serviceWorker.ready;
      pushSubscription = await reg.pushManager.getSubscription();
      if (pushSubscription) {
        await syncSubscriptionToServer(pushSubscription).catch(() => {});
      }
    } catch {
      // Silencioso en caso de entorno sin HTTPS
    }
    syncPushButtonUI();
  }

  async function handlePushButtonClick() {
    if (isIOS && !isStandalone) {
      const hint = document.getElementById('ios-install-hint');
      if (hint) hint.classList.remove('hidden');
      showToast(
        'Instala SAIVED primero',
        'En iPhone toca Compartir → Agregar a pantalla de inicio y ábrela desde el ícono del león.'
      );
      return;
    }

    if (!supportsPush) {
      showToast(
        'Navegador incompatible',
        'Usa Chrome/Edge/Samsung Internet en Android o Safari 16.4+ instalada en iPhone.'
      );
      return;
    }

    // Si ya están activas, permitir desactivar en un toque
    if (pushSubscription) {
      try {
        const endpoint = pushSubscription.endpoint;
        await pushSubscription.unsubscribe();
        await fetch('/api/push/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint })
        });
        pushSubscription = null;
        syncPushButtonUI();
        showToast('Alertas desactivadas', 'Dejaste de recibir notificaciones push en este equipo.');
      } catch {
        showToast('Error', 'No se pudo desactivar la suscripción push.');
      }
      return;
    }

    if (Notification.permission === 'denied') {
      showToast(
        'Permiso bloqueado',
        'Habilita las notificaciones de SAIVED en los ajustes del navegador o de tu teléfono.'
      );
      return;
    }

    // iOS Safari exige llamar requestPermission() inmediatamente dentro del evento click
    if (Notification.permission === 'default') {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        syncPushButtonUI();
        showToast('Permiso rechazado', 'No se activaron las alertas en este dispositivo.');
        return;
      }
    }

    try {
      const key = vapidPublicKey || (await loadVapidPublicKey());
      if (!key) {
        showToast('Error de servidor', 'No se pudo obtener la llave VAPID.');
        return;
      }

      const reg = await navigator.serviceWorker.ready;
      pushSubscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key)
      });

      const data = await syncSubscriptionToServer(pushSubscription);
      syncPushButtonUI();
      showToast('¡Alertas activadas!', data.message || 'Ya puedes recibir notificaciones de SAIVED.');
    } catch (err) {
      showToast(
        'No se pudieron activar',
        'Verifica que la app esté en HTTPS (o localhost) y vuelve a intentarlo.'
      );
    }
  }

  // =========================================================
  // WEBAUTHN ADMIN (LLAVE MAESTRA)
  // =========================================================
  function lockAdminPanel() {
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    adminFinancials = null;
    renderPrivateFinancials();
  }

  async function authenticateOwnerBiometrics() {
    if (!window.PublicKeyCredential || !navigator.credentials) {
      showToast('Navegador incompatible', 'Usa Chrome, Edge, Safari o Samsung Internet con biometría activa.');
      return false;
    }

    try {
      const authOptRes = await fetch('/api/admin/webauthn/auth-options', { method: 'POST' });
      const authOpt = await authOptRes.json();

      if (authOpt.needsEnrollment) {
        showToast('Vinculando dispositivo maestro', 'Confirma tu huella, Face ID o PIN para bloquear este panel a tu dispositivo.');
        const regOptRes = await fetch('/api/admin/webauthn/register-options', { method: 'POST' });
        const regOpt = await regOptRes.json();
        if (!regOptRes.ok) {
          showToast('Acceso bloqueado', regOpt.error || 'No se pudo iniciar el registro.');
          return false;
        }

        const credential = await navigator.credentials.create({
          publicKey: {
            challenge: base64UrlToBuffer(regOpt.challenge),
            rp: regOpt.rp,
            user: {
              id: base64UrlToBuffer(regOpt.user.id),
              name: regOpt.user.name,
              displayName: regOpt.user.displayName
            },
            pubKeyCredParams: regOpt.pubKeyCredParams,
            authenticatorSelection: regOpt.authenticatorSelection,
            attestation: regOpt.attestation,
            timeout: regOpt.timeout
          }
        });

        const spkiBuffer = typeof credential.response.getPublicKey === 'function'
          ? credential.response.getPublicKey()
          : null;

        const verifyRes = await fetch('/api/admin/webauthn/register-verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: credential.id,
            rawId: bufferToBase64Url(credential.rawId),
            response: {
              clientDataJSON: bufferToBase64Url(credential.response.clientDataJSON),
              attestationObject: bufferToBase64Url(credential.response.attestationObject),
              publicKeySpki: spkiBuffer ? bufferToBase64Url(spkiBuffer) : null
            }
          })
        });

        const verifyData = await verifyRes.json();
        if (!verifyRes.ok || !verifyData.adminToken) {
          showToast('Error de registro', verifyData.error || 'No se pudo vincular el dispositivo.');
          return false;
        }

        sessionStorage.setItem(ADMIN_TOKEN_KEY, verifyData.adminToken);
        showToast('Dispositivo Maestro Vinculado', 'Solo este dispositivo puede abrir Mi Panel (Admin).');
        return true;
      }

      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge: base64UrlToBuffer(authOpt.challenge),
          rpId: authOpt.rpId,
          allowCredentials: authOpt.allowCredentials.map(c => ({
            type: c.type,
            id: base64UrlToBuffer(c.id),
            transports: c.transports
          })),
          userVerification: authOpt.userVerification,
          timeout: authOpt.timeout
        }
      });

      const verifyRes = await fetch('/api/admin/webauthn/auth-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: assertion.id,
          rawId: bufferToBase64Url(assertion.rawId),
          response: {
            clientDataJSON: bufferToBase64Url(assertion.response.clientDataJSON),
            authenticatorData: bufferToBase64Url(assertion.response.authenticatorData),
            signature: bufferToBase64Url(assertion.response.signature)
          }
        })
      });

      const verifyData = await verifyRes.json();
      if (!verifyRes.ok || !verifyData.adminToken) {
        showToast('Acceso Denegado', verifyData.error || 'Llave biométrica no autorizada.');
        return false;
      }

      sessionStorage.setItem(ADMIN_TOKEN_KEY, verifyData.adminToken);
      showToast('Panel Desbloqueado', 'Verificación biométrica exitosa.');
      return true;
    } catch {
      showToast('Verificación Cancelada', 'Mi Panel permanece bloqueado.');
      return false;
    }
  }

  async function fetchAdminFinancials() {
    const token = sessionStorage.getItem(ADMIN_TOKEN_KEY);
    if (!token) return false;

    const res = await fetch('/api/admin/financials', {
      headers: { Authorization: `Bearer ${token}` }
    });

    if (!res.ok) {
      lockAdminPanel();
      return false;
    }

    adminFinancials = await res.json();
    renderPrivateFinancials();
    return true;
  }

  function renderPrivateFinancials() {
    const unlocked = currentRole === 'supervisor' && Boolean(adminFinancials);
    const fin = unlocked ? adminFinancials : null;

    document.getElementById('sup-kpi-mrr').textContent = fin ? `$${Math.round(fin.grossMRR).toLocaleString()}` : '--';
    document.getElementById('sup-kpi-net').textContent = fin ? `$${Math.round(fin.netProfit).toLocaleString()}` : '--';
    document.getElementById('sup-kpi-out').textContent = fin ? `-$${Math.round(fin.totalOut).toLocaleString()}` : '--';
    document.getElementById('sup-kpi-margin').textContent = fin ? `${fin.marginPct}%` : '--';
    document.getElementById('sup-kpi-margin-badge').textContent = fin ? `Margen ${fin.marginPct}% · 🔒 Maestro` : 'Bloqueado';

    document.getElementById('sup-rev-b2b').textContent = fin ? `$${Math.round(fin.revB2B).toLocaleString()}/mes` : '--';
    document.getElementById('sup-rev-students').textContent = fin ? `$${Math.round(fin.revStudents).toLocaleString()}/mes` : '--';
    document.getElementById('sup-out-total').textContent = fin ? `-$${Math.round(fin.totalOut).toLocaleString()}/mes` : '--';
    document.getElementById('sup-net-total').textContent = fin ? `$${Math.round(fin.netProfit).toLocaleString()}/mes` : '--';
  }

  function runSplashHUD() {
    const track = document.getElementById('capsules-track');
    const pctEl = document.getElementById('splash-pct');
    const fillEl = document.getElementById('welcome-fill');
    const splash = document.getElementById('saived-splash');
    if (!track || !splash) return;

    const totalCaps = 14;
    track.innerHTML = '';
    for (let i = 0; i < totalCaps; i++) {
      const cap = document.createElement('div');
      cap.className = 'capsule cap-dark';
      cap.innerHTML = '<span class="cap-glint"></span>';
      track.appendChild(cap);
    }

    let pct = 0;
    const capsules = track.querySelectorAll('.capsule');
    const interval = setInterval(() => {
      pct += 10;
      if (pct > 100) pct = 100;
      pctEl.textContent = `${pct}%`;
      fillEl.style.height = `${pct}%`;

      const activeCount = Math.round((pct / 100) * totalCaps);
      capsules.forEach((c, idx) => {
        if (idx < activeCount) {
          c.className = idx % 3 === 0 ? 'capsule cap-white' : idx % 3 === 1 ? 'capsule cap-purple' : 'capsule cap-crimson';
        }
      });

      if (pct >= 100) {
        clearInterval(interval);
        setTimeout(() => splash.classList.add('fade-out'), 350);
      }
    }, 75);
  }

  async function loadBootstrap() {
    const res = await fetch(`/api/bootstrap?city=${encodeURIComponent(currentCity)}`);
    appData = await res.json();
    renderAll();
  }

  function renderAll() {
    if (!appData) return;

    const activeGymsCount = appData.gyms.length;
    const activeAmbassadorsCount = 22 + appData.ambassadors.length;
    const activeStoresCount = appData.supplementStores.length;
    const activeBrandsCount = appData.clothingBrands.length;

    document.getElementById('kpi-gyms').textContent = `${activeGymsCount} sedes`;
    document.getElementById('kpi-ambassadors').textContent = `${activeAmbassadorsCount} activos`;
    document.getElementById('kpi-stores').textContent = `${activeStoresCount} locales`;
    document.getElementById('kpi-brands').textContent = `${activeBrandsCount} marcas`;
    document.getElementById('kpi-students').textContent = `${appData.totalActiveStudents}/${appData.maxActiveStudents}`;

    renderPrivateFinancials();

    const gymSelect = document.getElementById('reg-gym-select');
    const cityGyms = appData.gyms.filter(g => g.city === currentCity);
    gymSelect.innerHTML = cityGyms.map(g =>
      `<option value="${g.id}">${g.name} (${g.activeStudents}/${g.capacity} cupos)</option>`
    ).join('');

    const st = appData.studentProfile;
    const activeGym = appData.gyms.find(g => g.id === st.gymId) || cityGyms[0] || appData.gyms[0];
    document.getElementById('st-alias-badge').textContent = `${st.alias} · ${st.status}`;
    document.getElementById('st-gym-name').textContent = activeGym.name;
    document.getElementById('st-daily-code').textContent = st.status === 'ACTIVO' ? activeGym.dailyCode : 'SUSPENDIDO';
    document.getElementById('st-protein-status').textContent = st.proteinPlan.day30UnifiedStatus;
    document.getElementById('st-installment1').textContent = st.proteinPlan.installment1Status;

    const ordersBox = document.getElementById('st-clothing-orders');
    ordersBox.innerHTML = st.clothingOrders.map(o => `
      <div class="pf-row">
        <div>
          <strong>${o.item}</strong><br>
          <span class="text-sub" style="font-size:0.78rem;">${o.deliveryPoint} · ${o.status}</span>
        </div>
        <span class="price-value">$${o.finalPrice} <small class="text-sub" style="text-decoration:line-through;">$${o.retail}</small></span>
      </div>
    `).join('');

    const store = appData.supplementStores.find(s => s.city === currentCity) || appData.supplementStores[0];
    document.getElementById('store-name').textContent = `${store.name} (${store.city})`;
    document.getElementById('store-batch-progress').textContent = `${store.pendingBatchCount}/20 alumnos ($${store.pendingBatchCount * 50} / $1,000 giro)`;
    document.getElementById('store-refs').textContent = `${store.referredStudents} alumnos ($${store.referredStudents * 4}/mes)`;

    const brand = appData.clothingBrands.find(b => b.city === currentCity) || appData.clothingBrands[0];
    document.getElementById('brand-local-name').textContent = `${brand.name} (${brand.discountPct}% OFF)`;
    document.getElementById('brand-orders-count').textContent = `${brand.monthlyOrders} conjuntos/mes (Entrega 10:00 AM en Gym)`;

    const ambList = document.getElementById('ambassadors-list');
    ambList.innerHTML = appData.ambassadors.map(a => {
      const earned = (a.gymReferrals * 4) + (a.clothingSales * 1.5);
      return `
        <div class="pf-row">
          <div>
            <strong>${a.alias}</strong> · <span class="accent-txt">${a.code}</span><br>
            <span class="text-sub" style="font-size:0.78rem;">${a.isVipFree ? 'VIP Fundador ($0/mes)' : 'Post-VIP ($30/mes)'} · ${a.gymReferrals} gym + ${a.clothingSales} ropa</span>
          </div>
          <span class="price-value">+$${earned.toFixed(2)}</span>
        </div>
      `;
    }).join('');

    const wlList = document.getElementById('waitlist-box');
    wlList.innerHTML = appData.waitlist.map(w => `
      <div class="pf-row">
        <span><strong>${w.alias}</strong> (${w.role} · ${w.city})</span>
        <span class="price-value">$${w.fee} · ${w.status}</span>
      </div>
    `).join('');
  }

  async function switchRole(role) {
    if (role === 'supervisor') {
      let hasAccess = await fetchAdminFinancials();
      if (!hasAccess) {
        const ok = await authenticateOwnerBiometrics();
        if (!ok) return;
        hasAccess = await fetchAdminFinancials();
        if (!hasAccess) return;
      }
      // Eleva la suscripción push actual al rol Admin con el token biométrico recién validado
      if (pushSubscription) {
        syncSubscriptionToServer(pushSubscription).catch(() => {});
      }
    } else if (currentRole === 'supervisor') {
      lockAdminPanel();
    }

    currentRole = role;
    document.body.setAttribute('data-role', role);

    document.querySelectorAll('.role-chip').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.role === role);
    });

    document.querySelectorAll('[data-panel]').forEach(panel => {
      panel.classList.toggle('hidden', panel.dataset.panel !== role);
    });

    renderPrivateFinancials();
  }

  document.addEventListener('DOMContentLoaded', () => {
    runSplashHUD();
    loadBootstrap();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js')
        .then(() => initPushState())
        .catch(() => syncPushButtonUI());
    } else {
      syncPushButtonUI();
    }

    const pushBtn = document.getElementById('btn-enable-push');
    if (pushBtn) pushBtn.addEventListener('click', handlePushButtonClick);

    const closeIosBtn = document.getElementById('btn-close-ios-hint');
    if (closeIosBtn) {
      closeIosBtn.addEventListener('click', () => {
        const hint = document.getElementById('ios-install-hint');
        if (hint) hint.classList.add('hidden');
      });
    }

    const adminTestPushBtn = document.getElementById('btn-admin-test-push');
    if (adminTestPushBtn) {
      adminTestPushBtn.addEventListener('click', async () => {
        const token = sessionStorage.getItem(ADMIN_TOKEN_KEY);
        const res = await fetch('/api/admin/push/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token || ''}`
          },
          body: JSON.stringify({
            target: 'admin',
            title: 'Prueba SAIVED V1 · Dispositivo Maestro',
            body: 'Tus alertas de lotes de $1,000 y lista de espera están operativas.',
            url: '/?role=supervisor'
          })
        });
        const data = await res.json();
        showToast(res.ok ? 'Prueba Push' : 'Bloqueado', data.message || data.error);
      });
    }

    // Instalación en pantalla de inicio (Android Chrome)
    let deferredInstallPrompt = null;
    const installBtn = document.getElementById('btn-install-pwa');
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (installBtn) installBtn.classList.remove('hidden');
    });

    if (installBtn) {
      installBtn.addEventListener('click', async () => {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        const { outcome } = await deferredInstallPrompt.userChoice;
        if (outcome === 'accepted') {
          installBtn.classList.add('hidden');
          showToast('SAIVED Instalada', 'Acceso directo añadido a tu pantalla de inicio.');
        }
        deferredInstallPrompt = null;
      });
    }

    document.getElementById('city-selector').addEventListener('change', (e) => {
      currentCity = e.target.value;
      loadBootstrap();
      if (pushSubscription) syncSubscriptionToServer(pushSubscription).catch(() => {});
      showToast('Ciudad actualizada', `Mostrando sedes y aliados en ${currentCity}`);
    });

    document.querySelectorAll('.role-chip').forEach(btn => {
      btn.addEventListener('click', () => switchRole(btn.dataset.role));
    });

    document.getElementById('btn-student-crimson').addEventListener('click', () => {
      window.saivedToggleCrimson();
      const isCrimson = document.documentElement.getAttribute('data-theme') === 'crimson-dark';
      showToast(
        isCrimson ? 'Modo Rojo + Negro Activado' : 'Modo Blanco + Púrpura Activado',
        'Estética Cristal 3D actualizada al instante.'
      );
    });

    document.getElementById('btn-register-student').addEventListener('click', async () => {
      const alias = document.getElementById('reg-alias').value.trim();
      const gymId = document.getElementById('reg-gym-select').value;
      const referralCode = document.getElementById('reg-ref-code').value.trim();

      if (!alias) return showToast('Falta tu alias', 'Escribe tu nombre o alias universitario.');

      const bioId = `webauthn_${Date.now()}`;
      const res = await fetch('/api/students/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alias, city: currentCity, gymId, referralCode, biometricKeyId: bioId })
      });
      const data = await res.json();
      showToast(data.routedToWaitlist ? 'Lista de Espera Paga' : 'Cupo Activado', data.message);
      loadBootstrap();
    });

    document.getElementById('btn-activate-protein').addEventListener('click', async () => {
      const store = appData.supplementStores.find(s => s.city === currentCity) || appData.supplementStores[0];
      const res = await fetch('/api/protein/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId: appData.studentProfile.id, storeId: store.id })
      });
      const data = await res.json();
      showToast('Financiamiento Proteína', data.message);
      loadBootstrap();
    });

    document.getElementById('btn-order-clothing').addEventListener('click', async () => {
      const item = document.getElementById('clothing-item-select').value;
      const res = await fetch('/api/clothing/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId: appData.studentProfile.id, item, retailPrice: 35 })
      });
      const data = await res.json();
      showToast('Pedido Ropa 20% OFF', data.message);
      loadBootstrap();
    });

    document.getElementById('btn-toggle-default').addEventListener('click', async () => {
      const token = sessionStorage.getItem(ADMIN_TOKEN_KEY);
      const res = await fetch('/api/students/toggle-default', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token || ''}` }
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('Bloqueado', data.error || 'Requiere sesión biométrica.');
        return;
      }
      showToast('Control Biométrico', data.message);
      loadBootstrap();
    });
  });
})();
