export type UserRole = 'OWNER' | 'ADMIN' | 'EMPLOYEE' | 'PATIENT';

export type PayrollStatus = 'PLAY' | 'PAUSE' | 'AUTO_PAUSE';
export type OperationalStatus = 'ACTIVE' | 'CLOSED';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED';
export type EmploymentStatus = 'ACTIVE' | 'INACTIVE';
export type IdentityStatus = 'UNVERIFIED' | 'VERIFIED' | 'MERGED';
export type DeviceStatus = 'ACTIVE' | 'MAINTENANCE' | 'RETIRED';
export type DeviceLiveState =
  | 'AVAILABLE'
  | 'IN_USE'
  | 'COOLDOWN'
  | 'NEEDS_REVIEW'
  | 'UNDER_REVIEW'
  | 'MAINTENANCE';

export type BookingType = 'ONLINE' | 'WALK_IN';
export type PaymentStatus = 'PENDING' | 'PAID' | 'REFUNDED' | 'COMPENSATION';
export type BookingStatus =
  | 'RESERVED'
  | 'PENDING_PAYMENT'
  | 'CONFIRMED'
  | 'EXPIRED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'NO_SHOW'
  | 'AFFECTED'
  | 'COMPENSATION_GRANTED'
  | 'RESCHEDULED';

export type CashTransactionType = 'CASH_IN' | 'CASH_OUT' | 'ADJUSTMENT';
export type ExpenseScope = 'BRANCH' | 'CENTRAL';
export type ExpenseCategory = 'PLN' | 'PDAM' | 'GALON' | 'GCP' | 'MAINTENANCE' | 'OTHER';
export type ApprovalStatus = 'DRAFT' | 'APPROVED' | 'REJECTED';
export type PayrollPoolStatus = 'PENDING' | 'LOCKED' | 'PAID';
export type TopUpStatus =
  | 'TICKET_CREATED'
  | 'QRIS_ISSUED'
  | 'PAYMENT_PENDING'
  | 'PAYMENT_VERIFIED'
  | 'TICKET_PAID'
  | 'CHAT_ACKNOWLEDGED'
  | 'EXPIRED'
  | 'REVIEW_REQUIRED';

export type AnomalySeverity = 'INFO' | 'WARNING' | 'CRITICAL';
export type AnomalyStatus = 'OPEN' | 'REVIEWING' | 'RESOLVED';

export type AnomalyCode =
  | 'OPS-001'
  | 'OPS-002'
  | 'OPS-003'
  | 'OPS-004'
  | 'FIN-001'
  | 'FIN-002'
  | 'FIN-003'
  | 'FIN-004'
  | 'FRD-001'
  | 'FRD-002'
  | 'SOP-001'
  | 'ATT-001';

export interface Branch {
  id: string;
  branchCode: string;
  branchName: string;
  address: string;
  city: string;
  phone: string;
  timezone: string;
  openingTime: string; // HH:mm, default 07:00
  closingTime: string; // HH:mm, default 16:00
  payrollStatus: PayrollStatus;
  operationalStatus: OperationalStatus;
  pauseReason: string | null;
  sessionPriceRupiah: number; // integer Rupiah
  sessionDurationMinutes: number; // default 60
  createdAt: string;
}

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  phone: string;
  googleId: string | null;
  accountStatus: AccountStatus;
  role: UserRole;
  createdAt: string;
}

export interface Staff {
  id: string;
  userId: string;
  fullName: string;
  staffCode: string;
  staffRole: 'OWNER' | 'ADMIN' | 'EMPLOYEE';
  branchId: string;
  assignedBranchIds: string[]; // pivot staff_branches
  employmentStatus: EmploymentStatus;
  createdAt: string;
}

export interface Patient {
  id: string;
  userId: string | null; // null for walk-in without account
  fullName: string;
  phone: string | null;
  primaryBranchId: string;
  identityStatus: IdentityStatus;
  mergedIntoPatientId: string | null;
  referralCode: string;
  validReferralCount: number;
  createdAt: string;
}

export interface Device {
  id: string;
  branchId: string;
  deviceCode: string;
  deviceName: string;
  accumulatedHours: number; // decimal hours tracked precisely
  maximumHours: number; // 21000
  warningThresholdHours: number; // default 20000
  deviceStatus: DeviceStatus;
  liveState: DeviceLiveState;
  lastSessionEnd: string | null; // ISO UTC
  activeSessionId: string | null;
}

