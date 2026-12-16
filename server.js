const express = require('express');
const crypto = require('crypto');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const SAIVED_SECRET = process.env.SAIVED_SECRET || 'SAIVED_V1_BIOMETRIC_2027_KEY';

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// =========================================================
// HELPERS BASE64URL & CRIPTOGRAFÍA WEBAUTHN (SIN DEPS EXTRA)
// =========================================================
const pendingChallenges = new Map(); // challenge -> { expiresAt, flow }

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
  if (!record) return false;
  if (record.flow !== expectedFlow) return false;
  return Date.now() <= record.expiresAt;
}

function signAdminSession(credentialId) {
  const payload = JSON.stringify({
    cid: credentialId,
    exp: Date.now() + 15 * 60 * 1000 // 15 minutos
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

function requireAdminAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  const session = verifyAdminSession(token);
  if (!session || !state.ownerCredential || session.cid !== state.ownerCredential.id) {
    return res.status(401).json({ error: 'Acceso denegado. Se requiere verificación biométrica del dispositivo maestro.' });
  }
  req.adminSession = session;
  next();
}

// =========================================================
// ESTADO OPERATIVO SAIVED V1 (TOPE 100 ALUMNOS + 5 SEDES)
// =========================================================
const state = {
  maxActiveStudents: 100,
  ownerCredential: null, // Se bloquea al primer dispositivo maestro que registre biometría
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
// ENDPOINTS WEBAUTHN EXCLUSIVOS PARA MI PANEL (ADMIN)
// =========================================================

// 1. Solicitar desafío de registro (solo permitido si aún no hay dispositivo maestro)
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
      { type: 'public-key', alg: -7 },   // ES256 (ECDSA P-256)
      { type: 'public-key', alg: -257 }  // RS256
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

// 2. Verificar registro y bloquear el panel exclusivamente a este dispositivo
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
  } catch (err) {
    res.status(400).json({ error: 'Error validando credencial biométrica.' });
  }
});

// 3. Solicitar desafío de autenticación para abrir Mi Panel (Admin)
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

// 4. Verificar firma biométrica y emitir token temporal de 15 min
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
    // Verificar RP ID hash (primeros 32 bytes)
    const expectedRpHash = crypto.createHash('sha256').update(req.hostname).digest();
    if (!crypto.timingSafeEqual(authDataBuf.subarray(0, 32), expectedRpHash)) {
      return res.status(401).json({ error: 'RP ID no coincide.' });
    }

    // Verificar flags: Bit 0 (User Present 0x01) + Bit 2 (User Verified biométrico 0x04)
    const flags = authDataBuf[32];
    const userPresent = (flags & 0x01) !== 0;
    const userVerified = (flags & 0x04) !== 0;
    if (!userPresent || !userVerified) {
      return res.status(401).json({ error: 'Verificación biométrica no confirmada por el sensor.' });
    }

    // Verificar contador anti-clonación
    const signCount = authDataBuf.readUInt32BE(33);
    if (signCount > 0 && signCount <= state.ownerCredential.signCount) {
      return res.status(401).json({ error: 'Alerta de seguridad: contador de firma inválido.' });
    }

    // Verificar firma criptográfica con clave pública SPKI si el navegador la proveyó en el alta
    if (state.ownerCredential.publicKeySpki && response.signature) {
      const clientHash = crypto.createHash('sha256').update(clientDataBuf).digest();
      const signedPayload = Buffer.concat([authDataBuf, clientHash]);
      const sigBuf = fromBase64Url(response.signature);
      const pubKeyDer = fromBase64Url(state.ownerCredential.publicKeySpki);

      const verifier = crypto.createVerify('SHA256');
      verifier.update(signedPayload);
      const isValidSig = verifier.verify(
        { key: pubKeyDer, format: 'der', type: 'spki' },
        sigBuf
      );
      if (!isValidSig) {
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
  } catch (err) {
    res.status(401).json({ error: 'Fallo al verificar la firma biométrica.' });
  }
});

// 5. Endpoint financiero PROTEGIDO (solo devuelve cifras con token biométrico válido)
app.get('/api/admin/financials', requireAdminAuth, (req, res) => {
  const paidAmbassadors = 15; // Post los 10 VIP gratis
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
    250; // Reserva mora 5%

  const netProfit = grossMRR - totalOut;
  const marginPct = Number(((netProfit / grossMRR) * 100).toFixed(1));

  res.json({
    grossMRR,
    totalOut,
    netProfit,
    marginPct,
    revB2B,
    revStudents,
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
  }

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
  res.json({
    message: `Pedido confirmado con 20% OFF ($${finalPrice}). Entrega directa en ${gym.name} a las 10:00 AM.`,
    order
  });
});

// Acción administrativa protegida por WebAuthn
app.post('/api/students/toggle-default', requireAdminAuth, (req, res) => {
  const student = state.students[0];
  student.status = student.status === 'ACTIVO' ? 'BLOQUEADO POR MORA' : 'ACTIVO';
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
