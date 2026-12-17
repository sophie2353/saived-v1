const express = require('express');
const crypto = require('crypto');
const path = require('path');
const webpush = require('web-push');

const app = express();
const PORT = process.env.PORT || 3000;
const SAIVED_SECRET = process.env.SAIVED_SECRET || 'SAIVED_V1_BIOMETRIC_2027_KEY';

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// =========================================================
// CONFIGURACIÓN VAPID / WEB PUSH (ANDROID FCM + iOS APNs)
// =========================================================
let VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || '';
let VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';
// Apple APNs exige formato mailto: o https:// válido
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:contacto@saived.app';

if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
  const generated = webpush.generateVAPIDKeys();
  VAPID_PUBLIC_KEY = generated.publicKey;
  VAPID_PRIVATE_KEY = generated.privateKey;
  console.warn(
    '[SAIVED PUSH] Llaves VAPID temporales generadas (guarda estas en .env / Render para no perder suscripciones al reiniciar):\n' +
    `VAPID_PUBLIC_KEY=${VAPID_PUBLIC_KEY}\n` +
    `VAPID_PRIVATE_KEY=${VAPID_PRIVATE_KEY}`
  );
}

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

// =========================================================
// HELPERS BASE64URL & CRIPTOGRAFÍA WEBAUTHN
// =========================================================
const pendingChallenges = new Map();

function toBase64Url(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  return Buffer.from(b64, 'base64');
}

function createChallenge(flow) {
  const challenge = toBase64Url(crypto.randomBytes(32));
  pendingChallenges.set(challenge, { flow, expiresAt: Date.now() + 120_000 });
  return challenge;
}

function consumeChallenge(challenge, expectedFlow) {
  const record = pendingChallenges.get(challenge);
  pendingChallenges.delete(challenge);
  if (!record || record.flow !== expectedFlow) return false;
  return Date.now() <= record.expiresAt;
}

function signAdminSession(credentialId) {
  const payload = JSON.stringify({
    cid: credentialId,
    exp: Date.now() + 15 * 60 * 1000
  });
  const encoded = toBase64Url(Buffer.from(payload));
  const sig = toBase64Url(
    crypto.createHmac('sha256', SAIVED_SECRET).update(encoded).digest()
  );
  return `${encoded}.${sig}`;
}

