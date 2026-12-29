import React, { useEffect, useState } from 'react';
import { Play, Square, QrCode, ShieldAlert, Clock } from 'lucide-react';
import { useClinic } from '../../store/clinicStore';
import {
  computeCooldownRemainingSeconds,
  computeElapsedSeconds,
  formatDurationHms,
} from '../../engine/timerEngine';

interface Props {
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const TimerOperationsView: React.FC<Props> = ({ onNotify }) => {
  const {
    state,
    selectedBranchId,
    activeStaffId,
    startTherapySession,
    stopTherapySession,
    scanStaffAttendance,
  } = useClinic();

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [confirmStopSessionId, setConfirmStopSessionId] = useState<string | null>(null);
  const [useManualOverride, setUseManualOverride] = useState(false);
  const [manualMinutes, setManualMinutes] = useState('60');
  const [overrideReason, setOverrideReason] = useState('');

  // Live 1-second tick strictly referencing server UTC `startedAt`
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const visibleBranchIds = new Set(
    selectedBranchId === 'ALL'
      ? state.branches.map((b) => b.id)
      : [selectedBranchId]
  );

  const activeSessions = state.deviceSessions.filter(
    (s) => s.status === 'IN_USE' && visibleBranchIds.has(s.branchId)
  );
  const primaryActiveSession = activeSessions[0] ?? null;

  const cooldownDevices = state.devices.filter(
    (d) =>
      d.liveState === 'COOLDOWN' &&
      visibleBranchIds.has(d.branchId) &&
      computeCooldownRemainingSeconds(
        d.lastSessionEnd,
        state.settings.deviceCooldownMinutes,
        nowMs
      ) > 0
  );

  const confirmedBookings = state.bookings.filter(
    (b) =>
      b.bookingDate === state.currentDate &&
      b.bookingStatus === 'CONFIRMED' &&
      visibleBranchIds.has(b.branchId)
  );

  const myAttendanceToday = state.attendanceLogs.find(
    (a) => a.staffId === activeStaffId && a.date === state.currentDate
  );

  const handleConfirmStop = (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmStopSessionId) return;
    const res = stopTherapySession({
      sessionId: confirmStopSessionId,
      manualOverrideMinutes: useManualOverride ? parseInt(manualMinutes, 10) : undefined,
      overrideReason: useManualOverride ? overrideReason : undefined,
    });
    onNotify(res.ok ? 'success' : 'error', res.message);
    if (res.ok) {
      setConfirmStopSessionId(null);
      setUseManualOverride(false);
      setOverrideReason('');
    }
  };

  return (
    <div className="space-y-8">
      {/* Top Focal Row: Live Therapy Timer Screen (PRD §6.2) + Attendance Scan */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Main Focal Anchor: Active Session Timer */}
        <section
          aria-label="Timer Sesi Terapi Aktif"
          className="lg:col-span-2 flex flex-col justify-between rounded-lg border border-[#1E2E2B] bg-[#131F1D] p-6 text-white sm:p-8"
        >
          {primaryActiveSession ? (
            (() => {
              const dev = state.devices.find((d) => d.id === primaryActiveSession.deviceId);
              const br = state.branches.find((b) => b.id === primaryActiveSession.branchId);
              const bk = state.bookings.find((b) => b.id === primaryActiveSession.bookingId);
              const elapsedSec = computeElapsedSeconds(primaryActiveSession.startedAt, nowMs);
              const maxNormalSec =
                (primaryActiveSession.plannedDurationMinutes + state.settings.timerToleranceMinutes) * 60;
              const isOverTolerance = elapsedSec > maxNormalSec;

              return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4">
                    <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#6EE7B7]">
                      <span>SESSION ACTIVE</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-white/75">{br?.branchName}</span>
                    </div>
                    <span className="font-mono text-xs text-white/70 tabular-nums">
                      Target: {primaryActiveSession.plannedDurationMinutes}m (Toleransi +
                      {state.settings.timerToleranceMinutes}m)
                    </span>
                  </div>

                  <div className="my-8 text-center">
                    <p
                      data-testid="live-session-timer"
                      className={`font-mono text-5xl font-bold tracking-tight tabular-nums sm:text-6xl ${
                        isOverTolerance ? 'text-[#FCA5A5]' : 'text-white'
                      }`}
                    >
                      {formatDurationHms(elapsedSec)}
                    </p>
                    <p className="mt-3 font-mono text-sm text-white/80">
                      Device: {dev?.deviceCode} · {dev?.deviceName}
                    </p>
                    <p className="mt-1 text-xs text-white/60">
                      Booking {bk?.bookingCode} · Acuan waktu server UTC (tetap berjalan jika aplikasi ditutup)
                    </p>
                  </div>

                  <div className="flex flex-col items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setConfirmStopSessionId(primaryActiveSession.id)}
                      className="inline-flex w-full max-w-sm items-center justify-center gap-2 rounded-lg bg-[#DC2626] px-6 py-4 text-sm font-bold tracking-wide text-white transition-colors hover:bg-[#B91C1C]"
                    >
                      <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                      STOP SESSION
                    </button>
                    <p className="text-xs text-white/60">
                      Konfirmasi wajib sebelum berhenti · Cooldown 20 menit aktif otomatis setelah selesai
                    </p>
                  </div>
                </>
              );
            })()
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
              <Clock className="h-8 w-8 text-white/40" aria-hidden="true" />
              <h2 className="mt-4 text-lg font-semibold text-white">Tidak Ada Sesi Terapi Berjalan</h2>
              <p className="mt-1.5 max-w-md text-xs text-white/65">
                Pilih booking berstatus CONFIRMED di daftar antrean bawah untuk memulai timer sesi berbasis waktu server.
              </p>
            </div>
          )}
        </section>

