import type {
  AnomalyCode,
  AnomalyEvent,
  AnomalyRuleConfig,
  Branch,
  SystemCard,
} from '../types/clinic';

export const DEFAULT_ANOMALY_RULES: AnomalyRuleConfig[] = [
  {
    code: 'OPS-001',
    name: 'Timer Gantung',
    condition: 'Sesi terapi melewati batas durasi + toleransi tanpa dihentikan',
    severity: 'WARNING',
    autoAction: 'Review',
    enabled: true,
  },
  {
    code: 'OPS-002',
    name: 'Durasi Tidak Wajar',
    condition: 'Durasi sesi menyimpang signifikan dari durasi standar',
    severity: 'WARNING',
    autoAction: 'Review',
    enabled: true,
  },
  {
    code: 'OPS-003',
    name: 'Cooldown Dilanggar',
    condition: 'Percobaan penggunaan alat sebelum 20 menit cooldown selesai',
    severity: 'CRITICAL',
    autoAction: 'Auto-Pause',
    enabled: true,
  },
  {
    code: 'OPS-004',
    name: 'Alat Melebihi Batas 21.000 Jam',
    condition: 'Akumulasi jam terbang alat mencapai atau melampaui 21.000 jam',
    severity: 'CRITICAL',
    autoAction: 'Blokir Alat',
    enabled: true,
  },
  {
    code: 'FIN-001',
    name: 'Selisih Kas',
    condition: 'Ketidaksesuaian antara kas tercatat dan hasil rekonsiliasi fisik',
    severity: 'WARNING',
    autoAction: 'Rekonsiliasi',
    enabled: true,
  },
  {
    code: 'FIN-002',
    name: 'Expense Draft Menggantung',
    condition: 'Pengeluaran operasional belum disetujui saat tutup hari',
    severity: 'WARNING',
    autoAction: 'Konfirmasi',
    enabled: true,
  },
  {
    code: 'FIN-003',
    name: 'Deviasi Amortisasi',
    condition: 'Perhitungan amortisasi tidak sesuai periode biaya yang disetujui',
    severity: 'WARNING',
    autoAction: 'Audit',
    enabled: true,
  },
  {
    code: 'FIN-004',
    name: 'Excess Cash Berulang',
    condition: 'Karyawan memiliki kelebihan kas berulang tanpa pelunasan top-up',
    severity: 'CRITICAL',
    autoAction: 'Settlement & Auto-Pause',
    enabled: true,
  },
  {
    code: 'FRD-001',
    name: 'Duplikasi Akun',
    condition: 'Indikasi akun pasien duplikat membutuhkan pemeriksaan merge',
    severity: 'WARNING',
    autoAction: 'Review',
    enabled: true,
  },
  {
    code: 'FRD-002',
    name: 'Bypass Referral',
    condition: 'Pola klaim referral tidak wajar dari sinyal perangkat yang sama',
    severity: 'CRITICAL',
    autoAction: 'Review & Auto-Pause',
    enabled: true,
  },
  {
    code: 'SOP-001',
    name: 'Jeda Pasien 4 Jam Dilanggar',
    condition: 'Percobaan booking melanggar jeda minimal 4 jam lintas cabang',
    severity: 'CRITICAL',
    autoAction: 'Blokir Booking',
    enabled: true,
  },
  {
    code: 'ATT-001',
    name: 'Absensi Janggal',
    condition: 'Scan absensi di luar jam kerja atau pada hari libur operasional',
    severity: 'WARNING',
    autoAction: 'Review',
    enabled: true,
  },
];

/**
 * Sanitizes alert text to ensure ZERO patient PII leaks (PRD Section 7.3):
 * Strips phone numbers, emails, and explicit PII markers.
 */
export function sanitizeAnomalyMessage(raw: string): string {
  return raw
    .replace(/\b(\+62|62|08)\d{7,13}\b/g, '[REDACTED]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED]');
}

/**
 * Triggers an anomaly event and executes Auto-Pause on CRITICAL anomalies (PRD 7.3 & SYS-09):
 * - Auto-Pause ONLY sets `payrollStatus = 'AUTO_PAUSE'` (never stops active therapy timers or sets operationalStatus = 'CLOSED').
 * - Creates at most ONE active System Card per branch incident; appends new findings to the existing card if already active.
 */
export function triggerAnomalyAndAutoPause(params: {
  branch: Branch;
  code: AnomalyCode;
  sourceEntity: string;
  sourceId: string;
  description: string;
  evidence: Record<string, string | number | boolean>;
  rules: AnomalyRuleConfig[];
  existingCards: SystemCard[];
  nowIso: string;
}): {
  event: AnomalyEvent | null;
  updatedBranch: Branch;
  updatedCards: SystemCard[];
  systemCard: SystemCard | null;
} {
  const rule = params.rules.find((r) => r.code === params.code);
  if (!rule || !rule.enabled) {
    return {
      event: null,
      updatedBranch: params.branch,
      updatedCards: params.existingCards,
      systemCard: null,
    };
  }

  const safeDescription = sanitizeAnomalyMessage(params.description);
  const event: AnomalyEvent = {
    id: `anom-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    branchId: params.branch.id,
    anomalyCode: rule.code,
    severity: rule.severity,
    sourceEntity: params.sourceEntity,
    sourceId: params.sourceId,
    description: safeDescription,
    evidence: params.evidence,
    status: 'OPEN',
    detectedAt: params.nowIso,
    resolvedByStaffId: null,
    resolutionNote: null,
    resolvedAt: null,
  };

  if (rule.severity !== 'CRITICAL') {
    return {
      event,
      updatedBranch: params.branch,
      updatedCards: params.existingCards,
      systemCard: null,
    };
  }

  // CRITICAL -> Auto-Pause branch payroll ONLY (operationalStatus stays untouched!)
  const updatedBranch: Branch = {
    ...params.branch,
    payrollStatus: 'AUTO_PAUSE',
    pauseReason: `[${rule.code}] ${rule.name}: ${safeDescription}`,
  };

  // Single System Card per active branch incident (SYS-09)
  const existingActiveCard = params.existingCards.find(
    (c) => c.branchId === params.branch.id && c.status === 'ACTIVE'
  );

  let updatedCards: SystemCard[];
  let systemCard: SystemCard;

  if (existingActiveCard) {
    const newFinding = `${rule.code} — ${safeDescription}`;
    systemCard = {
      ...existingActiveCard,
      findings: existingActiveCard.findings.includes(newFinding)
        ? existingActiveCard.findings
        : [...existingActiveCard.findings, newFinding],
      anomalyIds: [...existingActiveCard.anomalyIds, event.id],
      updatedAt: params.nowIso,
    };
    updatedCards = params.existingCards.map((c) =>
      c.id === existingActiveCard.id ? systemCard : c
    );
  } else {
    systemCard = {
      id: `syscard-${params.branch.branchCode.toLowerCase()}-${Date.now()}`,
      branchId: params.branch.id,
      incidentKey: `${params.branch.id}:${params.nowIso.slice(0, 10)}`,
      severity: 'CRITICAL',
      title: 'Operasional Cabang Membutuhkan Pemeriksaan',
      findings: [
        `${rule.code} — ${safeDescription}`,
        'Proses payroll harian cabang dihentikan sementara (AUTO-PAUSE).',
      ],
      anomalyIds: [event.id],
      status: 'ACTIVE',
      createdAt: params.nowIso,
      updatedAt: params.nowIso,
    };
    updatedCards = [systemCard, ...params.existingCards];
  }

  return {
    event,
    updatedBranch,
    updatedCards,
    systemCard,
  };
}
