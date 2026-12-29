import React from 'react';
import { AlertTriangle, CheckCircle2, X, Clock, Wallet, MessageSquare } from 'lucide-react';
import type { Branch, SystemCard } from '../../types/clinic';

export interface ToastNotice {
  id: string;
  type: 'success' | 'error';
  message: string;
}

export const FeedbackBanner: React.FC<{
  notice: ToastNotice | null;
  onDismiss: () => void;
}> = ({ notice, onDismiss }) => {
  if (!notice) return null;
  const isSuccess = notice.type === 'success';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`mb-5 flex items-start justify-between gap-4 rounded-lg border px-4 py-3 text-sm ${
        isSuccess
          ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#14532D]'
          : 'border-[#FECACA] bg-[#FEF2F2] text-[#7F1D1D]'
      }`}
    >
      <div className="flex items-start gap-2.5">
        {isSuccess ? (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" aria-hidden="true" />
        ) : (
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
        )}
        <p className="leading-relaxed">{notice.message}</p>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Tutup notifikasi"
        className="rounded p-1 text-current/70 hover:bg-black/5 hover:text-current"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};

export const SystemCardAlert: React.FC<{
  card: SystemCard;
  branch?: Branch;
  onNavigate?: (tab: string) => void;
}> = ({ card, branch, onNavigate }) => {
  return (
    <section
      aria-label={`System Alert ${branch?.branchName ?? ''}`}
      className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#FECACA] pb-3">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-[#991B1B]">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
          <span>SYSTEM ALERT</span>
          <span aria-hidden="true">·</span>
          <span>{card.severity}</span>
          <span aria-hidden="true">·</span>
          <span>Status: {branch?.payrollStatus ?? 'AUTO_PAUSE'}</span>
        </div>
        <span className="font-mono text-xs text-[#7F1D1D] tabular-nums">
          {branch?.branchName ?? card.branchId}
        </span>
      </div>

      <h3 className="mt-3 text-base font-semibold text-[#450A0A]">{card.title}</h3>
      <p className="mt-1 text-xs text-[#7F1D1D]">
        Otomatisasi payroll cabang dihentikan sementara untuk pemeriksaan. Sesi terapi aktif dan data transaksi tetap berjalan aman.
      </p>

      <ul className="mt-3 space-y-1.5 text-sm text-[#7F1D1D]">
        {card.findings.map((finding, idx) => (
          <li key={idx} className="flex items-start gap-2">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#B91C1C]" aria-hidden="true" />
            <span>{finding}</span>
          </li>
        ))}
      </ul>

      {onNavigate && (
        <div className="mt-4 flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => onNavigate('timer')}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#FCA5A5] bg-white px-3.5 py-2 text-xs font-medium text-[#7F1D1D] transition-colors hover:bg-[#FEE2E2] whitespace-nowrap shrink-0"
          >
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            Cek Timer
          </button>
          <button
            type="button"
            onClick={() => onNavigate('finance')}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#FCA5A5] bg-white px-3.5 py-2 text-xs font-medium text-[#7F1D1D] transition-colors hover:bg-[#FEE2E2] whitespace-nowrap shrink-0"
          >
            <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
            Cocokkan Kas
          </button>
          <button
            type="button"
            onClick={() => onNavigate('chat')}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#FCA5A5] bg-white px-3.5 py-2 text-xs font-medium text-[#7F1D1D] transition-colors hover:bg-[#FEE2E2] whitespace-nowrap shrink-0"
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            Konfirmasi Chat
          </button>
          <button
            type="button"
            onClick={() => onNavigate('anomalies')}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#991B1B] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#7F1D1D] whitespace-nowrap shrink-0"
          >
            Tindak Lanjut Anomali
          </button>
        </div>
      )}
    </section>
  );
};