        {/* Right Panel: Cooldown Monitor + Staff Barcode Attendance */}
        <div className="space-y-6">
          {/* 20-Minute Device Cooldown Monitor */}
          <section className="rounded-lg border border-[#E2E8E5] bg-white p-5">
            <h2 className="text-sm font-semibold text-[#14201E]">
              Cooldown Alat Wajib ({state.settings.deviceCooldownMinutes} Menit)
            </h2>
            <p className="mt-0.5 text-xs text-[#526561]">
              Alat dalam masa cooldown diblokir untuk sesi baru hingga hitungan selesai.
            </p>

            {cooldownDevices.length === 0 ? (
              <p className="mt-4 rounded-md bg-[#F8FAF9] px-3 py-4 text-center text-xs text-[#526561]">
                Semua perangkat siap digunakan (tidak ada cooldown aktif).
              </p>
            ) : (
              <div className="mt-4 divide-y divide-[#EDF1EF]">
                {cooldownDevices.map((dev) => {
                  const remSec = computeCooldownRemainingSeconds(
                    dev.lastSessionEnd,
                    state.settings.deviceCooldownMinutes,
                    nowMs
                  );
                  return (
                    <div key={dev.id} className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0">
                      <div>
                        <p className="font-mono text-xs font-semibold text-[#14201E]">
                          {dev.deviceCode}
                        </p>
                        <p className="text-xs text-[#B45309]">Status: COOLDOWN</p>
                      </div>
                      <span className="font-mono text-sm font-bold text-[#B45309] tabular-nums">
                        {formatDurationHms(remSec)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Attendance Check-in Card (STF-01 & STF-02) */}
          <section className="rounded-lg border border-[#E2E8E5] bg-white p-5">
            <div className="flex items-center gap-2">
              <QrCode className="h-4 w-4 text-[#0F5C52]" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-[#14201E]">Absensi Barcode Karyawan</h2>
            </div>
            <p className="mt-1 text-xs text-[#526561]">
              Menentukan kelayakan porsi payroll harian. Scan pada hari libur otomatis tidak menciptakan porsi gaji tidak sah.
            </p>

            {myAttendanceToday ? (
              <div className="mt-4 rounded-md border border-[#BBF7D0] bg-[#F0FDF4] p-3 text-xs text-[#14532D]">
                <p className="font-semibold">Hadir Tercatat ({state.currentDate})</p>
                <p className="mt-1 font-mono tabular-nums">
                  Token: {myAttendanceToday.barcodeToken} · Eligible Payroll:{' '}
                  {myAttendanceToday.eligibleForPayroll ? 'Ya' : 'Tidak (Libur)'}
                </p>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  const brId = selectedBranchId === 'ALL' ? 'br-jkt' : selectedBranchId;
                  const res = scanStaffAttendance(activeStaffId, brId);
                  onNotify(res.ok ? 'success' : 'error', res.message);
                }}
                className="mt-4 w-full rounded-md bg-[#0F5C52] px-4 py-2.5 text-xs font-medium text-white hover:bg-[#0B473F]"
              >
                Scan Absensi Shift Hari Ini
              </button>
            )}
          </section>
        </div>
      </div>

      {/* Stop Session Confirmation Modal */}
      {confirmStopSessionId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Konfirmasi Hentikan Sesi Terapi"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <form
            onSubmit={handleConfirmStop}
            className="w-full max-w-md rounded-lg border border-[#E2E8E5] bg-white p-6 shadow-xl"
          >
            <h3 className="text-base font-semibold text-[#14201E]">
              Konfirmasi Penghentian Sesi Terapi
            </h3>
            <p className="mt-1 text-xs text-[#526561]">
              Durasi aktual akan ditambahkan ke jam terbang perangkat, booking ditandai COMPLETED, dan cooldown 20 menit dimulai otomatis.
            </p>

            <label className="mt-4 flex items-center gap-2 text-xs font-medium text-[#374B47]">
              <input
                type="checkbox"
                checked={useManualOverride}
                onChange={(e) => setUseManualOverride(e.target.checked)}
                className="h-4 w-4 rounded accent-[#0F5C52]"
              />
              Gunakan penyesuaian durasi manual (wajib alasan audit)
            </label>

            {useManualOverride && (
              <div className="mt-3 space-y-3 rounded-md border border-[#EDF1EF] bg-[#F8FAF9] p-3">
                <div>
                  <label htmlFor="override-min" className="block text-xs font-medium text-[#374B47]">
                    Durasi Aktual (menit)
                  </label>
                  <input
                    id="override-min"
                    type="number"
                    min={1}
                    max={180}
                    required
                    value={manualMinutes}
                    onChange={(e) => setManualMinutes(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 font-mono text-sm text-[#14201E]"
                  />
                </div>
                <div>
                  <label htmlFor="override-reason" className="block text-xs font-medium text-[#374B47]">
                    Alasan Audit Log (Wajib)
                  </label>
                  <input
                    id="override-reason"
                    type="text"
                    required
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder="Contoh: Listrik sempat padam 5 menit di tengah sesi"
                    className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 text-sm text-[#14201E]"
                  />
                </div>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmStopSessionId(null)}
                className="rounded-md border border-[#D1DCD7] bg-white px-4 py-2 text-xs font-medium text-[#14201E] hover:bg-[#F3F6F4]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-md bg-[#DC2626] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C]"
              >
                Ya, Hentikan Sesi
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirmed Bookings Queue Ready to Start */}
      <section className="rounded-lg border border-[#E2E8E5] bg-white">
        <div className="border-b border-[#E2E8E5] px-5 py-4">
          <h2 className="text-base font-semibold text-[#14201E]">
            Antrean Booking Terkonfirmasi (Siap Mulai Timer)
          </h2>
          <p className="mt-0.5 text-xs text-[#526561]">
            Memulai sesi pada alat yang masih dalam masa cooldown 20 menit akan otomatis diblokir dan memicu anomali OPS-003.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E2E8E5] bg-[#F8FAF9] text-xs font-medium text-[#526561]">
                <th className="px-5 py-3">Kode Booking</th>
                <th className="px-4 py-3">Pasien</th>
                <th className="px-4 py-3">Jadwal</th>
                <th className="px-4 py-3">Perangkat</th>
                <th className="px-4 py-3">Tipe</th>
                <th className="px-5 py-3 text-right">Kontrol</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1EF]">
              {confirmedBookings.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-xs text-[#526561]">
                    Belum ada antrean booking berstatus CONFIRMED untuk hari ini. Buat booking walk-in atau online terlebih dahulu.
                  </td>
                </tr>
              ) : (
                confirmedBookings.map((bk) => {
                  const pat = state.patients.find((p) => p.id === bk.patientId);
                  const dev = state.devices.find((d) => d.id === bk.deviceId);
                  const inCooldown = dev?.liveState === 'COOLDOWN';

                  return (
                    <tr key={bk.id} className="hover:bg-[#FAFCFB]">
                      <td className="px-5 py-3.5 font-mono text-xs font-semibold text-[#14201E]">
                        {bk.bookingCode}
                      </td>
                      <td className="px-4 py-3.5 text-sm text-[#14201E]">{pat?.fullName}</td>
                      <td className="px-4 py-3.5 font-mono text-xs text-[#374B47] tabular-nums">
                        {bk.startTime} – {bk.endTime}
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <span className="font-mono font-medium text-[#14201E]">{dev?.deviceCode}</span>
                        <span className="mx-1.5 text-[#9AA8A4]" aria-hidden="true">·</span>
                        <span className={inCooldown ? 'font-semibold text-[#B45309]' : 'text-[#526561]'}>
                          {dev?.liveState}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#526561]">
                        {bk.bookingType} · {bk.paymentMethod}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            const res = startTherapySession(bk.id);
                            onNotify(res.ok ? 'success' : 'error', res.message);
                          }}
                          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 ${
                            inCooldown
                              ? 'border border-[#FDE68A] bg-[#FFFBEB] text-[#92400E] hover:bg-[#FEF3C7]'
                              : 'bg-[#0F5C52] text-white hover:bg-[#0B473F]'
                          }`}
                        >
                          {inCooldown ? (
                            <>
                              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                              Coba Mulai (Cooldown)
                            </>
                          ) : (
                            <>
                              <Play className="h-3.5 w-3.5" aria-hidden="true" />
                              Mulai Sesi
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
