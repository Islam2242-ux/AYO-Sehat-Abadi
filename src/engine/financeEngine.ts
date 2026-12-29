import type {
  AttendanceLog,
  Booking,
  Branch,
  CashSettlement,
  Expense,
  PayrollDistribution,
  PayrollPool,
  PriceAdvisory,
  Staff,
  TopUpRequest,
} from '../types/clinic';

export function formatRupiah(amount: number): string {
  const safe = Math.trunc(amount);
  const absFormatted = Math.abs(safe).toLocaleString('id-ID');
  return safe < 0 ? `-Rp${absFormatted}` : `Rp${absFormatted}`;
}

/**
 * Option B Expense Amortization (PRD Section 8.1):
 * - Only APPROVED expenses with scope === 'BRANCH' for the given branchId are amortized.
 * - CENTRAL expenses (e.g. GCP Billing) NEVER reduce branch payroll pools.
 * - Daily amortization per expense = Math.floor(amount / amortizationDays) if targetDate is within [start, end].
 */
export function calculateDailyBranchAmortization(
  expenses: Expense[],
  branchId: string,
  targetDate: string
): {
  totalDailyAmortization: number;
  breakdown: Array<{ expenseId: string; category: string; description: string; dailyAmount: number }>;
} {
  const breakdown: Array<{
    expenseId: string;
    category: string;
    description: string;
    dailyAmount: number;
  }> = [];

  for (const exp of expenses) {
    if (exp.scope !== 'BRANCH') continue; // CENTRAL (GCP) strictly excluded
    if (exp.branchId !== branchId) continue;
    if (exp.approvalStatus !== 'APPROVED') continue;
    if (targetDate < exp.amortizationStart || targetDate > exp.amortizationEnd) continue;

    const days = Math.max(1, Math.trunc(exp.amortizationDays));
    const dailyAmount = Math.floor(Math.trunc(exp.amount) / days);
    breakdown.push({
      expenseId: exp.id,
      category: exp.expenseCategory,
      description: exp.description,
      dailyAmount,
    });
  }

  const totalDailyAmortization = breakdown.reduce((sum, item) => sum + item.dailyAmount, 0);
  return { totalDailyAmortization, breakdown };
}

/**
 * Daily Payroll Pool Calculation (PRD Sections 5.3 & 8.2):
 * - Only COMPLETED paid bookings count (compensation credits have priceLocked = 0 and do not create revenue).
 * - QRIS and CASH revenues are tracked separately.
 * - Pool = Revenue_Completed - Amortization_B
 * - Share = Math.floor(Pool / (PresentStaff + 1)) where +1 is the Owner share (no barcode scan needed).
 * - Holiday attendance logs (eligibleForPayroll = false) never create an invalid share (STF-02).
 * - If Pool <= 0, status stays PENDING and perShareAmount is 0 (never negative distribution).
 */
