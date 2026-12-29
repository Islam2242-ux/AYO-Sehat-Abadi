import React from 'react';
import { Play, Pause, ArrowRight, ShieldAlert, Server, HardDrive } from 'lucide-react';
import { useClinic } from '../../store/clinicStore';
import {
  calculateDailyBranchAmortization,
  calculateDailyPayrollPool,
  calculateNetOwnerProfit,
  formatRupiah,
} from '../../engine/financeEngine';
import { getRemainingDeviceHours } from '../../engine/bookingRules';
import { SystemCardAlert } from '../ui/FeedbackBanner';

interface OverviewViewProps {
  onNavigate: (tab: string) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({ onNavigate, onNotify }) => {
  const {
    state,
    activeRole,
    selectedBranchId,
    setBranchPayrollStatus,
  } = useClinic();

  const visibleBranches =
    selectedBranchId === 'ALL'
      ? state.branches
      : state.branches.filter((b) => b.id === selectedBranchId);

  const visibleBranchIds = new Set(visibleBranches.map((b) => b.id));

  const todayBookings = state.bookings.filter(
    (b) => b.bookingDate === state.currentDate && visibleBranchIds.has(b.branchId)
  );
  const completedPaidBookings = todayBookings.filter(
    (b) =>
      b.bookingStatus === 'COMPLETED' &&
      b.paymentStatus === 'PAID' &&
      b.paymentMethod !== 'COMPENSATION_CREDIT'
  );
  const totalCompletedRevenue = completedPaidBookings.reduce(
    (sum, b) => sum + b.priceLocked,
    0
  );
  const qrisRevenue = completedPaidBookings
    .filter((b) => b.paymentMethod === 'QRIS')
    .reduce((sum, b) => sum + b.priceLocked, 0);
  const cashRevenue = completedPaidBookings
    .filter((b) => b.paymentMethod === 'CASH')
    .reduce((sum, b) => sum + b.priceLocked, 0);

  const dailyAmortizationTotal = visibleBranches.reduce(
    (sum, br) =>
      sum +
      calculateDailyBranchAmortization(state.expenses, br.id, state.currentDate)
        .totalDailyAmortization,
    0
  );

  const livePools = visibleBranches.map((br) =>
    calculateDailyPayrollPool({
      branch: br,
      payrollDate: state.currentDate,
      bookings: state.bookings,
      expenses: state.expenses,
      attendanceLogs: state.attendanceLogs,
      staff: state.staff,
      nowIso: new Date().toISOString(),
    })
  );

  const totalDistributablePool = livePools.reduce(
    (sum, p) => sum + Math.max(0, p.distributablePool),
    0
  );

  const presentStaffCount = state.attendanceLogs.filter(
    (a) =>
      a.date === state.currentDate &&
      a.eligibleForPayroll &&
      !a.isHoliday &&
      visibleBranchIds.has(a.branchId)
  ).length;

  const openAnomalies = state.anomalyEvents.filter(
    (a) => a.status !== 'RESOLVED' && visibleBranchIds.has(a.branchId)
  );
  const activeSystemCards = state.systemCards.filter(
    (c) => c.status === 'ACTIVE' && visibleBranchIds.has(c.branchId)
  );

  const gcpExpensesTotal = state.expenses
    .filter((e) => e.scope === 'CENTRAL' && e.approvalStatus === 'APPROVED')
    .reduce((sum, e) => sum + e.amount, 0);

  const ownerNet = calculateNetOwnerProfit({
    payrollPools: [...livePools, ...state.payrollPools],
    expenses: state.expenses,
  });

  const handleTogglePayroll = (branchId: string, current: string) => {
    const targetStatus = current === 'PLAY' ? 'PAUSE' : 'PLAY';
    const res = setBranchPayrollStatus(
      branchId,
      targetStatus,
      targetStatus === 'PAUSE' ? 'Dijeda manual untuk verifikasi harian' : undefined
    );
    onNotify(res.ok ? 'success' : 'error', res.message);
  };

  return (
    <div className="space-y-8">
      {/* Active Critical System Cards */}
      {activeSystemCards.length > 0 && (
        <div className="space-y-4">
          {activeSystemCards.map((card) => (
            <SystemCardAlert
              key={card.id}
              card={card}
              branch={state.branches.find((b) => b.id === card.branchId)}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      )}

      {/* Primary KPI Strip */}
      <section aria-label="Ringkasan Operasional Hari Ini">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-lg border border-[#E2E8E5] bg-white p-5">
            <p className="text-xs font-medium text-[#526561]">Pendapatan Completed Hari Ini</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[#14201E] tabular-nums">
              {formatRupiah(totalCompletedRevenue)}
            </p>
            <p className="mt-2 text-xs text-[#526561] tabular-nums">
              QRIS {formatRupiah(qrisRevenue)} · Tunai {formatRupiah(cashRevenue)}
            </p>
          </div>

          <div className="rounded-lg border border-[#E2E8E5] bg-white p-5">
            <p className="text-xs font-medium text-[#526561]">Estimasi Pool Gaji Harian</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[#0F5C52] tabular-nums">
              {formatRupiah(totalDistributablePool)}
            </p>
            <p className="mt-2 text-xs text-[#526561] tabular-nums">
              Amortisasi Opsi B: {formatRupiah(dailyAmortizationTotal)} · Hadir: {presentStaffCount} staf
            </p>
          </div>

          <div className="rounded-lg border border-[#E2E8E5] bg-white p-5">
            <p className="text-xs font-medium text-[#526561]">
              {activeRole === 'OWNER' ? 'Biaya Pusat (GCP Billing)' : 'Sesi Terapi Cabang'}
            </p>
            {activeRole === 'OWNER' ? (
              <>
                <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[#14201E] tabular-nums">
                  {formatRupiah(gcpExpensesTotal)}
                </p>
                <p className="mt-2 text-xs text-[#526561]">
                  Scope CENTRAL · Tidak memotong pool cabang
                </p>
              </>
            ) : (
              <>
                <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[#14201E] tabular-nums">
                  {todayBookings.length} sesi
                </p>
                <p className="mt-2 text-xs text-[#526561] tabular-nums">
                  {completedPaidBookings.length} selesai ·{' '}
                  {todayBookings.filter((b) => b.bookingStatus === 'IN_PROGRESS').length} berjalan
                </p>
              </>
            )}
          </div>

          <div className="rounded-lg border border-[#E2E8E5] bg-white p-5">
            <p className="text-xs font-medium text-[#526561]">Anomali Terbuka</p>
            <p
              className={`mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums ${
                openAnomalies.some((a) => a.severity === 'CRITICAL')
                  ? 'text-[#B91C1C]'
                  : openAnomalies.length > 0
                  ? 'text-[#B45309]'
                  : 'text-[#15803D]'
              }`}
            >
              {openAnomalies.length} temuan
            </p>
            <p className="mt-2 text-xs text-[#526561]">
              {openAnomalies.filter((a) => a.severity === 'CRITICAL').length} critical ·{' '}
              {openAnomalies.filter((a) => a.severity === 'WARNING').length} warning
            </p>
          </div>
        </div>
      </section>

      {/* Multi-Branch Operational & Payroll Control Table */}
      <section className="rounded-lg border border-[#E2E8E5] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8E5] px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-[#14201E]">
              Status Operasional & Kontrol Play/Pause Cabang
            </h2>
            <p className="mt-0.5 text-xs text-[#526561]">
              Status payroll dipisahkan dari status operasional: pause payroll tidak menghentikan timer sesi aktif.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('branches')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F5C52] hover:underline whitespace-nowrap shrink-0"
          >
            Kelola Cabang & Alat
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E2E8E5] bg-[#F8FAF9] text-xs font-medium text-[#526561]">
                <th className="px-5 py-3">Cabang</th>
                <th className="px-4 py-3">Operasional</th>
                <th className="px-4 py-3">Status Payroll</th>
                <th className="px-4 py-3 text-right">Hadir</th>
                <th className="px-4 py-3 text-right">Pendapatan</th>
                <th className="px-4 py-3 text-right">Pool / Porsi</th>
                <th className="px-5 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1EF]">
              {visibleBranches.map((br) => {
                const pool = livePools.find((p) => p.branchId === br.id)!;
                const isPaused = br.payrollStatus !== 'PLAY';

                return (
                  <tr key={br.id} className="hover:bg-[#FAFCFB]">
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-[#14201E]">{br.branchName}</p>
                      <p className="text-xs text-[#526561] tabular-nums">
                        {br.branchCode} · {br.openingTime}–{br.closingTime} · Tarif{' '}
                        {formatRupiah(br.sessionPriceRupiah)}
                      </p>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`text-xs font-semibold ${
                          br.operationalStatus === 'ACTIVE' ? 'text-[#15803D]' : 'text-[#B91C1C]'
                        }`}
                      >
                        {br.operationalStatus === 'ACTIVE' ? 'Aktif' : 'Ditutup'}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`text-xs font-semibold ${
                          br.payrollStatus === 'PLAY'
                            ? 'text-[#15803D]'
                            : br.payrollStatus === 'AUTO_PAUSE'
                            ? 'text-[#B91C1C]'
                            : 'text-[#B45309]'
                        }`}
                      >
                        {br.payrollStatus === 'PLAY'
                          ? 'PLAY'
                          : br.payrollStatus === 'AUTO_PAUSE'
                          ? 'AUTO-PAUSE'
                          : 'PAUSE'}
                      </span>
                      {br.pauseReason && (
                        <p className="mt-0.5 max-w-[220px] truncate text-xs text-[#6B7C78]">
                          {br.pauseReason}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs text-[#14201E] tabular-nums">
                      {pool.eligibleStaffCount} + 1 Owner
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs font-medium text-[#14201E] tabular-nums">
                      {formatRupiah(pool.completedRevenue)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold text-[#0F5C52] tabular-nums">
                      {formatRupiah(pool.perShareAmount)}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {(activeRole === 'OWNER' || activeRole === 'ADMIN') && (
                        <button
                          type="button"
                          onClick={() => handleTogglePayroll(br.id, br.payrollStatus)}
                          className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            isPaused
                              ? 'border-[#0F5C52] bg-[#0F5C52] text-white hover:bg-[#0B473F]'
                              : 'border-[#D1DCD7] bg-white text-[#14201E] hover:bg-[#F3F6F4]'
                          }`}
                        >
                          {isPaused ? (
                            <>
                              <Play className="h-3.5 w-3.5" aria-hidden="true" />
                              Resume Play
                            </>
                          ) : (
                            <>
                              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                              Pause Payroll
                            </>
                          )}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Two-Column Secondary Grid: Device Health & Operational Readiness */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Device Fleet Capacity Overview */}
        <section className="rounded-lg border border-[#E2E8E5] bg-white p-5">
          <div className="flex items-center justify-between border-b border-[#EDF1EF] pb-3">
            <div>
              <h2 className="text-base font-semibold text-[#14201E]">
                Kapasitas Alat Terapi (Batas 21.000 Jam)
              </h2>
              <p className="text-xs text-[#526561]">
                Peringatan otomatis pada 20.000 jam · Blokir otomatis pada 21.000 jam
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('timer')}
              className="text-xs font-medium text-[#0F5C52] hover:underline whitespace-nowrap shrink-0"
            >
              Buka Timer
            </button>
          </div>

          <div className="mt-4 divide-y divide-[#EDF1EF]">
            {state.devices
              .filter((d) => visibleBranchIds.has(d.branchId))
              .map((dev) => {
                const pct = Math.min(100, Math.round((dev.accumulatedHours / dev.maximumHours) * 100));
                const rem = getRemainingDeviceHours(dev);
                const isNearLimit = dev.accumulatedHours >= dev.warningThresholdHours;
                const isBlocked = dev.accumulatedHours >= dev.maximumHours || dev.deviceStatus !== 'ACTIVE';

                return (
                  <div key={dev.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <div>
                        <span className="font-mono text-xs font-semibold text-[#14201E]">
                          {dev.deviceCode}
                        </span>
                        <span className="mx-1.5 text-[#9AA8A4]" aria-hidden="true">·</span>
                        <span className="text-[#374B47]">{dev.deviceName}</span>
                      </div>
                      <span
                        className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                          isBlocked
                            ? 'text-[#B91C1C]'
                            : dev.liveState === 'IN_USE'
                            ? 'text-[#0F5C52]'
                            : dev.liveState === 'COOLDOWN'
                            ? 'text-[#B45309]'
                            : 'text-[#15803D]'
                        }`}
                      >
                        {dev.liveState}
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E8EEEC]">
                      <div
                        className={`h-full rounded-full ${
                          isBlocked
                            ? 'bg-[#B91C1C]'
                            : isNearLimit
                            ? 'bg-[#D97706]'
                            : 'bg-[#0F5C52]'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-xs text-[#526561] font-mono tabular-nums">
                      <span>
                        Terpakai: {dev.accumulatedHours.toLocaleString('id-ID')} /{' '}
                        {dev.maximumHours.toLocaleString('id-ID')} jam
                      </span>
                      <span>Sisa: {rem.toLocaleString('id-ID')} jam</span>
                    </div>
                  </div>
                );
              })}
          </div>
        </section>

        {/* Hybrid Server, Backup & Owner Net Summary (PRD §6.3) */}
        <section className="rounded-lg border border-[#E2E8E5] bg-white p-5">
          <div className="flex items-center justify-between border-b border-[#EDF1EF] pb-3">
            <div>
              <h2 className="text-base font-semibold text-[#14201E]">
                {activeRole === 'OWNER'
                  ? 'Infrastruktur Hybrid & Ringkasan Laba Owner'
                  : 'Antrean Audit & Tindakan Cabang'}
              </h2>
              <p className="text-xs text-[#526561]">
                {activeRole === 'OWNER'
                  ? 'Kesiapan server lokal, target RPO/RTO backup, dan profit bersih pasca GCP'
                  : 'Daftar anomali dan persetujuan cabang yang memerlukan tindak lanjut'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('anomalies')}
              className="text-xs font-medium text-[#0F5C52] hover:underline whitespace-nowrap shrink-0"
            >
              Anomaly Center
            </button>
          </div>

          {activeRole === 'OWNER' ? (
            <div className="mt-4 divide-y divide-[#EDF1EF]">
              <div className="grid grid-cols-1 gap-5 pb-4 sm:grid-cols-2">
                <div>
                  <div className="flex items-center gap-2 text-xs font-medium text-[#526561]">
                    <Server className="h-3.5 w-3.5 text-[#0F5C52]" aria-hidden="true" />
                    Arsitektur Data
                  </div>
                  <p className="mt-1.5 text-sm font-semibold text-[#14201E]">
                    Mode Penyimpanan Lokal
                  </p>
                  <p className="mt-0.5 text-xs text-[#526561]">
                    Siap dihubungkan ke PostgreSQL 16+ & API Laravel
                  </p>
                </div>
                <div>
                  <div className="flex items-center gap-2 text-xs font-medium text-[#526561]">
                    <HardDrive className="h-3.5 w-3.5 text-[#0F5C52]" aria-hidden="true" />
                    Kebijakan Backup
                  </div>
                  <p className="mt-1.5 font-mono text-sm font-semibold text-[#14201E] tabular-nums">
                    RPO 15m · RTO 4j
                  </p>
                  <p className="mt-0.5 text-xs text-[#526561]">
                    Retensi harian 30 hari & WAL archiving
                  </p>
                </div>
              </div>

              <div className="pt-4">
                <p className="text-xs font-medium text-[#526561]">
                  Formula Net Owner Profit (PRD §8.3)
                </p>
                <div className="mt-3 space-y-2.5 text-sm">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[#526561]">Akumulasi Porsi Owner Cabang</span>
                    <span className="font-mono font-medium text-[#14201E] tabular-nums">
                      {formatRupiah(ownerNet.totalBranchOwnerShares)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[#526561]">Pengeluaran Pusat (GCP Billing)</span>
                    <span className="font-mono font-medium text-[#B91C1C] tabular-nums">
                      -{formatRupiah(ownerNet.centralExpensesTotal)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-4 border-t border-[#EDF1EF] pt-2.5 font-semibold">
                    <span className="text-[#14201E]">Posisi Bersih Owner (Periode Berjalan)</span>
                    <span className="font-mono text-[#0F5C52] tabular-nums">
                      {formatRupiah(ownerNet.netOwnerProfit)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-4 divide-y divide-[#EDF1EF]">
              {openAnomalies.length === 0 ? (
                <p className="py-6 text-center text-sm text-[#526561]">
                  Tidak ada anomali terbuka pada cabang ini. Operasional berjalan normal.
                </p>
              ) : (
                openAnomalies.map((anom) => (
                  <div key={anom.id} className="flex items-start justify-between gap-3 py-3 first:pt-0">
                    <div className="flex items-start gap-2.5">
                      <ShieldAlert
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          anom.severity === 'CRITICAL' ? 'text-[#B91C1C]' : 'text-[#B45309]'
                        }`}
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-xs font-semibold text-[#14201E]">
                          {anom.anomalyCode} · {anom.severity}
                        </p>
                        <p className="mt-0.5 text-sm text-[#374B47]">{anom.description}</p>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