function verifyAdminSession(token) {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  const expectedSig = toBase64Url(
    crypto.createHmac('sha256', SAIVED_SECRET).update(encoded).digest()
  );
  if (sig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) return null;

  try {
    const payload = JSON.parse(fromBase64Url(encoded).toString('utf8'));
    if (Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function getVerifiedAdminFromReq(req) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  const session = verifyAdminSession(token);
  if (!session || !state.ownerCredential || session.cid !== state.ownerCredential.id) {
    return null;
  }
  return session;
}

function requireAdminAuth(req, res, next) {
  const session = getVerifiedAdminFromReq(req);
  if (!session) {
    return res.status(401).json({
      error: 'Acceso denegado. Se requiere verificación biométrica del dispositivo maestro.'
    });
  }
  req.adminSession = session;
  next();
}

// =========================================================
// ESTADO OPERATIVO SAIVED V1 (TOPE 100 ALUMNOS + 5 SEDES)
// =========================================================
const state = {
  maxActiveStudents: 100,
  ownerCredential: null,
  // Suscripciones push indexadas por endpoint (evita duplicados)
  pushSubscriptions: new Map(),
  gyms: [
    { id: 'GYM-CCS-1', name: 'Iron Lab Chacao', city: 'Caracas', capacity: 20, activeStudents: 18, feePaid: true, trainerId: 'TRN-01' },
    { id: 'GYM-CCS-2', name: 'Apex Fitness Las Mercedes', city: 'Caracas', capacity: 20, activeStudents: 17, feePaid: true, trainerId: 'TRN-02' },
    { id: 'GYM-CCS-3', name: 'Vértice Gym Altamira', city: 'Caracas', capacity: 20, activeStudents: 16, feePaid: true, trainerId: 'TRN-03' },
    { id: 'GYM-ANZ-1', name: 'Plaza Mayor Fit Club', city: 'Puerto La Cruz / Lechería', capacity: 20, activeStudents: 20, feePaid: true, trainerId: 'TRN-04' },
    { id: 'GYM-ANZ-2', name: 'Costa Norte Training', city: 'Puerto La Cruz / Lechería', capacity: 20, activeStudents: 16, feePaid: true, trainerId: 'TRN-05' }
  ],
  trainers: [
    { id: 'TRN-01', name: 'Coach Andrés M.', city: 'Caracas', gymId: 'GYM-CCS-1', studentsAssigned: 18, feePaid: true },
    { id: 'TRN-02', name: 'Coach Camila R.', city: 'Caracas', gymId: 'GYM-CCS-2', studentsAssigned: 17, feePaid: true },
    { id: 'TRN-03', name: 'Coach Diego V.', city: 'Caracas', gymId: 'GYM-CCS-3', studentsAssigned: 16, feePaid: true },
    { id: 'TRN-04', name: 'Coach Mateo S.', city: 'Puerto La Cruz / Lechería', gymId: 'GYM-ANZ-1', studentsAssigned: 20, feePaid: true },
    { id: 'TRN-05', name: 'Coach Valeria G.', city: 'Puerto La Cruz / Lechería', gymId: 'GYM-ANZ-2', studentsAssigned: 16, feePaid: true }
  ],
  clothingBrands: [
    { id: 'BRD-CCS', name: 'KINETIX WEAR CCS', city: 'Caracas', discountPct: 20, monthlyFee: 40, referredStudents: 2, monthlyOrders: 24 },
    { id: 'BRD-ANZ', name: 'AURA FIT LECHERÍA', city: 'Puerto La Cruz / Lechería', discountPct: 20, monthlyFee: 40, referredStudents: 2, monthlyOrders: 21 }
  ],
  supplementStores: [
    { id: 'SUP-CCS', name: 'Alpha Nutrition Caracas', city: 'Caracas', discountPct: 10, monthlyFee: 60, referredStudents: 18, pendingBatchCount: 14, totalBatchesWired: 2 },
    { id: 'SUP-ANZ', name: 'Lechería Pro Supps', city: 'Puerto La Cruz / Lechería', discountPct: 10, monthlyFee: 60, referredStudents: 18, pendingBatchCount: 16, totalBatchesWired: 2 }
  ],
  ambassadors: [
    { code: 'VALE5', alias: 'Valeria (UCV)', city: 'Caracas', isVipFree: true, monthlyFee: 0, gymReferrals: 6, clothingSales: 4 },
    { code: 'SEBAS5', alias: 'Sebastián (UDO)', city: 'Puerto La Cruz / Lechería', isVipFree: true, monthlyFee: 0, gymReferrals: 5, clothingSales: 3 },
    { code: 'MARCA5', alias: 'Kinetix Embajador', city: 'Caracas', isVipFree: false, monthlyFee: 30, gymReferrals: 7, clothingSales: 5 }
  ],
  students: [
    {
      id: 'STU-101',
      alias: 'Sofía M.',
      city: 'Puerto La Cruz / Lechería',
      gymId: 'GYM-ANZ-1',
      referralCode: 'SEBAS5',
      biometricKeyId: 'webauthn_demo_key_01',
      status: 'ACTIVO',
      proteinPlan: {
        active: true,
        storeId: 'SUP-ANZ',
        retailPrice: 100,
        storeDiscountPct: 10,
        saivedAdvanced: 50,
        studentPaidCounter: 40,
        upfrontFeePaid: 10,
        installment1Status: 'PAGADA ($25)',
        day30UnifiedStatus: 'PENDIENTE ($50 = $25 cuota + $25 pase)'
      },
      clothingOrders: [
        { id: 'ORD-01', item: 'Set Compresión Púrpura/Negro', retail: 35, finalPrice: 28, deliveryPoint: 'Plaza Mayor Fit Club (10:00 AM)', status: 'LISTO EN GYM' }
      ]
    }
  ],
  waitlist: [
    { id: 'WL-01', role: 'Alumno', alias: 'Carlos P.', city: 'Puerto La Cruz / Lechería', fee: 5, status: 'PAGADO' },
    { id: 'WL-02', role: 'Gimnasio', alias: 'PowerHouse Lechería', city: 'Puerto La Cruz / Lechería', fee: 20, status: 'PAGADO' }
  ]
};

// =========================================================
// HELPERS WEB PUSH (VALIDACIÓN + LIMPIEZA 404/410)
// =========================================================
function isValidPushSubscription(sub) {
  if (!sub || typeof sub !== 'object') return false;
  if (typeof sub.endpoint !== 'string') return false;
  try {
    const parsed = new URL(sub.endpoint);
    if (parsed.protocol !== 'https:') return false;
  } catch {
    return false;
  }
  return Boolean(
    sub.keys &&
    typeof sub.keys.p256dh === 'string' &&
    sub.keys.p256dh.length > 0 &&
    typeof sub.keys.auth === 'string' &&
    sub.keys.auth.length > 0
  );
}

async function dispatchPush(filterFn, payload, urgency = 'normal') {
  const targets = [];
  for (const [endpoint, record] of state.pushSubscriptions.entries()) {
    if (filterFn(record)) targets.push([endpoint, record.subscription]);
  }
  if (targets.length === 0) return { sent: 0, removed: 0, failed: 0 };

  const safeUrl = typeof payload.url === 'string' && payload.url.startsWith('/')
    ? payload.url
    : '/?role=student';

  const serialized = JSON.stringify({
    title: payload.title || 'SAIVED V1',
    body: payload.body || 'Tienes una actualización en SAIVED.',
    icon: payload.icon || '/icons/icon-192.png',
    tag: payload.tag || 'saived-alerta',
    renotify: Boolean(payload.renotify),
    url: safeUrl
  });

  const results = await Promise.allSettled(
    targets.map(([, sub]) =>
      webpush.sendNotification(sub, serialized, { TTL: 86400, urgency })
    )
  );

  let sent = 0;
  let removed = 0;
  let failed = 0;

  results.forEach((result, idx) => {
    if (result.status === 'fulfilled') {
      sent += 1;
    } else {
      const code = result.reason && result.reason.statusCode;
      if (code === 404 || code === 410) {
        state.pushSubscriptions.delete(targets[idx][0]);
        removed += 1;
      } else {
        failed += 1;
        console.error('[SAIVED PUSH] Error enviando notificación:', code || result.reason);
      }
    }
  });

  return { sent, removed, failed };
}

function getDailyAccessCode(gymId) {
  const today = new Date().toISOString().slice(0, 10);
  const hash = crypto
    .createHash('sha256')
    .update(`${SAIVED_SECRET}:${gymId}:${today}`)
    .digest('hex')
    .toUpperCase();
  return `SV-${hash.slice(0, 6)}`;
}

// =========================================================
// ENDPOINTS WEB PUSH (ANDROID + iOS INSTALADA)
// =========================================================

// 1. Llave pública VAPID (sin caché para evitar desincronización)
app.get('/api/push/public-key', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ publicKey: VAPID_PUBLIC_KEY });
});

