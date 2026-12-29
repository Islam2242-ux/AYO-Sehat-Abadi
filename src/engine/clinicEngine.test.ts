import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateBookingRequest,
  processBranchClosureCompensation,
  verifyQrisWebhook,
  getRemainingDeviceHours,
} from './bookingRules';
import {
  calculateDailyBranchAmortization,
  calculateDailyPayrollPool,
  calculateCashExcess,
  verifyTopUpQrisSettlement,
  calculateNetOwnerProfit,
  generatePricingAdvisoryDraft,
} from './financeEngine';
import {
  DEFAULT_ANOMALY_RULES,
  triggerAnomalyAndAutoPause,
  sanitizeAnomalyMessage,
} from './anomalyEngine';
import {
  computeElapsedSeconds,
  computeCooldownRemainingSeconds,
  evaluateSessionStop,
} from './timerEngine';
import { validatePatientMerge, executePatientMerge } from './mergeEngine';
import type {
  AttendanceLog,
  Booking,
  Branch,
  Device,
  DeviceSession,
  Expense,
  Patient,
  PrayerBreak,
  Staff,
  SystemSettings,
  TopUpRequest,
} from '../types/clinic';

const baseSettings: SystemSettings = {
  timerToleranceMinutes: 10,
  deviceCooldownMinutes: 20,
  patientGapHours: 4,
  deviceWarningThresholdHours: 20000,
  deviceMaxHours: 21000,
  enable3DFaceLiveness: false,
  paymentIntentExpiryMinutes: 15,
  compensationValidityDays: 30,
};

const branchA: Branch = {
  id: 'br-jkt',
  branchCode: 'JKT-01',
  branchName: 'Cabang Jakarta Selatan',
  address: 'Jl. Kemang Raya No. 45',
  city: 'Jakarta Selatan',
  phone: '021-7192834',
  timezone: 'Asia/Jakarta',
  openingTime: '07:00',
  closingTime: '16:00',
  payrollStatus: 'PLAY',
  operationalStatus: 'ACTIVE',
  pauseReason: null,
  sessionPriceRupiah: 250000,
  sessionDurationMinutes: 60,
  createdAt: '2026-01-01T00:00:00Z',
};

const branchB: Branch = {
  ...branchA,
  id: 'br-bdg',
  branchCode: 'BDG-01',
  branchName: 'Cabang Bandung Dago',
  city: 'Bandung',
};

const device1: Device = {
  id: 'dev-001',
  branchId: 'br-jkt',
  deviceCode: 'DEV-JKT-01',
  deviceName: 'Terapi Gelombang Mikro #1',
  accumulatedHours: 14200,
  maximumHours: 21000,
  warningThresholdHours: 20000,
  deviceStatus: 'ACTIVE',
  liveState: 'AVAILABLE',
  lastSessionEnd: null,
  activeSessionId: null,
};

const prayerBreaks: PrayerBreak[] = [
  {
    id: 'pb-1',
    branchId: 'br-jkt',
    date: '2026-12-29',
    label: 'Dzuhur',
    startTime: '12:00',
    endTime: '12:30',
  },
];

const existingBooking: Booking = {
  id: 'bk-1',
  bookingCode: 'ASA-20261229-001',
  branchId: 'br-jkt',
  patientId: 'pat-1',
  deviceId: 'dev-001',
  bookingDate: '2026-12-29',
  startTime: '07:00',
  endTime: '08:00',
  bookingType: 'ONLINE',
  paymentMethod: 'QRIS',
  paymentStatus: 'PAID',
  bookingStatus: 'CONFIRMED',
  priceLocked: 250000,
  compensationParentId: null,
  compensationCreditId: null,
  createdByStaffId: null,
  paymentIntentId: 'pi-1',
  qrisReference: 'QRIS-001',
  createdAt: '2026-12-29T00:00:00Z',
};

