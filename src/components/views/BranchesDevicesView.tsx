import React, { useState } from 'react';
import { Wrench, AlertOctagon, Plus, Play, Pause, CheckCircle2 } from 'lucide-react';
import { useClinic } from '../../store/clinicStore';
import { formatRupiah } from '../../engine/financeEngine';
import { getRemainingDeviceHours } from '../../engine/bookingRules';

interface Props {
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const BranchesDevicesView: React.FC<Props> = ({ onNotify }) => {
  const {
    state,
    activeRole,
    selectedBranchId,
    setBranchPayrollStatus,
    closeBranchAndCompensate,
    reopenBranch,
    logDeviceMaintenance,
    addPrayerBreak,
  } = useClinic();

  const visibleBranches =
    selectedBranchId === 'ALL'
      ? state.branches
      : state.branches.filter((b) => b.id === selectedBranchId);

  const [closureBranchId, setClosureBranchId] = useState<string | null>(null);
  const [closureReason, setClosureReason] = useState('');

  // Maintenance form state
  const [maintDeviceId, setMaintDeviceId] = useState(state.devices[0]?.id ?? '');
  const [maintType, setMaintType] = useState<'PREVENTIVE' | 'CORRECTIVE' | 'CALIBRATION' | 'OVERHAUL'>('PREVENTIVE');
  const [maintDesc, setMaintDesc] = useState('');
  const [maintCost, setMaintCost] = useState('350000');
  const [restoreActive, setRestoreActive] = useState(false);

  // Prayer break form
  const [pbBranchId, setPbBranchId] = useState(visibleBranches[0]?.id ?? 'br-jkt');
  const [pbLabel, setPbLabel] = useState('Ashar');
  const [pbStart, setPbStart] = useState('15:10');
  const [pbEnd, setPbEnd] = useState('15:30');

  const visibleBranchIds = new Set(visibleBranches.map((b) => b.id));
  const visibleDevices = state.devices.filter((d) => visibleBranchIds.has(d.branchId));

  const handleBranchClosure = (e: React.FormEvent) => {
    e.preventDefault();
    if (!closureBranchId) return;
    const res = closeBranchAndCompensate(closureBranchId, closureReason);
    onNotify(res.ok ? 'success' : 'error', res.message);
    if (res.ok) {
      setClosureBranchId(null);
      setClosureReason('');
    }
  };

  const handleLogMaintenance = (e: React.FormEvent) => {
    e.preventDefault();
    const res = logDeviceMaintenance({
      deviceId: maintDeviceId,
      maintenanceType: maintType,
      description: maintDesc,
      serviceCost: parseInt(maintCost, 10) || 0,
      restoreActive,
    });
    onNotify(res.ok ? 'success' : 'error', res.message);
    if (res.ok) {
      setMaintDesc('');
      setRestoreActive(false);
    }
  };

  const handleAddPrayer = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addPrayerBreak({
      branchId: pbBranchId,
      label: pbLabel,
      startTime: pbStart,
      endTime: pbEnd,
    });
    onNotify(res.ok ? 'success' : 'error', res.message);
  };