export interface DeviceMaintenanceLog {
  id: string;
  deviceId: string;
  branchId: string;
  maintenanceType: 'PREVENTIVE' | 'CORRECTIVE' | 'CALIBRATION' | 'OVERHAUL';
  description: string;
  serviceCost: number; // integer Rupiah
  serviceDate: string; // YYYY-MM-DD
  recordedByStaffId: string;
  createdAt: string;
}

export interface DeviceSession {
  id: string;
  bookingId: string;
  branchId: string;
  deviceId: string;
  patientId: string;
  staffId: string;
  startedAt: string; // ISO UTC (server reference)
  endedAt: string | null; // ISO UTC
  plannedDurationMinutes: number;
  actualDurationMinutes: number | null;
  overrideReason: string | null;
  status: 'IN_USE' | 'COMPLETED' | 'NEEDS_REVIEW' | 'UNDER_REVIEW';
}

export interface PrayerBreak {
  id: string;
  branchId: string;
  date: string; // YYYY-MM-DD
  label: string; // e.g., Dzuhur, Ashar
  startTime: string; // HH:mm
  endTime: string; // HH:mm
}

export interface HolidayEntry {
  id: string;
  date: string; // YYYY-MM-DD
  name: string;
  branchId: string | null; // null = national
}

export interface Booking {
  id: string;
  bookingCode: string;
  branchId: string;
  patientId: string;
  deviceId: string;
  bookingDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  bookingType: BookingType;
  paymentMethod: 'QRIS' | 'CASH' | 'COMPENSATION_CREDIT';
  paymentStatus: PaymentStatus;
  bookingStatus: BookingStatus;
  priceLocked: number; // integer Rupiah, 0 if redeemed from compensation credit
  compensationParentId: string | null;
  compensationCreditId: string | null;
  createdByStaffId: string | null;
  paymentIntentId: string | null;
  qrisReference: string | null;
  createdAt: string;
}

export interface CompensationCredit {
  id: string;
  patientId: string;
  branchId: string;
  sourceBookingId: string;
  totalSessions: number; // 2x OriginalSession
  usedSessions: number;
  status: 'AVAILABLE' | 'PARTIAL' | 'USED' | 'EXPIRED';
  reason: string;
  expiresAt: string; // YYYY-MM-DD
  createdAt: string;
}

export interface PaymentTransaction {
  id: string;
  idempotencyKey: string;
  bookingId: string | null;
  topupRequestId: string | null;
  branchId: string;
  amount: number; // integer Rupiah
  method: 'QRIS' | 'CASH';
  qrisReference: string;
  webhookSignatureValid: boolean;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED';
  verifiedAt: string | null;
  createdAt: string;
}

export interface CashLedgerEntry {
  id: string;
  branchId: string;
  bookingId: string | null;
  transactionType: CashTransactionType;
  paymentChannel: 'CASH' | 'QRIS';
  amount: number; // integer Rupiah (positive for CASH_IN, negative or positive depending on adjustment)
  recordedByStaffId: string;
  cashSessionId: string;
  referenceNumber: string;
  note: string;
  createdAt: string;
}

export interface CashSettlement {
  id: string;
  branchId: string;
  staffId: string;
  settlementDate: string;
  cashReceived: number;
  cashSettled: number;
  cashExcess: number; // CashReceived - CashSettled
  note: string;
  createdAt: string;
}

export interface Expense {
  id: string;
  branchId: string | null; // null for CENTRAL (GCP)
  scope: ExpenseScope;
  expenseCategory: ExpenseCategory;
  description: string;
  amount: number; // integer Rupiah
  expenseDate: string; // YYYY-MM-DD
  amortizationStart: string; // YYYY-MM-DD
  amortizationEnd: string; // YYYY-MM-DD
  amortizationDays: number;
  approvalStatus: ApprovalStatus;
  evidenceRef: string | null;
  createdByStaffId: string;
  approvedByStaffId: string | null;
  createdAt: string;
}

export interface PayrollDistribution {
  id: string;
  payrollPoolId: string;
  recipientType: 'STAFF' | 'OWNER';
  staffId: string;
  recipientName: string;
  amount: number; // integer Rupiah
}

export interface PayrollPool {
  id: string;
  branchId: string;
  payrollDate: string; // YYYY-MM-DD
  completedRevenue: number; // integer Rupiah
  qrisRevenue: number;
  cashRevenue: number;
  amortizationTotal: number; // integer Rupiah (approved BRANCH expenses only)
  eligibleStaffCount: number;
  ownerShareCount: number; // default 1
  distributablePool: number; // completedRevenue - amortizationTotal
  perShareAmount: number; // integer Rupiah
  payrollStatus: PayrollPoolStatus;
  distributions: PayrollDistribution[];
  createdAt: string;
}

