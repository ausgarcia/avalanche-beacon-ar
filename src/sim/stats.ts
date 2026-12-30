import type { BeaconModelId, ProbeResult } from './types';

export interface OfficialDrillRecord {
  timestampMs: number;
  dateKey: string;
  modelId: BeaconModelId;
  spaceLabel: string;
  horizontalErrorM: number;
  elapsedSec: number;
  grade: ProbeResult['grade'];
}

export interface StatsSummary {
  totalDrills: number;
  drillsToday: number;
  bestProbeM: number | null;
  avgProbeM: number | null;
  strikeCount: number;
  closeCount: number;
  missCount: number;
  strikeRatePct: number | null;
  hitRatePct: number | null;
  avgTimeSec: number | null;
  bestTimeSec: number | null;
  bestStrikeTimeSec: number | null;
  totalTimeSec: number;
  currentStrikeStreak: number;
  bestStrikeStreak: number;
  lastRecord: OfficialDrillRecord | null;
}

const STATS_STORAGE_KEY = 'beaconar_official_stats_v1';
const MAX_STORED_RECORDS = 200;

export function getLocalDateKey(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function loadOfficialDrills(): OfficialDrillRecord[] {
  try {
    const raw = localStorage.getItem(STATS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is OfficialDrillRecord =>
        r !== null &&
        typeof r === 'object' &&
        typeof r.timestampMs === 'number' &&
        typeof r.dateKey === 'string' &&
        typeof r.modelId === 'string' &&
        typeof r.spaceLabel === 'string' &&
        typeof r.horizontalErrorM === 'number' &&
        typeof r.elapsedSec === 'number' &&
        (r.grade === 'strike' || r.grade === 'close' || r.grade === 'miss')
    );
  } catch {
    return [];
  }
}

export function saveOfficialDrills(records: readonly OfficialDrillRecord[]): void {
  try {
    localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(records.slice(-MAX_STORED_RECORDS)));
  } catch {
    // Ignore storage errors
  }
}

export function clearOfficialDrills(): OfficialDrillRecord[] {
  try {
    localStorage.removeItem(STATS_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  return [];
}

/**
 * Records a completed drill ONLY if Easy Mode was never active during the run.
 */
export function recordDrillIfOfficial(
  history: readonly OfficialDrillRecord[],
  record: OfficialDrillRecord,
  usedEasyMode: boolean
): { history: OfficialDrillRecord[]; counted: boolean } {
  if (usedEasyMode) {
    return { history: [...history], counted: false };
  }
  const next = [...history, record].slice(-MAX_STORED_RECORDS);
  return { history: next, counted: true };
}

export function computeStatsSummary(
  records: readonly OfficialDrillRecord[],
  todayKey: string = getLocalDateKey()
): StatsSummary {
  const totalDrills = records.length;
  if (totalDrills === 0) {
    return {
      totalDrills: 0,
      drillsToday: 0,
      bestProbeM: null,
      avgProbeM: null,
      strikeCount: 0,
      closeCount: 0,
      missCount: 0,
      strikeRatePct: null,
      hitRatePct: null,
      avgTimeSec: null,
      bestTimeSec: null,
      bestStrikeTimeSec: null,
      totalTimeSec: 0,
      currentStrikeStreak: 0,
      bestStrikeStreak: 0,
      lastRecord: null,
    };
  }

  let drillsToday = 0;
  let bestProbeM = Infinity;
  let sumProbeM = 0;
  let strikeCount = 0;
  let closeCount = 0;
  let missCount = 0;
  let sumTimeSec = 0;
  let bestTimeSec = Infinity;
  let bestStrikeTimeSec = Infinity;
  let runningStreak = 0;
  let bestStrikeStreak = 0;

  for (const r of records) {
    if (r.dateKey === todayKey) drillsToday += 1;
    if (r.horizontalErrorM < bestProbeM) bestProbeM = r.horizontalErrorM;
    sumProbeM += r.horizontalErrorM;
    sumTimeSec += r.elapsedSec;
    if (r.elapsedSec < bestTimeSec) bestTimeSec = r.elapsedSec;

    if (r.grade === 'strike') {
      strikeCount += 1;
      if (r.elapsedSec < bestStrikeTimeSec) bestStrikeTimeSec = r.elapsedSec;
      runningStreak += 1;
      if (runningStreak > bestStrikeStreak) bestStrikeStreak = runningStreak;
    } else {
      if (r.grade === 'close') closeCount += 1;
      else missCount += 1;
      runningStreak = 0;
    }
  }

  return {
    totalDrills,
    drillsToday,
    bestProbeM,
    avgProbeM: sumProbeM / totalDrills,
    strikeCount,
    closeCount,
    missCount,
    strikeRatePct: Math.round((strikeCount / totalDrills) * 100),
    hitRatePct: Math.round(((strikeCount + closeCount) / totalDrills) * 100),
    avgTimeSec: sumTimeSec / totalDrills,
    bestTimeSec,
    bestStrikeTimeSec: Number.isFinite(bestStrikeTimeSec) ? bestStrikeTimeSec : null,
    totalTimeSec: sumTimeSec,
    currentStrikeStreak: runningStreak,
    bestStrikeStreak,
    lastRecord: records[totalDrills - 1],
  };
}
