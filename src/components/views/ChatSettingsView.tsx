import React, { useState } from 'react';
import { Send, Sparkles, SlidersHorizontal, RotateCcw, Check, X } from 'lucide-react';
import { useClinic } from '../../store/clinicStore';
import { formatRupiah } from '../../engine/financeEngine';

interface Props {
  mode: 'chat' | 'settings';
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const ChatSettingsView: React.FC<Props> = ({ mode, onNotify }) => {
  const {
    state,
    activeRole,
    selectedBranchId,
    sendChatMessage,
    generatePriceAdvisory,
    reviewPriceAdvisory,
    updateSystemSettings,
    resetDemoData,
  } = useClinic();

  const defaultBranch = selectedBranchId === 'ALL' ? state.branches[0].id : selectedBranchId;
  const [chatBranchId, setChatBranchId] = useState(defaultBranch);
  const [draftMsg, setDraftMsg] = useState('');

  // Settings local form
  const [timerTolerance, setTimerTolerance] = useState(String(state.settings.timerToleranceMinutes));
  const [enableLiveness, setEnableLiveness] = useState(state.settings.enable3DFaceLiveness);

  if (mode === 'chat') {
    const activeBranchId = activeRole === 'OWNER' ? chatBranchId : defaultBranch;
    const activeBranch = state.branches.find((b) => b.id === activeBranchId);
    const messages = state.chatMessages.filter((m) => m.branchId === activeBranchId);

    const handleSend = (e: React.FormEvent) => {
      e.preventDefault();
      const res = sendChatMessage(activeBranchId, draftMsg);
      if (res.ok) {
        setDraftMsg('');
      } else {
        onNotify('error', res.message);
      }
    };

    return (
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
        {/* Branch Room Selector (Multi-branch for Owner, scoped for Admin/Staff) */}
        <aside className="rounded-lg border border-[#E2E8E5] bg-white p-4 space-y-2 self-start">
          <h2 className="text-xs font-semibold tracking-wide text-[#526561]">RUANG CHAT CABANG</h2>
          {state.branches
            .filter((b) => activeRole === 'OWNER' || b.id === defaultBranch)
            .map((b) => {
              const count = state.chatMessages.filter((m) => m.branchId === b.id).length;
              const isSelected = b.id === activeBranchId;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setChatBranchId(b.id)}
                  className={`flex w-full items-center justify-between rounded-md px-3 py-2.5 text-left text-xs transition-colors ${
                    isSelected
                      ? 'bg-[#0F5C52] font-semibold text-white'
                      : 'text-[#14201E] hover:bg-[#F3F6F4]'
                  }`}
                >
                  <span className="truncate">{b.branchName}</span>
                  <span className={`font-mono ${isSelected ? 'text-white/80' : 'text-[#526561]'}`}>
                    {count}
                  </span>
                </button>
              );
            })}
        </aside>

        {/* Conversation Thread */}
        <section className="lg:col-span-3 flex flex-col rounded-lg border border-[#E2E8E5] bg-white">
          <div className="border-b border-[#E2E8E5] px-5 py-4">
            <h2 className="text-base font-semibold text-[#14201E]">
              Chat Operasional — {activeBranch?.branchName}
            </h2>
            <p className="text-xs text-[#526561]">
              Termasuk notifikasi otomatis pelunasan Top-Up QRIS Pusat dan System Alert Auto-Pause.
            </p>
          </div>

          <div className="flex-1 space-y-3 p-5 max-h-[480px] overflow-y-auto">
            {messages.map((msg) => {
              const isSystem = msg.senderRole === 'SYSTEM';
              return (
                <div
                  key={msg.id}
                  className={`rounded-md border p-3.5 text-sm ${
                    isSystem
                      ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#78350F]'
                      : msg.senderRole === 'OWNER'
                      ? 'border-[#CDE4DF] bg-[#F0F7F5] text-[#14201E]'
                      : 'border-[#E6ECE9] bg-[#F8FAF9] text-[#14201E]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold">
                      {msg.senderName} · {msg.senderRole}
                    </span>
                    <span className="font-mono text-[11px] text-[#526561] tabular-nums">
                      {msg.createdAt.replace('T', ' ').slice(0, 16)} UTC
                    </span>
                  </div>
                  <p className="mt-1.5 leading-relaxed">{msg.message}</p>
                </div>
              );
            })}
          </div>

          <form onSubmit={handleSend} className="flex gap-2 border-t border-[#E2E8E5] p-4">
            <label htmlFor="chat-input" className="sr-only">
              Tulis pesan ke ruang chat cabang
            </label>
            <input
              id="chat-input"
              type="text"
              value={draftMsg}
              onChange={(e) => setDraftMsg(e.target.value)}
              placeholder="Tulis koordinasi operasional cabang..."
              className="flex-1 rounded-md border border-[#D1DCD7] px-3.5 py-2 text-sm text-[#14201E]"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0F5C52] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B473F] whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Kirim
            </button>
          </form>
        </section>
      </div>
    );
  }

  // Settings & Dynamic Pricing Advisory Mode (Owner)
  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const res = updateSystemSettings({
      timerToleranceMinutes: Math.max(1, parseInt(timerTolerance, 10) || 10),
      enable3DFaceLiveness: enableLiveness,
    });
    onNotify(res.ok ? 'success' : 'error', res.message);
  };

  return (
    <div className="space-y-8">
      {/* Dynamic Pricing Advisory (PRD OWN-08 & OWN-09) */}
      <section className="rounded-lg border border-[#E2E8E5] bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF1EF] pb-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#0F5C52]" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-[#14201E]">
                Dynamic Pricing Advisory (Draft Rekomendasi Harga)
              </h2>
              <p className="text-xs text-[#526561]">
                Harga sesi cabang tidak pernah berubah otomatis tanpa persetujuan eksplisit Owner (OWN-09).
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {state.branches.map((br) => (
              <button
                key={br.id}
                type="button"
                onClick={() => {
                  const res = generatePriceAdvisory(br.id);
                  onNotify(res.ok ? 'success' : 'error', res.message);
                }}
                className="rounded-md border border-[#0F5C52] bg-white px-3 py-1.5 text-xs font-medium text-[#0F5C52] hover:bg-[#F0F7F5] whitespace-nowrap"
              >
                Buat Draft {br.branchCode}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          {state.priceAdvisories.map((adv) => {
            const br = state.branches.find((b) => b.id === adv.branchId);
            return (
              <div
                key={adv.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-[#E2E8E5] bg-[#FAFCFB] p-4"
              >
                <div className="max-w-xl">
                  <p className="text-xs font-semibold text-[#14201E]">
                    {br?.branchName} · Okupansi {adv.utilizationRatePct}% · Status: {adv.status}
                  </p>
                  <p className="mt-1 font-mono text-sm font-bold text-[#0F5C52] tabular-nums">
                    {formatRupiah(adv.currentPrice)} → {formatRupiah(adv.suggestedPrice)}
                  </p>
                  <p className="mt-1 text-xs text-[#526561]">{adv.rationale}</p>
                </div>

                {adv.status === 'DRAFT' && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const res = reviewPriceAdvisory(adv.id, true);
                        onNotify(res.ok ? 'success' : 'error', res.message);
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-[#0F5C52] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B473F] whitespace-nowrap"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Setujui Tarif Baru
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const res = reviewPriceAdvisory(adv.id, false);
                        onNotify(res.ok ? 'success' : 'error', res.message);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-[#D1DCD7] bg-white px-3.5 py-2 text-xs font-medium text-[#526561] hover:bg-[#F3F6F4] whitespace-nowrap"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      Tolak
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* System Configuration & Feature Flags (PRD §1.3 & §5.2) */}
      <form
        onSubmit={handleSaveSettings}
        className="rounded-lg border border-[#E2E8E5] bg-white p-6 space-y-5"
      >
        <div className="flex items-center gap-2 border-b border-[#EDF1EF] pb-3">
          <SlidersHorizontal className="h-4 w-4 text-[#0F5C52]" aria-hidden="true" />
          <h2 className="text-base font-semibold text-[#14201E]">
            Konfigurasi Operasional & Feature Flags (Owner)
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="set-tol" className="block text-xs font-medium text-[#374B47]">
              Toleransi Timer Sesi (menit)
            </label>
            <input
              id="set-tol"
              type="number"
              min={1}
              max={60}
              value={timerTolerance}
              onChange={(e) => setTimerTolerance(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#D1DCD7] px-3 py-2 font-mono text-sm"
            />
            <p className="mt-1 text-[11px] text-[#526561]">
              Melewati durasi + toleransi memicu OPS-001.
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-[#374B47]">Cooldown Alat Wajib</p>
            <p className="mt-2 font-mono text-sm font-semibold text-[#14201E]">
              {state.settings.deviceCooldownMinutes} menit (Terkunci SOP)
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-[#374B47]">Jeda Pasien Lintas Cabang</p>
            <p className="mt-2 font-mono text-sm font-semibold text-[#14201E]">
              {state.settings.patientGapHours} jam (Terkunci SOP)
            </p>
          </div>
        </div>

        <label className="flex items-start gap-3 rounded-md border border-[#E6ECE9] bg-[#F8FAF9] p-4 text-xs text-[#374B47]">
          <input
            type="checkbox"
            checked={enableLiveness}
            onChange={(e) => setEnableLiveness(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded accent-[#0F5C52]"
          />
          <span>
            <strong className="block text-[#14201E]">Feature Flag P2: 3D Face Liveness Verification</strong>
            Aktifkan langkah verifikasi wajah 3D provider pada alur Auto-Merge Pasien (tetap menyediakan fallback pemeriksaan manual sesuai UU PDP).
          </span>
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EDF1EF] pt-4">
          <button
            type="button"
            onClick={() => {
              resetDemoData();
              onNotify('success', 'Data operasional demo berhasil dikembalikan ke kondisi awal.');
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#D1DCD7] bg-white px-3.5 py-2 text-xs font-medium text-[#526561] hover:bg-[#F3F6F4]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset Data Demo Lokal
          </button>

          <button
            type="submit"
            className="rounded-md bg-[#0F5C52] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0B473F]"
          >
            Simpan Pengaturan
          </button>
        </div>
      </form>
    </div>
  );
};