export function calculateDailyPayrollPool(params: {
  branch: Branch;
  payrollDate: string;
  bookings: Booking[];
  expenses: Expense[];
  attendanceLogs: AttendanceLog[];
  staff: Staff[];
  nowIso: string;
}): PayrollPool {
  const { branch, payrollDate, bookings, expenses, attendanceLogs, staff, nowIso } = params;

  const completedPaidBookings = bookings.filter(
    (b) =>
      b.branchId === branch.id &&
      b.bookingDate === payrollDate &&
      b.bookingStatus === 'COMPLETED' &&
      b.paymentStatus === 'PAID' &&
      b.paymentMethod !== 'COMPENSATION_CREDIT'
  );

  const qrisRevenue = completedPaidBookings
    .filter((b) => b.paymentMethod === 'QRIS')
    .reduce((sum, b) => sum + Math.trunc(b.priceLocked), 0);

  const cashRevenue = completedPaidBookings
    .filter((b) => b.paymentMethod === 'CASH')
    .reduce((sum, b) => sum + Math.trunc(b.priceLocked), 0);

  const completedRevenue = qrisRevenue + cashRevenue;

  const { totalDailyAmortization } = calculateDailyBranchAmortization(
    expenses,
    branch.id,
    payrollDate
  );

  // Eligible staff who scanned attendance on non-holiday
  const eligibleAttendance = attendanceLogs.filter(
    (a) =>
      a.branchId === branch.id &&
      a.date === payrollDate &&
      a.eligibleForPayroll &&
      !a.isHoliday
  );

  const uniqueStaffIds = Array.from(new Set(eligibleAttendance.map((a) => a.staffId)));
  const eligibleStaffCount = uniqueStaffIds.length;
  const ownerShareCount = 1; // PRD 5.3: Owner always gets 1 share per active branch
  const totalDivisor = eligibleStaffCount + ownerShareCount;

  const rawPool = completedRevenue - totalDailyAmortization;
  const isNegativeOrZero = rawPool <= 0;
  const distributablePool = isNegativeOrZero ? 0 : rawPool;
  const perShareAmount = isNegativeOrZero ? 0 : Math.floor(distributablePool / totalDivisor);

  const poolId = `pool-${branch.branchCode.toLowerCase()}-${payrollDate}`;
  const owner = staff.find((s) => s.staffRole === 'OWNER');

  const distributions: PayrollDistribution[] = [];
  if (!isNegativeOrZero && perShareAmount > 0) {
    if (owner) {
      distributions.push({
        id: `${poolId}-owner`,
        payrollPoolId: poolId,
        recipientType: 'OWNER',
        staffId: owner.id,
        recipientName: `${owner.fullName} (Owner)`,
        amount: perShareAmount,
      });
    }
    for (const staffId of uniqueStaffIds) {
      const member = staff.find((s) => s.id === staffId);
      distributions.push({
        id: `${poolId}-${staffId}`,
        payrollPoolId: poolId,
        recipientType: 'STAFF',
        staffId,
        recipientName: member?.fullName ?? staffId,
        amount: perShareAmount,
      });
    }
  }

  return {
    id: poolId,
    branchId: branch.id,
    payrollDate,
    completedRevenue,
    qrisRevenue,
    cashRevenue,
    amortizationTotal: totalDailyAmortization,
    eligibleStaffCount,
    ownerShareCount,
    distributablePool: rawPool, // preserve actual difference for audit transparency
    perShareAmount,
    payrollStatus: isNegativeOrZero ? 'PENDING' : 'LOCKED',
    distributions,
    createdAt: nowIso,
  };
}

/**
 * Cash Excess Calculation (PRD Section 6.2):
 * CashExcess = CashReceived - CashSettlement
 */
export function calculateCashExcess(cashReceived: number, cashSettled: number): number {
  return Math.trunc(cashReceived) - Math.trunc(cashSettled);
}