test('PAT-03 & SYS-01: rejects overlapping slot on same device', () => {
  const res = validateBookingRequest({
    branch: branchA,
    device: device1,
    patientId: 'pat-2',
    bookingDate: '2026-12-29',
    startTime: '07:30',
    endTime: '08:30',
    existingBookings: [existingBooking],
    prayerBreaks,
    settings: baseSettings,
  });
  assert.equal(res.valid, false);
  assert.equal(res.errorCode, 'SLOT_CONFLICT');
});

test('STF-06: enforces 20-minute device cooldown (08:00 end -> 08:10 rejected, 08:20 allowed)', () => {
  const tooEarly = validateBookingRequest({
    branch: branchA,
    device: device1,
    patientId: 'pat-2',
    bookingDate: '2026-12-29',
    startTime: '08:10',
    endTime: '09:10',
    existingBookings: [existingBooking],
    prayerBreaks,
    settings: baseSettings,
  });
  assert.equal(tooEarly.valid, false);
  assert.equal(tooEarly.errorCode, 'DEVICE_COOLDOWN_VIOLATION');
  assert.equal(tooEarly.anomalyCode, 'OPS-003');

  const validAfterCooldown = validateBookingRequest({
    branch: branchA,
    device: device1,
    patientId: 'pat-2',
    bookingDate: '2026-12-29',
    startTime: '08:20',
    endTime: '09:20',
    existingBookings: [existingBooking],
    prayerBreaks,
    settings: baseSettings,
  });
  assert.equal(validAfterCooldown.valid, true);
});

test('PAT-04 & SOP-001: blocks cross-branch patient booking within 4-hour gap', () => {
  const deviceB: Device = { ...device1, id: 'dev-bdg-1', branchId: 'br-bdg', deviceCode: 'DEV-BDG-01' };

  const violatesGap = validateBookingRequest({
    branch: branchB,
    device: deviceB,
    patientId: 'pat-1', // already ends at 08:00 in Jakarta
    bookingDate: '2026-12-29',
    startTime: '11:00', // only 3 hours after 08:00
    endTime: '12:00',
    existingBookings: [existingBooking],
    prayerBreaks: [],
    settings: baseSettings,
  });
  assert.equal(violatesGap.valid, false);
  assert.equal(violatesGap.errorCode, 'PATIENT_GAP_4H_VIOLATION');
  assert.equal(violatesGap.anomalyCode, 'SOP-001');

  const passesGap = validateBookingRequest({
    branch: branchB,
    device: deviceB,
    patientId: 'pat-1',
    bookingDate: '2026-12-29',
    startTime: '12:00', // exactly 4 hours after 08:00
    endTime: '13:00',
    existingBookings: [existingBooking],
    prayerBreaks: [],
    settings: baseSettings,
  });
  assert.equal(passesGap.valid, true);
});

test('PRD 4.1: rejects booking intersecting branch prayer break', () => {
  const res = validateBookingRequest({
    branch: branchA,
    device: device1,
    patientId: 'pat-2',
    bookingDate: '2026-12-29',
    startTime: '11:30',
    endTime: '12:30',
    existingBookings: [],
    prayerBreaks,
    settings: baseSettings,
  });
  assert.equal(res.valid, false);
  assert.equal(res.errorCode, 'PRAYER_BREAK_CONFLICT');
});

test('PRD 4.4 & OPS-004: blocks device at or above 21,000 accumulated hours', () => {
  const maxedDevice: Device = { ...device1, accumulatedHours: 21000 };
  assert.equal(getRemainingDeviceHours(maxedDevice), 0);
  const res = validateBookingRequest({
    branch: branchA,
    device: maxedDevice,
    patientId: 'pat-2',
    bookingDate: '2026-12-29',
    startTime: '09:40',
    endTime: '10:40',
    existingBookings: [],
    prayerBreaks: [],
    settings: baseSettings,
  });
  assert.equal(res.valid, false);
  assert.equal(res.errorCode, 'DEVICE_CAPACITY_EXCEEDED');
  assert.equal(res.anomalyCode, 'OPS-004');
});

