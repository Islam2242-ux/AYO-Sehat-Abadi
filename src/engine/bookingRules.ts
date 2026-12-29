import type {
  Booking,
  Branch,
  CompensationCredit,
  Device,
  PaymentTransaction,
  PrayerBreak,
  SystemSettings,
} from '../types/clinic';

export interface SlotCandidate {
  startTime: string;
  endTime: string;
  available: boolean;
  reasonCode:
    | 'AVAILABLE'
    | 'PRAYER_BREAK'
    | 'SLOT_CONFLICT'
    | 'DEVICE_COOLDOWN'
    | 'DEVICE_BLOCKED'
    | 'PATIENT_GAP_4H'
    | 'OUTSIDE_HOURS'
    | 'BRANCH_CLOSED';
  reasonMessage: string;
}

export interface BookingValidationResult {
  valid: boolean;
  errorCode?:
    | 'BRANCH_CLOSED'
    | 'OUTSIDE_OPERATIONAL_HOURS'
    | 'PRAYER_BREAK_CONFLICT'
    | 'SLOT_CONFLICT'
    | 'DEVICE_COOLDOWN_VIOLATION'
    | 'DEVICE_CAPACITY_EXCEEDED'
    | 'PATIENT_GAP_4H_VIOLATION';
  message: string;
  anomalyCode?: 'OPS-003' | 'OPS-004' | 'SOP-001';
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function toDateTimeMs(dateYmd: string, hhmm: string): number {
  return Date.parse(`${dateYmd}T${hhmm}:00Z`);
}

export function intervalsOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function getRemainingDeviceHours(device: Device): number {
  return Math.max(0, Number((device.maximumHours - device.accumulatedHours).toFixed(2)));
}

export function isDeviceBlockedByCapacity(device: Device): boolean {
  return (
    device.deviceStatus !== 'ACTIVE' || device.accumulatedHours >= device.maximumHours
  );
}

export function validateBookingRequest(params: {
  branch: Branch;
  device: Device;
  patientId: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  existingBookings: Booking[];
  prayerBreaks: PrayerBreak[];
  settings: SystemSettings;
  nowIso?: string;
}): BookingValidationResult {
  const {
    branch,
    device,
    patientId,
    bookingDate,
    startTime,
    endTime,
    existingBookings,
    prayerBreaks,
    settings,
  } = params;

  if (branch.operationalStatus !== 'ACTIVE') {
    return {
      valid: false,
      errorCode: 'BRANCH_CLOSED',
      message: `${branch.branchName} sedang ditutup operasional.`,
    };
  }

  // Device capacity check (PRD 4.4)
  if (isDeviceBlockedByCapacity(device)) {
    return {
      valid: false,
      errorCode: 'DEVICE_CAPACITY_EXCEEDED',
      anomalyCode: 'OPS-004',
      message: `Alat ${device.deviceCode} tidak dapat digunakan (status ${device.deviceStatus}, jam terbang ${device.accumulatedHours.toLocaleString('id-ID')}/${device.maximumHours.toLocaleString('id-ID')} jam).`,
    };
  }

  const startMin = timeToMinutes(startTime);
  const endMin = timeToMinutes(endTime);
  const openMin = timeToMinutes(branch.openingTime);
  const closeMin = timeToMinutes(branch.closingTime);

  if (startMin < openMin || endMin > closeMin || endMin <= startMin) {
    return {
      valid: false,
      errorCode: 'OUTSIDE_OPERATIONAL_HOURS',
      message: `Slot ${startTime}–${endTime} di luar jam operasional cabang (${branch.openingTime}–${branch.closingTime}).`,
    };
  }

  // Prayer break check (PRD 4.1: BookingInterval ∩ PrayerInterval = ∅)
  const branchPrayers = prayerBreaks.filter(
    (pb) => pb.branchId === branch.id && pb.date === bookingDate
  );
  for (const pb of branchPrayers) {
    const pStart = timeToMinutes(pb.startTime);
    const pEnd = timeToMinutes(pb.endTime);
    if (intervalsOverlap(startMin, endMin, pStart, pEnd)) {
      return {
        valid: false,
        errorCode: 'PRAYER_BREAK_CONFLICT',
        message: `Slot beririsan dengan jadwal istirahat sholat ${pb.label} (${pb.startTime}–${pb.endTime}).`,
      };
    }
  }

  // Active bookings occupying slots (non-expired, non-affected, non-no-show)
  const lockingStatuses = new Set([
    'RESERVED',
    'PENDING_PAYMENT',
    'CONFIRMED',
    'IN_PROGRESS',
    'COMPLETED',
  ]);

  const cooldownMin = settings.deviceCooldownMinutes; // 20 menit

  // Same-device conflict & 20-minute cooldown (PRD 4.1: NextAvailable = SessionEnd + 20 menit)
  const deviceBookings = existingBookings.filter(
    (b) =>
      b.deviceId === device.id &&
      b.bookingDate === bookingDate &&
      lockingStatuses.has(b.bookingStatus)
  );

  for (const b of deviceBookings) {
    const bStart = timeToMinutes(b.startTime);
    const bEnd = timeToMinutes(b.endTime);

    if (intervalsOverlap(startMin, endMin, bStart, bEnd)) {
      return {
        valid: false,
        errorCode: 'SLOT_CONFLICT',
        message: `Slot bentrok dengan booking ${b.bookingCode} (${b.startTime}–${b.endTime}) pada alat ${device.deviceCode}.`,
      };
    }

    // Check cooldown after existing session or before existing session
    const nextAllowedAfterB = bEnd + cooldownMin;
    const nextAllowedAfterNew = endMin + cooldownMin;

    if (startMin >= bEnd && startMin < nextAllowedAfterB) {
      return {
        valid: false,
        errorCode: 'DEVICE_COOLDOWN_VIOLATION',
        anomalyCode: 'OPS-003',
        message: `Alat ${device.deviceCode} masih dalam cooldown ${cooldownMin} menit setelah sesi ${b.startTime}–${b.endTime}. Tersedia mulai ${minutesToTime(nextAllowedAfterB)}.`,
      };
    }

    if (bStart >= endMin && bStart < nextAllowedAfterNew) {
      return {
        valid: false,
        errorCode: 'DEVICE_COOLDOWN_VIOLATION',
        anomalyCode: 'OPS-003',
        message: `Sesi ini tidak menyisakan cooldown ${cooldownMin} menit sebelum booking ${b.bookingCode} (${b.startTime}).`,
      };
    }
  }

  // Also check live device cooldown from lastSessionEnd if booking is for today and near now
  if (device.liveState === 'COOLDOWN' && device.lastSessionEnd && params.nowIso) {
    const lastEndMs = Date.parse(device.lastSessionEnd);
    const nowMs = Date.parse(params.nowIso);
    const cooldownUntilMs = lastEndMs + cooldownMin * 60 * 1000;
    const requestedStartMs = toDateTimeMs(bookingDate, startTime);
    if (nowMs < cooldownUntilMs && requestedStartMs < cooldownUntilMs) {
      return {
        valid: false,
        errorCode: 'DEVICE_COOLDOWN_VIOLATION',
        anomalyCode: 'OPS-003',
        message: `Alat ${device.deviceCode} sedang dalam masa cooldown 20 menit aktif.`,
      };
    }
  }

  // Cross-branch patient 4-hour SOP gap check (PRD 4.1: NextPatientSession >= PreviousSessionEnd + 4 jam)
  const gapMs = settings.patientGapHours * 60 * 60 * 1000;
  const reqStartMs = toDateTimeMs(bookingDate, startTime);
  const reqEndMs = toDateTimeMs(bookingDate, endTime);

  const patientBookings = existingBookings.filter(
    (b) => b.patientId === patientId && lockingStatuses.has(b.bookingStatus)
  );

  for (const b of patientBookings) {
    const bStartMs = toDateTimeMs(b.bookingDate, b.startTime);
    const bEndMs = toDateTimeMs(b.bookingDate, b.endTime);

    if (intervalsOverlap(reqStartMs, reqEndMs, bStartMs, bEndMs)) {
      return {
        valid: false,
        errorCode: 'PATIENT_GAP_4H_VIOLATION',
        anomalyCode: 'SOP-001',
        message: `Pasien sudah memiliki sesi aktif (${b.bookingDate} ${b.startTime}–${b.endTime}) di jadwal yang sama.`,
      };
    }

    // If requested slot is after existing booking, gap from previous end must be >= 4 hours
    if (reqStartMs >= bEndMs && reqStartMs - bEndMs < gapMs) {
      const nextEligibleTime = minutesToTime(
        timeToMinutes(b.endTime) + settings.patientGapHours * 60
      );
      return {
        valid: false,
        errorCode: 'PATIENT_GAP_4H_VIOLATION',
        anomalyCode: 'SOP-001',
        message: `Melanggar SOP jeda minimal ${settings.patientGapHours} jam lintas cabang. Sesi sebelumnya selesai ${b.endTime} (${b.bookingDate}); sesi berikutnya paling awal ${nextEligibleTime}.`,
      };
    }

    // If requested slot is before an existing future booking, gap from requested end to existing start must be >= 4 hours
    if (bStartMs >= reqEndMs && bStartMs - reqEndMs < gapMs) {
      return {
        valid: false,
        errorCode: 'PATIENT_GAP_4H_VIOLATION',
        anomalyCode: 'SOP-001',
        message: `Melanggar SOP jeda minimal ${settings.patientGapHours} jam sebelum jadwal pasien berikutnya (${b.bookingDate} ${b.startTime}).`,
      };
    }
  }

  return {
    valid: true,
    message: 'Slot tersedia dan lolos seluruh validasi SOP.',
  };
}

/**
 * Generates standard therapy slots between opening_time and closing_time
 * stepping by sessionDuration + cooldown (e.g., 07:00, 08:20, 09:40, 11:00, 12:20, 13:40, 15:00)
 * while also accounting for prayer breaks so staff and patients see exact availability.
 */
export function generateBranchSlots(params: {
  branch: Branch;
  device: Device;
  patientId: string | null;
  bookingDate: string;
  existingBookings: Booking[];
  prayerBreaks: PrayerBreak[];
  settings: SystemSettings;
}): SlotCandidate[] {
  const { branch, device, patientId, bookingDate, existingBookings, prayerBreaks, settings } = params;
  const openMin = timeToMinutes(branch.openingTime);
  const closeMin = timeToMinutes(branch.closingTime);
  const duration = branch.sessionDurationMinutes || 60;
  const step = duration + settings.deviceCooldownMinutes; // 80 minutes (60m session + 20m cooldown)

  const candidates: SlotCandidate[] = [];
  for (let start = openMin; start + duration <= closeMin; start += step) {
    const startTime = minutesToTime(start);
    const endTime = minutesToTime(start + duration);

    const validation = validateBookingRequest({
      branch,
      device,
      patientId: patientId ?? '__NONE__',
      bookingDate,
      startTime,
      endTime,
      existingBookings,
      prayerBreaks,
      settings,
    });

    let reasonCode: SlotCandidate['reasonCode'] = 'AVAILABLE';
    if (!validation.valid) {
      switch (validation.errorCode) {
        case 'PRAYER_BREAK_CONFLICT':
          reasonCode = 'PRAYER_BREAK';
          break;
        case 'SLOT_CONFLICT':
          reasonCode = 'SLOT_CONFLICT';
          break;
        case 'DEVICE_COOLDOWN_VIOLATION':
          reasonCode = 'DEVICE_COOLDOWN';
          break;
        case 'DEVICE_CAPACITY_EXCEEDED':
          reasonCode = 'DEVICE_BLOCKED';
          break;
        case 'PATIENT_GAP_4H_VIOLATION':
          reasonCode = 'PATIENT_GAP_4H';
          break;
        case 'BRANCH_CLOSED':
          reasonCode = 'BRANCH_CLOSED';
          break;
        default:
          reasonCode = 'OUTSIDE_HOURS';
      }
    }

    candidates.push({
      startTime,
      endTime,
      available: validation.valid,
      reasonCode,
      reasonMessage: validation.message,
    });
  }

  return candidates;
}

/**
 * Clinic Closure Compensation Engine (PRD 4.2):
 * Marks CONFIRMED bookings for the branch/date as COMPENSATION_GRANTED
 * and creates 2x replacement session credits per affected booking.
 */
export function processBranchClosureCompensation(params: {
  branchId: string;
  closureDate: string;
  reason: string;
  bookings: Booking[];
  validityDays: number;
  nowIso: string;
}): {
  affectedBookingIds: string[];
  updatedBookings: Booking[];
  newCredits: CompensationCredit[];
} {
  const affectedBookingIds: string[] = [];
  const newCredits: CompensationCredit[] = [];
  const expiryDate = new Date(Date.parse(params.nowIso) + params.validityDays * 86400000)
    .toISOString()
    .slice(0, 10);

  const updatedBookings = params.bookings.map((b) => {
    if (
      b.branchId === params.branchId &&
      b.bookingDate === params.closureDate &&
      b.bookingStatus === 'CONFIRMED'
    ) {
      affectedBookingIds.push(b.id);
      newCredits.push({
        id: `comp-${b.id}`,
        patientId: b.patientId,
        branchId: b.branchId,
        sourceBookingId: b.id,
        totalSessions: 2, // CompensationCredit = 2 x OriginalSession
        usedSessions: 0,
        status: 'AVAILABLE',
        reason: params.reason,
        expiresAt: expiryDate,
        createdAt: params.nowIso,
      });
      return {
        ...b,
        bookingStatus: 'COMPENSATION_GRANTED' as const,
      };
    }
    return b;
  });

  return { affectedBookingIds, updatedBookings, newCredits };
}

/**
 * Idempotent QRIS Payment Webhook Verification (PRD 4.3 & SYS-03)
 */
export function verifyQrisWebhook(params: {
  idempotencyKey: string;
  booking: Booking;
  receivedAmount: number;
  signatureValid: boolean;
  existingTransactions: PaymentTransaction[];
  nowIso: string;
}): {
  accepted: boolean;
  duplicate: boolean;
  message: string;
  transaction?: PaymentTransaction;
} {
  const existing = params.existingTransactions.find(
    (t) => t.idempotencyKey === params.idempotencyKey
  );
  if (existing) {
    return {
      accepted: true,
      duplicate: true,
      message: 'Webhook duplikat terdeteksi (idempotent) — tidak membuat transaksi ganda.',
      transaction: existing,
    };
  }

  if (!params.signatureValid) {
    return {
      accepted: false,
      duplicate: false,
      message: 'Signature webhook QRIS tidak valid. Transaksi ditolak.',
    };
  }

  if (!Number.isInteger(params.receivedAmount) || params.receivedAmount !== params.booking.priceLocked) {
    return {
      accepted: false,
      duplicate: false,
      message: `Nominal pembayaran (Rp${params.receivedAmount.toLocaleString('id-ID')}) tidak sesuai harga terkunci (Rp${params.booking.priceLocked.toLocaleString('id-ID')}). Pembayaran parsial tidak diperbolehkan.`,
    };
  }

  const transaction: PaymentTransaction = {
    id: `pay-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    idempotencyKey: params.idempotencyKey,
    bookingId: params.booking.id,
    topupRequestId: null,
    branchId: params.booking.branchId,
    amount: params.booking.priceLocked,
    method: 'QRIS',
    qrisReference: params.booking.qrisReference ?? `QRIS-${params.booking.bookingCode}`,
    webhookSignatureValid: true,
    status: 'PAID',
    verifiedAt: params.nowIso,
    createdAt: params.nowIso,
  };

  return {
    accepted: true,
    duplicate: false,
    message: 'Webhook QRIS terverifikasi. Booking dikonfirmasi.',
    transaction,
  };
}