// 2. Guardar o actualizar suscripción push de un dispositivo
app.post('/api/push/subscribe', async (req, res) => {
  const { subscription, role, city, studentId } = req.body || {};
  if (!isValidPushSubscription(subscription)) {
    return res.status(400).json({ error: 'Suscripción push inválida.' });
  }

  // Solo permite marcar isAdmin si trae token WebAuthn válido del dispositivo maestro
  const isVerifiedAdmin = Boolean(getVerifiedAdminFromReq(req));
  const existing = state.pushSubscriptions.get(subscription.endpoint);
  const isAdmin = isVerifiedAdmin || Boolean(existing && existing.isAdmin);
  const allowedRoles = ['student', 'gym', 'store', 'brand', 'ambassador', 'supervisor'];
  let safeRole = allowedRoles.includes(role) ? role : 'student';
  if (safeRole === 'supervisor' && !isAdmin) safeRole = 'student';

  const isFirstSave = !existing;

  state.pushSubscriptions.set(subscription.endpoint, {
    subscription,
    role: safeRole,
    city: city || 'Puerto La Cruz / Lechería',
    studentId: studentId || state.students[0].id,
    isAdmin,
    userAgent: (req.headers['user-agent'] || '').slice(0, 180),
    updatedAt: new Date().toISOString()
  });

  // Push inmediato de confirmación solo la primera vez que activa alertas en el dispositivo
  if (isFirstSave) {
    dispatchPush(
      (r) => r.subscription.endpoint === subscription.endpoint,
      {
        title: isAdmin ? 'Alertas Maestras SAIVED Activas' : 'Alertas SAIVED Activas',
        body: isAdmin
          ? 'Recibirás avisos de lotes de $1,000, lista de espera y eventos críticos.'
          : 'Te avisaremos sobre tu pase diario, entregas a las 10:00 AM y pagos.',
        tag: 'saived-welcome',
        url: isAdmin ? '/?role=supervisor' : '/?role=student'
      },
      'normal'
    ).catch(() => {});
  }

  res.json({
    subscribed: true,
    isAdmin,
    message: isAdmin
      ? 'Alertas push activadas para tu dispositivo maestro.'
      : 'Alertas push activadas en este dispositivo.'
  });
});

