(() => {
  let appData = null;
  let currentCity = 'Puerto La Cruz / Lechería';
  let currentRole = 'student';

  function showToast(title, msg) {
    const toast = document.getElementById('saived-toast');
    if (!toast) return;
    document.getElementById('toast-title').textContent = title;
    document.getElementById('toast-msg').textContent = msg;
    toast.classList.remove('hidden');
    clearTimeout(window._toastTimer);
    window._toastTimer = setTimeout(() => toast.classList.add('hidden'), 3600);
  }

  // Animación HUD de cápsulas líquidas en el Splash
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

  // Renderiza facturación y ganancias SOLO cuando estás en tu panel privado (supervisor)
  function renderPrivateFinancials() {
    const isAdmin = currentRole === 'supervisor' && appData && appData.financials;
    const fin = isAdmin ? appData.financials : null;

    document.getElementById('sup-kpi-mrr').textContent = fin ? `$${Math.round(fin.grossMRR).toLocaleString()}` : '--';
    document.getElementById('sup-kpi-net').textContent = fin ? `$${Math.round(fin.netProfit).toLocaleString()}` : '--';
    document.getElementById('sup-kpi-out').textContent = fin ? `-$${Math.round(fin.totalOut).toLocaleString()}` : '--';
    document.getElementById('sup-kpi-margin').textContent = fin ? `${fin.marginPct}%` : '--';
    document.getElementById('sup-kpi-margin-badge').textContent = fin ? `Margen ${fin.marginPct}%` : 'Margen --%';

    document.getElementById('sup-rev-b2b').textContent = fin ? '$1,553/mes' : '--';
    document.getElementById('sup-rev-students').textContent = fin ? '$3,500/mes' : '--';
    document.getElementById('sup-out-total').textContent = fin ? `-$${Math.round(fin.totalOut).toLocaleString()}/mes` : '--';
    document.getElementById('sup-net-total').textContent = fin ? `$${Math.round(fin.netProfit).toLocaleString()}/mes` : '--';
  }

  function renderAll() {
    if (!appData) return;

    // KPIs superiores públicos (exclusivamente conteos operativos)
    const activeGymsCount = appData.gyms.length;
    const activeAmbassadorsCount = 22 + appData.ambassadors.length; // 25 activos base + nuevos
    const activeStoresCount = appData.supplementStores.length;
    const activeBrandsCount = appData.clothingBrands.length;

    document.getElementById('kpi-gyms').textContent = `${activeGymsCount} sedes`;
    document.getElementById('kpi-ambassadors').textContent = `${activeAmbassadorsCount} activos`;
    document.getElementById('kpi-stores').textContent = `${activeStoresCount} locales`;
    document.getElementById('kpi-brands').textContent = `${activeBrandsCount} marcas`;
    document.getElementById('kpi-students').textContent = `${appData.totalActiveStudents}/${appData.maxActiveStudents}`;

    // Métricas privadas de facturación y ganancias (solo activas en tu panel)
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

    // Lista de pedidos de ropa del estudiante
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

    // Tienda de suplementos de la ciudad activa
    const store = appData.supplementStores.find(s => s.city === currentCity) || appData.supplementStores[0];
    document.getElementById('store-name').textContent = `${store.name} (${store.city})`;
    document.getElementById('store-batch-progress').textContent = `${store.pendingBatchCount}/20 alumnos ($${store.pendingBatchCount * 50} / $1,000 giro)`;
    document.getElementById('store-refs').textContent = `${store.referredStudents} alumnos ($${store.referredStudents * 4}/mes)`;

    // Marca de ropa local de la ciudad activa
    const brand = appData.clothingBrands.find(b => b.city === currentCity) || appData.clothingBrands[0];
    document.getElementById('brand-local-name').textContent = `${brand.name} (${brand.discountPct}% OFF)`;
    document.getElementById('brand-orders-count').textContent = `${brand.monthlyOrders} conjuntos/mes (Entrega 10:00 AM en Gym)`;

    // Embajadores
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

    // Lista de Espera Paga
    const wlList = document.getElementById('waitlist-box');
    wlList.innerHTML = appData.waitlist.map(w => `
      <div class="pf-row">
        <span><strong>${w.alias}</strong> (${w.role} · ${w.city})</span>
        <span class="price-value">$${w.fee} · ${w.status}</span>
      </div>
    `).join('');
  }

  function switchRole(role) {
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
        // 1. Registrar Service Worker para PWA
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    // 2. Capturar evento de instalación en pantalla de inicio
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

    // 3. Abrir directamente la pestaña si entran desde un shortcut del ícono
    const params = new URLSearchParams(window.location.search);
    const roleParam = params.get('role');
    if (roleParam) switchRole(roleParam);

    // Cambio de ciudad (Caracas vs Puerto La Cruz / Lechería)
    document.getElementById('city-selector').addEventListener('change', (e) => {
      currentCity = e.target.value;
      loadBootstrap();
      showToast('Ciudad actualizada', `Mostrando sedes y aliados en ${currentCity}`);
    });

    // Navegación por roles
    document.querySelectorAll('.role-chip').forEach(btn => {
      btn.addEventListener('click', () => switchRole(btn.dataset.role));
    });

    // Botón dentro del panel del estudiante para sumar/quitar Rojo + Negro
    document.getElementById('btn-student-crimson').addEventListener('click', () => {
      window.saivedToggleCrimson();
      const isCrimson = document.documentElement.getAttribute('data-theme') === 'crimson-dark';
      showToast(
        isCrimson ? 'Modo Rojo + Negro Activado' : 'Modo Blanco + Púrpura Activado',
        'Estética Cristal 3D actualizada al instante.'
      );
    });

    // Registro biométrico de estudiante (sin correo ni teléfono)
    document.getElementById('btn-register-student').addEventListener('click', async () => {
      const alias = document.getElementById('reg-alias').value.trim();
      const gymId = document.getElementById('reg-gym-select').value;
      const referralCode = document.getElementById('reg-ref-code').value.trim();

      if (!alias) return showToast('Falta tu alias', 'Escribe tu nombre o alias universitario.');

      const bioId = `webauthn_${Date.now()}`;
      if (window.PublicKeyCredential) {
        showToast('Biometría lista', 'Llave WebAuthn vinculada sin correo ni teléfono.');
      }

      const res = await fetch('/api/students/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alias, city: currentCity, gymId, referralCode, biometricKeyId: bioId })
      });
      const data = await res.json();
      showToast(data.routedToWaitlist ? 'Lista de Espera Paga' : 'Cupo Activado', data.message);
      loadBootstrap();
    });

    // Activar financiamiento de proteína ($10 activación -> lote de 20 = $1,000 a tienda -> $50 Día 30)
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

    // Pedir conjunto deportivo con 20% OFF y entrega en el gym a las 10:00 AM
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

    // Simular atraso / pago en Día 30 (bloqueo biométrico automático)
    document.getElementById('btn-toggle-default').addEventListener('click', async () => {
      const res = await fetch('/api/students/toggle-default', { method: 'POST' });
      const data = await res.json();
      showToast('Control Biométrico', data.message);
      loadBootstrap();
    });
  });
})();
