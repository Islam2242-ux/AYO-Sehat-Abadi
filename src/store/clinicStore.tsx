import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import type {
  AnomalyCode,
  Booking,
  ClinicState,
  ExpenseCategory,
  ExpenseScope,
  PayrollPool,
  SystemSettings,
  UserRole,
} from '../types/clinic';
import { createInitialSeedState } from '../data/seedData';
import {
  processBranchClosureCompensation,
  validateBookingRequest,
  verifyQrisWebhook,
} from '../engine/bookingRules';
import {
  calculateDailyPayrollPool,
  createCashSettlementRecord,
  formatRupiah,
  generatePricingAdvisoryDraft,
  verifyTopUpQrisSettlement,
} from '../engine/financeEngine';
import { triggerAnomalyAndAutoPause } from '../engine/anomalyEngine';
import { computeCooldownRemainingSeconds, evaluateSessionStop } from '../engine/timerEngine';
import { executePatientMerge, validatePatientMerge } from '../engine/mergeEngine';

const STORAGE_KEY = 'ayo_sehat_abadi_clinic_state_v1';

export interface ActionResult<T = undefined> {
  ok: boolean;
  message: string;
  data?: T;
}

interface ClinicContextValue {
  state: ClinicState;
  activeRole: UserRole;
  setActiveRole: (role: UserRole) => void;
  selectedBranchId: string; // 'ALL' allowed only for OWNER
  setSelectedBranchId: (branchId: string) => void;
  activeStaffId: string;
  activePatientId: string;
  resetDemoData: () => void;

  // Booking & Compensation
  createBooking: (params: {
    branchId: string;
    deviceId: string;
    patientId: string;
    bookingDate: string;
    startTime: string;
    endTime: string;
    bookingType: 'ONLINE' | 'WALK_IN';
    paymentMethod: 'QRIS' | 'CASH' | 'COMPENSATION_CREDIT';
    compensationCreditId?: string;
  }) => ActionResult<Booking>;
  confirmQrisPaymentWebhook: (params: {
    bookingId: string;
    receivedAmount: number;
    idempotencyKey: string;
    signatureValid?: boolean;
  }) => ActionResult;
  closeBranchAndCompensate: (branchId: string, reason: string) => ActionResult;
  reopenBranch: (branchId: string) => ActionResult;

  // Patient & Auto-Merge
  registerWalkInPatient: (params: {
    fullName: string;
    phone: string;
    branchId: string;
  }) => ActionResult<string>;
  submitPatientMergeRequest: (params: {
    sourceWalkInPatientId: string;
    targetAccountPatientId: string;
    branchId: string;
    confirmedVisitDate: string;
    livenessPassed: boolean;
  }) => ActionResult;
  reviewPatientMergeRequest: (requestId: string, approve: boolean) => ActionResult;

  // Operations: Attendance, Timer, Device Maintenance, Prayer Breaks
  scanStaffAttendance: (staffId: string, branchId: string) => ActionResult;
  startTherapySession: (bookingId: string) => ActionResult;
  stopTherapySession: (params: {
    sessionId: string;
    manualOverrideMinutes?: number;
    overrideReason?: string;
  }) => ActionResult;
  logDeviceMaintenance: (params: {
    deviceId: string;
    maintenanceType: 'PREVENTIVE' | 'CORRECTIVE' | 'CALIBRATION' | 'OVERHAUL';
    description: string;
    serviceCost: number;
    restoreActive?: boolean;
  }) => ActionResult;
  addPrayerBreak: (params: {
    branchId: string;
    label: string;
    startTime: string;
    endTime: string;
  }) => ActionResult;

  // Finance: Cash Ledger, Settlements, Expenses, Payroll, Top-Up QRIS
  addCashAdjustment: (params: {
    branchId: string;
    amount: number;
    note: string;
  }) => ActionResult;
  recordCashSettlement: (params: {
    branchId: string;
    staffId: string;
    cashReceived: number;
    cashSettled: number;
    note: string;
  }) => ActionResult;
  createExpense: (params: {
    branchId: string | null;
    scope: ExpenseScope;
    category: ExpenseCategory;
    description: string;
    amount: number;
    amortizationDays: number;
    evidenceRef: string;
  }) => ActionResult;
  updateExpenseApproval: (expenseId: string, status: 'APPROVED' | 'REJECTED') => ActionResult;
  closeDailyPayroll: (branchId: string) => ActionResult<PayrollPool>;
  createTopUpTicket: (params: {
    branchId: string;
    staffId: string;
    amount: number;
  }) => ActionResult;
  verifyTopUpWebhook: (params: {
    ticketId: string;
    receivedAmount: number;
    signatureValid?: boolean;
  }) => ActionResult;

  // Anomaly, Play/Pause, Chat, Pricing Advisory, Settings
  triggerManualAnomalySimulation: (params: {
    branchId: string;
    code: AnomalyCode;
    description: string;
  }) => ActionResult;
  toggleAnomalyRule: (code: AnomalyCode) => void;
  resolveAnomalyEvent: (anomalyId: string, note: string) => ActionResult;
  setBranchPayrollStatus: (
    branchId: string,
    status: 'PLAY' | 'PAUSE',
    reason?: string
  ) => ActionResult;
  sendChatMessage: (branchId: string, message: string) => ActionResult;
  generatePriceAdvisory: (branchId: string) => ActionResult;
  reviewPriceAdvisory: (advisoryId: string, approve: boolean) => ActionResult;
  updateSystemSettings: (patch: Partial<SystemSettings>) => ActionResult;
}

const ClinicContext = createContext<ClinicContextValue | null>(null);

function loadPersistedState(): ClinicState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ClinicState;
      if (parsed && Array.isArray(parsed.branches) && parsed.branches.length > 0) {
        return parsed;
      }
    }
  } catch {
    // fallback to clean seed state
  }
  return createInitialSeedState();
}

