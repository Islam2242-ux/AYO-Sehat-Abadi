import type { Device, DeviceSession, SystemSettings } from '../types/clinic';

/**
 * Computes elapsed seconds strictly from server UTC `startedAt` timestamp (PRD 5.2 & STF-05).
 * Closing or reloading the app never resets or pauses the elapsed duration.
 */
export function computeElapsedSeconds(startedAtIso: string, nowMs: number = Date.now()): number {
  const startMs = Date.parse(startedAtIso);
  if (Number.isNaN(startMs)) return 0;
  return Math.max(0, Math.floor((nowMs - startMs) / 1000));
}

export function formatDurationHms(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Computes remaining cooldown seconds (20 minutes from lastSessionEnd) (PRD 4.1 & STF-06).
 */
export function computeCooldownRemainingSeconds(
  lastSessionEndIso: string | null,
  cooldownMinutes: number,
  nowMs: number = Date.now()
): number {
  if (!lastSessionEndIso) return 0;
  const endMs = Date.parse(lastSessionEndIso);
  if (Number.isNaN(endMs)) return 0;
  const cooldownEndMs = endMs + cooldownMinutes * 60 * 1000;
  return Math.max(0, Math.ceil((cooldownEndMs - nowMs) / 1000));
}

export function evaluateSessionStop(params: {
  session: DeviceSession;
  device: Device;
  settings: SystemSettings;
  nowIso: string;
  manualOverrideMinutes?: number;
  overrideReason?: string;
}): {
  updatedSession: DeviceSession;
  updatedDevice: Device;
  exceededTolerance: boolean;
  exceededDeviceMaxHours: boolean;
  actualMinutes: number;
} {
  const { session, device, settings, nowIso, manualOverrideMinutes, overrideReason } = params;
  const nowMs = Date.parse(nowIso);
  const computedMinutes = Math.max(1, Math.round(computeElapsedSeconds(session.startedAt, nowMs) / 60));

  const actualMinutes =
    typeof manualOverrideMinutes === 'number' && manualOverrideMinutes > 0
      ? Math.trunc(manualOverrideMinutes)
      : computedMinutes;

  const maxAllowedMinutes = session.plannedDurationMinutes + settings.timerToleranceMinutes;
  const exceededTolerance = actualMinutes > maxAllowedMinutes;

  const addedHours = Number((actualMinutes / 60).toFixed(2));
  const nextAccumulatedHours = Number((device.accumulatedHours + addedHours).toFixed(2));
  const exceededDeviceMaxHours = nextAccumulatedHours >= device.maximumHours;

  const updatedSession: DeviceSession = {
    ...session,
    endedAt: nowIso,
    actualDurationMinutes: actualMinutes,
    overrideReason: overrideReason?.trim() ? overrideReason.trim() : null,
    status: exceededTolerance ? 'NEEDS_REVIEW' : 'COMPLETED',
  };

  const updatedDevice: Device = {
    ...device,
    accumulatedHours: nextAccumulatedHours,
    lastSessionEnd: nowIso,
    activeSessionId: null,
    deviceStatus: exceededDeviceMaxHours ? 'MAINTENANCE' : device.deviceStatus,
    liveState: exceededDeviceMaxHours
      ? 'MAINTENANCE'
      : exceededTolerance
      ? 'NEEDS_REVIEW'
      : 'COOLDOWN',
  };

  return {
    updatedSession,
    updatedDevice,
    exceededTolerance,
    exceededDeviceMaxHours,
    actualMinutes,
  };
}