export function createCashSettlementRecord(params: {
  branchId: string;
  staffId: string;
  settlementDate: string;
  cashReceived: number;
  cashSettled: number;
  note: string;
  nowIso: string;
}): CashSettlement {
  return {
    id: `settle-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    branchId: params.branchId,
    staffId: params.staffId,
    settlementDate: params.settlementDate,
    cashReceived: Math.trunc(params.cashReceived),
    cashSettled: Math.trunc(params.cashSettled),
    cashExcess: calculateCashExcess(params.cashReceived, params.cashSettled),
    note: params.note,
    createdAt: params.nowIso,
  };
}

/**
 * Top-Up QRIS Pusat Verification (PRD Section 5.4 & STF-10):
 * - One ticket can only be paid in full ONCE.
 * - Nominal must match ticket amount EXACTLY (no partial payments).
 * - Returns chat acknowledgement template: "Terimakasih atas kerjasamanya [nama karyawan]."
 */
export function verifyTopUpQrisSettlement(params: {
  ticket: TopUpRequest;
  receivedAmount: number;
  webhookSignatureValid: boolean;
  nowIso: string;
}): {
  success: boolean;
  updatedTicket: TopUpRequest;
  acknowledgementMessage?: string;
  errorMessage?: string;
} {
  const { ticket, receivedAmount, webhookSignatureValid, nowIso } = params;

  if (ticket.status === 'TICKET_PAID' || ticket.status === 'CHAT_ACKNOWLEDGED') {
    return {
      success: false,
      updatedTicket: ticket,
      errorMessage: `Tiket ${ticket.ticketNumber} sudah lunas dan tidak dapat dibayar ulang.`,
    };
  }

  if (!webhookSignatureValid) {
    return {
      success: false,
      updatedTicket: { ...ticket, status: 'REVIEW_REQUIRED' },
      errorMessage: 'Signature webhook tidak valid. Tiket masuk antrean review.',
    };
  }

  if (!Number.isInteger(receivedAmount) || receivedAmount !== ticket.amount) {
    return {
      success: false,
      updatedTicket: { ...ticket, status: 'REVIEW_REQUIRED' },
      errorMessage: `Nominal pelunasan harus sama persis dengan tiket (${formatRupiah(ticket.amount)}). Pembayaran parsial ${formatRupiah(receivedAmount)} ditolak.`,
    };
  }

  const updatedTicket: TopUpRequest = {
    ...ticket,
    status: 'CHAT_ACKNOWLEDGED',
    paymentVerifiedAt: nowIso,
  };

  return {
    success: true,
    updatedTicket,
    acknowledgementMessage: `Terimakasih atas kerjasamanya ${ticket.staffName}.`,
  };
}

/**
 * Net Owner Profit across all branches minus CENTRAL expenses (GCP Billing) (PRD Section 8.3)
 */
export function calculateNetOwnerProfit(params: {
  payrollPools: PayrollPool[];
  expenses: Expense[];
}): {
  totalBranchOwnerShares: number;
  centralExpensesTotal: number;
  netOwnerProfit: number;
} {
  const totalBranchOwnerShares = params.payrollPools.reduce((sum, pool) => {
    const ownerDist = pool.distributions.find((d) => d.recipientType === 'OWNER');
    return sum + (ownerDist ? ownerDist.amount : 0);
  }, 0);

  const centralExpensesTotal = params.expenses
    .filter((e) => e.scope === 'CENTRAL' && e.approvalStatus === 'APPROVED')
    .reduce((sum, e) => sum + Math.trunc(e.amount), 0);

  return {
    totalBranchOwnerShares,
    centralExpensesTotal,
    netOwnerProfit: totalBranchOwnerShares - centralExpensesTotal,
  };
}

/**
 * Dynamic Pricing Advisory Draft Generator (PRD OWN-08 & OWN-09):
 * Produces DRAFT advisory only; never modifies Branch.sessionPriceRupiah until Owner approves.
 */
export function generatePricingAdvisoryDraft(params: {
  branch: Branch;
  utilizationRatePct: number;
  nowIso: string;
}): PriceAdvisory {
  const current = Math.trunc(params.branch.sessionPriceRupiah);
  const deltaPct = params.utilizationRatePct >= 85 ? 0.1 : params.utilizationRatePct <= 40 ? -0.05 : 0.05;
  const rawSuggested = Math.round((current * (1 + deltaPct)) / 5000) * 5000;

  return {
    id: `adv-${params.branch.branchCode.toLowerCase()}-${Date.now()}`,
    branchId: params.branch.id,
    currentPrice: current,
    suggestedPrice: rawSuggested,
    utilizationRatePct: params.utilizationRatePct,
    rationale:
      params.utilizationRatePct >= 85
        ? `Okupansi alat tinggi (${params.utilizationRatePct}%). Disarankan penyesuaian tarif +10% untuk menyeimbangkan kapasitas.`
        : params.utilizationRatePct <= 40
        ? `Okupansi alat rendah (${params.utilizationRatePct}%). Disarankan tarif promo -5% untuk mendorong reservasi.`
        : `Okupansi stabil (${params.utilizationRatePct}%). Penyesuaian moderat +5% dapat dipertimbangkan.`,
    status: 'DRAFT',
    createdAt: params.nowIso,
  };
}
