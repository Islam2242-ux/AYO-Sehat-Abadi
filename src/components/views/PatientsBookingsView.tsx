import React, { useMemo, useState } from 'react';
import { UserPlus, CalendarPlus, GitMerge, Search, Check, X } from 'lucide-react';
import { useClinic } from '../../store/clinicStore';
import { generateBranchSlots } from '../../engine/bookingRules';
import { formatRupiah } from '../../engine/financeEngine';

interface Props {
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const PatientsBookingsView: React.FC<Props> = ({ onNotify }) => {
  const {
    state,
    activeRole,
    selectedBranchId,
    createBooking,
    registerWalkInPatient,
    reviewPatientMergeRequest,
  } = useClinic();

  const defaultBranchId = selectedBranchId === 'ALL' ? state.branches[0].id : selectedBranchId;
  const visibleBranchIds = new Set(
    selectedBranchId === 'ALL' ? state.branches.map((b) => b.id) : [selectedBranchId]
  );

  // Walk-in registration form
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');

  // Walk-in booking creator state
  const [bookingBranchId, setBookingBranchId] = useState(defaultBranchId);
  const [bookingPatientId, setBookingPatientId] = useState(
    state.patients.find((p) => p.identityStatus !== 'MERGED')?.id ?? ''
  );
  const branchDevices = state.devices.filter((d) => d.branchId === bookingBranchId);
  const [bookingDeviceId, setBookingDeviceId] = useState(branchDevices[0]?.id ?? '');
  const [bookingDate, setBookingDate] = useState(state.currentDate);
  const [selectedSlot, setSelectedSlot] = useState<{ start: string; end: string } | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'QRIS'>('CASH');

  // Filter for bookings table
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  const activeBranch =
    state.branches.find((b) => b.id === bookingBranchId) ?? state.branches[0];
  const activeDevice =
    branchDevices.find((d) => d.id === bookingDeviceId) ?? branchDevices[0];

  const slots = useMemo(() => {
    if (!activeBranch || !activeDevice) return [];
    return generateBranchSlots({
      branch: activeBranch,
      device: activeDevice,
      patientId: bookingPatientId || null,
      bookingDate,
      existingBookings: state.bookings,
      prayerBreaks: state.prayerBreaks,
      settings: state.settings,
    });
  }, [
    activeBranch,
    activeDevice,
    bookingPatientId,
    bookingDate,
    state.bookings,
    state.prayerBreaks,
    state.settings,
  ]);

  const handleRegisterWalkIn = (e: React.FormEvent) => {
    e.preventDefault();
    const res = registerWalkInPatient({
      fullName: newName,
      phone: newPhone,
      branchId: defaultBranchId,
    });
    onNotify(res.ok ? 'success' : 'error', res.message);
    if (res.ok && res.data) {
      setNewName('');
      setNewPhone('');
      setBookingPatientId(res.data);
    }
  };

  const handleCreateWalkInBooking = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSlot || !activeDevice) {
      onNotify('error', 'Pilih slot waktu yang tersedia terlebih dahulu.');
      return;
    }
    const res = createBooking({
      branchId: activeBranch.id,
      deviceId: activeDevice.id,
      patientId: bookingPatientId,
      bookingDate,
      startTime: selectedSlot.start,
      endTime: selectedSlot.end,
      bookingType: 'WALK_IN',
      paymentMethod,
    });
    onNotify(res.ok ? 'success' : 'error', res.message);
    if (res.ok) {
      setSelectedSlot(null);
    }
  };

  const filteredBookings = state.bookings.filter((b) => {
    if (!visibleBranchIds.has(b.branchId)) return false;
    if (statusFilter !== 'ALL' && b.bookingStatus !== statusFilter) return false;
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      const pat = state.patients.find((p) => p.id === b.patientId);
      return (
        b.bookingCode.toLowerCase().includes(q) ||
        (pat?.fullName.toLowerCase().includes(q) ?? false)
      );
    }
    return true;
  });

  const pendingMerges = state.mergeRequests.filter(
    (m) => m.status === 'PENDING_REVIEW' && visibleBranchIds.has(m.branchId)
  );

  return (
    <div className="space-y-8">
      {/* Top Grid: Walk-in Booking Creator + Patient Registration */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Walk-in Booking Form with Real-Time SOP Slot Grid */}
        <form
          onSubmit={handleCreateWalkInBooking}
          className="xl:col-span-2 rounded-lg border border-[#E2E8E5] bg-white p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-[#EDF1EF] pb-3">
            <div className="flex items-center gap-2">
              <CalendarPlus className="h-4 w-4 text-[#0F5C52]" aria-hidden="true" />
              <h2 className="text-base font-semibold text-[#14201E]">
                Pemesanan Walk-in & Validasi Slot SOP
              </h2>
            </div>
            <span className="font-mono text-xs text-[#526561] tabular-nums">
              Tarif: {formatRupiah(activeBranch.sessionPriceRupiah)}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="bk-branch" className="block text-xs font-medium text-[#374B47]">
                Cabang
              </label>
              <select
                id="bk-branch"
                disabled={activeRole !== 'OWNER'}
                value={bookingBranchId}
                onChange={(e) => {
                  const nextBr = e.target.value;
                  setBookingBranchId(nextBr);
                  const firstDev = state.devices.find((d) => d.branchId === nextBr);
                  setBookingDeviceId(firstDev?.id ?? '');
                  setSelectedSlot(null);
                }}
                className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 text-sm text-[#14201E] disabled:bg-[#F3F6F4]"
              >
                {state.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.branchCode} — {b.branchName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="bk-patient" className="block text-xs font-medium text-[#374B47]">
                Pasien
              </label>
              <select
                id="bk-patient"
                value={bookingPatientId}
                onChange={(e) => {
                  setBookingPatientId(e.target.value);
                  setSelectedSlot(null);
                }}
                className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 text-sm text-[#14201E]"
              >
                {state.patients
                  .filter((p) => p.identityStatus !== 'MERGED')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} {p.userId ? '(Akun)' : '(Walk-in)'}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label htmlFor="bk-device" className="block text-xs font-medium text-[#374B47]">
                Unit Alat
              </label>
              <select
                id="bk-device"
                value={activeDevice?.id ?? ''}
                onChange={(e) => {
                  setBookingDeviceId(e.target.value);
                  setSelectedSlot(null);
                }}
                className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 text-sm text-[#14201E]"
              >
                {branchDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.deviceCode} ({d.deviceStatus})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="bk-date" className="block text-xs font-medium text-[#374B47]">
                Tanggal Sesi
              </label>
              <input
                id="bk-date"
                type="date"
                value={bookingDate}
                onChange={(e) => {
                  setBookingDate(e.target.value);
                  setSelectedSlot(null);
                }}
                className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 font-mono text-sm text-[#14201E]"
              />
            </div>
          </div>

          {/* Slot Availability Matrix */}
          <div>
            <p className="text-xs font-medium text-[#374B47]">
              Pilih Slot Sesi (Jeda 20m cooldown alat, 4 jam lintas cabang & waktu sholat tervalidasi otomatis)
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
              {slots.map((slot) => {
                const isSelected =
                  selectedSlot?.start === slot.startTime && selectedSlot?.end === slot.endTime;
                return (
                  <button
                    key={slot.startTime}
                    type="button"
                    onClick={() => {
                      if (!slot.available) {
                        onNotify('error', slot.reasonMessage);
                        return;
                      }
                      setSelectedSlot({ start: slot.startTime, end: slot.endTime });
                    }}
                    className={`rounded-md border px-3 py-2.5 text-left transition-colors ${
                      isSelected
                        ? 'border-[#0F5C52] bg-[#0F5C52] text-white'
                        : slot.available
                        ? 'border-[#D1DCD7] bg-white text-[#14201E] hover:border-[#0F5C52] hover:bg-[#F0F7F5]'
                        : 'border-[#E6ECE9] bg-[#F6F8F7] text-[#6B7C78]'
                    }`}
                  >
                    <p className="font-mono text-xs font-semibold tabular-nums">
                      {slot.startTime} – {slot.endTime}
                    </p>
                    <p
                      className={`mt-0.5 text-[11px] truncate ${
                        isSelected
                          ? 'text-white/85'
                          : slot.available
                          ? 'text-[#15803D]'
                          : slot.reasonCode === 'PATIENT_GAP_4H' || slot.reasonCode === 'DEVICE_BLOCKED'
                          ? 'text-[#B91C1C]'
                          : 'text-[#B45309]'
                      }`}
                    >
                      {slot.available
                        ? 'Tersedia'
                        : slot.reasonCode === 'PRAYER_BREAK'
                        ? 'Waktu Sholat'
                        : slot.reasonCode === 'PATIENT_GAP_4H'
                        ? 'Blokir Jeda 4j'
                        : slot.reasonCode === 'DEVICE_COOLDOWN'
                        ? 'Cooldown 20m'
                        : slot.reasonCode === 'SLOT_CONFLICT'
                        ? 'Terisi'
                        : 'Diblokir'}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#EDF1EF] pt-4">
            <div className="flex items-center gap-3 text-xs">
              <span className="font-medium text-[#374B47]">Pembayaran:</span>
              <div className="inline-flex rounded-md bg-[#F1F4F2] p-0.5">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('CASH')}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                    paymentMethod === 'CASH'
                      ? 'bg-white text-[#14201E] shadow-xs'
                      : 'text-[#526561]'
                  }`}
                >
                  Kas Tunai
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('QRIS')}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                    paymentMethod === 'QRIS'
                      ? 'bg-white text-[#14201E] shadow-xs'
                      : 'text-[#526561]'
                  }`}
                >
                  QRIS Online
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="rounded-md bg-[#0F5C52] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0B473F] whitespace-nowrap"
            >
              Simpan Booking Walk-in
            </button>
          </div>
        </form>

        {/* Right Column: Register Walk-in Patient (Separate from User Account) */}
        <div className="space-y-6">
          <form
            onSubmit={handleRegisterWalkIn}
            className="rounded-lg border border-[#E2E8E5] bg-white p-5 space-y-3.5"
          >
            <div className="flex items-center gap-2 border-b border-[#EDF1EF] pb-3">
              <UserPlus className="h-4 w-4 text-[#0F5C52]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#14201E]">Registrasi Pasien Walk-in</h3>
            </div>
            <p className="text-xs text-[#526561]">
              Identitas pasien dipisahkan dari akun login (user_id = NULL) sehingga pasien tanpa aplikasi tetap tercatat aman dan dapat di-merge di kemudian hari.
            </p>
            <div>
              <label htmlFor="wlk-name" className="block text-xs font-medium text-[#374B47]">
                Nama Lengkap Pasien
              </label>
              <input
                id="wlk-name"
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Contoh: Ibu Kartini Wulandari"
                className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 text-sm text-[#14201E]"
              />
            </div>
            <div>
              <label htmlFor="wlk-phone" className="block text-xs font-medium text-[#374B47]">
                Nomor WhatsApp (Opsional)
              </label>
              <input
                id="wlk-phone"
                type="text"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="0812-xxxx-xxxx"
                className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 font-mono text-sm text-[#14201E]"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-md border border-[#0F5C52] bg-white px-4 py-2 text-xs font-semibold text-[#0F5C52] hover:bg-[#F0F7F5]"
            >
              Daftarkan Pasien Walk-in
            </button>
          </form>

          {/* Auto-Merge Manual-Assisted Review Queue (PRD §5.5 & PAT-09) */}
          {(activeRole === 'OWNER' || activeRole === 'ADMIN') && (
            <section className="rounded-lg border border-[#E2E8E5] bg-white p-5">
              <div className="flex items-center gap-2 border-b border-[#EDF1EF] pb-3">
                <GitMerge className="h-4 w-4 text-[#0F5C52]" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-[#14201E]">
                  Antrean Auto-Merge Pasien ({pendingMerges.length})
                </h3>
              </div>

              {pendingMerges.length === 0 ? (
                <p className="mt-3 text-xs text-[#526561]">
                  Tidak ada permintaan penggabungan identitas pasien yang tertunda.
                </p>
              ) : (
                <div className="mt-3 space-y-3">
                  {pendingMerges.map((req) => {
                    const src = state.patients.find((p) => p.id === req.sourceWalkInPatientId);
                    const tgt = state.patients.find((p) => p.id === req.targetAccountPatientId);
                    return (
                      <div
                        key={req.id}
                        className="rounded-md border border-[#E2E8E5] bg-[#F8FAF9] p-3 text-xs"
                      >
                        <p className="font-semibold text-[#14201E]">
                          {src?.fullName} → {tgt?.fullName}
                        </p>
                        <p className="mt-1 text-[#526561]">
                          Kunjungan: {req.confirmedVisitDate} · Liveness: {req.livenessStatus}
                        </p>
                        <div className="mt-2.5 flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const res = reviewPatientMergeRequest(req.id, true);
                              onNotify(res.ok ? 'success' : 'error', res.message);
                            }}
                            className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-[#0F5C52] px-2.5 py-1.5 font-medium text-white hover:bg-[#0B473F]"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            Setujui Merge
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const res = reviewPatientMergeRequest(req.id, false);
                              onNotify(res.ok ? 'success' : 'error', res.message);
                            }}
                            className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-[#D1DCD7] bg-white px-2.5 py-1.5 font-medium text-[#526561] hover:bg-[#F3F6F4]"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            Tolak
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      </div>

      {/* Bookings Ledger Table */}
      <section className="rounded-lg border border-[#E2E8E5] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8E5] px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-[#14201E]">Daftar Booking & Riwayat Sesi</h2>
            <p className="text-xs text-[#526561]">
              Harga terkunci (price_locked) saat transaksi dibuat · Kompensasi tidak menggandakan pendapatan.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7C78]"
                aria-hidden="true"
              />
              <label htmlFor="bk-search" className="sr-only">
                Cari kode booking atau nama pasien
              </label>
              <input
                id="bk-search"
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cari kode / pasien..."
                className="rounded-md border border-[#D1DCD7] bg-white py-1.5 pl-8 pr-3 text-xs text-[#14201E]"
              />
            </div>
            <div className="inline-flex rounded-md bg-[#F1F4F2] p-0.5 text-xs">
              {['ALL', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                    statusFilter === st
                      ? 'bg-white text-[#14201E] shadow-xs'
                      : 'text-[#526561] hover:text-[#14201E]'
                  }`}
                >
                  {st === 'ALL' ? 'Semua' : st}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E2E8E5] bg-[#F8FAF9] text-xs font-medium text-[#526561]">
                <th className="px-5 py-3">Kode</th>
                <th className="px-4 py-3">Pasien</th>
                <th className="px-4 py-3">Cabang & Alat</th>
                <th className="px-4 py-3">Jadwal</th>
                <th className="px-4 py-3">Pembayaran</th>
                <th className="px-4 py-3 text-right">Harga Terkunci</th>
                <th className="px-5 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1EF]">
              {filteredBookings.map((b) => {
                const pat = state.patients.find((p) => p.id === b.patientId);
                const br = state.branches.find((x) => x.id === b.branchId);
                const dev = state.devices.find((d) => d.id === b.deviceId);
                return (
                  <tr key={b.id} className="hover:bg-[#FAFCFB]">
                    <td className="px-5 py-3 font-mono text-xs font-semibold text-[#14201E]">
                      {b.bookingCode}
                    </td>
                    <td className="px-4 py-3 text-sm text-[#14201E]">{pat?.fullName}</td>
                    <td className="px-4 py-3 text-xs text-[#526561]">
                      {br?.branchCode} · <span className="font-mono">{dev?.deviceCode}</span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#374B47] tabular-nums">
                      {b.bookingDate} {b.startTime}–{b.endTime}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#526561]">
                      {b.bookingType} · {b.paymentMethod}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#14201E] tabular-nums">
                      {formatRupiah(b.priceLocked)}
                    </td>
                    <td className="px-5 py-3 text-xs font-semibold">
                      <span
                        className={
                          b.bookingStatus === 'COMPLETED'
                            ? 'text-[#15803D]'
                            : b.bookingStatus === 'IN_PROGRESS'
                            ? 'text-[#0F5C52]'
                            : b.bookingStatus === 'COMPENSATION_GRANTED'
                            ? 'text-[#B45309]'
                            : 'text-[#374B47]'
                        }
                      >
                        {b.bookingStatus}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
