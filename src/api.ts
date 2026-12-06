import { SPACEXNOW_BOOTSTRAP } from '../server/stats-snapshot';
import { normalizeStats } from './statsContract';
import type {
  Stats,
  Launches,
  LaunchDetail,
  Events,
  StarlinkSummary,
  CacheStatus,
  RocketSuccessRate,
  SuccessRateByRocket,
} from './types';

const BASE = '/api';

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
  return res.json();
}

export const statsApi = {
  // Validation + mapping au même endroit : l'UI ne reçoit jamais le payload brut.
  getStats: async (): Promise<Stats> => normalizeStats(await get<unknown>('/stats')),
};

// ── Taux de succès par fusée ──────────────────────────────────────────────────
// Validation défensive à la frontière : aucun NaN/undefined ne doit atteindre
// le DOM (bug récurrent des panneaux stats). Les compteurs sont ramenés à des
// entiers ≥ 0 ; un taux non fini devient absent (null), jamais affiché.

function safeCount(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function normalizeRocket(value: unknown): RocketSuccessRate | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const rocket = typeof row.rocket === 'string' ? row.rocket.trim() : '';
  if (!rocket) return null;
  const rate = typeof row.successRate === 'number' && Number.isFinite(row.successRate)
    ? row.successRate
    : null;
  return {
    rocket,
    successfulLaunches: safeCount(row.successfulLaunches),
    failedLaunches: safeCount(row.failedLaunches),
    partialLaunches: safeCount(row.partialLaunches),
    terminalLaunches: safeCount(row.terminalLaunches),
    successRate: rate === null ? null : Math.min(100, Math.max(0, rate)),
    inFlightLaunches: safeCount(row.inFlightLaunches),
    payloadDeployedLaunches: safeCount(row.payloadDeployedLaunches),
  };
}

export function normalizeSuccessRateByRocket(payload: unknown): SuccessRateByRocket {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Contrat /api/stats/success-rate-by-rocket invalide');
  }
  const body = payload as Record<string, unknown>;
  if (!Array.isArray(body.rockets)) {
    throw new Error('Contrat /api/stats/success-rate-by-rocket invalide');
  }
  const years = typeof body.windowYears === 'number' && Number.isFinite(body.windowYears)
    ? body.windowYears
    : 5;
  return {
    windowYears: years,
    windowStart: typeof body.windowStart === 'string' ? body.windowStart : '',
    windowEnd: typeof body.windowEnd === 'string' ? body.windowEnd : '',
    fetchedAt: typeof body.fetchedAt === 'string' ? body.fetchedAt : '',
    stale: body.stale === true,
    source: body.source === 'fallback' ? 'fallback' : 'll2',
    rockets: body.rockets
      .map(normalizeRocket)
      .filter((row): row is RocketSuccessRate => row !== null),
  };
}

export const successRateApi = {
  getSuccessRateByRocket: async (): Promise<SuccessRateByRocket> =>
    normalizeSuccessRateByRocket(await get<unknown>('/stats/success-rate-by-rocket')),
};

// ── Mission API ───────────────────────────────────────────────────────────────

export const missionApi = {
  launches: () => get<Launches>('/launches'),
  launch: (id: string) => get<LaunchDetail>(`/launches/${id}`),
  events: () => get<Events>('/events'),
  starlink: () => get<StarlinkSummary>('/starlink'),
  cacheStatus: () => get<CacheStatus>('/cache'),
};

// ── Fallback stats (utilisé quand l'API est injoignable) ──────────────────────
// Plus aucun jeu de valeurs local : la même constante datée que le serveur,
// validée exactement comme la réponse réseau par `normalizeStats`.
export const FALLBACK_STATS: Stats = normalizeStats(SPACEXNOW_BOOTSTRAP);
