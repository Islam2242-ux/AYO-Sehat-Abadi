import React, { useState } from 'react';
import { Lock, Check, X, Receipt, CreditCard, Wallet } from 'lucide-react';
import { useClinic } from '../../store/clinicStore';
import {
  calculateDailyBranchAmortization,
  calculateDailyPayrollPool,
  calculateNetOwnerProfit,
  formatRupiah,
} from '../../engine/financeEngine';
import type { ExpenseCategory, ExpenseScope } from '../../types/clinic';

interface Props {
  onNotify: (type: 'success' | 'error', message: string) => void;
}

type FinanceSubTab = 'PAYROLL' | 'CASH_LEDGER' | 'EXPENSES' | 'TOPUP' | 'GCP';

export const FinancePayrollView: React.FC<Props> = ({ onNotify }) => {
  const {
    state,
    activeRole,
    selectedBranchId,
    activeStaffId,
    closeDailyPayroll,
    addCashAdjustment,
    recordCashSettlement,
    createExpense,
    updateExpenseApproval,
    createTopUpTicket,
    verifyTopUpWebhook,
  } = useClinic();

  const [subTab, setSubTab] = useState<FinanceSubTab>(
    activeRole === 'EMPLOYEE' ? 'CASH_LEDGER' : 'PAYROLL'
  );

  const effectiveBranchId =
    selectedBranchId === 'ALL' ? state.branches[0].id : selectedBranchId;
  const activeBranch =
    state.branches.find((b) => b.id === effectiveBranchId) ?? state.branches[0];

  const visibleBranchIds = new Set(
    selectedBranchId === 'ALL' ? state.branches.map((b) => b.id) : [selectedBranchId]
  );

  // Live Payroll Pool Preview for activeBranch (PRD §8.2)
  const previewPool = calculateDailyPayrollPool({
    branch: activeBranch,
    payrollDate: state.currentDate,
    bookings: state.bookings,
    expenses: state.expenses,
    attendanceLogs: state.attendanceLogs,
    staff: state.staff,
    nowIso: new Date().toISOString(),
  });

  const branchAmort = calculateDailyBranchAmortization(
    state.expenses,
    activeBranch.id,
    state.currentDate
  );

  // Cash adjustment form
  const [adjAmount, setAdjAmount] = useState('');
  const [adjNote, setAdjNote] = useState('');

  // Cash settlement form (PRD §6.2 CashExcess = CashReceived - CashSettlement)
  const [settleReceived, setSettleReceived] = useState('750000');
  const [settleSettled, setSettleSettled] = useState('500000');
  const [settleNote, setSettleNote] = useState('Setoran kas harian shift pagi');

  // Expense form
  const [expScope, setExpScope] = useState<ExpenseScope>('BRANCH');
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('PLN');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expDays, setExpDays] = useState('30');
  const [expRef, setExpRef] = useState('');

  // Top-up QRIS form
  const [topupAmount, setTopupAmount] = useState('250000');
  const [webhookInputByTicket, setWebhookInputByTicket] = useState<Record<string, string>>({});

  const ledgerRows = state.cashLedger.filter((c) => visibleBranchIds.has(c.branchId));
  const cashInTotal = ledgerRows
    .filter((c) => c.paymentChannel === 'CASH')
    .reduce((sum, c) => sum + c.amount, 0);
  const qrisInTotal = ledgerRows
    .filter((c) => c.paymentChannel === 'QRIS')
    .reduce((sum, c) => sum + c.amount, 0);

  const visibleExpenses = state.expenses.filter(
    (e) =>
      (e.scope === 'CENTRAL' && activeRole === 'OWNER') ||
      (e.branchId !== null && visibleBranchIds.has(e.branchId))
  );

  const gcpExpenses = state.expenses.filter((e) => e.scope === 'CENTRAL');
  const netOwner = calculateNetOwnerProfit({
    payrollPools: state.payrollPools,
    expenses: state.expenses,
  });

  const handleClosePayroll = () => {
    const res = closeDailyPayroll(activeBranch.id);
    onNotify(res.ok ? 'success' : 'error', res.message);
  };

  const handleCashAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addCashAdjustment({
      branchId: activeBranch.id,
      amount: parseInt(adjAmount, 10) || 0,
      note: adjNote,
    });
    onNotify(res.ok ? 'success' : 'error', res.message);
    if (res.ok) {
      setAdjAmount('');
      setAdjNote('');
    }
  };

  const handleCashSettlement = (e: React.FormEvent) => {
    e.preventDefault();
    const res = recordCashSettlement({
      branchId: activeBranch.id,
      staffId: activeStaffId,
      cashReceived: parseInt(settleReceived, 10) || 0,
      cashSettled: parseInt(settleSettled, 10) || 0,
      note: settleNote,
    });
    onNotify(res.ok ? 'success' : 'error', res.message);
  };

  const handleCreateExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const finalScope = activeRole === 'OWNER' ? expScope : 'BRANCH';
    const res = createExpense({
      branchId: finalScope === 'CENTRAL' ? null : activeBranch.id,
      scope: finalScope,
      category: finalScope === 'CENTRAL' ? 'GCP' : expCategory,
      description: expDesc,
      amount: parseInt(expAmount, 10) || 0,
      amortizationDays: parseInt(expDays, 10) || 30,
      evidenceRef: expRef,
    });
    onNotify(res.ok ? 'success' : 'error', res.message);
    if (res.ok) {
      setExpDesc('');
      setExpAmount('');
      setExpRef('');
    }
  };

  const handleCreateTopUp = (e: React.FormEvent) => {
    e.preventDefault();
    const res = createTopUpTicket({
      branchId: activeBranch.id,
      staffId: activeStaffId,
      amount: parseInt(topupAmount, 10) || 0,
    });
    onNotify(res.ok ? 'success' : 'error', res.message);
  };

  const availableTabs: Array<{ id: FinanceSubTab; label: string }> = [
    ...(activeRole !== 'EMPLOYEE' ? [{ id: 'PAYROLL' as const, label: 'Payroll Pool' }] : []),
    { id: 'CASH_LEDGER', label: 'Kas & Settlement' },
    { id: 'EXPENSES', label: 'Expenses & Amortisasi' },
    { id: 'TOPUP', label: 'Top-Up QRIS Pusat' },
    ...(activeRole === 'OWNER' ? [{ id: 'GCP' as const, label: 'GCP Billing (Pusat)' }] : []),
  ];

  return (
    <div className="space-y-6">
      {/* Segmented Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Submenu Keuangan"
          className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#E9EEEC] p-1"
        >
          {availableTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={subTab === t.id}
              onClick={() => setSubTab(t.id)}
              className={`rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                subTab === t.id
                  ? 'bg-white text-[#14201E] shadow-xs'
                  : 'text-[#526561] hover:text-[#14201E]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <p className="font-mono text-xs text-[#526561]">
          Cabang aktif: {activeBranch.branchName} ({activeBranch.branchCode})
        </p>
      </div>

      {/* TAB 1: PAYROLL POOL (PRD §5.3 & §8.2) */}
      {subTab === 'PAYROLL' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            {/* Hero Pool Card matching PRD §8.2 */}
            <section className="lg:col-span-2 rounded-lg border border-[#E2E8E5] bg-white p-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#EDF1EF] pb-4">
                <div>
                  <p className="text-xs font-semibold tracking-wide text-[#526561]">
                    POOL GAJI HARIAN · {activeBranch.branchName} ({state.currentDate})
                  </p>
                  <p className="mt-2 font-mono text-4xl font-bold tracking-tight text-[#0F5C52] tabular-nums">
                    {formatRupiah(previewPool.distributablePool)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleClosePayroll}
                  className="inline-flex items-center gap-2 rounded-md bg-[#0F5C52] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0B473F] whitespace-nowrap shrink-0"
                >
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  Tutup & Kunci Payroll Harian
                </button>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div>
                  <p className="text-xs text-[#526561]">Pendapatan Completed</p>
                  <p className="mt-1 font-mono text-base font-semibold text-[#14201E] tabular-nums">
                    {formatRupiah(previewPool.completedRevenue)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#526561]">Amortisasi Opsi B</p>
                  <p className="mt-1 font-mono text-base font-semibold text-[#B91C1C] tabular-nums">
                    -{formatRupiah(previewPool.amortizationTotal)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#526561]">Karyawan Hadir + Owner</p>
                  <p className="mt-1 font-mono text-base font-semibold text-[#14201E] tabular-nums">
                    {previewPool.eligibleStaffCount} + 1 Porsi
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#526561]">Nominal per Porsi</p>
                  <p className="mt-1 font-mono text-base font-bold text-[#0F5C52] tabular-nums">
                    {formatRupiah(previewPool.perShareAmount)}
                  </p>
                </div>
              </div>

              <p className="mt-4 text-xs text-[#526561]">
                Formula: Pool = Pendapatan Completed (QRIS {formatRupiah(previewPool.qrisRevenue)} + Tunai{' '}
                {formatRupiah(previewPool.cashRevenue)}) − Amortisasi Cabang Disetujui ({formatRupiah(previewPool.amortizationTotal)}). Biaya pusat (GCP) tidak mengurangi pool cabang.
              </p>
            </section>

            {/* Amortization Breakdown */}
            <section className="rounded-lg border border-[#E2E8E5] bg-white p-5">
              <h3 className="text-sm font-semibold text-[#14201E]">
                Rincian Amortisasi Opsi B Hari Ini
              </h3>
              <p className="mt-0.5 text-xs text-[#526561]">
                Hanya biaya BRANCH berstatus APPROVED dalam rentang amortisasi.
              </p>
              <div className="mt-4 divide-y divide-[#EDF1EF]">
                {branchAmort.breakdown.map((item) => (
                  <div key={item.expenseId} className="flex items-center justify-between py-2.5 text-xs">
                    <div>
                      <p className="font-semibold text-[#14201E]">{item.category}</p>
                      <p className="text-[#526561]">{item.description}</p>
                    </div>
                    <span className="font-mono font-semibold text-[#14201E] tabular-nums">
                      {formatRupiah(item.dailyAmount)}/hari
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between pt-3 text-xs font-semibold">
                  <span className="text-[#14201E]">Total Beban Harian</span>
                  <span className="font-mono text-[#0F5C52] tabular-nums">
                    {formatRupiah(branchAmort.totalDailyAmortization)}
                  </span>
                </div>
              </div>
            </section>
          </div>

          {/* Historical Locked / Paid Payroll Pools */}
          <section className="rounded-lg border border-[#E2E8E5] bg-white">
            <div className="border-b border-[#E2E8E5] px-5 py-4">
              <h3 className="text-base font-semibold text-[#14201E]">
                Riwayat Payroll Pool & Distribusi Porsi
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8E5] bg-[#F8FAF9] text-xs font-medium text-[#526561]">
                    <th className="px-5 py-3">Tanggal & Cabang</th>
                    <th className="px-4 py-3 text-right">Revenue</th>
                    <th className="px-4 py-3 text-right">Amortisasi</th>
                    <th className="px-4 py-3 text-right">Pool</th>
                    <th className="px-4 py-3 text-right">Pembagi</th>
                    <th className="px-4 py-3 text-right">Per Porsi</th>
                    <th className="px-5 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1EF]">
                  {state.payrollPools
                    .filter((p) => visibleBranchIds.has(p.branchId))
                    .map((pool) => {
                      const br = state.branches.find((b) => b.id === pool.branchId);
                      return (
                        <tr key={pool.id}>
                          <td className="px-5 py-3">
                            <p className="font-mono text-xs font-semibold text-[#14201E]">
                              {pool.payrollDate}
                            </p>
                            <p className="text-xs text-[#526561]">{br?.branchName}</p>
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                            {formatRupiah(pool.completedRevenue)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-[#B91C1C] tabular-nums">
                            -{formatRupiah(pool.amortizationTotal)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums">
                            {formatRupiah(pool.distributablePool)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                            {pool.eligibleStaffCount} + 1
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-bold text-[#0F5C52] tabular-nums">
                            {formatRupiah(pool.perShareAmount)}
                          </td>
                          <td className="px-5 py-3 text-xs font-semibold text-[#15803D]">
                            {pool.payrollStatus}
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

      {/* TAB 2: CASH LEDGER (APPEND-ONLY) & SETTLEMENT */}
      {subTab === 'CASH_LEDGER' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-[#E2E8E5] bg-white p-5">
              <p className="text-xs font-medium text-[#526561]">Ledger Kas Tunai Fisik (Cash-on-Hand)</p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-[#14201E] tabular-nums">
                {formatRupiah(cashInTotal)}
              </p>
              <p className="mt-1 text-xs text-[#526561]">
                Terpisah dari saldo QRIS · Append-only (koreksi hanya melalui adjustment)
              </p>
            </div>
            <div className="rounded-lg border border-[#E2E8E5] bg-white p-5">
              <p className="text-xs font-medium text-[#526561]">Ledger Pendapatan QRIS Gateway</p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-[#0F5C52] tabular-nums">
                {formatRupiah(qrisInTotal)}
              </p>
              <p className="mt-1 text-xs text-[#526561]">
                Terverifikasi webhook idempotent · Bukan kas fisik di tangan karyawan
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            {/* Append-Only Ledger Table */}
            <section className="xl:col-span-2 rounded-lg border border-[#E2E8E5] bg-white">
              <div className="border-b border-[#E2E8E5] px-5 py-4">
                <h3 className="text-base font-semibold text-[#14201E]">
                  Buku Besar Kas (cash_ledger · Append-Only)
                </h3>
                <p className="text-xs text-[#526561]">
                  Setiap transaksi mencatat recorded_by_staff_id dan tidak dapat dihapus langsung.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E2E8E5] bg-[#F8FAF9] text-xs font-medium text-[#526561]">
                      <th className="px-5 py-3">Referensi</th>
                      <th className="px-4 py-3">Kanal</th>
                      <th className="px-4 py-3">Tipe</th>
                      <th className="px-4 py-3">Petugas</th>
                      <th className="px-4 py-3">Keterangan</th>
                      <th className="px-5 py-3 text-right">Nominal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1EF]">
                    {ledgerRows.map((row) => {
                      const stf = state.staff.find((s) => s.id === row.recordedByStaffId);
                      return (
                        <tr key={row.id}>
                          <td className="px-5 py-3 font-mono text-xs font-semibold text-[#14201E]">
                            {row.referenceNumber}
                          </td>
                          <td className="px-4 py-3 text-xs font-medium text-[#0F5C52]">
                            {row.paymentChannel}
                          </td>
                          <td className="px-4 py-3 text-xs text-[#526561]">{row.transactionType}</td>
                          <td className="px-4 py-3 text-xs text-[#374B47]">
                            {stf?.fullName ?? row.recordedByStaffId}
                          </td>
                          <td className="px-4 py-3 text-xs text-[#526561]">{row.note}</td>
                          <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-[#14201E] tabular-nums">
                            {formatRupiah(row.amount)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Right Column: Cash Settlement & Adjustment */}
            <div className="space-y-6">
              <form
                onSubmit={handleCashSettlement}
                className="rounded-lg border border-[#E2E8E5] bg-white p-5 space-y-3"
              >
                <div className="flex items-center gap-2 border-b border-[#EDF1EF] pb-3">
                  <Wallet className="h-4 w-4 text-[#0F5C52]" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-[#14201E]">
                    Rekonsiliasi & Cash Excess
                  </h3>
                </div>
                <p className="text-xs text-[#526561]">
                  Formula: CashExcess = CashReceived − CashSettlement (terikat staff_id).
                </p>
                <div>
                  <label htmlFor="settle-recv" className="block text-xs font-medium text-[#374B47]">
                    Uang Tunai Diterima (Rupiah)
                  </label>
                  <input
                    id="settle-recv"
                    type="number"
                    min={0}
                    required
                    value={settleReceived}
                    onChange={(e) => setSettleReceived(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[#D1DCD7] px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="settle-paid" className="block text-xs font-medium text-[#374B47]">
                    Nominal Settlement (Rupiah)
                  </label>
                  <input
                    id="settle-paid"
                    type="number"
                    min={0}
                    required
                    value={settleSettled}
                    onChange={(e) => setSettleSettled(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[#D1DCD7] px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div className="flex items-center justify-between rounded bg-[#F8FAF9] px-3 py-2 text-xs">
                  <span className="text-[#526561]">Estimasi CashExcess:</span>
                  <span className="font-mono font-bold text-[#0F5C52] tabular-nums">
                    {formatRupiah((parseInt(settleReceived, 10) || 0) - (parseInt(settleSettled, 10) || 0))}
                  </span>
                </div>
                <div>
                  <label htmlFor="settle-note" className="block text-xs font-medium text-[#374B47]">
                    Catatan Rekonsiliasi
                  </label>
                  <input
                    id="settle-note"
                    type="text"
                    value={settleNote}
                    onChange={(e) => setSettleNote(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[#D1DCD7] px-3 py-2 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full rounded-md bg-[#0F5C52] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B473F]"
                >
                  Simpan Rekonsiliasi Kas
                </button>
              </form>

              {activeRole !== 'EMPLOYEE' && (
                <form
                  onSubmit={handleCashAdjustment}
                  className="rounded-lg border border-[#E2E8E5] bg-white p-5 space-y-3"
                >
                  <h3 className="text-sm font-semibold text-[#14201E]">
                    Koreksi Kas (Append-Only Adjustment)
                  </h3>
                  <div>
                    <label htmlFor="adj-amt" className="block text-xs font-medium text-[#374B47]">
                      Nominal Penyesuaian (boleh negatif)
                    </label>
                    <input
                      id="adj-amt"
                      type="number"
                      required
                      value={adjAmount}
                      onChange={(e) => setAdjAmount(e.target.value)}
                      placeholder="-50000 atau 50000"
                      className="mt-1 w-full rounded-md border border-[#D1DCD7] px-3 py-2 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="adj-note" className="block text-xs font-medium text-[#374B47]">
                      Alasan Audit
                    </label>
                    <input
                      id="adj-note"
                      type="text"
                      required
                      value={adjNote}
                      onChange={(e) => setAdjNote(e.target.value)}
                      placeholder="Koreksi selisih hitung kembalian"
                      className="mt-1 w-full rounded-md border border-[#D1DCD7] px-3 py-2 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full rounded-md border border-[#D1DCD7] bg-white px-4 py-2 text-xs font-semibold text-[#14201E] hover:bg-[#F3F6F4]"
                  >
                    Catat Adjustment
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: EXPENSES & AMORTISASI OPSI B */}
      {subTab === 'EXPENSES' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          <section className="xl:col-span-2 rounded-lg border border-[#E2E8E5] bg-white">
            <div className="border-b border-[#E2E8E5] px-5 py-4">
              <h3 className="text-base font-semibold text-[#14201E]">
                Daftar Pengeluaran & Persetujuan Amortisasi Opsi B
              </h3>
              <p className="text-xs text-[#526561]">
                Pengeluaran BRANCH yang disetujui dibagi merata sesuai jumlah hari amortisasi.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8E5] bg-[#F8FAF9] text-xs font-medium text-[#526561]">
                    <th className="px-5 py-3">Kategori & Deskripsi</th>
                    <th className="px-4 py-3">Scope</th>
                    <th className="px-4 py-3 text-right">Nominal</th>
                    <th className="px-4 py-3 text-right">Harian</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Persetujuan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1EF]">
                  {visibleExpenses.map((exp) => {
                    const daily = Math.floor(exp.amount / Math.max(1, exp.amortizationDays));
                    return (
                      <tr key={exp.id}>
                        <td className="px-5 py-3">
                          <p className="text-xs font-semibold text-[#14201E]">
                            {exp.expenseCategory} · <span className="font-mono">{exp.evidenceRef}</span>
                          </p>
                          <p className="text-xs text-[#526561]">{exp.description}</p>
                        </td>
                        <td className="px-4 py-3 text-xs font-medium text-[#374B47]">
                          {exp.scope}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums">
                          {formatRupiah(exp.amount)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-[#526561] tabular-nums">
                          {exp.scope === 'CENTRAL'
                            ? 'Tidak di pool'
                            : `${formatRupiah(daily)} / ${exp.amortizationDays}h`}
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold">
                          <span
                            className={
                              exp.approvalStatus === 'APPROVED'
                                ? 'text-[#15803D]'
                                : exp.approvalStatus === 'REJECTED'
                                ? 'text-[#B91C1C]'
                                : 'text-[#B45309]'
                            }
                          >
                            {exp.approvalStatus}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right">
                          {exp.approvalStatus === 'DRAFT' &&
                          (activeRole === 'OWNER' || activeRole === 'ADMIN') ? (
                            <div className="inline-flex gap-1.5">
                              <button
                                type="button"
                                aria-label={`Setujui ${exp.description}`}
                                onClick={() => {
                                  const res = updateExpenseApproval(exp.id, 'APPROVED');
                                  onNotify(res.ok ? 'success' : 'error', res.message);
                                }}
                                className="inline-flex items-center gap-1 rounded bg-[#0F5C52] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#0B473F]"
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                Setujui
                              </button>
                              <button
                                type="button"
                                aria-label={`Tolak ${exp.description}`}
                                onClick={() => {
                                  const res = updateExpenseApproval(exp.id, 'REJECTED');
                                  onNotify(res.ok ? 'success' : 'error', res.message);
                                }}
                                className="inline-flex items-center gap-1 rounded border border-[#D1DCD7] bg-white px-2.5 py-1 text-xs font-medium text-[#526561] hover:bg-[#F3F6F4]"
                              >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                                Tolak
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-[#6B7C78]">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <form
            onSubmit={handleCreateExpense}
            className="rounded-lg border border-[#E2E8E5] bg-white p-5 space-y-3.5"
          >
            <div className="flex items-center gap-2 border-b border-[#EDF1EF] pb-3">
              <Receipt className="h-4 w-4 text-[#0F5C52]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#14201E]">Catat Pengeluaran Baru</h3>
            </div>
            {activeRole === 'OWNER' && (
              <div>
                <label htmlFor="exp-scope" className="block text-xs font-medium text-[#374B47]">
                  Scope Biaya
                </label>
                <select
                  id="exp-scope"
                  value={expScope}
                  onChange={(e) => setExpScope(e.target.value as ExpenseScope)}
                  className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 text-sm"
                >
                  <option value="BRANCH">BRANCH (Masuk Amortisasi Cabang)</option>
                  <option value="CENTRAL">CENTRAL (GCP/Pusat · Tidak Potong Pool)</option>
                </select>
              </div>
            )}
            <div>
              <label htmlFor="exp-cat" className="block text-xs font-medium text-[#374B47]">
                Kategori
              </label>
              <select
                id="exp-cat"
                value={expScope === 'CENTRAL' ? 'GCP' : expCategory}
                onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-2 text-sm"
              >
                <option value="PLN">PLN</option>
                <option value="PDAM">PDAM</option>
                <option value="GALON">GALON</option>
                <option value="MAINTENANCE">MAINTENANCE</option>
                <option value="GCP">GCP</option>
                <option value="OTHER">OTHER</option>
              </select>
            </div>
            <div>
              <label htmlFor="exp-desc" className="block text-xs font-medium text-[#374B47]">
                Keterangan
              </label>
              <input
                id="exp-desc"
                type="text"
                required
                value={expDesc}
                onChange={(e) => setExpDesc(e.target.value)}
                placeholder="Contoh: Pembelian listrik token / galon"
                className="mt-1 w-full rounded-md border border-[#D1DCD7] px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="exp-amt" className="block text-xs font-medium text-[#374B47]">
                  Nominal (Rp)
                </label>
                <input
                  id="exp-amt"
                  type="number"
                  min={1000}
                  required
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[#D1DCD7] px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label htmlFor="exp-days" className="block text-xs font-medium text-[#374B47]">
                  Amortisasi (Hari)
                </label>
                <input
                  id="exp-days"
                  type="number"
                  min={1}
                  max={365}
                  required
                  value={expDays}
                  onChange={(e) => setExpDays(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[#D1DCD7] px-3 py-2 font-mono text-sm"
                />
              </div>
            </div>
            <div>
              <label htmlFor="exp-ref" className="block text-xs font-medium text-[#374B47]">
                Nomor Nota / Bukti
              </label>
              <input
                id="exp-ref"
                type="text"
                value={expRef}
                onChange={(e) => setExpRef(e.target.value)}
                placeholder="INV-2026-..."
                className="mt-1 w-full rounded-md border border-[#D1DCD7] px-3 py-2 font-mono text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-md bg-[#0F5C52] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0B473F]"
            >
              Simpan Pengeluaran
            </button>
          </form>
        </div>
      )}

      {/* TAB 4: TOP-UP QRIS PUSAT (PRD §5.4 & STF-10) */}
      {subTab === 'TOPUP' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          <section className="xl:col-span-2 rounded-lg border border-[#E2E8E5] bg-white p-5 space-y-4">
            <div className="border-b border-[#EDF1EF] pb-3">
              <h3 className="text-base font-semibold text-[#14201E]">
                Tiket Pelunasan Top-Up QRIS Pusat
              </h3>
              <p className="text-xs text-[#526561]">
                Satu tiket hanya dapat dilunasi penuh sekali dengan nominal persis. Pembayaran parsial atau screenshot ditolak. Setelah webhook valid, sistem mengirim ucapan otomatis ke chat cabang.
              </p>
            </div>

            <div className="space-y-4">
              {state.topUpRequests
                .filter((t) => visibleBranchIds.has(t.branchId))
                .map((ticket) => {
                  const isPaid =
                    ticket.status === 'TICKET_PAID' || ticket.status === 'CHAT_ACKNOWLEDGED';
                  const simVal = webhookInputByTicket[ticket.id] ?? String(ticket.amount);

                  return (
                    <div
                      key={ticket.id}
                      className="rounded-md border border-[#E2E8E5] bg-[#FAFCFB] p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-mono text-xs font-bold text-[#14201E]">
                            {ticket.ticketNumber} · {ticket.qrisReference}
                          </p>
                          <p className="mt-0.5 text-sm font-medium text-[#14201E]">
                            {ticket.staffName}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-mono text-lg font-bold text-[#0F5C52] tabular-nums">
                            {formatRupiah(ticket.amount)}
                          </p>
                          <p
                            className={`text-xs font-semibold ${
                              isPaid
                                ? 'text-[#15803D]'
                                : ticket.status === 'REVIEW_REQUIRED'
                                ? 'text-[#B91C1C]'
                                : 'text-[#B45309]'
                            }`}
                          >
                            {ticket.status}
                          </p>
                        </div>
                      </div>

                      {!isPaid && (
                        <div className="mt-3 flex flex-wrap items-end gap-2.5 border-t border-[#E6ECE9] pt-3">
                          <div className="flex-1 min-w-[160px]">
                            <label
                              htmlFor={`wh-${ticket.id}`}
                              className="block text-[11px] font-medium text-[#526561]"
                            >
                              Nominal Webhook QRIS (uji persis vs parsial)
                            </label>
                            <input
                              id={`wh-${ticket.id}`}
                              type="number"
                              value={simVal}
                              onChange={(e) =>
                                setWebhookInputByTicket((prev) => ({
                                  ...prev,
                                  [ticket.id]: e.target.value,
                                }))
                              }
                              className="mt-1 w-full rounded-md border border-[#D1DCD7] bg-white px-3 py-1.5 font-mono text-xs"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const res = verifyTopUpWebhook({
                                ticketId: ticket.id,
                                receivedAmount: parseInt(simVal, 10) || 0,
                              });
                              onNotify(res.ok ? 'success' : 'error', res.message);
                            }}
                            className="rounded-md bg-[#0F5C52] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B473F] whitespace-nowrap"
                          >
                            Verifikasi Webhook QRIS
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          </section>

          <form
            onSubmit={handleCreateTopUp}
            className="rounded-lg border border-[#E2E8E5] bg-white p-5 space-y-3.5 self-start"
          >
            <div className="flex items-center gap-2 border-b border-[#EDF1EF] pb-3">
              <CreditCard className="h-4 w-4 text-[#0F5C52]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#14201E]">Terbitkan Tiket Top-Up Baru</h3>
            </div>
            <p className="text-xs text-[#526561]">
              Digunakan untuk melunasi kelebihan kas (CashExcess) karyawan ke rekening pusat via QRIS terverifikasi.
            </p>
            <div>
              <label htmlFor="topup-amt" className="block text-xs font-medium text-[#374B47]">
                Nominal Pelunasan (Rupiah)
              </label>
              <input
                id="topup-amt"
                type="number"
                min={1000}
                step={1000}
                required
                value={topupAmount}
                onChange={(e) => setTopupAmount(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#D1DCD7] px-3 py-2 font-mono text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-md bg-[#0F5C52] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0B473F]"
            >
              Buat Tiket & Terbitkan QRIS
            </button>
          </form>
        </div>
      )}

      {/* TAB 5: GCP BILLING (OWNER CENTRAL SCOPE) */}
      {subTab === 'GCP' && activeRole === 'OWNER' && (
        <section className="rounded-lg border border-[#E2E8E5] bg-white p-6 space-y-5">
          <div className="border-b border-[#EDF1EF] pb-4">
            <h3 className="text-base font-semibold text-[#14201E]">
              Google Cloud Platform (GCP) Billing — Scope CENTRAL
            </h3>
            <p className="mt-1 text-xs text-[#526561]">
              Sesuai PRD §8.3, biaya infrastruktur cloud dicatat sebagai pengeluaran pusat dan tidak pernah mengurangi payroll pool karyawan cabang.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-md border border-[#EDF1EF] bg-[#F8FAF9] p-4">
              <p className="text-xs text-[#526561]">Akumulasi Porsi Owner Cabang</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#14201E] tabular-nums">
                {formatRupiah(netOwner.totalBranchOwnerShares)}
              </p>
            </div>
            <div className="rounded-md border border-[#EDF1EF] bg-[#F8FAF9] p-4">
              <p className="text-xs text-[#526561]">Total Pengeluaran Pusat (GCP)</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#B91C1C] tabular-nums">
                -{formatRupiah(netOwner.centralExpensesTotal)}
              </p>
            </div>
            <div className="rounded-md border border-[#EDF1EF] bg-[#F8FAF9] p-4">
              <p className="text-xs text-[#526561]">Net Owner Profit</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#0F5C52] tabular-nums">
                {formatRupiah(netOwner.netOwnerProfit)}
              </p>
            </div>
          </div>

          <div className="divide-y divide-[#EDF1EF]">
            {gcpExpenses.map((e) => (
              <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div>
                  <p className="font-semibold text-[#14201E]">{e.description}</p>
                  <p className="font-mono text-xs text-[#526561]">
                    {e.evidenceRef} · Scope: {e.scope} · Tanggal: {e.expenseDate}
                  </p>
                </div>
                <span className="font-mono text-sm font-bold text-[#14201E] tabular-nums">
                  {formatRupiah(e.amount)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