export const ClinicProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<ClinicState>(() => loadPersistedState());
  const [activeRole, setActiveRoleState] = useState<UserRole>('OWNER');
  const [selectedBranchId, setSelectedBranchIdState] = useState<string>('ALL');

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage quota errors
    }
  }, [state]);

  // Periodically check if any COOLDOWN device has finished its 20-minute cooldown
  useEffect(() => {
    const timer = window.setInterval(() => {
      setState((prev) => {
        let changed = false;
        const nextDevices = prev.devices.map((d) => {
          if (d.liveState === 'COOLDOWN' && d.lastSessionEnd) {
            const rem = computeCooldownRemainingSeconds(
              d.lastSessionEnd,
              prev.settings.deviceCooldownMinutes
            );
            if (rem <= 0) {
              changed = true;
              return { ...d, liveState: 'AVAILABLE' as const };
            }
          }
          return d;
        });
        return changed ? { ...prev, devices: nextDevices } : prev;
      });
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  const setActiveRole = useCallback((role: UserRole) => {
    setActiveRoleState(role);
    // Enforce strict branch scoping for Admin & Employee (OWN-02 / SYS-02)
    if (role === 'ADMIN' || role === 'EMPLOYEE') {
      setSelectedBranchIdState('br-jkt');
    } else if (role === 'OWNER') {
      setSelectedBranchIdState('ALL');
    }
  }, []);

  const setSelectedBranchId = useCallback(
    (branchId: string) => {
      // Admin & Employee are locked to their assigned branch (br-jkt)
      if (activeRole === 'ADMIN' || activeRole === 'EMPLOYEE') {
        setSelectedBranchIdState('br-jkt');
        return;
      }
      setSelectedBranchIdState(branchId);
    },
    [activeRole]
  );

  const activeStaffId =
    activeRole === 'OWNER'
      ? 'stf-owner'
      : activeRole === 'ADMIN'
      ? 'stf-admin-jkt'
      : 'stf-emp-1';

  const activePatientId = 'pat-1';

  const getActorInfo = useCallback(() => {
    if (activeRole === 'OWNER') {
      return { id: 'usr-owner', name: 'dr. Hendra Wijaya', role: 'OWNER' as const };
    }
    if (activeRole === 'ADMIN') {
      return { id: 'usr-admin-jkt', name: 'Rina Kusuma', role: 'ADMIN' as const };
    }
    if (activeRole === 'EMPLOYEE') {
      return { id: 'usr-emp-1', name: 'Siti Rahma', role: 'EMPLOYEE' as const };
    }
    return { id: 'usr-pat-1', name: 'Agus Setiawan', role: 'PATIENT' as const };
  }, [activeRole]);

  const resetDemoData = useCallback(() => {
    const fresh = createInitialSeedState();
    setState(fresh);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
  }, []);

  const createBooking: ClinicContextValue['createBooking'] = useCallback(
    (params) => {
      const branch = state.branches.find((b) => b.id === params.branchId);
      const device = state.devices.find((d) => d.id === params.deviceId);
      if (!branch || !device) {
        return { ok: false, message: 'Cabang atau perangkat terapi tidak ditemukan.' };
      }

      const nowIso = new Date().toISOString();
      const validation = validateBookingRequest({
        branch,
        device,
        patientId: params.patientId,
        bookingDate: params.bookingDate,
        startTime: params.startTime,
        endTime: params.endTime,
        existingBookings: state.bookings,
        prayerBreaks: state.prayerBreaks,
        settings: state.settings,
        nowIso,
      });

      if (!validation.valid) {
        // Log SOP/device violation attempt in audit & anomaly if applicable (without patient PII)
        if (validation.anomalyCode) {
          const actor = getActorInfo();
          setState((prev) => {
            const targetBranch = prev.branches.find((b) => b.id === params.branchId)!;
            const anom = triggerAnomalyAndAutoPause({
              branch: targetBranch,
              code: validation.anomalyCode!,
              sourceEntity: 'booking_validation',
              sourceId: params.deviceId,
              description:
                validation.anomalyCode === 'SOP-001'
                  ? `Percobaan booking diblokir karena melanggar jeda pasien ${prev.settings.patientGapHours} jam lintas cabang.`
                  : `Percobaan booking diblokir pada alat ${device.deviceCode}: ${validation.errorCode}.`,
              evidence: {
                branchCode: targetBranch.branchCode,
                deviceCode: device.deviceCode,
                errorCode: validation.errorCode ?? 'BLOCKED',
              },
              rules: prev.anomalyRules,
              existingCards: prev.systemCards,
              nowIso,
            });
            return {
              ...prev,
              // Note: SOP-001 is blocked at booking time, so we record the event & audit log cleanly
              anomalyEvents: anom.event ? [anom.event, ...prev.anomalyEvents] : prev.anomalyEvents,
              auditLogs: [
                {
                  id: `aud-${Date.now()}`,
                  branchId: params.branchId,
                  actorUserId: actor.id,
                  actorName: actor.name,
                  actorRole: actor.role,
                  action: `BOOKING_BLOCKED_${validation.errorCode}`,
                  entityType: 'booking',
                  entityId: params.deviceId,
                  oldValues: null,
                  newValues: { date: params.bookingDate, startTime: params.startTime },
                  createdAt: nowIso,
                },
                ...prev.auditLogs,
              ],
            };
          });
        }
        return { ok: false, message: validation.message };
      }

      // Check compensation credit if redeeming
      if (params.paymentMethod === 'COMPENSATION_CREDIT') {
        const credit = state.compensationCredits.find(
          (c) =>
            c.id === params.compensationCreditId &&
            c.patientId === params.patientId &&
            c.usedSessions < c.totalSessions &&
            c.status !== 'EXPIRED'
        );
        if (!credit) {
          return { ok: false, message: 'Saldo hak kompensasi tidak tersedia atau sudah habis.' };
        }
      }

      const seq = String(state.bookings.length + 1).padStart(4, '0');
      const bookingCode = `ASA-${branch.branchCode.split('-')[0]}-${seq}`;
      const isCompensation = params.paymentMethod === 'COMPENSATION_CREDIT';
      const isCashWalkIn = params.bookingType === 'WALK_IN' && params.paymentMethod === 'CASH';
      const priceLocked = isCompensation ? 0 : Math.trunc(branch.sessionPriceRupiah);

      const newBooking: Booking = {
        id: `bk-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        bookingCode,
        branchId: branch.id,
        patientId: params.patientId,
        deviceId: device.id,
        bookingDate: params.bookingDate,
        startTime: params.startTime,
        endTime: params.endTime,
        bookingType: params.bookingType,
        paymentMethod: params.paymentMethod,
        paymentStatus: isCompensation ? 'COMPENSATION' : isCashWalkIn ? 'PAID' : 'PENDING',
        bookingStatus: isCompensation || isCashWalkIn ? 'CONFIRMED' : 'PENDING_PAYMENT',
        priceLocked,
        compensationParentId: isCompensation ? params.compensationCreditId ?? null : null,
        compensationCreditId: isCompensation ? params.compensationCreditId ?? null : null,
        createdByStaffId: params.bookingType === 'WALK_IN' ? activeStaffId : null,
        paymentIntentId: params.paymentMethod === 'QRIS' ? `pi-${Date.now()}` : null,
        qrisReference: params.paymentMethod === 'QRIS' ? `QRIS-${bookingCode}` : null,
        createdAt: nowIso,
      };

      const actor = getActorInfo();
      setState((prev) => {
        const nextCredits = isCompensation
          ? prev.compensationCredits.map((c) => {
              if (c.id !== params.compensationCreditId) return c;
              const nextUsed = c.usedSessions + 1;
              return {
                ...c,
                usedSessions: nextUsed,
                status: nextUsed >= c.totalSessions ? ('USED' as const) : ('PARTIAL' as const),
              };
            })
          : prev.compensationCredits;

        const nextCashLedger = isCashWalkIn
          ? [
              {
                id: `cl-${Date.now()}`,
                branchId: branch.id,
                bookingId: newBooking.id,
                transactionType: 'CASH_IN' as const,
                paymentChannel: 'CASH' as const,
                amount: priceLocked,
                recordedByStaffId: activeStaffId,
                cashSessionId: `cs-${branch.branchCode}-${prev.currentDate}`,
                referenceNumber: `CSH-${bookingCode}`,
                note: `Walk-in tunai ${bookingCode}`,
                createdAt: nowIso,
              },
              ...prev.cashLedger,
            ]
          : prev.cashLedger;

        return {
          ...prev,
          bookings: [newBooking, ...prev.bookings],
          compensationCredits: nextCredits,
          cashLedger: nextCashLedger,
          auditLogs: [
            {
              id: `aud-${Date.now()}`,
              branchId: branch.id,
              actorUserId: actor.id,
              actorName: actor.name,
              actorRole: actor.role,
              action: isCompensation
                ? 'REDEEM_COMPENSATION_BOOKING'
                : isCashWalkIn
                ? 'CREATE_WALKIN_CASH_BOOKING'
                : 'CREATE_ONLINE_BOOKING_INTENT',
              entityType: 'booking',
              entityId: newBooking.id,
              oldValues: null,
              newValues: {
                bookingCode,
                priceLocked,
                bookingStatus: newBooking.bookingStatus,
                paymentMethod: newBooking.paymentMethod,
              },
              createdAt: nowIso,
            },
            ...prev.auditLogs,
          ],
        };
      });

      return {
        ok: true,
        message: isCompensation
          ? `Jadwal pengganti ${bookingCode} berhasil dikonfirmasi menggunakan hak kompensasi (tanpa pendapatan ganda).`
          : isCashWalkIn
          ? `Booking walk-in ${bookingCode} dikonfirmasi dan kas tunai ${formatRupiah(priceLocked)} tercatat di ledger.`
          : `Reservasi ${bookingCode} dibuat dengan harga terkunci ${formatRupiah(priceLocked)}. Silakan selesaikan pembayaran QRIS.`,
        data: newBooking,
      };
    },
    [state, activeStaffId, getActorInfo]
  );

  const confirmQrisPaymentWebhook: ClinicContextValue['confirmQrisPaymentWebhook'] = useCallback(
    (params) => {
      const booking = state.bookings.find((b) => b.id === params.bookingId);
      if (!booking) {
        return { ok: false, message: 'Booking tidak ditemukan.' };
      }

      const nowIso = new Date().toISOString();
      const result = verifyQrisWebhook({
        idempotencyKey: params.idempotencyKey,
        booking,
        receivedAmount: params.receivedAmount,
        signatureValid: params.signatureValid ?? true,
        existingTransactions: state.paymentTransactions,
        nowIso,
      });

      if (!result.accepted) {
        return { ok: false, message: result.message };
      }

      if (result.duplicate) {
        return { ok: true, message: result.message };
      }

      const actor = getActorInfo();
      setState((prev) => ({
        ...prev,
        bookings: prev.bookings.map((b) =>
          b.id === booking.id
            ? { ...b, paymentStatus: 'PAID', bookingStatus: 'CONFIRMED' }
            : b
        ),
        paymentTransactions: result.transaction
          ? [result.transaction, ...prev.paymentTransactions]
          : prev.paymentTransactions,
        cashLedger: [
          {
            id: `cl-qris-${Date.now()}`,
            branchId: booking.branchId,
            bookingId: booking.id,
            transactionType: 'CASH_IN',
            paymentChannel: 'QRIS',
            amount: booking.priceLocked,
            recordedByStaffId: 'SYSTEM',
            cashSessionId: `qris-${prev.currentDate}`,
            referenceNumber: result.transaction?.qrisReference ?? booking.bookingCode,
            note: `Webhook QRIS terverifikasi ${booking.bookingCode}`,
            createdAt: nowIso,
          },
          ...prev.cashLedger,
        ],
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            branchId: booking.branchId,
            actorUserId: actor.id,
            actorName: 'QRIS Gateway Webhook',
            actorRole: 'SYSTEM',
            action: 'VERIFY_QRIS_PAYMENT',
            entityType: 'booking',
            entityId: booking.id,
            oldValues: { paymentStatus: 'PENDING', bookingStatus: 'PENDING_PAYMENT' },
            newValues: {
              paymentStatus: 'PAID',
              bookingStatus: 'CONFIRMED',
              amount: booking.priceLocked,
              idempotencyKey: params.idempotencyKey,
            },
            createdAt: nowIso,
          },
          ...prev.auditLogs,
        ],
      }));

      return { ok: true, message: result.message };
    },
    [state, getActorInfo]
  );

  const closeBranchAndCompensate: ClinicContextValue['closeBranchAndCompensate'] = useCallback(
    (branchId, reason) => {
      if (!reason.trim()) {
        return { ok: false, message: 'Alasan penutupan cabang wajib diisi.' };
      }
      const nowIso = new Date().toISOString();
      const actor = getActorInfo();
      const comp = processBranchClosureCompensation({
        branchId,
        closureDate: state.currentDate,
        reason: reason.trim(),
        bookings: state.bookings,
        validityDays: state.settings.compensationValidityDays,
        nowIso,
      });

      setState((prev) => ({
        ...prev,
        branches: prev.branches.map((b) =>
          b.id === branchId ? { ...b, operationalStatus: 'CLOSED' } : b
        ),
        bookings: comp.updatedBookings,
        compensationCredits: [...comp.newCredits, ...prev.compensationCredits],
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            branchId,
            actorUserId: actor.id,
            actorName: actor.name,
            actorRole: actor.role,
            action: 'BRANCH_CLOSURE_COMPENSATION',
            entityType: 'branch',
            entityId: branchId,
            oldValues: { operationalStatus: 'ACTIVE' },
            newValues: {
              operationalStatus: 'CLOSED',
              affectedCount: comp.affectedBookingIds.length,
              creditsIssued: comp.newCredits.length,
              reason: reason.trim(),
            },
            createdAt: nowIso,
          },
          ...prev.auditLogs,
        ],
      }));

      return {
        ok: true,
        message: `Cabang ditutup operasional. ${comp.affectedBookingIds.length} booking terdampak menerima hak kompensasi 2x sesi pengganti.`,
      };
    },
    [state, getActorInfo]
  );

  const reopenBranch: ClinicContextValue['reopenBranch'] = useCallback(
    (branchId) => {
      const nowIso = new Date().toISOString();
      const actor = getActorInfo();
      setState((prev) => ({
        ...prev,
        branches: prev.branches.map((b) =>
          b.id === branchId ? { ...b, operationalStatus: 'ACTIVE' } : b
        ),
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            branchId,
            actorUserId: actor.id,
            actorName: actor.name,
            actorRole: actor.role,
            action: 'REOPEN_BRANCH',
            entityType: 'branch',
            entityId: branchId,
            oldValues: { operationalStatus: 'CLOSED' },
            newValues: { operationalStatus: 'ACTIVE' },
            createdAt: nowIso,
          },
          ...prev.auditLogs,
        ],
      }));
      return { ok: true, message: 'Status operasional cabang diaktifkan kembali.' };
    },
    [getActorInfo]
  );

  const registerWalkInPatient: ClinicContextValue['registerWalkInPatient'] = useCallback(
    (params) => {
      if (!params.fullName.trim()) {
        return { ok: false, message: 'Nama lengkap pasien wajib diisi.' };
      }
      const nowIso = new Date().toISOString();
      const newId = `pat-wlk-${Date.now()}`;
      const actor = getActorInfo();
      setState((prev) => ({
        ...prev,
        patients: [
          {
            id: newId,
            userId: null,
            fullName: params.fullName.trim(),
            phone: params.phone.trim() || null,
            primaryBranchId: params.branchId,
            identityStatus: 'UNVERIFIED',
            mergedIntoPatientId: null,
            referralCode: `ASA-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
            validReferralCount: 0,
            createdAt: nowIso,
          },
          ...prev.patients,
        ],
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            branchId: params.branchId,
            actorUserId: actor.id,
            actorName: actor.name,
            actorRole: actor.role,
            action: 'REGISTER_WALKIN_PATIENT',
            entityType: 'patient',
            entityId: newId,
            oldValues: null,
            newValues: { identityStatus: 'UNVERIFIED', hasAccount: false },
            createdAt: nowIso,
          },
          ...prev.auditLogs,
        ],
      }));
      return { ok: true, message: `Pasien walk-in "${params.fullName.trim()}" berhasil didaftarkan.`, data: newId };
    },
    [getActorInfo]
  );

  const submitPatientMergeRequest: ClinicContextValue['submitPatientMergeRequest'] = useCallback(
    (params) => {
      const check = validatePatientMerge(
        state.patients,
        params.sourceWalkInPatientId,
        params.targetAccountPatientId
      );
      if (!check.allowed) {
        return { ok: false, message: check.message };
      }
      const nowIso = new Date().toISOString();
      const reqId = `mrg-${Date.now()}`;
      setState((prev) => ({
        ...prev,
        mergeRequests: [
          {
            id: reqId,
            sourceWalkInPatientId: params.sourceWalkInPatientId,
            targetAccountPatientId: params.targetAccountPatientId,
            branchId: params.branchId,
            confirmedNameAndBranch: true,
            confirmedVisitDate: params.confirmedVisitDate,
            livenessStatus: prev.settings.enable3DFaceLiveness
              ? params.livenessPassed
                ? 'PASSED'
                : 'MANUAL_FALLBACK'
              : 'NOT_REQUIRED',
            status: 'PENDING_REVIEW',
            createdAt: nowIso,
          },
          ...prev.mergeRequests,
        ],
      }));
      return {
        ok: true,
        message: 'Permintaan penggabungan identitas pasien dikirim untuk verifikasi Admin/Owner.',
      };
    },
    [state.patients]
  );

  const reviewPatientMergeRequest: ClinicContextValue['reviewPatientMergeRequest'] = useCallback(
    (requestId, approve) => {
      const req = state.mergeRequests.find((m) => m.id === requestId);
      if (!req || req.status !== 'PENDING_REVIEW') {
        return { ok: false, message: 'Permintaan merge tidak ditemukan atau sudah diproses.' };
      }
      const nowIso = new Date().toISOString();
      const actor = getActorInfo();

      if (!approve) {
        setState((prev) => ({
          ...prev,
          mergeRequests: prev.mergeRequests.map((m) =>
            m.id === requestId ? { ...m, status: 'REJECTED' } : m
          ),
          auditLogs: [
            {
              id: `aud-${Date.now()}`,
              branchId: req.branchId,
              actorUserId: actor.id,
              actorName: actor.name,
              actorRole: actor.role,
              action: 'REJECT_PATIENT_MERGE',
              entityType: 'patient_merge_request',
              entityId: requestId,
              oldValues: { status: 'PENDING_REVIEW' },
              newValues: { status: 'REJECTED' },
              createdAt: nowIso,
            },
            ...prev.auditLogs,
          ],
        }));
        return { ok: true, message: 'Permintaan merge ditolak dan dicatat dalam audit log.' };
      }

      const check = validatePatientMerge(
        state.patients,
        req.sourceWalkInPatientId,
        req.targetAccountPatientId
      );
      if (!check.allowed) {
        return { ok: false, message: check.message };
      }

      const merged = executePatientMerge({
        patients: state.patients,
        bookings: state.bookings,
        credits: state.compensationCredits,
        sourceWalkInId: req.sourceWalkInPatientId,
        targetPrimaryId: req.targetAccountPatientId,
      });

      setState((prev) => ({
        ...prev,
        patients: merged.patients,
        bookings: merged.bookings,
        compensationCredits: merged.credits,
        mergeRequests: prev.mergeRequests.map((m) =>
          m.id === requestId ? { ...m, status: 'APPROVED' } : m
        ),
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            branchId: req.branchId,
            actorUserId: actor.id,
            actorName: actor.name,
            actorRole: actor.role,
            action: 'APPROVE_PATIENT_MERGE',
            entityType: 'patient',
            entityId: req.sourceWalkInPatientId,
            oldValues: { mergedIntoPatientId: null },
            newValues: {
              mergedIntoPatientId: req.targetAccountPatientId,
              transferredBookingsCount: merged.transferredBookingsCount,
            },
            createdAt: nowIso,
          },
          ...prev.auditLogs,
        ],
      }));

      return {
        ok: true,
        message: `Identitas pasien digabungkan secara aman. ${merged.transferredBookingsCount} riwayat booking dipindahkan tanpa kehilangan data.`,
      };
    },
    [state, getActorInfo]
  );

  const scanStaffAttendance: ClinicContextValue['scanStaffAttendance'] = useCallback(
    (staffId, branchId) => {
      const already = state.attendanceLogs.find(
        (a) => a.staffId === staffId && a.date === state.currentDate
      );
      if (already) {
        return { ok: false, message: 'Absensi karyawan untuk hari ini sudah tercatat.' };
      }

      const isHoliday = state.holidays.some(
        (h) => h.date === state.currentDate && (h.branchId === null || h.branchId === branchId)
      );
      const nowIso = new Date().toISOString();
      const actor = getActorInfo();

      setState((prev) => ({
        ...prev,
        attendanceLogs: [
          {
            id: `att-${Date.now()}`,
            branchId,
            staffId,
            date: prev.currentDate,
            checkedInAt: nowIso,
            barcodeToken: `QR-${branchId.toUpperCase()}-${Date.now().toString().slice(-4)}`,
            isHoliday,
            eligibleForPayroll: !isHoliday,
          },
          ...prev.attendanceLogs,
        ],
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            branchId,
            actorUserId: actor.id,
            actorName: actor.name,
            actorRole: actor.role,
            action: 'STAFF_ATTENDANCE_SCAN',
            entityType: 'attendance',
            entityId: staffId,
            oldValues: null,
            newValues: { date: prev.currentDate, isHoliday, eligibleForPayroll: !isHoliday },
            createdAt: nowIso,
          },
          ...prev.auditLogs,
        ],
      }));

      return {
        ok: true,
        message: isHoliday
          ? 'Scan tercatat pada hari libur — tidak membentuk porsi gaji (STF-02).'
          : 'Absensi barcode terverifikasi. Karyawan berhak menerima porsi payroll harian.',
      };
    },
    [state, getActorInfo]
  );

  const startTherapySession: ClinicContextValue['startTherapySession'] = useCallback(
    (bookingId) => {
      const booking = state.bookings.find((b) => b.id === bookingId);
      if (!booking || booking.bookingStatus !== 'CONFIRMED') {
        return { ok: false, message: 'Hanya booking berstatus CONFIRMED yang dapat dimulai.' };
      }

      const device = state.devices.find((d) => d.id === booking.deviceId);
      if (!device) {
        return { ok: false, message: 'Alat terapi tidak ditemukan.' };
      }

      const nowIso = new Date().toISOString();
      if (device.deviceStatus !== 'ACTIVE' || device.accumulatedHours >= device.maximumHours) {
        return { ok: false, message: `Alat ${device.deviceCode} sedang diblokir (${device.deviceStatus}).` };
      }

      if (device.liveState === 'IN_USE') {
        return { ok: false, message: `Alat ${device.deviceCode} sedang digunakan sesi lain.` };
      }

      if (device.liveState === 'COOLDOWN') {
        const remSec = computeCooldownRemainingSeconds(
          device.lastSessionEnd,
          state.settings.deviceCooldownMinutes
        );
        if (remSec > 0) {
          // Record OPS-003 Critical Anomaly + Auto-Pause!
          const branch = state.branches.find((b) => b.id === booking.branchId)!;
          const anom = triggerAnomalyAndAutoPause({
            branch,
            code: 'OPS-003',
            sourceEntity: 'device',
            sourceId: device.id,
            description: `Percobaan memulai sesi pada ${device.deviceCode} saat cooldown 20 menit masih tersisa ${Math.ceil(remSec / 60)} menit.`,
            evidence: { deviceCode: device.deviceCode, remainingCooldownSeconds: remSec },
            rules: state.anomalyRules,
            existingCards: state.systemCards,
            nowIso,
          });
          setState((prev) => ({
            ...prev,
            branches: prev.branches.map((b) =>
              b.id === branch.id ? anom.updatedBranch : b
            ),
            anomalyEvents: anom.event ? [anom.event, ...prev.anomalyEvents] : prev.anomalyEvents,
            systemCards: anom.updatedCards,
          }));
          return {
            ok: false,
            message: `DIBLOKIR (OPS-003): Alat ${device.deviceCode} masih cooldown ${Math.ceil(remSec / 60)} menit lagi. Payroll cabang di-AUTO-PAUSE untuk audit.`,
          };
        }
      }

      const branch = state.branches.find((b) => b.id === booking.branchId)!;
      const sessionId = `ses-${Date.now()}`;
      const actor = getActorInfo();

      setState((prev) => ({
        ...prev,
        bookings: prev.bookings.map((b) =>
          b.id === bookingId ? { ...b, bookingStatus: 'IN_PROGRESS' } : b
        ),
        devices: prev.devices.map((d) =>
          d.id === device.id
            ? { ...d, liveState: 'IN_USE', activeSessionId: sessionId }
            : d
        ),
        deviceSessions: [
          {
            id: sessionId,
            bookingId: booking.id,
            branchId: booking.branchId,
            deviceId: device.id,
            patientId: booking.patientId,
            staffId: activeStaffId,
            startedAt: nowIso,
            endedAt: null,
            plannedDurationMinutes: branch.sessionDurationMinutes,
            actualDurationMinutes: null,
            overrideReason: null,
            status: 'IN_USE',
          },
          ...prev.deviceSessions,
        ],
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            branchId: booking.branchId,
            actorUserId: actor.id,
            actorName: actor.name,
            actorRole: actor.role,
            action: 'START_THERAPY_SESSION',
            entityType: 'device_session',
            entityId: sessionId,
            oldValues: { bookingStatus: 'CONFIRMED', liveState: device.liveState },
            newValues: { bookingStatus: 'IN_PROGRESS', liveState: 'IN_USE', deviceCode: device.deviceCode },
            createdAt: nowIso,
          },
          ...prev.auditLogs,
        ],
      }));

      return {
        ok: true,
        message: `Sesi terapi dimulai pada ${device.deviceCode}. Timer server aktif dan tersimpan otomatis.`,
      };
    },
    [state, activeStaffId, getActorInfo]
  );

  const stopTherapySession: ClinicContextValue['stopTherapySession'] = useCallback(
    (params) => {
      const session = state.deviceSessions.find((s) => s.id === params.sessionId);
      if (!session || session.status !== 'IN_USE') {
        return { ok: false, message: 'Sesi aktif tidak ditemukan.' };
      }
      if (
        typeof params.manualOverrideMinutes === 'number' &&
        (!params.overrideReason || !params.overrideReason.trim())
      ) {
        return {
          ok: false,
          message: 'Perubahan durasi manual wajib menyertakan alasan untuk audit log.',
        };
      }

      const device = state.devices.find((d) => d.id === session.deviceId)!;
      const branch = state.branches.find((b) => b.id === session.branchId)!;
      const nowIso = new Date().toISOString();
      const actor = getActorInfo();

      const result = evaluateSessionStop({
        session,
        device,
        settings: state.settings,
        nowIso,
        manualOverrideMinutes: params.manualOverrideMinutes,
        overrideReason: params.overrideReason,
      });

      setState((prev) => {
        let nextBranches = prev.branches;
        let nextAnomalies = prev.anomalyEvents;
        let nextCards = prev.systemCards;

        if (result.exceededTolerance) {
          const anom = triggerAnomalyAndAutoPause({
            branch,
            code: 'OPS-001',
            sourceEntity: 'device_session',
            sourceId: session.id,
            description: `Durasi sesi ${device.deviceCode} (${result.actualMinutes} menit) melampaui toleransi ${prev.settings.timerToleranceMinutes} menit.`,
            evidence: {
              deviceCode: device.deviceCode,
              actualMinutes: result.actualMinutes,
              plannedMinutes: session.plannedDurationMinutes,
            },
            rules: prev.anomalyRules,
            existingCards: nextCards,
            nowIso,
          });
          if (anom.event) nextAnomalies = [anom.event, ...nextAnomalies];
        }

        if (result.exceededDeviceMaxHours) {
          const anom = triggerAnomalyAndAutoPause({
            branch,
            code: 'OPS-004',
            sourceEntity: 'device',
            sourceId: device.id,
            description: `Unit ${device.deviceCode} mencapai batas maksimum 21.000 jam terbang dan diblokir otomatis.`,
            evidence: {
              deviceCode: device.deviceCode,
              accumulatedHours: result.updatedDevice.accumulatedHours,
            },
            rules: prev.anomalyRules,
            existingCards: nextCards,
            nowIso,
          });
          nextBranches = prev.branches.map((b) => (b.id === branch.id ? anom.updatedBranch : b));
          if (anom.event) nextAnomalies = [anom.event, ...nextAnomalies];
          nextCards = anom.updatedCards;
        }

        return {
          ...prev,
          branches: nextBranches,
          bookings: prev.bookings.map((b) =>
            b.id === session.bookingId ? { ...b, bookingStatus: 'COMPLETED' } : b
          ),
          devices: prev.devices.map((d) =>
            d.id === device.id ? result.updatedDevice : d
          ),
          deviceSessions: prev.deviceSessions.map((s) =>
            s.id === session.id ? result.updatedSession : s
          ),
          anomalyEvents: nextAnomalies,
          systemCards: nextCards,
          auditLogs: [
            {
              id: `aud-${Date.now()}`,
              branchId: session.branchId,
              actorUserId: actor.id,
              actorName: actor.name,
              actorRole: actor.role,
              action: params.manualOverrideMinutes
                ? 'STOP_SESSION_MANUAL_OVERRIDE'
                : 'STOP_THERAPY_SESSION',
              entityType: 'device_session',
              entityId: session.id,
              oldValues: { status: 'IN_USE', accumulatedHours: device.accumulatedHours },
              newValues: {
                status: result.updatedSession.status,
                actualMinutes: result.actualMinutes,
                accumulatedHours: result.updatedDevice.accumulatedHours,
                liveState: result.updatedDevice.liveState,
                overrideReason: result.updatedSession.overrideReason,
              },
              createdAt: nowIso,
            },
            ...prev.auditLogs,
          ],
        };
      });

      return {
        ok: true,
        message: `Sesi selesai (${result.actualMinutes} menit). Alat ${device.deviceCode} masuk COOLDOWN 20 menit otomatis dan jam terbang diperbarui.`,
      };
    },
    [state, getActorInfo]
  );

  const logDeviceMaintenance: ClinicContextValue['logDeviceMaintenance'] = useCallback(
    (params) => {
      if (!params.description.trim() || params.serviceCost < 0) {
        return { ok: false, message: 'Deskripsi servis dan biaya servis valid wajib diisi.' };
      }
      const device = state.devices.find((d) => d.id === params.deviceId);
      if (!device) return { ok: false, message: 'Alat tidak ditemukan.' };
      const nowIso = new Date().toISOString();
      const actor = getActorInfo();
      const logId = `mnt-${Date.now()}`;

      setState((prev) => ({
        ...prev,
        maintenanceLogs: [
          {
            id: logId,
            deviceId: device.id,
            branchId: device.branchId,
            maintenanceType: params.maintenanceType,
            description: params.description.trim(),
            serviceCost: Math.trunc(params.serviceCost),
            serviceDate: prev.currentDate,
            recordedByStaffId: activeStaffId,
            createdAt: nowIso,
          },
          ...prev.maintenanceLogs,
        ],
        devices: prev.devices.map((d) =>
          d.id === device.id && params.restoreActive
            ? {
                ...d,
                deviceStatus: 'ACTIVE',
                liveState: 'AVAILABLE',
                accumulatedHours:
                  params.maintenanceType === 'OVERHAUL' ? 0 : d.accumulatedHours,
              }
            : d
        ),
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            branchId: device.branchId,
            actorUserId: actor.id,
            actorName: actor.name,
            actorRole: actor.role,
            action: 'RECORD_DEVICE_MAINTENANCE',
            entityType: 'device',
            entityId: device.id,
            oldValues: { deviceStatus: device.deviceStatus },
            newValues: {
              maintenanceType: params.maintenanceType,
              serviceCost: Math.trunc(params.serviceCost),
              restoreActive: Boolean(params.restoreActive),
            },
            createdAt: nowIso,
          },
          ...prev.auditLogs,
        ],
      }));
      return { ok: true, message: `Riwayat servis ${device.deviceCode} berhasil dicatat.` };
    },
    [state.devices, activeStaffId, getActorInfo]
  );

  const addPrayerBreak: ClinicContextValue['addPrayerBreak'] = useCallback(
    (params) => {
      if (!params.label.trim() || !params.startTime || !params.endTime || params.startTime >= params.endTime) {
        return { ok: false, message: 'Nama jadwal sholat dan rentang waktu valid wajib diisi.' };
      }
      setState((prev) => ({
        ...prev,
        prayerBreaks: [
          ...prev.prayerBreaks,
          {
            id: `pb-${Date.now()}`,
            branchId: params.branchId,
            date: prev.currentDate,
            label: params.label.trim(),
            startTime: params.startTime,
            endTime: params.endTime,
          },
        ],
      }));
      return { ok: true, message: `Slot waktu sholat ${params.label.trim()} ditambahkan.` };
    },
    []
  );

  const addCashAdjustment: ClinicContextValue['addCashAdjustment'] = useCallback(
    (params) => {
      if (!params.note.trim() || !Number.isInteger(params.amount) || params.amount === 0) {
        return { ok: false, message: 'Nominal penyesuaian (integer Rupiah) dan catatan audit wajib diisi.' };
      }
      const nowIso = new Date().toISOString();
      const actor = getActorInfo();
      const entryId = `cl-adj-${Date.now()}`;
      setState((prev) => ({
        ...prev,
        cashLedger: [
          {
            id: entryId,
            branchId: params.branchId,
            bookingId: null,
            transactionType: 'ADJUSTMENT',
            paymentChannel: 'CASH',
            amount: Math.trunc(params.amount),
            recordedByStaffId: activeStaffId,
            cashSessionId: `cs-adj-${prev.currentDate}`,
            referenceNumber: `ADJ-${Date.now().toString().slice(-5)}`,
            note: params.note.trim(),
            createdAt: nowIso,
          },
          ...prev.cashLedger,
        ],
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            branchId: params.branchId,
            actorUserId: actor.id,
            actorName: actor.name,
            actorRole: actor.role,
            action: 'CASH_LEDGER_ADJUSTMENT',
            entityType: 'cash_ledger',
            entityId: entryId,
            oldValues: null,
            newValues: { amount: Math.trunc(params.amount), note: params.note.trim() },
            createdAt: nowIso,
          },
          ...prev.auditLogs,
        ],
      }));
      return { ok: true, message: 'Penyesuaian kas (append-only) berhasil dicatat ke ledger.' };
    },
    [activeStaffId, getActorInfo]
  );

  const recordCashSettlement: ClinicContextValue['recordCashSettlement'] = useCallback(
    (params) => {
      if (params.cashReceived < 0 || params.cashSettled < 0) {
        return { ok: false, message: 'Nominal kas tidak boleh bernilai negatif.' };
      }
      const nowIso = new Date().toISOString();
      const actor = getActorInfo();
      const record = createCashSettlementRecord({
        branchId: params.branchId,
        staffId: params.staffId,
        settlementDate: state.currentDate,
        cashReceived: params.cashReceived,
        cashSettled: params.cashSettled,
        note: params.note.trim() || 'Rekonsiliasi kas harian',
        nowIso,
      });

      setState((prev) => ({
        ...prev,
        cashSettlements: [record, ...prev.cashSettlements],
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            branchId: params.branchId,
            actorUserId: actor.id,
            actorName: actor.name,
            actorRole: actor.role,
            action: 'RECORD_CASH_SETTLEMENT',
            entityType: 'cash_settlement',
            entityId: record.id,
            oldValues: null,
            newValues: {
              staffId: record.staffId,
              cashReceived: record.cashReceived,
              cashSettled: record.cashSettled,
              cashExcess: record.cashExcess,
            },
            createdAt: nowIso,
          },
          ...prev.auditLogs,
        ],
      }));

      return {
        ok: true,
        message:
          record.cashExcess > 0
            ? `Settlement tercatat. Kelebihan kas (CashExcess) sebesar ${formatRupiah(record.cashExcess)} ditautkan ke staff_id terkait.`
            : 'Rekonsiliasi kas tercatat seimbang.',
      };
    },
    [state.currentDate, getActorInfo]
  );

  const createExpense: ClinicContextValue['createExpense'] = useCallback(
    (params) => {
      if (!params.description.trim() || params.amount <= 0 || params.amortizationDays < 1) {
        return { ok: false, message: 'Deskripsi, nominal Rupiah (>0), dan masa amortisasi wajib valid.' };
      }
      const nowIso = new Date().toISOString();
      const start = state.currentDate;
      const endDate = new Date(
        Date.parse(`${start}T00:00:00Z`) + (Math.trunc(params.amortizationDays) - 1) * 86400000
      )
        .toISOString()
        .slice(0, 10);
      const isOwner = activeRole === 'OWNER';
      const expId = `exp-${Date.now()}`;
      const actor = getActorInfo();

      setState((prev) => ({
        ...prev,
        expenses: [
          {
            id: expId,
            branchId: params.scope === 'CENTRAL' ? null : params.branchId,
            scope: params.scope,
            expenseCategory: params.category,
            description: params.description.trim(),
            amount: Math.trunc(params.amount),
            expenseDate: start,
            amortizationStart: start,
            amortizationEnd: endDate,
            amortizationDays: Math.trunc(params.amortizationDays),
            approvalStatus: isOwner ? 'APPROVED' : 'DRAFT',
            evidenceRef: params.evidenceRef.trim() || `NOTA-${Date.now().toString().slice(-4)}`,
            createdByStaffId: activeStaffId,
            approvedByStaffId: isOwner ? activeStaffId : null,
            createdAt: nowIso,
          },
          ...prev.expenses,
        ],
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            branchId: params.scope === 'CENTRAL' ? null : params.branchId,
            actorUserId: actor.id,
            actorName: actor.name,
            actorRole: actor.role,
            action: 'CREATE_EXPENSE',
            entityType: 'expense',
            entityId: expId,
            oldValues: null,
            newValues: {
              scope: params.scope,
              category: params.category,
              amount: Math.trunc(params.amount),
              amortizationDays: Math.trunc(params.amortizationDays),
            },
            createdAt: nowIso,
          },
          ...prev.auditLogs,
        ],
      }));

      return {
        ok: true,
        message: isOwner
          ? `Pengeluaran ${params.scope === 'CENTRAL' ? 'Pusat (GCP/Central)' : 'Cabang'} dicatat & disetujui.`
          : 'Pengeluaran diajukan berstatus DRAFT menunggu persetujuan Owner/Admin.',
      };
    },
    [state.currentDate, activeRole, activeStaffId, getActorInfo]
  );

  const updateExpenseApproval: ClinicContextValue['updateExpenseApproval'] = useCallback(
    (expenseId, status) => {
      const exp = state.expenses.find((e) => e.id === expenseId);
      if (!exp) return { ok: false, message: 'Pengeluaran tidak ditemukan.' };
      const nowIso = new Date().toISOString();
      const actor = getActorInfo();

      setState((prev) => ({
        ...prev,
        expenses: prev.expenses.map((e) =>
          e.id === expenseId
            ? { ...e, approvalStatus: status, approvedByStaffId: activeStaffId }
            : e
        ),
        anomalyEvents:
          status === 'APPROVED'
            ? prev.anomalyEvents.map((a) =>
                a.sourceId === expenseId && a.anomalyCode === 'FIN-002'
                  ? {
                      ...a,
                      status: 'RESOLVED',
                      resolvedByStaffId: activeStaffId,
                      resolutionNote: 'Pengeluaran disetujui.',
                      resolvedAt: nowIso,
                    }
                  : a
              )
            : prev.anomalyEvents,
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            branchId: exp.branchId,
            actorUserId: actor.id,
            actorName: actor.name,
            actorRole: actor.role,
            action: status === 'APPROVED' ? 'APPROVE_EXPENSE' : 'REJECT_EXPENSE',
            entityType: 'expense',
            entityId: expenseId,
            oldValues: { approvalStatus: exp.approvalStatus },
            newValues: { approvalStatus: status },
            createdAt: nowIso,
          },
          ...prev.auditLogs,
        ],
      }));

      return {
        ok: true,
        message:
          status === 'APPROVED'
            ? 'Pengeluaran disetujui dan masuk perhitungan amortisasi Opsi B.'
            : 'Pengeluaran ditolak.',
      };
    },
    [state.expenses, activeStaffId, getActorInfo]
  );

  const closeDailyPayroll: ClinicContextValue['closeDailyPayroll'] = useCallback(
    (branchId) => {
      const branch = state.branches.find((b) => b.id === branchId);
      if (!branch) return { ok: false, message: 'Cabang tidak ditemukan.' };

      const openCritical = state.anomalyEvents.filter(
        (a) => a.branchId === branchId && a.severity === 'CRITICAL' && a.status !== 'RESOLVED'
      );

      if (branch.payrollStatus !== 'PLAY' || openCritical.length > 0) {
        return {
          ok: false,
          message: `Tutup hari ditahan: ${branch.branchName} berstatus ${branch.payrollStatus} atau masih memiliki ${openCritical.length} anomali CRITICAL terbuka.`,
        };
      }

      const nowIso = new Date().toISOString();
      const pool = calculateDailyPayrollPool({
        branch,
        payrollDate: state.currentDate,
        bookings: state.bookings,
        expenses: state.expenses,
        attendanceLogs: state.attendanceLogs,
        staff: state.staff,
        nowIso,
      });

      const actor = getActorInfo();
      setState((prev) => ({
        ...prev,
        payrollPools: [
          pool,
          ...prev.payrollPools.filter(
            (p) => !(p.branchId === branchId && p.payrollDate === prev.currentDate)
          ),
        ],
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            branchId,
            actorUserId: actor.id,
            actorName: actor.name,
            actorRole: actor.role,
            action: 'CLOSE_DAILY_PAYROLL',
            entityType: 'payroll_pool',
            entityId: pool.id,
            oldValues: null,
            newValues: {
              completedRevenue: pool.completedRevenue,
              amortizationTotal: pool.amortizationTotal,
              distributablePool: pool.distributablePool,
              perShareAmount: pool.perShareAmount,
              payrollStatus: pool.payrollStatus,
            },
            createdAt: nowIso,
          },
          ...prev.auditLogs,
        ],
      }));

      return {
        ok: true,
        message:
          pool.payrollStatus === 'PENDING'
            ? `Pool harian berstatus PENDING (pendapatan belum menutup amortisasi). Tidak ada pembagian negatif.`
            : `Payroll harian dikunci: Pool ${formatRupiah(pool.distributablePool)} dibagi ${pool.eligibleStaffCount + 1} porsi = ${formatRupiah(pool.perShareAmount)}/porsi.`,
        data: pool,
      };
    },
    [state, getActorInfo]
  );

  const createTopUpTicket: ClinicContextValue['createTopUpTicket'] = useCallback(
    (params) => {
      if (!Number.isInteger(params.amount) || params.amount <= 0) {
        return { ok: false, message: 'Nominal tiket top-up harus integer Rupiah lebih dari 0.' };
      }
      const staffMember = state.staff.find((s) => s.id === params.staffId);
      const branch = state.branches.find((b) => b.id === params.branchId);
      if (!staffMember || !branch) return { ok: false, message: 'Data karyawan atau cabang tidak valid.' };

      const nowIso = new Date().toISOString();
      const seq = String(state.topUpRequests.length + 1).padStart(3, '0');
      const ticketNumber = `TOP-${branch.branchCode.split('-')[0]}-${seq}`;
      const id = `top-${Date.now()}`;

      setState((prev) => ({
        ...prev,
        topUpRequests: [
          {
            id,
            staffId: staffMember.id,
            staffName: staffMember.fullName,
            branchId: branch.id,
            ticketNumber,
            amount: Math.trunc(params.amount),
            qrisReference: `QRIS-${ticketNumber}`,
            status: 'QRIS_ISSUED',
            paymentVerifiedAt: null,
            createdAt: nowIso,
          },
          ...prev.topUpRequests,
        ],
      }));
      return {
        ok: true,
        message: `Tiket Top-Up QRIS Pusat ${ticketNumber} (${formatRupiah(params.amount)}) diterbitkan.`,
      };
    },
    [state.staff, state.branches, state.topUpRequests.length]
  );

  const verifyTopUpWebhook: ClinicContextValue['verifyTopUpWebhook'] = useCallback(
    (params) => {
      const ticket = state.topUpRequests.find((t) => t.id === params.ticketId);
      if (!ticket) return { ok: false, message: 'Tiket top-up tidak ditemukan.' };
      const nowIso = new Date().toISOString();
      const result = verifyTopUpQrisSettlement({
        ticket,
        receivedAmount: params.receivedAmount,
        webhookSignatureValid: params.signatureValid ?? true,
        nowIso,
      });

      setState((prev) => ({
        ...prev,
        topUpRequests: prev.topUpRequests.map((t) =>
          t.id === ticket.id ? result.updatedTicket : t
        ),
        chatMessages:
          result.success && result.acknowledgementMessage
            ? [
                ...prev.chatMessages,
                {
                  id: `msg-topup-${Date.now()}`,
                  branchId: ticket.branchId,
                  senderRole: 'SYSTEM',
                  senderName: 'Sistem Top-Up Pusat',
                  message: `${result.acknowledgementMessage} (Tiket ${ticket.ticketNumber} · ${formatRupiah(ticket.amount)} terverifikasi via webhook QRIS)`,
                  createdAt: nowIso,
                },
              ]
            : prev.chatMessages,
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            branchId: ticket.branchId,
            actorUserId: 'SYSTEM',
            actorName: 'QRIS Gateway Webhook',
            actorRole: 'SYSTEM',
            action: result.success ? 'TOPUP_QRIS_VERIFIED' : 'TOPUP_QRIS_MISMATCH',
            entityType: 'topup_request',
            entityId: ticket.id,
            oldValues: { status: ticket.status },
            newValues: {
              status: result.updatedTicket.status,
              receivedAmount: params.receivedAmount,
              expectedAmount: ticket.amount,
            },
            createdAt: nowIso,
          },
          ...prev.auditLogs,
        ],
      }));

      return {
        ok: result.success,
        message: result.success
          ? `Webhook terverifikasi! Pesan otomatis dikirim ke chat: "${result.acknowledgementMessage}"`
          : result.errorMessage ?? 'Verifikasi gagal.',
      };
    },
    [state.topUpRequests]
  );

  const triggerManualAnomalySimulation: ClinicContextValue['triggerManualAnomalySimulation'] =
    useCallback(
      (params) => {
        const branch = state.branches.find((b) => b.id === params.branchId);
        if (!branch) return { ok: false, message: 'Cabang tidak ditemukan.' };
        const nowIso = new Date().toISOString();
        const actor = getActorInfo();
        const result = triggerAnomalyAndAutoPause({
          branch,
          code: params.code,
          sourceEntity: 'operational_audit',
          sourceId: branch.id,
          description: params.description,
          evidence: { branchCode: branch.branchCode, ruleCode: params.code },
          rules: state.anomalyRules,
          existingCards: state.systemCards,
          nowIso,
        });

        if (!result.event) {
          return { ok: false, message: `Aturan ${params.code} sedang nonaktif.` };
        }

        setState((prev) => ({
          ...prev,
          branches: prev.branches.map((b) =>
            b.id === branch.id ? result.updatedBranch : b
          ),
          anomalyEvents: [result.event!, ...prev.anomalyEvents],
          systemCards: result.updatedCards,
          chatMessages: result.systemCard
            ? [
                ...prev.chatMessages,
                {
                  id: `msg-sys-${Date.now()}`,
                  branchId: branch.id,
                  senderRole: 'SYSTEM',
                  senderName: 'Anomaly Engine',
                  message: `SYSTEM ALERT [${params.code}]: ${result.event!.description} Cabang masuk AUTO-PAUSE payroll.`,
                  systemCardId: result.systemCard.id,
                  createdAt: nowIso,
                },
              ]
            : prev.chatMessages,
          auditLogs: [
            {
              id: `aud-${Date.now()}`,
              branchId: branch.id,
              actorUserId: actor.id,
              actorName: actor.name,
              actorRole: actor.role,
              action:
                result.event!.severity === 'CRITICAL'
                  ? 'AUTO_PAUSE_TRIGGERED'
                  : 'ANOMALY_DETECTED',
              entityType: 'anomaly_event',
              entityId: result.event!.id,
              oldValues: { payrollStatus: branch.payrollStatus },
              newValues: {
                payrollStatus: result.updatedBranch.payrollStatus,
                anomalyCode: params.code,
              },
              createdAt: nowIso,
            },
            ...prev.auditLogs,
          ],
        }));

        return {
          ok: true,
          message:
            result.event.severity === 'CRITICAL'
              ? `Anomali CRITICAL (${params.code}) terdeteksi. ${branch.branchName} otomatis masuk AUTO-PAUSE payroll & System Card diterbitkan.`
              : `Anomali ${result.event.severity} (${params.code}) dicatat untuk pemeriksaan.`,
        };
      },
      [state, getActorInfo]
    );

  const toggleAnomalyRule = useCallback((code: AnomalyCode) => {
    setState((prev) => ({
      ...prev,
      anomalyRules: prev.anomalyRules.map((r) =>
        r.code === code ? { ...r, enabled: !r.enabled } : r
      ),
    }));
  }, []);

  const resolveAnomalyEvent: ClinicContextValue['resolveAnomalyEvent'] = useCallback(
    (anomalyId, note) => {
      const target = state.anomalyEvents.find((a) => a.id === anomalyId);
      if (!target) return { ok: false, message: 'Anomali tidak ditemukan.' };
      if (!note.trim()) return { ok: false, message: 'Catatan penyelesaian audit wajib diisi.' };
      const nowIso = new Date().toISOString();
      const actor = getActorInfo();

      setState((prev) => {
        const nextEvents = prev.anomalyEvents.map((a) =>
          a.id === anomalyId
            ? {
                ...a,
                status: 'RESOLVED' as const,
                resolvedByStaffId: activeStaffId,
                resolutionNote: note.trim(),
                resolvedAt: nowIso,
              }
            : a
        );
        const remainingCriticalForBranch = nextEvents.filter(
          (a) =>
            a.branchId === target.branchId &&
            a.severity === 'CRITICAL' &&
            a.status !== 'RESOLVED'
        );

        const nextCards = prev.systemCards.map((c) =>
          c.branchId === target.branchId && remainingCriticalForBranch.length === 0
            ? { ...c, status: 'RESOLVED' as const, updatedAt: nowIso }
            : c
        );

        return {
          ...prev,
          anomalyEvents: nextEvents,
          systemCards: nextCards,
          auditLogs: [
            {
              id: `aud-${Date.now()}`,
              branchId: target.branchId,
              actorUserId: actor.id,
              actorName: actor.name,
              actorRole: actor.role,
              action: 'RESOLVE_ANOMALY',
              entityType: 'anomaly_event',
              entityId: anomalyId,
              oldValues: { status: target.status },
              newValues: { status: 'RESOLVED', resolutionNote: note.trim() },
              createdAt: nowIso,
            },
            ...prev.auditLogs,
          ],
        };
      });

      return {
        ok: true,
        message: 'Anomali diselesaikan & dicatat di audit log. Owner dapat mengaktifkan kembali Play payroll cabang.',
      };
    },
    [state.anomalyEvents, activeStaffId, getActorInfo]
  );

  const setBranchPayrollStatus: ClinicContextValue['setBranchPayrollStatus'] = useCallback(
    (branchId, status, reason) => {
      const branch = state.branches.find((b) => b.id === branchId);
      if (!branch) return { ok: false, message: 'Cabang tidak ditemukan.' };

      if (status === 'PLAY') {
        const openCritical = state.anomalyEvents.filter(
          (a) => a.branchId === branchId && a.severity === 'CRITICAL' && a.status !== 'RESOLVED'
        );
        if (openCritical.length > 0) {
          return {
            ok: false,
            message: `Tidak dapat resume ke PLAY: masih terdapat ${openCritical.length} anomali CRITICAL belum diselesaikan di cabang ini.`,
          };
        }
      }

      const nowIso = new Date().toISOString();
      const actor = getActorInfo();
      setState((prev) => ({
        ...prev,
        branches: prev.branches.map((b) =>
          b.id === branchId
            ? {
                ...b,
                payrollStatus: status,
                pauseReason: status === 'PLAY' ? null : reason?.trim() || 'Pause manual oleh Owner',
              }
            : b
        ),
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            branchId,
            actorUserId: actor.id,
            actorName: actor.name,
            actorRole: actor.role,
            action: status === 'PLAY' ? 'RESUME_BRANCH_PAYROLL' : 'PAUSE_BRANCH_PAYROLL',
            entityType: 'branch',
            entityId: branchId,
            oldValues: { payrollStatus: branch.payrollStatus },
            newValues: { payrollStatus: status, pauseReason: reason ?? null },
            createdAt: nowIso,
          },
          ...prev.auditLogs,
        ],
      }));

      return {
        ok: true,
        message:
          status === 'PLAY'
            ? `Payroll ${branch.branchName} diaktifkan kembali (PLAY).`
            : `Payroll ${branch.branchName} dijeda sementara (PAUSE). Operasional & timer sesi aktif tetap berjalan normal.`,
      };
    },
    [state, getActorInfo]
  );

  const sendChatMessage: ClinicContextValue['sendChatMessage'] = useCallback(
    (branchId, message) => {
      if (!message.trim()) return { ok: false, message: 'Pesan tidak boleh kosong.' };
      const actor = getActorInfo();
      const senderRole =
        actor.role === 'PATIENT' ? 'EMPLOYEE' : actor.role;
      setState((prev) => ({
        ...prev,
        chatMessages: [
          ...prev.chatMessages,
          {
            id: `msg-${Date.now()}`,
            branchId,
            senderRole,
            senderName: actor.name,
            message: message.trim(),
            createdAt: new Date().toISOString(),
          },
        ],
      }));
      return { ok: true, message: 'Pesan terkirim.' };
    },
    [getActorInfo]
  );

  const generatePriceAdvisory: ClinicContextValue['generatePriceAdvisory'] = useCallback(
    (branchId) => {
      const branch = state.branches.find((b) => b.id === branchId);
      if (!branch) return { ok: false, message: 'Cabang tidak ditemukan.' };
      const branchBookingsCount = state.bookings.filter(
        (b) => b.branchId === branchId && b.bookingDate === state.currentDate
      ).length;
      const branchDevicesCount = Math.max(
        1,
        state.devices.filter((d) => d.branchId === branchId && d.deviceStatus === 'ACTIVE').length
      );
      const utilPct = Math.min(96, Math.max(35, Math.round((branchBookingsCount / (branchDevicesCount * 5)) * 100)));
      const draft = generatePricingAdvisoryDraft({
        branch,
        utilizationRatePct: utilPct,
        nowIso: new Date().toISOString(),
      });
      setState((prev) => ({
        ...prev,
        priceAdvisories: [draft, ...prev.priceAdvisories],
      }));
      return {
        ok: true,
        message: `Draft rekomendasi harga (${formatRupiah(draft.suggestedPrice)}) dibuat. Harga cabang tidak berubah sebelum disetujui Owner.`,
      };
    },
    [state]
  );

  const reviewPriceAdvisory: ClinicContextValue['reviewPriceAdvisory'] = useCallback(
    (advisoryId, approve) => {
      const adv = state.priceAdvisories.find((a) => a.id === advisoryId);
      if (!adv || adv.status !== 'DRAFT') {
        return { ok: false, message: 'Draft advisory tidak ditemukan atau sudah diproses.' };
      }
      const nowIso = new Date().toISOString();
      const actor = getActorInfo();
      setState((prev) => ({
        ...prev,
        priceAdvisories: prev.priceAdvisories.map((a) =>
          a.id === advisoryId ? { ...a, status: approve ? 'APPROVED' : 'REJECTED' } : a
        ),
        branches: approve
          ? prev.branches.map((b) =>
              b.id === adv.branchId ? { ...b, sessionPriceRupiah: adv.suggestedPrice } : b
            )
          : prev.branches,
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            branchId: adv.branchId,
            actorUserId: actor.id,
            actorName: actor.name,
            actorRole: actor.role,
            action: approve ? 'APPROVE_PRICE_ADVISORY' : 'REJECT_PRICE_ADVISORY',
            entityType: 'price_advisory',
            entityId: advisoryId,
            oldValues: { sessionPriceRupiah: adv.currentPrice },
            newValues: {
              status: approve ? 'APPROVED' : 'REJECTED',
              sessionPriceRupiah: approve ? adv.suggestedPrice : adv.currentPrice,
            },
            createdAt: nowIso,
          },
          ...prev.auditLogs,
        ],
      }));
      return {
        ok: true,
        message: approve
          ? `Tarif cabang diperbarui ke ${formatRupiah(adv.suggestedPrice)} (berlaku untuk booking baru; price lock transaksi lama tetap utuh).`
          : 'Draft rekomendasi harga ditolak.',
      };
    },
    [state.priceAdvisories, getActorInfo]
  );

  const updateSystemSettings: ClinicContextValue['updateSystemSettings'] = useCallback(
    (patch) => {
      const nowIso = new Date().toISOString();
      const actor = getActorInfo();
      setState((prev) => ({
        ...prev,
        settings: { ...prev.settings, ...patch },
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            branchId: null,
            actorUserId: actor.id,
            actorName: actor.name,
            actorRole: actor.role,
            action: 'UPDATE_SYSTEM_SETTINGS',
            entityType: 'system_settings',
            entityId: 'global',
            oldValues: { ...prev.settings },
            newValues: { ...prev.settings, ...patch },
            createdAt: nowIso,
          },
          ...prev.auditLogs,
        ],
      }));
      return { ok: true, message: 'Konfigurasi operasional sistem diperbarui.' };
    },
    [getActorInfo]
  );

  return (
    <ClinicContext.Provider
      value={{
        state,
        activeRole,
        setActiveRole,
        selectedBranchId,
        setSelectedBranchId,
        activeStaffId,
        activePatientId,
        resetDemoData,
        createBooking,
        confirmQrisPaymentWebhook,
        closeBranchAndCompensate,
        reopenBranch,
        registerWalkInPatient,
        submitPatientMergeRequest,
        reviewPatientMergeRequest,
        scanStaffAttendance,
        startTherapySession,
        stopTherapySession,
        logDeviceMaintenance,
        addPrayerBreak,
        addCashAdjustment,
        recordCashSettlement,
        createExpense,
        updateExpenseApproval,
        closeDailyPayroll,
        createTopUpTicket,
        verifyTopUpWebhook,
        triggerManualAnomalySimulation,
        toggleAnomalyRule,
        resolveAnomalyEvent,
        setBranchPayrollStatus,
        sendChatMessage,
        generatePriceAdvisory,
        reviewPriceAdvisory,
        updateSystemSettings,
      }}
    >
      {children}
    </ClinicContext.Provider>
  );
};

export function useClinic() {
  const ctx = useContext(ClinicContext);
  if (!ctx) throw new Error('useClinic must be used within ClinicProvider');
  return ctx;
}