test('PAT-05, PAT-06 & SYS-03: QRIS webhook enforces exact price lock and idempotency', () => {
  const pendingBooking: Booking = { ...existingBooking, bookingStatus: 'PENDING_PAYMENT', paymentStatus: 'PENDING' };

  const partialAttempt = verifyQrisWebhook({
    idempotencyKey: 'wh-1',
    booking: pendingBooking,
    receivedAmount: 100000,
    signatureValid: true,
    existingTransactions: [],
    nowIso: '2026-12-29T01:00:00Z',
  });
  assert.equal(partialAttempt.accepted, false);

  const validFirst = verifyQrisWebhook({
    idempotencyKey: 'wh-2',
    booking: pendingBooking,
    receivedAmount: 250000,
    signatureValid: true,
    existingTransactions: [],
    nowIso: '2026-12-29T01:00:00Z',
  });
  assert.equal(validFirst.accepted, true);
  assert.equal(validFirst.duplicate, false);
  assert.ok(validFirst.transaction);

  const duplicateSecond = verifyQrisWebhook({
    idempotencyKey: 'wh-2',
    booking: pendingBooking,
    receivedAmount: 250000,
    signatureValid: true,
    existingTransactions: [validFirst.transaction!],
    nowIso: '2026-12-29T01:01:00Z',
  });
  assert.equal(duplicateSecond.accepted, true);
  assert.equal(duplicateSecond.duplicate, true);
});

test('PAT-07: branch closure grants 2x compensation credits per affected booking', () => {
  const result = processBranchClosureCompensation({
    branchId: 'br-jkt',
    closureDate: '2026-12-29',
    reason: 'Pemeliharaan kelistrikan mendadak',
    bookings: [existingBooking],
    validityDays: 30,
    nowIso: '2026-12-29T02:00:00Z',
  });
  assert.equal(result.affectedBookingIds.length, 1);
  assert.equal(result.newCredits.length, 1);
  assert.equal(result.newCredits[0].totalSessions, 2);
  assert.equal(result.updatedBookings[0].bookingStatus, 'COMPENSATION_GRANTED');
});