  return (
    <div className="space-y-8">
      {/* Branches Directory & Operational Controls */}
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-[#14201E]">Manajemen Cabang & Penutupan Darurat</h2>
          <p className="text-xs text-[#526561]">
            Penutupan operasional cabang secara otomatis menerbitkan hak kompensasi 2× sesi pengganti bagi seluruh booking terkonfirmasi hari ini.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {visibleBranches.map((br) => {
            const branchPrayers = state.prayerBreaks.filter(
              (p) => p.branchId === br.id && p.date === state.currentDate
            );
            return (
              <article key={br.id} className="flex flex-col justify-between rounded-lg border border-[#E2E8E5] bg-white p-5">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-xs text-[#526561]">{br.branchCode} · {br.timezone}</p>
                      <h3 className="mt-1 text-base font-semibold text-[#14201E]">{br.branchName}</h3>
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        br.operationalStatus === 'ACTIVE' ? 'text-[#15803D]' : 'text-[#B91C1C]'
                      }`}
                    >
                      {br.operationalStatus === 'ACTIVE' ? 'Buka' : 'Tutup'}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-[#526561]">{br.address}</p>

                  <dl className="mt-4 space-y-1.5 border-t border-[#EDF1EF] pt-3 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-[#526561]">Jam Operasional</dt>
                      <dd className="font-mono text-[#14201E] tabular-nums">
                        {br.openingTime} – {br.closingTime}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#526561]">Tarif Sesi ({br.sessionDurationMinutes}m)</dt>
                      <dd className="font-mono font-semibold text-[#14201E] tabular-nums">
                        {formatRupiah(br.sessionPriceRupiah)}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#526561]">Status Payroll</dt>
                      <dd
                        className={`font-semibold ${
                          br.payrollStatus === 'PLAY'
                            ? 'text-[#15803D]'
                            : br.payrollStatus === 'AUTO_PAUSE'
                            ? 'text-[#B91C1C]'
                            : 'text-[#B45309]'
                        }`}
                      >
                        {br.payrollStatus}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#526561]">Slot Sholat Hari Ini</dt>
                      <dd className="font-mono text-[#14201E] tabular-nums">
                        {branchPrayers.length > 0
                          ? branchPrayers.map((p) => `${p.label} ${p.startTime}`).join(', ')
                          : 'Belum diatur'}
                      </dd>
                    </div>
                  </dl>
                </div>

                {(activeRole === 'OWNER' || activeRole === 'ADMIN') && (
                  <div className="mt-5 flex flex-wrap gap-2 border-t border-[#EDF1EF] pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        const target = br.payrollStatus === 'PLAY' ? 'PAUSE' : 'PLAY';
                        const res = setBranchPayrollStatus(br.id, target);
                        onNotify(res.ok ? 'success' : 'error', res.message);
                      }}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-[#D1DCD7] bg-white px-3 py-2 text-xs font-medium text-[#14201E] hover:bg-[#F3F6F4] whitespace-nowrap"
                    >
                      {br.payrollStatus === 'PLAY' ? (
                        <>
                          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                          Pause Payroll
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                          Resume Play
                        </>
                      )}
                    </button>

                    {br.operationalStatus === 'ACTIVE' ? (
                      <button
                        type="button"
                        onClick={() => setClosureBranchId(br.id)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B] hover:bg-[#FEE2E2] whitespace-nowrap"
                      >
                        <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
                        Tutup Darurat
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          const res = reopenBranch(br.id);
                          onNotify(res.ok ? 'success' : 'error', res.message);
                        }}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#0F5C52] px-3 py-2 text-xs font-medium text-white hover:bg-[#0B473F] whitespace-nowrap"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Buka Cabang
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>

        {/* Emergency Closure Confirmation Panel */}
        {closureBranchId && (
          <form
            onSubmit={handleBranchClosure}
            className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] p-5"
          >
            <h3 className="text-sm font-semibold text-[#7F1D1D]">
              Konfirmasi Penutupan Operasional & Kompensasi 2× Sesi
            </h3>
            <p className="mt-1 text-xs text-[#7F1D1D]">
              Seluruh booking terkonfirmasi hari ini pada cabang terpilih akan ditandai terdampak dan menerima hak kompensasi 2 sesi pengganti (berlaku 30 hari, tanpa duplikasi pendapatan).
            </p>
            <div className="mt-3 flex flex-col gap-3 sm:flex-row">
              <label className="sr-only" htmlFor="closure-reason">
                Alasan penutupan cabang
              </label>
              <input
                id="closure-reason"
                type="text"
                required
                value={closureReason}
                onChange={(e) => setClosureReason(e.target.value)}
                placeholder="Contoh: Gangguan listrik PLN / pemeliharaan darurat"
                className="flex-1 rounded-md border border-[#FCA5A5] bg-white px-3 py-2 text-sm text-[#14201E]"
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="rounded-md bg-[#B91C1C] px-4 py-2 text-xs font-medium text-white hover:bg-[#991B1B] whitespace-nowrap"
                >
                  Konfirmasi Tutup & Beri Kompensasi
                </button>
                <button
                  type="button"
                  onClick={() => setClosureBranchId(null)}
                  className="rounded-md border border-[#D1DCD7] bg-white px-3 py-2 text-xs font-medium text-[#14201E] hover:bg-[#F3F6F4]"
                >
                  Batal
                </button>
              </div>
            </div>
          </form>
        )}
      </section>

      {/* Devices Table + Maintenance Log Form */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <section className="xl:col-span-2 rounded-lg border border-[#E2E8E5] bg-white">
          <div className="border-b border-[#E2E8E5] px-5 py-4">
            <h2 className="text-base font-semibold text-[#14201E]">
              Armada Perangkat Terapi & Akumulasi Jam Terbang
            </h2>
            <p className="mt-0.5 text-xs text-[#526561]">
              Cooldown wajib 20 menit pasca sesi · Blokir otomatis pada 21.000 jam.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E2E8E5] bg-[#F8FAF9] text-xs font-medium text-[#526561]">
                  <th className="px-5 py-3">Kode & Nama Alat</th>
                  <th className="px-4 py-3">Cabang</th>
                  <th className="px-4 py-3 text-right">Jam Terbang</th>
                  <th className="px-4 py-3 text-right">Sisa Jam</th>
                  <th className="px-5 py-3">Status Unit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1EF]">
                {visibleDevices.map((dev) => {
                  const br = state.branches.find((b) => b.id === dev.branchId);
                  const rem = getRemainingDeviceHours(dev);
                  return (
                    <tr key={dev.id} className="hover:bg-[#FAFCFB]">
                      <td className="px-5 py-3.5">
                        <p className="font-mono text-xs font-semibold text-[#14201E]">{dev.deviceCode}</p>
                        <p className="text-xs text-[#526561]">{dev.deviceName}</p>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#374B47]">{br?.branchCode}</td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-[#14201E] tabular-nums">
                        {dev.accumulatedHours.toLocaleString('id-ID')} j
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold text-[#0F5C52] tabular-nums">
                        {rem.toLocaleString('id-ID')} j
                      </td>
                      <td className="px-5 py-3.5 text-xs font-medium">
                        <span
                          className={
                            dev.deviceStatus !== 'ACTIVE'
                              ? 'text-[#B91C1C]'
                              : dev.liveState === 'COOLDOWN'
                              ? 'text-[#B45309]'
                              : 'text-[#15803D]'
                          }
                        >
                          {dev.deviceStatus} · {dev.liveState}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Maintenance History */}
          <div className="border-t border-[#E2E8E5] px-5 py-4">
            <h3 className="text-sm font-semibold text-[#14201E]">
              Riwayat Servis Perangkat (device_maintenance_logs)
            </h3>
            <div className="mt-3 divide-y divide-[#EDF1EF]">
              {state.maintenanceLogs
                .filter((m) => visibleBranchIds.has(m.branchId))
                .map((log) => {
                  const dev = state.devices.find((d) => d.id === log.deviceId);
                  return (
                    <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                      <div>
                        <span className="font-mono font-semibold text-[#14201E]">{dev?.deviceCode}</span>
                        <span className="mx-1.5 text-[#9AA8A4]" aria-hidden="true">·</span>
                        <span className="font-medium text-[#0F5C52]">{log.maintenanceType}</span>
                        <span className="mx-1.5 text-[#9AA8A4]" aria-hidden="true">·</span>
                        <span className="text-[#526561]">{log.serviceDate}</span>
                        <p className="mt-0.5 text-[#374B47]">{log.description}</p>
                      </div>
                      <span className="font-mono font-semibold text-[#14201E] tabular-nums">
                        {formatRupiah(log.serviceCost)}
                      </span>
                    </div>
                  );
                })}
            </div>
          </div>
        </section>

        {/* Forms Column: Record Maintenance + Prayer Break */}
        <div className="space-y-6">
          <form onSubmit={handleLogMaintenance} className="rounded-lg border border-[#E2E8E5] bg-white p-5 space-y-3.5">
            <div className="flex items-center gap-2 border-b border-[#EDF1EF] pb-3">
              <Wrench className="h-4 w-4 text-[#0F5C52]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#14201E]">Catat Biaya Servis Alat</h3>
            </div>

            <div>
              <label htmlFor="maint-device" className="block text-xs font-medium text-[#374B47]">
                Unit Perangkat
              </label>
              <select
                id="maint-device"
                value={maintDeviceId}
                onChange={(e) => setMaintDeviceId(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 text-sm text-[#14201E]"
              >
                {visibleDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.deviceCode} — {d.deviceName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="maint-type" className="block text-xs font-medium text-[#374B47]">
                Jenis Perawatan
              </label>
              <select
                id="maint-type"
                value={maintType}
                onChange={(e) => setMaintType(e.target.value as typeof maintType)}
                className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 text-sm text-[#14201E]"
              >
                <option value="PREVENTIVE">Preventive</option>
                <option value="CALIBRATION">Kalibrasi</option>
                <option value="CORRECTIVE">Perbaikan</option>
                <option value="OVERHAUL">Overhaul (Reset Jam Terbang)</option>
              </select>
            </div>

            <div>
              <label htmlFor="maint-cost" className="block text-xs font-medium text-[#374B47]">
                Biaya Servis (Rupiah)
              </label>
              <input
                id="maint-cost"
                type="number"
                min={0}
                step={1000}
                required
                value={maintCost}
                onChange={(e) => setMaintCost(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 font-mono text-sm text-[#14201E] tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="maint-desc" className="block text-xs font-medium text-[#374B47]">
                Deskripsi Teknis
              </label>
              <textarea
                id="maint-desc"
                rows={2}
                required
                value={maintDesc}
                onChange={(e) => setMaintDesc(e.target.value)}
                placeholder="Detail penggantian komponen atau kalibrasi"
                className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 text-sm text-[#14201E]"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-[#374B47]">
              <input
                type="checkbox"
                checked={restoreActive}
                onChange={(e) => setRestoreActive(e.target.checked)}
                className="h-4 w-4 rounded border-[#D1DCD7] accent-[#0F5C52]"
              />
              Aktifkan kembali status alat ke ACTIVE setelah servis
            </label>

            <button
              type="submit"
              className="w-full rounded-md bg-[#0F5C52] px-4 py-2.5 text-xs font-medium text-white hover:bg-[#0B473F]"
            >
              Simpan Log Servis
            </button>
          </form>

          {/* Prayer Break Schedule Editor */}
          <form onSubmit={handleAddPrayer} className="rounded-lg border border-[#E2E8E5] bg-white p-5 space-y-3.5">
            <div className="flex items-center gap-2 border-b border-[#EDF1EF] pb-3">
              <Plus className="h-4 w-4 text-[#0F5C52]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#14201E]">Tambah Slot Waktu Sholat</h3>
            </div>
            <p className="text-xs text-[#526561]">
              Slot yang beririsan dengan jadwal sholat otomatis tidak tersedia di kalender booking cabang.
            </p>
            <div>
              <label htmlFor="pb-branch" className="block text-xs font-medium text-[#374B47]">
                Cabang
              </label>
              <select
                id="pb-branch"
                value={pbBranchId}
                onChange={(e) => setPbBranchId(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 text-sm text-[#14201E]"
              >
                {visibleBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.branchName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="pb-label" className="block text-xs font-medium text-[#374B47]">
                Label Jadwal
              </label>
              <input
                id="pb-label"
                type="text"
                required
                value={pbLabel}
                onChange={(e) => setPbLabel(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 text-sm text-[#14201E]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pb-start" className="block text-xs font-medium text-[#374B47]">
                  Mulai
                </label>
                <input
                  id="pb-start"
                  type="time"
                  required
                  value={pbStart}
                  onChange={(e) => setPbStart(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 font-mono text-sm text-[#14201E]"
                />
              </div>
              <div>
                <label htmlFor="pb-end" className="block text-xs font-medium text-[#374B47]">
                  Selesai
                </label>
                <input
                  id="pb-end"
                  type="time"
                  required
                  value={pbEnd}
                  onChange={(e) => setPbEnd(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 font-mono text-sm text-[#14201E]"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full rounded-md border border-[#0F5C52] bg-white px-4 py-2 text-xs font-medium text-[#0F5C52] hover:bg-[#F0F7F5]"
            >
              Simpan Jadwal Sholat
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
