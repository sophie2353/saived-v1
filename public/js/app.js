(() => {
  let appData = null;
  let adminFinancials = null;
  let currentCity = 'Puerto La Cruz / Lechería';
  let currentRole = 'student';
  const ADMIN_TOKEN_KEY = 'saived_admin_session_token';

  // Helpers Base64URL <-> ArrayBuffer para WebAuthn nativo
  function base64UrlToBuffer(base64url) {
    const pad = base64url.length % 4 === 0 ? '' : '='.repeat(4 - (base64url.length % 4));
    const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/') + pad;
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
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
    window._toastTimer = setTimeout(() => toast.classList.add('hidden'), 3800);
  }

  function lockAdminPanel() {
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    adminFinancials = null;
    renderPrivateFinancials();
  }

  // Ceremonia WebAuthn: vincula tu dispositivo la 1ra vez y exige tu huella/Face ID cada vez que abres Mi Panel
  async function authenticateOwnerBiometrics() {
    if (!window.PublicKeyCredential || !navigator.credentials) {
      showToast('Navegador incompatible', 'Usa Chrome, Edge, Safari o Samsung Internet con biometría activa.');
      return false;
    }

    try {
      const authOptRes = await fetch('/api/admin/webauthn/auth-options', { method: 'POST' });
      const authOpt = await authOptRes.json();

      // FLUJO 1: Primer acceso -> Vincular dispositivo maestro de la fundadora
      if (authOpt.needsEnrollment) {
        showToast('Vinculando dispositivo maestro', 'Confirma tu huella, Face ID o PIN del equipo para bloquear este panel a tu dispositivo.');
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

      // FLUJO 2: Dispositivo maestro ya vinculado -> Exigir firma biométrica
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
    } catch (err) {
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

    // KPIs superiores públicos (exclusivamente conteos operativos)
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

    // Selector de gimnasios según ciudad
    const gymSelect = document.getElementById('reg-gym-select');
    const cityGyms = appData.gyms.filter(g => g.city === currentCity);
    gymSelect.innerHTML = cityGyms.map(g =>
      `<option value="${g.id}">${g.name} (${g.activeStudents}/${g.capacity} cupos)</option>`
    ).join('');

    // Perfil del estudiante activo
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
    // Si intenta entrar a Mi Panel (Admin), exigir biometría WebAuthn del dispositivo maestro
    if (role === 'supervisor') {
      let hasAccess = await fetchAdminFinancials();
      if (!hasAccess) {
        const ok = await authenticateOwnerBiometrics();
        if (!ok) return; // Permanece en la pestaña actual sin mostrar el panel
        hasAccess = await fetchAdminFinancials();
        if (!hasAccess) return;
      }
    } else if (currentRole === 'supervisor') {
      // Al salir de Mi Panel hacia otra vista, bloquear de nuevo por seguridad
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

    // Service Worker PWA
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    // Instalación en pantalla de inicio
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