test('OWN-03, OWN-04, OWN-07 & STF-02: Option B amortization excludes CENTRAL GCP & calculates exact Payroll Pool', () => {
  const expenses: Expense[] = [
    {
      id: 'exp-1',
      branchId: 'br-jkt',
      scope: 'BRANCH',
      expenseCategory: 'PLN',
      description: 'Listrik Bulanan',
      amount: 900000,
      expenseDate: '2026-12-01',
      amortizationStart: '2026-12-01',
      amortizationEnd: '2026-12-30',
      amortizationDays: 30,
      approvalStatus: 'APPROVED',
      evidenceRef: 'INV-PLN-12',
      createdByStaffId: 'stf-1',
      approvedByStaffId: 'stf-owner',
      createdAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'exp-2',
      branchId: 'br-jkt',
      scope: 'BRANCH',
      expenseCategory: 'PDAM',
      description: 'Air PDAM',
      amount: 300000,
      expenseDate: '2026-12-01',
      amortizationStart: '2026-12-01',
      amortizationEnd: '2026-12-30',
      amortizationDays: 30,
      approvalStatus: 'APPROVED',
      evidenceRef: 'INV-PDAM-12',
      createdByStaffId: 'stf-1',
      approvedByStaffId: 'stf-owner',
      createdAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'exp-3',
      branchId: 'br-jkt',
      scope: 'BRANCH',
      expenseCategory: 'GALON',
      description: 'Air Minum Galon',
      amount: 150000,
      expenseDate: '2026-12-01',
      amortizationStart: '2026-12-01',
      amortizationEnd: '2026-12-30',
      amortizationDays: 30,
      approvalStatus: 'APPROVED',
      evidenceRef: 'INV-GAL-12',
      createdByStaffId: 'stf-1',
      approvedByStaffId: 'stf-owner',
      createdAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'exp-gcp',
      branchId: null,
      scope: 'CENTRAL',
      expenseCategory: 'GCP',
      description: 'Google Cloud Platform Billing',
      amount: 3000000,
      expenseDate: '2026-12-01',
      amortizationStart: '2026-12-01',
      amortizationEnd: '2026-12-30',
      amortizationDays: 30,
      approvalStatus: 'APPROVED',
      evidenceRef: 'GCP-DEC-2026',
      createdByStaffId: 'stf-owner',
      approvedByStaffId: 'stf-owner',
      createdAt: '2026-12-01T00:00:00Z',
    },
  ];

  // PRD 8.1 exact numbers: (900.000 + 300.000 + 150.000) / 30 = 45.000/day, GCP excluded!
  const amort = calculateDailyBranchAmortization(expenses, 'br-jkt', '2026-12-29');
  assert.equal(amort.totalDailyAmortization, 45000);

  // Completed paid bookings totaling Rp2.000.000 + 1 compensation booking (Rp0, must NOT add revenue)
  const completedBookings: Booking[] = [
    ...Array.from({ length: 8 }, (_, idx) => ({
      ...existingBooking,
      id: `bk-c-${idx}`,
      bookingStatus: 'COMPLETED' as const,
      paymentStatus: 'PAID' as const,
      priceLocked: 250000,
    })),
    {
      ...existingBooking,
      id: 'bk-comp',
      bookingStatus: 'COMPLETED' as const,
      paymentMethod: 'COMPENSATION_CREDIT' as const,
      paymentStatus: 'COMPENSATION' as const,
      priceLocked: 0,
    },
  ];

  const staffList: Staff[] = [
    { id: 'stf-owner', userId: 'u-o', fullName: 'Hendra Wijaya', staffCode: 'OWN-01', staffRole: 'OWNER', branchId: 'br-jkt', assignedBranchIds: ['br-jkt'], employmentStatus: 'ACTIVE', createdAt: '' },
    { id: 'stf-1', userId: 'u-1', fullName: 'Siti Rahma', staffCode: 'EMP-01', staffRole: 'EMPLOYEE', branchId: 'br-jkt', assignedBranchIds: ['br-jkt'], employmentStatus: 'ACTIVE', createdAt: '' },
    { id: 'stf-2', userId: 'u-2', fullName: 'Budi Santoso', staffCode: 'EMP-02', staffRole: 'EMPLOYEE', branchId: 'br-jkt', assignedBranchIds: ['br-jkt'], employmentStatus: 'ACTIVE', createdAt: '' },
    { id: 'stf-3', userId: 'u-3', fullName: 'Dewi Lestari', staffCode: 'EMP-03', staffRole: 'EMPLOYEE', branchId: 'br-jkt', assignedBranchIds: ['br-jkt'], employmentStatus: 'ACTIVE', createdAt: '' },
    { id: 'stf-4', userId: 'u-4', fullName: 'Rizky Pratama', staffCode: 'EMP-04', staffRole: 'EMPLOYEE', branchId: 'br-jkt', assignedBranchIds: ['br-jkt'], employmentStatus: 'ACTIVE', createdAt: '' },
  ];

  const attendance: AttendanceLog[] = [
    { id: 'att-1', branchId: 'br-jkt', staffId: 'stf-1', date: '2026-12-29', checkedInAt: '2026-12-29T00:00:00Z', barcodeToken: 'BC-1', isHoliday: false, eligibleForPayroll: true },
    { id: 'att-2', branchId: 'br-jkt', staffId: 'stf-2', date: '2026-12-29', checkedInAt: '2026-12-29T00:00:00Z', barcodeToken: 'BC-2', isHoliday: false, eligibleForPayroll: true },
    { id: 'att-3', branchId: 'br-jkt', staffId: 'stf-3', date: '2026-12-29', checkedInAt: '2026-12-29T00:00:00Z', barcodeToken: 'BC-3', isHoliday: false, eligibleForPayroll: true },
    { id: 'att-4', branchId: 'br-jkt', staffId: 'stf-4', date: '2026-12-29', checkedInAt: '2026-12-29T00:00:00Z', barcodeToken: 'BC-4', isHoliday: false, eligibleForPayroll: true },
    // Holiday scan must NOT count (STF-02)
    { id: 'att-hol', branchId: 'br-jkt', staffId: 'stf-5', date: '2026-12-29', checkedInAt: '2026-12-29T00:00:00Z', barcodeToken: 'BC-5', isHoliday: true, eligibleForPayroll: false },
  ];

  const pool = calculateDailyPayrollPool({
    branch: branchA,
    payrollDate: '2026-12-29',
    bookings: completedBookings,
    expenses,
    attendanceLogs: attendance,
    staff: staffList,
    nowIso: '2026-12-29T09:00:00Z',
  });

  // 2,000,000 - 45,000 = 1,955,000; divided by (4 staff + 1 owner = 5) = 391,000
  assert.equal(pool.completedRevenue, 2000000);
  assert.equal(pool.amortizationTotal, 45000);
  assert.equal(pool.distributablePool, 1955000);
  assert.equal(pool.eligibleStaffCount, 4);
  assert.equal(pool.ownerShareCount, 1);
  assert.equal(pool.perShareAmount, 391000);
  assert.equal(pool.payrollStatus, 'LOCKED');

  const net = calculateNetOwnerProfit({ payrollPools: [pool], expenses });
  assert.equal(net.totalBranchOwnerShares, 391000);
  assert.equal(net.centralExpensesTotal, 3000000);
  assert.equal(net.netOwnerProfit, 391000 - 3000000);
});