// 3. Dar de baja una suscripción push
app.post('/api/push/unsubscribe', (req, res) => {
  const { endpoint } = req.body || {};
  if (typeof endpoint !== 'string' || !endpoint) {
    return res.status(400).json({ error: 'Endpoint requerido.' });
  }
  state.pushSubscriptions.delete(endpoint);
  res.json({ unsubscribed: true, message: 'Alertas push desactivadas en este dispositivo.' });
});

// 4. Envío manual / prueba de notificaciones (PROTEGIDO POR WEBAUTHN)
app.post('/api/admin/push/send', requireAdminAuth, async (req, res) => {
  const { target = 'admin', city, title, body, url } = req.body || {};

  const filterFn = (record) => {
    if (city && record.city !== city) return false;
    if (target === 'admin') return record.isAdmin;
    if (target === 'students') return record.role === 'student';
    return true; // 'all'
  };

  const stats = await dispatchPush(
    filterFn,
    {
      title: title || 'Prueba SAIVED V1',
      body: body || 'Conexión push verificada correctamente en tu dispositivo.',
      tag: 'saived-admin-test',
      renotify: true,
      url: url || '/?role=supervisor'
    },
    'high'
  );

  res.json({
    ok: true,
    stats,
    message: `Notificación enviada (${stats.sent} entregadas, ${stats.removed} depuradas, ${stats.failed} fallidas).`
  });
});

// =========================================================
// ENDPOINTS WEBAUTHN EXCLUSIVOS PARA MI PANEL (ADMIN)
// =========================================================

app.post('/api/admin/webauthn/register-options', (req, res) => {
  if (state.ownerCredential) {
    return res.status(403).json({
      error: 'Ya existe un dispositivo maestro vinculado a SAIVED V1.'
    });
  }

  const challenge = createChallenge('register');
  res.json({
    challenge,
    rp: { name: 'SAIVED V1 · Panel Fundadora', id: req.hostname },
    user: {
      id: toBase64Url(Buffer.from('saived-owner-5')),
      name: 'saived-owner',
      displayName: 'Fundadora SAIVED'
    },
    pubKeyCredParams: [
      { type: 'public-key', alg: -7 },
      { type: 'public-key', alg: -257 }
    ],
    authenticatorSelection: {
      authenticatorAttachment: 'platform',
      residentKey: 'required',
      userVerification: 'required'
    },
    attestation: 'none',
    timeout: 60000
  });
});

app.post('/api/admin/webauthn/register-verify', (req, res) => {
  if (state.ownerCredential) {
    return res.status(403).json({ error: 'Dispositivo maestro ya registrado.' });
  }

  const { id, rawId, response } = req.body || {};
  if (!id || !response || !response.clientDataJSON) {
    return res.status(400).json({ error: 'Credencial WebAuthn incompleta.' });
  }

  try {
    const clientData = JSON.parse(fromBase64Url(response.clientDataJSON).toString('utf8'));
    if (clientData.type !== 'webauthn.create') {
      return res.status(400).json({ error: 'Tipo de ceremonia inválido.' });
    }
    if (!consumeChallenge(clientData.challenge, 'register')) {
      return res.status(400).json({ error: 'Desafío expirado o inválido.' });
    }

    state.ownerCredential = {
      id,
      rawId: rawId || id,
      publicKeySpki: response.publicKeySpki || null,
      signCount: 0,
      enrolledAt: new Date().toISOString()
    };

    const adminToken = signAdminSession(id);
    res.json({
      verified: true,
      adminToken,
      message: 'Dispositivo maestro vinculado con biometría. Panel desbloqueado.'
    });
  } catch {
    res.status(400).json({ error: 'Error validando credencial biométrica.' });
  }
});

