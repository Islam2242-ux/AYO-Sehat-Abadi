import React, { useState } from 'react';
import { ShieldAlert, CheckCircle2, FileText, Zap } from 'lucide-react';
import { useClinic } from '../../store/clinicStore';
import type { AnomalyCode } from '../../types/clinic';
import { SystemCardAlert } from '../ui/FeedbackBanner';

interface Props {
  onNavigate: (tab: string) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const AnomalyAuditView: React.FC<Props> = ({ onNavigate, onNotify }) => {
  const {
    state,
    activeRole,
    selectedBranchId,
    toggleAnomalyRule,
    resolveAnomalyEvent,
    triggerManualAnomalySimulation,
  } = useClinic();

  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});
  const [simBranchId, setSimBranchId] = useState(
    selectedBranchId === 'ALL' ? state.branches[0].id : selectedBranchId
  );
  const [simCode, setSimCode] = useState<AnomalyCode>('OPS-003');
  const [simDesc, setSimDesc] = useState(
    'Deteksi percobaan bypass cooldown 20 menit pada perangkat terapi di shift siang.'
  );

  const visibleBranchIds = new Set(
    selectedBranchId === 'ALL' ? state.branches.map((b) => b.id) : [selectedBranchId]
  );

  const visibleAnomalies = state.anomalyEvents.filter((a) => visibleBranchIds.has(a.branchId));
  const visibleCards = state.systemCards.filter(
    (c) => c.status === 'ACTIVE' && visibleBranchIds.has(c.branchId)
  );
  const visibleAudits = state.auditLogs.filter(
    (l) => l.branchId === null || visibleBranchIds.has(l.branchId)
  );

  const handleSimulate = (e: React.FormEvent) => {
    e.preventDefault();
    const res = triggerManualAnomalySimulation({
      branchId: simBranchId,
      code: simCode,
      description: simDesc,
    });
    onNotify(res.ok ? 'success' : 'error', res.message);
  };

  return (
    <div className="space-y-8">
      {/* Active System Cards */}
      {visibleCards.length > 0 && (
        <div className="space-y-4">
          {visibleCards.map((card) => (
            <SystemCardAlert
              key={card.id}
              card={card}
              branch={state.branches.find((b) => b.id === card.branchId)}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      )}

      {/* Top Grid: Anomaly Events Queue + Rule-Based Engine Simulator */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <section className="xl:col-span-2 rounded-lg border border-[#E2E8E5] bg-white p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#EDF1EF] pb-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-[#B91C1C]" aria-hidden="true" />
              <h2 className="text-base font-semibold text-[#14201E]">
                Daftar Insiden Anomali (Tanpa PII Pasien)
              </h2>
            </div>
            <span className="font-mono text-xs text-[#526561]">
              {visibleAnomalies.filter((a) => a.status !== 'RESOLVED').length} terbuka
            </span>
          </div>

          <div className="space-y-3">
            {visibleAnomalies.map((anom) => {
              const br = state.branches.find((b) => b.id === anom.branchId);
              const isResolved = anom.status === 'RESOLVED';

              return (
                <div
                  key={anom.id}
                  className={`rounded-md border p-4 ${
                    isResolved
                      ? 'border-[#E6ECE9] bg-[#F8FAF9]'
                      : anom.severity === 'CRITICAL'
                      ? 'border-[#FCA5A5] bg-[#FEF2F2]'
                      : 'border-[#FDE68A] bg-[#FFFBEB]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="font-mono font-semibold text-[#14201E]">
                      <span>{anom.anomalyCode}</span>
                      <span className="mx-1.5 text-[#9AA8A4]" aria-hidden="true">·</span>
                      <span
                        className={
                          anom.severity === 'CRITICAL'
                            ? 'text-[#B91C1C]'
                            : 'text-[#B45309]'
                        }
                      >
                        {anom.severity}
                      </span>
                      <span className="mx-1.5 text-[#9AA8A4]" aria-hidden="true">·</span>
                      <span>{br?.branchName}</span>
                    </div>
                    <span className="font-mono text-[11px] font-semibold text-[#526561]">
                      {anom.status}
                    </span>
                  </div>

                  <p className="mt-2 text-sm text-[#14201E]">{anom.description}</p>
                  <p className="mt-1.5 font-mono text-[11px] text-[#526561]">
                    Bukti non-sensitif: {JSON.stringify(anom.evidence)}
                  </p>

                  {isResolved ? (
                    <p className="mt-2 text-xs text-[#15803D]">
                      Diselesaikan: {anom.resolutionNote}
                    </p>
                  ) : (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <label htmlFor={`res-${anom.id}`} className="sr-only">
                        Catatan penyelesaian anomali {anom.anomalyCode}
                      </label>
                      <input
                        id={`res-${anom.id}`}
                        type="text"
                        value={resolutionNotes[anom.id] ?? ''}
                        onChange={(e) =>
                          setResolutionNotes((prev) => ({
                            ...prev,
                            [anom.id]: e.target.value,
                          }))
                        }
                        placeholder="Catatan hasil pemeriksaan audit..."
                        className="flex-1 min-w-[200px] rounded-md border border-[#D1DCD7] bg-white px-3 py-1.5 text-xs text-[#14201E]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const res = resolveAnomalyEvent(
                            anom.id,
                            resolutionNotes[anom.id] ?? ''
                          );
                          onNotify(res.ok ? 'success' : 'error', res.message);
                        }}
                        className="inline-flex items-center gap-1 rounded-md bg-[#0F5C52] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B473F] whitespace-nowrap"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Selesaikan
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Anomaly Simulation Panel to test Auto-Pause + System Card */}
        <form
          onSubmit={handleSimulate}
          className="rounded-lg border border-[#E2E8E5] bg-white p-5 space-y-3.5 self-start"
        >
          <div className="flex items-center gap-2 border-b border-[#EDF1EF] pb-3">
            <Zap className="h-4 w-4 text-[#B91C1C]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#14201E]">
              Uji Mesin Anomali & Auto-Pause
            </h3>
          </div>
          <p className="text-xs text-[#526561]">
            Anomali tingkat CRITICAL akan langsung menghentikan payroll cabang (AUTO-PAUSE) dan menerbitkan tepat 1 System Card per insiden tanpa mengganggu sesi terapi aktif.
          </p>

          <div>
            <label htmlFor="sim-branch" className="block text-xs font-medium text-[#374B47]">
              Target Cabang
            </label>
            <select
              id="sim-branch"
              value={simBranchId}
              onChange={(e) => setSimBranchId(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 text-sm"
            >
              {state.branches
                .filter((b) => visibleBranchIds.has(b.id))
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.branchName} ({b.payrollStatus})
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label htmlFor="sim-code" className="block text-xs font-medium text-[#374B47]">
              Kode Aturan Anomali
            </label>
            <select
              id="sim-code"
              value={simCode}
              onChange={(e) => setSimCode(e.target.value as AnomalyCode)}
              className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 text-sm"
            >
              {state.anomalyRules.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.code} ({r.severity}) — {r.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sim-desc" className="block text-xs font-medium text-[#374B47]">
              Deskripsi Temuan (Otomatis Disanitasi Non-PII)
            </label>
            <textarea
              id="sim-desc"
              rows={2}
              required
              value={simDesc}
              onChange={(e) => setSimDesc(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#D1DCD7] px-3 py-2 text-xs text-[#14201E]"
            />
          </div>

          <button
            type="submit"
            className="w-full rounded-md bg-[#B91C1C] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#991B1B]"
          >
            Jalankan Deteksi Anomali
          </button>
        </form>
      </div>

      {/* Rule-Based Catalog (All 12 PRD §7.2 Rules) */}
      <section className="rounded-lg border border-[#E2E8E5] bg-white">
        <div className="border-b border-[#E2E8E5] px-5 py-4">
          <h2 className="text-base font-semibold text-[#14201E]">
            Katalog 12 Aturan Rule-Based Anomaly Engine
          </h2>
          <p className="text-xs text-[#526561]">
            Setiap aturan dapat diaktifkan atau dinonaktifkan oleh Owner melalui konfigurasi terpusat.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E2E8E5] bg-[#F8FAF9] text-xs font-medium text-[#526561]">
                <th className="px-5 py-3">Kode</th>
                <th className="px-4 py-3">Nama & Kondisi Pemicu</th>
                <th className="px-4 py-3">Severity</th>
                <th className="px-4 py-3">Tindakan Otomatis</th>
                <th className="px-5 py-3 text-right">Status Aturan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1EF]">
              {state.anomalyRules.map((rule) => (
                <tr key={rule.code}>
                  <td className="px-5 py-3 font-mono text-xs font-bold text-[#14201E]">
                    {rule.code}
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-xs font-semibold text-[#14201E]">{rule.name}</p>
                    <p className="text-xs text-[#526561]">{rule.condition}</p>
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold">
                    <span
                      className={
                        rule.severity === 'CRITICAL' ? 'text-[#B91C1C]' : 'text-[#B45309]'
                      }
                    >
                      {rule.severity}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-[#374B47]">{rule.autoAction}</td>
                  <td className="px-5 py-3 text-right">
                    <button
                      type="button"
                      disabled={activeRole !== 'OWNER'}
                      onClick={() => toggleAnomalyRule(rule.code)}
                      className={`rounded-md border px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-60 ${
                        rule.enabled
                          ? 'border-[#0F5C52] bg-[#F0F7F5] text-[#0F5C52]'
                          : 'border-[#D1DCD7] bg-white text-[#6B7C78]'
                      }`}
                    >
                      {rule.enabled ? 'Aktif' : 'Nonaktif'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Immutable Audit Trail (PRD §3.2 L & SYS-08) */}
      <section className="rounded-lg border border-[#E2E8E5] bg-white">
        <div className="flex items-center gap-2 border-b border-[#E2E8E5] px-5 py-4">
          <FileText className="h-4 w-4 text-[#0F5C52]" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-[#14201E]">
              Audit Trail Permanen (audit_logs · Append-Only)
            </h2>
            <p className="text-xs text-[#526561]">
              Seluruh perubahan status kritikal, approval biaya, override timer, dan auto-pause tercatat permanen.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E8E5] bg-[#F8FAF9] font-medium text-[#526561]">
                <th className="px-5 py-3">Waktu (UTC)</th>
                <th className="px-4 py-3">Pelaku</th>
                <th className="px-4 py-3">Tindakan</th>
                <th className="px-4 py-3">Entitas</th>
                <th className="px-5 py-3">Perubahan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1EF]">
              {visibleAudits.slice(0, 15).map((log) => (
                <tr key={log.id}>
                  <td className="px-5 py-2.5 font-mono text-[#526561] tabular-nums whitespace-nowrap">
                    {log.createdAt.replace('T', ' ').slice(0, 19)}
                  </td>
                  <td className="px-4 py-2.5 font-medium text-[#14201E] whitespace-nowrap">
                    {log.actorName} · {log.actorRole}
                  </td>
                  <td className="px-4 py-2.5 font-mono font-semibold text-[#0F5C52] whitespace-nowrap">
                    {log.action}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[#526561]">
                    {log.entityType}:{log.entityId}
                  </td>
                  <td className="px-5 py-2.5 font-mono text-[11px] text-[#374B47] max-w-xs truncate">
                    {JSON.stringify(log.newValues)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
