import React, { useMemo, useState } from 'react';
import { Calendar, QrCode, Gift, ShieldCheck, Building2, CheckCircle2 } from 'lucide-react';
import { useClinic } from '../../store/clinicStore';
import { CLINIC_IMAGES } from '../../data/seedData';
import { generateBranchSlots } from '../../engine/bookingRules';
import { formatRupiah } from '../../engine/financeEngine';

interface Props {
  onNotify: (type: 'success' | 'error', message: string) => void;
}

type PatientTab = 'BOOKING' | 'HISTORY' | 'PROFILE' | 'CLINIC_WEB';

export const PatientPortalView: React.FC<Props> = ({ onNotify }) => {
  const {
    state,
    activePatientId,
    createBooking,
    confirmQrisPaymentWebhook,
    submitPatientMergeRequest,
  } = useClinic();

  const [tab, setTab] = useState<PatientTab>('BOOKING');
  const [branchId, setBranchId] = useState(state.branches[0].id);
  const [bookingDate, setBookingDate] = useState(state.currentDate);
  const [selectedDeviceId, setSelectedDeviceId] = useState(
    state.devices.find((d) => d.branchId === state.branches[0].id)?.id ?? ''
  );
  const [selectedSlot, setSelectedSlot] = useState<{ start: string; end: string } | null>(null);
  const [useCompensationId, setUseCompensationId] = useState<string>('');
  const [pendingPaymentBookingId, setPendingPaymentBookingId] = useState<string | null>(null);

  // Merge identity form
  const [mergeVisitDate, setMergeVisitDate] = useState(state.currentDate);
  const [livenessChecked, setLivenessChecked] = useState(false);

  const patient = state.patients.find((p) => p.id === activePatientId)!;
  const myBookings = state.bookings.filter((b) => b.patientId === activePatientId);
  const myCredits = state.compensationCredits.filter(
    (c) => c.patientId === activePatientId && c.usedSessions < c.totalSessions
  );
  const totalCompSessions = myCredits.reduce(
    (sum, c) => sum + (c.totalSessions - c.usedSessions),
    0
  );

  const branchDevices = state.devices.filter((d) => d.branchId === branchId);
  const activeBranch = state.branches.find((b) => b.id === branchId) ?? state.branches[0];
  const activeDevice =
    branchDevices.find((d) => d.id === selectedDeviceId) ?? branchDevices[0];

  const slots = useMemo(() => {
    if (!activeBranch || !activeDevice) return [];
    return generateBranchSlots({
      branch: activeBranch,
      device: activeDevice,
      patientId: activePatientId,
      bookingDate,
      existingBookings: state.bookings,
      prayerBreaks: state.prayerBreaks,
      settings: state.settings,
    });
  }, [
    activeBranch,
    activeDevice,
    activePatientId,
    bookingDate,
    state.bookings,
    state.prayerBreaks,
    state.settings,
  ]);

  const pendingBooking = pendingPaymentBookingId
    ? state.bookings.find((b) => b.id === pendingPaymentBookingId)
    : myBookings.find((b) => b.bookingStatus === 'PENDING_PAYMENT');

  const potentialWalkInMatch = state.patients.find(
    (p) =>
      p.id !== activePatientId &&
      p.userId === null &&
      p.identityStatus !== 'MERGED' &&
      p.phone === patient.phone
  );

  const handleBookOnline = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSlot || !activeDevice) {
      onNotify('error', 'Pilih slot terapi yang tersedia terlebih dahulu.');
      return;
    }

    const usingCredit = Boolean(useCompensationId);
    const res = createBooking({
      branchId: activeBranch.id,
      deviceId: activeDevice.id,
      patientId: activePatientId,
      bookingDate,
      startTime: selectedSlot.start,
      endTime: selectedSlot.end,
      bookingType: 'ONLINE',
      paymentMethod: usingCredit ? 'COMPENSATION_CREDIT' : 'QRIS',
      compensationCreditId: usingCredit ? useCompensationId : undefined,
    });

    onNotify(res.ok ? 'success' : 'error', res.message);
    if (res.ok && res.data) {
      setSelectedSlot(null);
      setUseCompensationId('');
      if (!usingCredit) {
        setPendingPaymentBookingId(res.data.id);
      }
    }
  };

  const handleConfirmQris = (bookingId: string, amount: number) => {
    const res = confirmQrisPaymentWebhook({
      bookingId,
      receivedAmount: amount,
      idempotencyKey: `wh-pat-${bookingId}`,
    });
    onNotify(res.ok ? 'success' : 'error', res.message);
    if (res.ok) {
      setPendingPaymentBookingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Patient Portal Segmented Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Navigasi Portal Pasien"
          className="inline-flex flex-wrap gap-1 rounded-lg bg-[#E9EEEC] p-1"
        >
          {(
            [
              { id: 'BOOKING', label: 'Beranda & Booking' },
              { id: 'HISTORY', label: 'Riwayat & Kompensasi' },
              { id: 'PROFILE', label: 'Profil & Auto-Merge' },
              { id: 'CLINIC_WEB', label: 'Web Profil Klinik' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === item.id
                  ? 'bg-white text-[#14201E] shadow-xs'
                  : 'text-[#526561] hover:text-[#14201E]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-[#526561]">
          Pasien: <strong className="text-[#14201E]">{patient.fullName}</strong> · Kode Referral:{' '}
          <span className="font-mono font-semibold text-[#0F5C52]">{patient.referralCode}</span>
        </p>
      </div>

      {/* TAB 1: DASHBOARD & BOOKING ONLINE QRIS */}
      {tab === 'BOOKING' && (
        <div className="space-y-6">
          {/* Patient KPI Row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-[#E2E8E5] bg-white p-5">
              <p className="text-xs text-[#526561]">Saldo Hak Kompensasi</p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-[#0F5C52] tabular-nums">
                {totalCompSessions} sesi
              </p>
              <p className="mt-1 text-xs text-[#526561]">
                Diberikan 2× sesi jika terjadi penutupan klinik
              </p>
            </div>
            <div className="rounded-lg border border-[#E2E8E5] bg-white p-5">
              <p className="text-xs text-[#526561]">Aturan SOP Jeda Kesehatan</p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-[#14201E] tabular-nums">
                Minimal 4 Jam
              </p>
              <p className="mt-1 text-xs text-[#526561]">
                Tervalidasi otomatis lintas seluruh cabang klinik
              </p>
            </div>
            <div className="rounded-lg border border-[#E2E8E5] bg-white p-5">
              <p className="text-xs text-[#526561]">Program Referral (Kelipatan 5)</p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-[#14201E] tabular-nums">
                {patient.validReferralCount} / 5 valid
              </p>
              <p className="mt-1 text-xs text-[#526561]">
                1 referral valid lagi untuk bonus sesi terapi
              </p>
            </div>
          </div>

          {/* Pending QRIS Payment Intent Banner */}
          {pendingBooking && (
            <section className="rounded-lg border border-[#0F5C52]/30 bg-[#F0F7F5] p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#0F5C52]">
                    <QrCode className="h-4 w-4" aria-hidden="true" />
                    <span>PEMBAYARAN QRIS MENUNGGU VERIFIKASI GATEWAY</span>
                  </div>
                  <h3 className="mt-1.5 text-base font-semibold text-[#14201E]">
                    Booking {pendingBooking.bookingCode} · Harga Terkunci{' '}
                    <span className="font-mono tabular-nums">
                      {formatRupiah(pendingBooking.priceLocked)}
                    </span>
                  </h3>
                  <p className="mt-1 text-xs text-[#374B47]">
                    Ref: <span className="font-mono">{pendingBooking.qrisReference}</span> · Tidak mendukung QRIS offline atau cicilan parsial. Konfirmasi dilakukan otomatis setelah webhook gateway valid.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleConfirmQris(pendingBooking.id, pendingBooking.priceLocked)
                    }
                    className="rounded-md bg-[#0F5C52] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0B473F] whitespace-nowrap"
                  >
                    Konfirmasi Pembayaran QRIS (Webhook Valid)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleConfirmQris(
                        pendingBooking.id,
                        Math.floor(pendingBooking.priceLocked / 2)
                      )
                    }
                    className="rounded-md border border-[#D1DCD7] bg-white px-3.5 py-2.5 text-xs font-medium text-[#526561] hover:bg-[#F3F6F4] whitespace-nowrap"
                  >
                    Uji Tolak Parsial
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* 4-Step Online Booking Form */}
          <form
            onSubmit={handleBookOnline}
            className="rounded-lg border border-[#E2E8E5] bg-white p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF1EF] pb-4">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-[#0F5C52]" aria-hidden="true" />
                <h2 className="text-base font-semibold text-[#14201E]">
                  Booking Sesi Terapi Online
                </h2>
              </div>
              <span className="text-xs text-[#526561]">
                Kebijakan No-Cancel berlaku · Harga dikunci saat payment intent dibuat
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="pat-branch" className="block text-xs font-medium text-[#374B47]">
                  1. Pilih Cabang Klinik
                </label>
                <select
                  id="pat-branch"
                  value={branchId}
                  onChange={(e) => {
                    const nextBr = e.target.value;
                    setBranchId(nextBr);
                    const firstDev = state.devices.find((d) => d.branchId === nextBr);
                    setSelectedDeviceId(firstDev?.id ?? '');
                    setSelectedSlot(null);
                  }}
                  className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 text-sm"
                >
                  {state.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.branchName} ({formatRupiah(b.sessionPriceRupiah)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="pat-date" className="block text-xs font-medium text-[#374B47]">
                  2. Pilih Tanggal Sesi
                </label>
                <input
                  id="pat-date"
                  type="date"
                  value={bookingDate}
                  onChange={(e) => {
                    setBookingDate(e.target.value);
                    setSelectedSlot(null);
                  }}
                  className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 font-mono text-sm"
                />
              </div>

              <div>
                <label htmlFor="pat-dev" className="block text-xs font-medium text-[#374B47]">
                  Unit Alat Tersedia
                </label>
                <select
                  id="pat-dev"
                  value={activeDevice?.id ?? ''}
                  onChange={(e) => {
                    setSelectedDeviceId(e.target.value);
                    setSelectedSlot(null);
                  }}
                  className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 text-sm"
                >
                  {branchDevices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.deviceCode} — {d.deviceName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-[#374B47]">
                3. Pilih Slot Waktu (Validasi Jeda 4 Jam Lintas Cabang, Cooldown 20m & Jadwal Sholat)
              </p>
              <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {slots.map((slot) => {
                  const isSel =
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
                        isSel
                          ? 'border-[#0F5C52] bg-[#0F5C52] text-white'
                          : slot.available
                          ? 'border-[#D1DCD7] bg-white text-[#14201E] hover:border-[#0F5C52]'
                          : 'border-[#E6ECE9] bg-[#F6F8F7] text-[#6B7C78]'
                      }`}
                    >
                      <p className="font-mono text-xs font-semibold tabular-nums">
                        {slot.startTime} – {slot.endTime}
                      </p>
                      <p
                        className={`mt-0.5 text-[11px] ${
                          isSel
                            ? 'text-white/85'
                            : slot.available
                            ? 'text-[#15803D]'
                            : 'text-[#B91C1C]'
                        }`}
                      >
                        {slot.available
                          ? 'Tersedia'
                          : slot.reasonCode === 'PATIENT_GAP_4H'
                          ? 'Jeda 4 Jam SOP'
                          : slot.reasonCode === 'PRAYER_BREAK'
                          ? 'Istirahat Sholat'
                          : slot.reasonCode === 'DEVICE_COOLDOWN'
                          ? 'Cooldown 20m'
                          : 'Tidak Tersedia'}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {myCredits.length > 0 && (
              <div className="rounded-md border border-[#CDE4DF] bg-[#F0F7F5] p-4">
                <label htmlFor="pat-comp" className="flex items-center gap-2 text-xs font-semibold text-[#0F5C52]">
                  <Gift className="h-4 w-4" aria-hidden="true" />
                  Gunakan Saldo Kompensasi (Opsional · Rp0 tanpa transaksi baru)
                </label>
                <select
                  id="pat-comp"
                  value={useCompensationId}
                  onChange={(e) => setUseCompensationId(e.target.value)}
                  className="mt-2 w-full rounded-md border border-[#CDE4DF] bg-white px-3 py-2 text-xs text-[#14201E]"
                >
                  <option value="">Bayar Reguler via QRIS ({formatRupiah(activeBranch.sessionPriceRupiah)})</option>
                  {myCredits.map((c) => (
                    <option key={c.id} value={c.id}>
                      Gunakan Hak Kompensasi (Sisa {c.totalSessions - c.usedSessions} sesi · Berlaku s/d {c.expiresAt})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#EDF1EF] pt-4">
              <div className="text-xs text-[#526561]">
                Total Pembayaran Terkunci:{' '}
                <strong className="font-mono text-sm text-[#14201E] tabular-nums">
                  {useCompensationId ? 'Rp0 (Kompensasi)' : formatRupiah(activeBranch.sessionPriceRupiah)}
                </strong>
              </div>
              <button
                type="submit"
                className="rounded-md bg-[#0F5C52] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0B473F] whitespace-nowrap"
              >
                {useCompensationId ? 'Konfirmasi Jadwal Pengganti' : 'Lanjut ke Pembayaran QRIS'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 2: HISTORY & COMPENSATION */}
      {tab === 'HISTORY' && (
        <div className="space-y-6">
          <section className="rounded-lg border border-[#E2E8E5] bg-white p-5">
            <h2 className="text-base font-semibold text-[#14201E]">Riwayat Booking Saya</h2>
            <p className="mt-0.5 text-xs text-[#526561]">
              Sesuai kebijakan No-Cancel, pembatalan sepihak tidak tersedia. Penutupan mendadak oleh klinik otomatis memberikan 2× hak kompensasi.
            </p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8E5] bg-[#F8FAF9] text-xs font-medium text-[#526561]">
                    <th className="px-4 py-3">Kode</th>
                    <th className="px-4 py-3">Cabang</th>
                    <th className="px-4 py-3">Jadwal</th>
                    <th className="px-4 py-3">Metode</th>
                    <th className="px-4 py-3 text-right">Harga Terkunci</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1EF]">
                  {myBookings.map((b) => {
                    const br = state.branches.find((x) => x.id === b.branchId);
                    return (
                      <tr key={b.id}>
                        <td className="px-4 py-3 font-mono text-xs font-semibold">{b.bookingCode}</td>
                        <td className="px-4 py-3 text-xs">{br?.branchName}</td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums">
                          {b.bookingDate} {b.startTime}–{b.endTime}
                        </td>
                        <td className="px-4 py-3 text-xs text-[#526561]">{b.paymentMethod}</td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums">
                          {formatRupiah(b.priceLocked)}
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold text-[#0F5C52]">
                          {b.bookingStatus}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: PROFILE & AUTO-MERGE IDENTITY (PRD §5.5 & PAT-09) */}
      {tab === 'PROFILE' && (
        <section className="rounded-lg border border-[#E2E8E5] bg-white p-6 space-y-5">
          <div className="flex items-center gap-2 border-b border-[#EDF1EF] pb-3">
            <ShieldCheck className="h-4 w-4 text-[#0F5C52]" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-[#14201E]">
                Verifikasi & Penggabungan Riwayat Walk-in (Auto-Merge)
              </h2>
              <p className="text-xs text-[#526561]">
                Memerlukan konfirmasi bertingkat (nama, cabang, tanggal kunjungan, dan review manual/liveness) agar riwayat medis dan transaksi tetap utuh.
              </p>
            </div>
          </div>

          {potentialWalkInMatch ? (
            <div className="rounded-md border border-[#CDE4DF] bg-[#F0F7F5] p-5 space-y-4">
              <p className="text-sm font-semibold text-[#14201E]">
                Ditemukan potensi kecocokan data walk-in: {potentialWalkInMatch.fullName}
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="mrg-date" className="block text-xs font-medium text-[#374B47]">
                    Konfirmasi Tanggal Kunjungan Terakhir
                  </label>
                  <input
                    id="mrg-date"
                    type="date"
                    value={mergeVisitDate}
                    onChange={(e) => setMergeVisitDate(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 font-mono text-sm"
                  />
                </div>
                {state.settings.enable3DFaceLiveness && (
                  <label className="flex items-center gap-2 self-end rounded-md border border-[#D1DCD7] bg-white px-3 py-2.5 text-xs text-[#14201E]">
                    <input
                      type="checkbox"
                      checked={livenessChecked}
                      onChange={(e) => setLivenessChecked(e.target.checked)}
                      className="h-4 w-4 accent-[#0F5C52]"
                    />
                    Persetujuan eksplisit 3D Face Liveness (UU PDP)
                  </label>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  const res = submitPatientMergeRequest({
                    sourceWalkInPatientId: potentialWalkInMatch.id,
                    targetAccountPatientId: patient.id,
                    branchId: potentialWalkInMatch.primaryBranchId,
                    confirmedVisitDate: mergeVisitDate,
                    livenessPassed: livenessChecked,
                  });
                  onNotify(res.ok ? 'success' : 'error', res.message);
                }}
                className="rounded-md bg-[#0F5C52] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0B473F]"
              >
                Ajukan Penggabungan Identitas ke Admin Cabang
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 rounded-md border border-[#BBF7D0] bg-[#F0FDF4] p-4 text-xs text-[#14532D]">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" aria-hidden="true" />
              Seluruh identitas pasien Anda sudah terverifikasi dan tergabung tanpa duplikasi.
            </div>
          )}
        </section>
      )}

      {/* TAB 4: WEB PROFIL KLINIK (PRD §6.1 Structured Photo Slots 16:9 & 4:3) */}
      {tab === 'CLINIC_WEB' && (
        <div className="space-y-8">
          {/* Hero 16:9 */}
          <section className="overflow-hidden rounded-lg border border-[#E2E8E5] bg-white">
            <div className="relative aspect-[16/9] max-h-[420px] w-full bg-[#E6ECE9]">
              <img
                src={CLINIC_IMAGES.heroClinic}
                alt="Ruang terapi modern Klinik Ayo Sehat Abadi dengan pencahayaan alami"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent" />
              <div className="absolute bottom-0 left-0 right-0 p-6 text-white sm:p-8">
                <p className="text-xs font-medium tracking-wide text-white/85">
                  Ayo Sehat Abadi · Jakarta · Bandung · Surabaya
                </p>
                <h2 className="mt-1.5 max-w-2xl text-2xl font-bold tracking-tight sm:text-3xl">
                  Terapi Kesehatan Terstandar dengan Pengawasan SOP dan Keamanan Alat Terukur
                </h2>
                <button
                  type="button"
                  onClick={() => setTab('BOOKING')}
                  className="mt-4 rounded-md bg-white px-4 py-2 text-xs font-semibold text-[#14201E] hover:bg-[#F3F6F4]"
                >
                  Pesan Sesi Terapi Sekarang
                </button>
              </div>
            </div>
          </section>

          {/* Two-Column Facility + Branch Lounge & SOP */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 items-stretch">
            <article className="flex flex-col overflow-hidden rounded-lg border border-[#E2E8E5] bg-white">
              <div className="h-64 w-full overflow-hidden bg-[#E6ECE9]">
                <img
                  src={CLINIC_IMAGES.therapyDevice}
                  alt="Perangkat terapi klinis dengan monitoring jam terbang dan cooldown 20 menit"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="flex-1 p-5">
                <h3 className="text-base font-semibold text-[#14201E]">
                  Standar Keselamatan Alat & SOP Pasien
                </h3>
                <ul className="mt-3 space-y-2 text-sm text-[#374B47]">
                  <li>• Jeda kesehatan minimal 4 jam antar sesi terapi di seluruh cabang.</li>
                  <li>• Cooldown otomatis 20 menit pasca setiap sesi untuk menjaga stabilitas alat.</li>
                  <li>• Pemantauan kapasitas maksimum 21.000 jam terbang dan kalibrasi rutin.</li>
                  <li>• Perlindungan data pribadi dan foto klinis sesuai UU PDP Indonesia.</li>
                </ul>
              </div>
            </article>

            <article className="flex flex-col overflow-hidden rounded-lg border border-[#E2E8E5] bg-white">
              <div className="h-64 w-full overflow-hidden bg-[#E6ECE9]">
                <img
                  src={CLINIC_IMAGES.jakartaLounge}
                  alt="Ruang tunggu Cabang Jakarta Selatan Ayo Sehat Abadi"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="flex-1 p-5">
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-[#0F5C52]" aria-hidden="true" />
                  <h3 className="text-base font-semibold text-[#14201E]">
                    Lokasi Cabang & Jam Layanan (07:00 – 16:00)
                  </h3>
                </div>
                <div className="mt-3 divide-y divide-[#EDF1EF]">
                  {state.branches.map((br) => (
                    <div key={br.id} className="py-2.5 first:pt-0 last:pb-0 text-xs">
                      <p className="font-semibold text-[#14201E]">
                        {br.branchName} · <span className="font-mono text-[#0F5C52]">{formatRupiah(br.sessionPriceRupiah)}</span>
                      </p>
                      <p className="mt-0.5 text-[#526561]">
                        {br.address} · Telp {br.phone}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </article>
          </div>
        </div>
      )}
    </div>
  );
};