export interface AttendanceLog {
  id: string;
  branchId: string;
  staffId: string;
  date: string; // YYYY-MM-DD
  checkedInAt: string; // ISO UTC
  barcodeToken: string;
  isHoliday: boolean;
  eligibleForPayroll: boolean;
}

export interface TopUpRequest {
  id: string;
  staffId: string;
  staffName: string;
  branchId: string;
  ticketNumber: string;
  amount: number; // integer Rupiah
  qrisReference: string;
  status: TopUpStatus;
  paymentVerifiedAt: string | null;
  createdAt: string;
}

export interface AnomalyRuleConfig {
  code: AnomalyCode;
  name: string;
  condition: string;
  severity: AnomalySeverity;
  autoAction: string;
  enabled: boolean;
}

export interface AnomalyEvent {
  id: string;
  branchId: string;
  anomalyCode: AnomalyCode;
  severity: AnomalySeverity;
  sourceEntity: string;
  sourceId: string;
  description: string; // strictly non-PII
  evidence: Record<string, string | number | boolean>;
  status: AnomalyStatus;
  detectedAt: string;
  resolvedByStaffId: string | null;
  resolutionNote: string | null;
  resolvedAt: string | null;
}

export interface SystemCard {
  id: string;
  branchId: string;
  incidentKey: string;
  severity: 'CRITICAL' | 'WARNING';
  title: string;
  findings: string[];
  anomalyIds: string[];
  status: 'ACTIVE' | 'RESOLVED';
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  branchId: string;
  senderRole: 'OWNER' | 'ADMIN' | 'EMPLOYEE' | 'SYSTEM';
  senderName: string;
  message: string;
  systemCardId?: string;
  createdAt: string;
}

export interface PatientMergeRequest {
  id: string;
  sourceWalkInPatientId: string;
  targetAccountPatientId: string;
  branchId: string;
  confirmedNameAndBranch: boolean;
  confirmedVisitDate: string;
  livenessStatus: 'NOT_REQUIRED' | 'PENDING' | 'PASSED' | 'MANUAL_FALLBACK';
  status: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';
  createdAt: string;
}

export interface PriceAdvisory {
  id: string;
  branchId: string;
  currentPrice: number;
  suggestedPrice: number;
  utilizationRatePct: number;
  rationale: string;
  status: 'DRAFT' | 'APPROVED' | 'REJECTED';
  createdAt: string;
}

export interface AuditLog {
  id: string;
  branchId: string | null;
  actorUserId: string;
  actorName: string;
  actorRole: UserRole | 'SYSTEM';
  action: string;
  entityType: string;
  entityId: string;
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  createdAt: string;
}

export interface SystemSettings {
  timerToleranceMinutes: number; // owner configurable
  deviceCooldownMinutes: number; // 20
  patientGapHours: number; // 4
  deviceWarningThresholdHours: number; // 20000
  deviceMaxHours: number; // 21000
  enable3DFaceLiveness: boolean; // P2 feature flag
  paymentIntentExpiryMinutes: number; // 15
  compensationValidityDays: number; // 30
}

export interface ClinicState {
  currentDate: string; // YYYY-MM-DD operational date
  branches: Branch[];
  users: UserAccount[];
  staff: Staff[];
  patients: Patient[];
  devices: Device[];
  maintenanceLogs: DeviceMaintenanceLog[];
  deviceSessions: DeviceSession[];
  prayerBreaks: PrayerBreak[];
  holidays: HolidayEntry[];
  bookings: Booking[];
  compensationCredits: CompensationCredit[];
  paymentTransactions: PaymentTransaction[];
  cashLedger: CashLedgerEntry[];
  cashSettlements: CashSettlement[];
  expenses: Expense[];
  payrollPools: PayrollPool[];
  attendanceLogs: AttendanceLog[];
  topUpRequests: TopUpRequest[];
  anomalyRules: AnomalyRuleConfig[];
  anomalyEvents: AnomalyEvent[];
  systemCards: SystemCard[];
  chatMessages: ChatMessage[];
  mergeRequests: PatientMergeRequest[];
  priceAdvisories: PriceAdvisory[];
  auditLogs: AuditLog[];
  settings: SystemSettings;
}