app.post('/api/admin/webauthn/auth-options', (req, res) => {
  if (!state.ownerCredential) {
    return res.json({ needsEnrollment: true });
  }

  const challenge = createChallenge('auth');
  res.json({
    needsEnrollment: false,
    challenge,
    rpId: req.hostname,
    allowCredentials: [
      {
        type: 'public-key',
        id: state.ownerCredential.id,
        transports: ['internal']
      }
    ],
    userVerification: 'required',
    timeout: 60000
  });
});

app.post('/api/admin/webauthn/auth-verify', (req, res) => {
  if (!state.ownerCredential) {
    return res.status(400).json({ error: 'No hay dispositivo maestro registrado.' });
  }

  const { id, response } = req.body || {};
  if (!id || id !== state.ownerCredential.id || !response) {
    return res.status(401).json({ error: 'Este dispositivo no coincide con la llave maestra.' });
  }

  try {
    const clientDataBuf = fromBase64Url(response.clientDataJSON);
    const clientData = JSON.parse(clientDataBuf.toString('utf8'));

    if (clientData.type !== 'webauthn.get') {
      return res.status(401).json({ error: 'Tipo de autenticación inválido.' });
    }
    if (!consumeChallenge(clientData.challenge, 'auth')) {
      return res.status(401).json({ error: 'Desafío expirado o reutilizado.' });
    }

    const authDataBuf = fromBase64Url(response.authenticatorData);
    const expectedRpHash = crypto.createHash('sha256').update(req.hostname).digest();
    if (!crypto.timingSafeEqual(authDataBuf.subarray(0, 32), expectedRpHash)) {
      return res.status(401).json({ error: 'RP ID no coincide.' });
    }

    const flags = authDataBuf[32];
    if ((flags & 0x01) === 0 || (flags & 0x04) === 0) {
      return res.status(401).json({ error: 'Verificación biométrica no confirmada por el sensor.' });
    }

    const signCount = authDataBuf.readUInt32BE(33);
    if (signCount > 0 && signCount <= state.ownerCredential.signCount) {
      return res.status(401).json({ error: 'Alerta de seguridad: contador de firma inválido.' });
    }

    if (state.ownerCredential.publicKeySpki && response.signature) {
      const clientHash = crypto.createHash('sha256').update(clientDataBuf).digest();
      const signedPayload = Buffer.concat([authDataBuf, clientHash]);
      const sigBuf = fromBase64Url(response.signature);
      const pubKeyDer = fromBase64Url(state.ownerCredential.publicKeySpki);

      const verifier = crypto.createVerify('SHA256');
      verifier.update(signedPayload);
      if (!verifier.verify({ key: pubKeyDer, format: 'der', type: 'spki' }, sigBuf)) {
        return res.status(401).json({ error: 'Firma biométrica inválida.' });
      }
    }

    if (signCount > 0) state.ownerCredential.signCount = signCount;

    const adminToken = signAdminSession(state.ownerCredential.id);
    res.json({
      verified: true,
      adminToken,
      message: 'Identidad biométrica confirmada.'
    });
  } catch {
    res.status(401).json({ error: 'Fallo al verificar la firma biométrica.' });
  }
});

app.get('/api/admin/financials', requireAdminAuth, (req, res) => {
  const paidAmbassadors = 15;
  const revB2B =
    (state.gyms.length * 100) +
    (state.trainers.length * 2.5) +
    (state.trainers.length * 50) +
    (state.clothingBrands.length * 40) +
    (50 * 2.8) +
    (state.supplementStores.length * 60) +
    (paidAmbassadors * 30);

  const revStudents = (100 * 25) + (100 * 10);
  const grossMRR = revB2B + revStudents;

  const totalOut =
    (100 * 10) +
    (100 * 1.75) +
    (50 * 4) +
    (36 * 4) +
    (50 * 1.5) +
    250;

  const netProfit = grossMRR - totalOut;
  const marginPct = Number(((netProfit / grossMRR) * 100).toFixed(1));

  res.json({
    grossMRR,
    totalOut,
    netProfit,
    marginPct,
    revB2B,
    revStudents,
    pushSubscribers: state.pushSubscriptions.size,
    enrolledAt: state.ownerCredential.enrolledAt
  });
});

// =========================================================
// ENDPOINTS PÚBLICOS Y OPERATIVOS (SIN MÉTRICAS FINANCIERAS)
// =========================================================