test('STF-08 & STF-10: Cash excess calculation and exact single-payment Top-Up QRIS settlement', () => {
  assert.equal(calculateCashExcess(750000, 500000), 250000);

  const ticket: TopUpRequest = {
    id: 'top-1',
    staffId: 'stf-1',
    staffName: 'Siti Rahma',
    branchId: 'br-jkt',
    ticketNumber: 'TOP-JKT-001',
    amount: 250000,
    qrisReference: 'QRIS-TOP-001',
    status: 'QRIS_ISSUED',
    paymentVerifiedAt: null,
    createdAt: '2026-12-29T05:00:00Z',
  };

  const partial = verifyTopUpQrisSettlement({
    ticket,
    receivedAmount: 100000,
    webhookSignatureValid: true,
    nowIso: '2026-12-29T06:00:00Z',
  });
  assert.equal(partial.success, false);
  assert.equal(partial.updatedTicket.status, 'REVIEW_REQUIRED');

  const exact = verifyTopUpQrisSettlement({
    ticket,
    receivedAmount: 250000,
    webhookSignatureValid: true,
    nowIso: '2026-12-29T06:05:00Z',
  });
  assert.equal(exact.success, true);
  assert.equal(exact.updatedTicket.status, 'CHAT_ACKNOWLEDGED');
  assert.equal(exact.acknowledgementMessage, 'Terimakasih atas kerjasamanya Siti Rahma.');

  const replay = verifyTopUpQrisSettlement({
    ticket: exact.updatedTicket,
    receivedAmount: 250000,
    webhookSignatureValid: true,
    nowIso: '2026-12-29T06:06:00Z',
  });
  assert.equal(replay.success, false);
});

test('OWN-06 & SYS-09: critical anomaly triggers Auto-Pause payroll only and single System Card without PII', () => {
  assert.equal(
    sanitizeAnomalyMessage('Kontak 081234567890 email test@mail.com'),
    'Kontak [REDACTED] email [REDACTED]'
  );

  const first = triggerAnomalyAndAutoPause({
    branch: branchA,
    code: 'OPS-003',
    sourceEntity: 'device',
    sourceId: 'dev-001',
    description: 'Percobaan pakai DEV-JKT-01 sebelum cooldown 20 menit selesai.',
    evidence: { deviceCode: 'DEV-JKT-01', remainingCooldownMin: 12 },
    rules: DEFAULT_ANOMALY_RULES,
    existingCards: [],
    nowIso: '2026-12-29T03:00:00Z',
  });

  assert.equal(first.updatedBranch.payrollStatus, 'AUTO_PAUSE');
  assert.equal(first.updatedBranch.operationalStatus, 'ACTIVE'); // operational never auto-killed!
  assert.equal(first.updatedCards.length, 1);

  const second = triggerAnomalyAndAutoPause({
    branch: first.updatedBranch,
    code: 'FIN-004',
    sourceEntity: 'staff',
    sourceId: 'stf-1',
    description: 'Kelebihan kas berulang belum dilunasi.',
    evidence: { staffCode: 'EMP-01', excessRupiah: 250000 },
    rules: DEFAULT_ANOMALY_RULES,
    existingCards: first.updatedCards,
    nowIso: '2026-12-29T03:15:00Z',
  });

  // Still ONE System Card per branch incident, with appended finding!
  assert.equal(second.updatedCards.length, 1);
  assert.equal(second.updatedCards[0].anomalyIds.length, 2);
});

