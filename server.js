const express = require('express');
const crypto = require('crypto');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const SAIVED_SECRET = process.env.SAIVED_SECRET || 'SAIVED_V1_BIOMETRIC_2027_KEY';

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// =========================================================
// ESTADO OPERATIVO SAIVED V1 (TOPE 100 ALUMNOS + 5 SEDES)
// =========================================================
const state = {
  maxActiveStudents: 100,
  cities: ['Caracas', 'Puerto La Cruz / Lechería'],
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

// Genera código SHA-256 diario por sede para validar entrada en hora valle (10:00 AM - 3:00 PM)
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
// ENDPOINTS API
// =========================================================

app.get('/api/bootstrap', (req, res) => {
  const city = req.query.city || 'Puerto La Cruz / Lechería';
  const totalActive = state.gyms.reduce((acc, g) => acc + g.activeStudents, 0);
  const gymsWithCodes = state.gyms.map(g => ({
    ...g,
    dailyCode: getDailyAccessCode(g.id),
    spotsLeft: Math.max(0, g.capacity - g.activeStudents)
  }));

  // Cálculo financiero en tiempo real
  const paidAmbassadors = 15; // Post los 10 VIP gratis
  const grossMRR =
    (state.gyms.length * 100) +
    (state.trainers.length * 2.5) +
    (state.trainers.length * 50) +
    (state.clothingBrands.length * 40) +
    (50 * 2.8) +
    (state.supplementStores.length * 60) +
    (paidAmbassadors * 30) +
    (100 * 25) +
    (100 * 10);

  const totalOut =
    (100 * 10) +
    (100 * 1.75) +
    (50 * 4) +
    (36 * 4) +
    (50 * 1.5) +
    250; // Reserva mora 5%

  res.json({
    city,
    totalActiveStudents: totalActive,
    maxActiveStudents: state.maxActiveStudents,
    isCapReached: totalActive >= state.maxActiveStudents,
    gyms: gymsWithCodes,
    trainers: state.trainers,
    clothingBrands: state.clothingBrands,
    supplementStores: state.supplementStores,
    ambassadors: state.ambassadors,
    studentProfile: state.students[0],
    waitlist: state.waitlist,
    financials: {
      grossMRR,
      totalOut,
      netProfit: grossMRR - totalOut,
      marginPct: Number((((grossMRR - totalOut) / grossMRR) * 100).toFixed(1))
    }
  });
});

// Registro de Alumno (Biométrico sin correo/teléfono) o enrutamiento a Lista de Espera Paga
app.post('/api/students/register', (req, res) => {
  const { alias, city, gymId, referralCode, biometricKeyId } = req.body;
  if (!alias || !gymId) {
    return res.status(400).json({ error: 'Alias y sede requeridos.' });
  }

  const totalActive = state.gyms.reduce((acc, g) => acc + g.activeStudents, 0);
  const gym = state.gyms.find(g => g.id === gymId);

  if (!gym) return res.status(404).json({ error: 'Gimnasio no encontrado.' });

  // Si se alcanzó el techo de 100 o la sede llegó a 20 cupos -> Lista de Espera Paga ($5)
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

// Activar financiamiento de proteína ($10 activación -> lote de 20 = $1,000 giro a tienda -> $50 pago unificado Día 30)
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

// Pedido de ropa deportiva local (20% descuento + entrega en el gimnasio a las 10:00 AM)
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

// Bloqueo / Desbloqueo biométrico automático por mora en cuota unificada
app.post('/api/students/toggle-default', (req, res) => {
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