app.get('/api/bootstrap', (req, res) => {
  const city = req.query.city || 'Puerto La Cruz / Lechería';
  const totalActive = state.gyms.reduce((acc, g) => acc + g.activeStudents, 0);
  const gymsWithCodes = state.gyms.map(g => ({
    ...g,
    dailyCode: getDailyAccessCode(g.id),
    spotsLeft: Math.max(0, g.capacity - g.activeStudents)
  }));

  res.json({
    city,
    adminEnrolled: Boolean(state.ownerCredential),
    totalActiveStudents: totalActive,
    maxActiveStudents: state.maxActiveStudents,
    isCapReached: totalActive >= state.maxActiveStudents,
    gyms: gymsWithCodes,
    trainers: state.trainers,
    clothingBrands: state.clothingBrands,
    supplementStores: state.supplementStores,
    ambassadors: state.ambassadors,
    studentProfile: state.students[0],
    waitlist: state.waitlist
  });
});

app.post('/api/students/register', (req, res) => {
  const { alias, gymId, referralCode, biometricKeyId } = req.body;
  if (!alias || !gymId) {
    return res.status(400).json({ error: 'Alias y sede requeridos.' });
  }

  const totalActive = state.gyms.reduce((acc, g) => acc + g.activeStudents, 0);
  const gym = state.gyms.find(g => g.id === gymId);
  if (!gym) return res.status(404).json({ error: 'Gimnasio no encontrado.' });

  if (totalActive >= state.maxActiveStudents || gym.activeStudents >= gym.capacity) {
    const wlEntry = {
      id: `WL-${Date.now().toString().slice(-4)}`,
      role: 'Alumno',
      alias,
      city: gym.city,
      fee: 5,
      status: 'PENDIENTE PAGO $5'
    };
    state.waitlist.push(wlEntry);

    dispatchPush(
      (r) => r.isAdmin,
      {
        title: 'Nuevo ingreso en Lista de Espera ($5)',
        body: `${alias} se unió en ${gym.city} (cupos llenos en ${gym.name}).`,
        tag: `wl-${wlEntry.id}`,
        renotify: true,
        url: '/?role=supervisor'
      },
      'high'
    ).catch(() => {});

    return res.json({
      routedToWaitlist: true,
      message: 'Cupos activos llenos (100/100 o sede llena). Enrutado a Lista de Espera Paga ($5).',
      entry: wlEntry
    });
  }

  gym.activeStudents += 1;
  const amb = state.ambassadors.find(a => a.code === (referralCode || '').toUpperCase());
  if (amb) amb.gymReferrals += 1;

  const newStudent = {
    id: `STU-${100 + state.students.length + 1}`,
    alias,
    city: gym.city,
    gymId: gym.id,
    referralCode: (referralCode || 'DIRECTO').toUpperCase(),
    biometricKeyId: biometricKeyId || `bio_${Date.now()}`,
    status: 'ACTIVO',
    proteinPlan: {
      active: false,
      storeId: gym.city === 'Caracas' ? 'SUP-CCS' : 'SUP-ANZ',
      retailPrice: 100,
      storeDiscountPct: 10,
      saivedAdvanced: 50,
      studentPaidCounter: 40,
      upfrontFeePaid: 0,
      installment1Status: 'NO ACTIVADO',
      day30UnifiedStatus: 'SOLO PASE ($25)'
    },
    clothingOrders: []
  };

  state.students.unshift(newStudent);

  dispatchPush(
    (r) => r.isAdmin,
    {
      title: `Cupo activado (${totalActive + 1}/${state.maxActiveStudents})`,
      body: `${alias} entró a ${gym.name} (${gym.activeStudents}/${gym.capacity}).`,
      tag: 'saived-new-student',
      url: '/?role=supervisor'
    }
  ).catch(() => {});

  res.json({
    routedToWaitlist: false,
    message: 'Pase biométrico activado en hora valle (10:00 AM - 3:00 PM).',
    student: newStudent,
    dailyCode: getDailyAccessCode(gym.id)
  });
});