test('STF-05, SYS-10 & PAT-09: server-timestamp timer resilience, cooldown calculation, and circular merge guard', () => {
  const startedAt = '2026-12-29T01:00:00Z';
  const nowMs = Date.parse('2026-12-29T01:42:18Z');
  assert.equal(computeElapsedSeconds(startedAt, nowMs), 42 * 60 + 18);

  const session: DeviceSession = {
    id: 'ses-1',
    bookingId: 'bk-1',
    branchId: 'br-jkt',
    deviceId: 'dev-001',
    patientId: 'pat-1',
    staffId: 'stf-1',
    startedAt,
    endedAt: null,
    plannedDurationMinutes: 60,
    actualDurationMinutes: null,
    overrideReason: null,
    status: 'IN_USE',
  };

  const stopped = evaluateSessionStop({
    session,
    device: device1,
    settings: baseSettings,
    nowIso: '2026-12-29T02:00:00Z', // exactly 60 mins
  });
  assert.equal(stopped.exceededTolerance, false);
  assert.equal(stopped.updatedDevice.liveState, 'COOLDOWN');
  assert.equal(stopped.updatedDevice.accumulatedHours, 14201);
  assert.equal(
    computeCooldownRemainingSeconds(
      stopped.updatedDevice.lastSessionEnd,
      20,
      Date.parse('2026-12-29T02:05:00Z')
    ),
    15 * 60
  );

  // Dynamic Pricing Advisory stays DRAFT (OWN-08/09)
  const draft = generatePricingAdvisoryDraft({
    branch: branchA,
    utilizationRatePct: 90,
    nowIso: '2026-12-29T09:00:00Z',
  });
  assert.equal(draft.status, 'DRAFT');
  assert.equal(draft.suggestedPrice, 275000);

  // Circular patient merge blocked
  const patients: Patient[] = [
    { id: 'p-walkin', userId: null, fullName: 'Bapak Agus', phone: '08111', primaryBranchId: 'br-jkt', identityStatus: 'UNVERIFIED', mergedIntoPatientId: null, referralCode: 'REF-1', validReferralCount: 0, createdAt: '' },
    { id: 'p-acc', userId: 'u-p1', fullName: 'Agus Setiawan', phone: '08111', primaryBranchId: 'br-jkt', identityStatus: 'VERIFIED', mergedIntoPatientId: null, referralCode: 'REF-2', validReferralCount: 5, createdAt: '' },
  ];
  assert.equal(validatePatientMerge(patients, 'p-walkin', 'p-walkin').allowed, false);
  assert.equal(validatePatientMerge(patients, 'p-walkin', 'p-acc').allowed, true);

  const merged = executePatientMerge({
    patients,
    bookings: [{ ...existingBooking, patientId: 'p-walkin' }],
    credits: [],
    sourceWalkInId: 'p-walkin',
    targetPrimaryId: 'p-acc',
  });
  assert.equal(merged.transferredBookingsCount, 1);
  assert.equal(merged.patients[0].identityStatus, 'MERGED');
  assert.equal(merged.patients[0].mergedIntoPatientId, 'p-acc');
  assert.equal(merged.bookings[0].patientId, 'p-acc');
});
