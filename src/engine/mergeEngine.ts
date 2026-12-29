import type { Booking, CompensationCredit, Patient } from '../types/clinic';

export interface MergeValidationResult {
  allowed: boolean;
  message: string;
}

/**
 * Validates and executes Patient Identity Auto-Merge (PRD Section 5.5 & PAT-09):
 * - Prevents self-merge and circular merge chains.
 * - Marks old walk-in identity as MERGED with `mergedIntoPatientId = targetId`.
 * - Re-links historical bookings & compensation credits without losing history.
 */
export function validatePatientMerge(
  patients: Patient[],
  sourceWalkInId: string,
  targetPrimaryId: string
): MergeValidationResult {
  if (sourceWalkInId === targetPrimaryId) {
    return { allowed: false, message: 'Tidak dapat menggabungkan identitas pasien ke dirinya sendiri.' };
  }

  const source = patients.find((p) => p.id === sourceWalkInId);
  const target = patients.find((p) => p.id === targetPrimaryId);

  if (!source || !target) {
    return { allowed: false, message: 'Data pasien asal atau tujuan tidak ditemukan.' };
  }

  if (source.identityStatus === 'MERGED') {
    return { allowed: false, message: 'Identitas pasien asal sudah pernah digabungkan sebelumnya.' };
  }

  // Circular merge prevention: walk target's ancestor chain
  let cursor: Patient | undefined = target;
  const visited = new Set<string>([sourceWalkInId]);
  while (cursor) {
    if (visited.has(cursor.id)) {
      return { allowed: false, message: 'Circular merge terdeteksi dan diblokir oleh sistem.' };
    }
    visited.add(cursor.id);
    if (!cursor.mergedIntoPatientId) break;
    cursor = patients.find((p) => p.id === cursor!.mergedIntoPatientId);
  }

  return { allowed: true, message: 'Validasi merge pasien lolos.' };
}

export function executePatientMerge(params: {
  patients: Patient[];
  bookings: Booking[];
  credits: CompensationCredit[];
  sourceWalkInId: string;
  targetPrimaryId: string;
}): {
  patients: Patient[];
  bookings: Booking[];
  credits: CompensationCredit[];
  transferredBookingsCount: number;
} {
  let transferredBookingsCount = 0;

  const updatedPatients = params.patients.map((p) => {
    if (p.id === params.sourceWalkInId) {
      return {
        ...p,
        identityStatus: 'MERGED' as const,
        mergedIntoPatientId: params.targetPrimaryId,
      };
    }
    if (p.id === params.targetPrimaryId) {
      return {
        ...p,
        identityStatus: 'VERIFIED' as const,
      };
    }
    return p;
  });

  const updatedBookings = params.bookings.map((b) => {
    if (b.patientId === params.sourceWalkInId) {
      transferredBookingsCount += 1;
      return { ...b, patientId: params.targetPrimaryId };
    }
    return b;
  });

  const updatedCredits = params.credits.map((c) =>
    c.patientId === params.sourceWalkInId ? { ...c, patientId: params.targetPrimaryId } : c
  );

  return {
    patients: updatedPatients,
    bookings: updatedBookings,
    credits: updatedCredits,
    transferredBookingsCount,
  };
}