app.post('/api/protein/activate', (req, res) => {
  const { studentId, storeId } = req.body;
  const student = state.students.find(s => s.id === studentId) || state.students[0];
  const store = state.supplementStores.find(st => st.id === storeId) || state.supplementStores[0];

  student.proteinPlan = {
    active: true,
    storeId: store.id,
    retailPrice: 100,
    storeDiscountPct: 10,
    saivedAdvanced: 50,
    studentPaidCounter: 40,
    upfrontFeePaid: 10,
    installment1Status: 'PENDIENTE ($25 Quincena 1)',
    day30UnifiedStatus: 'PENDIENTE ($50 = $25 Cuota 2 + $25 Pase)'
  };

  store.pendingBatchCount += 1;
  let batchTriggered = false;
  if (store.pendingBatchCount >= 20) {
    store.pendingBatchCount -= 20;
    store.totalBatchesWired += 1;
    batchTriggered = true;

    dispatchPush(
      (r) => r.isAdmin,
      {
        title: 'Lote 20/20 completo · Giro de $1,000',
        body: `Ejecutar giro único de $1,000 a ${store.name} (${store.city}).`,
        tag: `batch-${store.id}`,
        renotify: true,
        url: '/?role=supervisor'
      },
      'high'
    ).catch(() => {});
  }

  dispatchPush(
    (r) => r.studentId === student.id,
    {
      title: 'Financiamiento de proteína activado',
      body: `Retira en ${store.name} con 10% OFF ($40 en mostrador). Día 30: $50 unificado.`,
      tag: 'saived-protein',
      url: '/?role=student'
    }
  ).catch(() => {});

  res.json({
    message: batchTriggered
      ? `¡Lote de 20 completado! Se disparó giro único de $1,000 a ${store.name}.`
      : `Activación ($10) registrada. Faltan ${20 - store.pendingBatchCount} alumnos para el giro de $1,000 a ${store.name}.`,
    proteinPlan: student.proteinPlan,
    store
  });
});

app.post('/api/clothing/order', (req, res) => {
  const { studentId, item, retailPrice } = req.body;
  const student = state.students.find(s => s.id === studentId) || state.students[0];
  const gym = state.gyms.find(g => g.id === student.gymId) || state.gyms[0];
  const brand = state.clothingBrands.find(b => b.city === gym.city) || state.clothingBrands[0];

  const retail = Number(retailPrice) || 35;
  const finalPrice = Number((retail * 0.8).toFixed(2));
  brand.monthlyOrders += 1;

  const amb = state.ambassadors.find(a => a.code === student.referralCode);
  if (amb) amb.clothingSales += 1;

  const order = {
    id: `ORD-${Date.now().toString().slice(-4)}`,
    item: item || 'Conjunto Deportivo SAIVED',
    retail,
    finalPrice,
    deliveryPoint: `${gym.name} (Entrega 10:00 AM)`,
    status: 'EN LOTE SEMANAL GYM'
  };

  student.clothingOrders.unshift(order);

  dispatchPush(
    (r) => r.studentId === student.id,
    {
      title: 'Pedido de ropa confirmado (20% OFF)',
      body: `${order.item} ($${finalPrice}). Entrega en ${gym.name} a las 10:00 AM.`,
      tag: `order-${order.id}`,
      url: '/?role=student'
    }
  ).catch(() => {});

  res.json({
    message: `Pedido confirmado con 20% OFF ($${finalPrice}). Entrega directa en ${gym.name} a las 10:00 AM.`,
    order
  });
});

app.post('/api/students/toggle-default', requireAdminAuth, (req, res) => {
  const student = state.students[0];
  student.status = student.status === 'ACTIVO' ? 'BLOQUEADO POR MORA' : 'ACTIVO';

  dispatchPush(
    (r) => r.studentId === student.id,
    {
      title: student.status === 'ACTIVO'
        ? 'Pase biométrico reactivado'
        : 'Acceso biométrico suspendido',
      body: student.status === 'ACTIVO'
        ? 'Tu pago fue confirmado. Vuelves a tener acceso hora valle y 20% OFF.'
        : 'Atraso detectado: acceso al gym y descuentos pausados hasta regularizar.',
      tag: 'saived-status',
      renotify: true,
      url: '/?role=student'
    },
    'high'
  ).catch(() => {});

  res.json({
    status: student.status,
    message: student.status === 'ACTIVO'
      ? 'Pago recibido. Llave biométrica y descuentos reactivados.'
      : 'Atraso detectado: acceso biométrico y 20% ropa suspendidos automáticamente.'
  });
});

app.listen(PORT, () => {
  console.log(`SAIVED V1 corriendo en http://localhost:${PORT}`);
});
