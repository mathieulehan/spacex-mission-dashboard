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
  PayloadDistribution,
  PayloadDistributionCategory,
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

// ── Répartition des payloads ──────────────────────────────────────────────────
// Même discipline défensive : compteurs ramenés à des entiers ≥ 0, lignes
// sans libellé ou à compteur nul écartées, jamais de NaN vers le DOM.

function normalizeDistributionCategory(value: unknown): PayloadDistributionCategory | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const label = typeof row.label === 'string' ? row.label.trim() : '';
  const count = safeCount(row.count);
  if (!label || count === 0) return null;
  return { label, count };
}

function normalizeDistributionDimension(value: unknown): PayloadDistributionCategory[] {
  if (!Array.isArray(value)) return [];
  const categories = value
    .map(normalizeDistributionCategory)
    .filter((row): row is PayloadDistributionCategory => row !== null);
  // Tri desc défensif (le serveur trie déjà) + fusion des doublons de libellé.
  const merged = new Map<string, number>();
  for (const category of categories) {
    merged.set(category.label, (merged.get(category.label) ?? 0) + category.count);
  }
  return [...merged.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export function normalizePayloadDistribution(payload: unknown): PayloadDistribution {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Contrat /api/stats/payload-distribution invalide');
  }
  const body = payload as Record<string, unknown>;
  return {
    fetchedCount: safeCount(body.fetchedCount),
    totalInLL2: safeCount(body.totalInLL2),
    truncated: body.truncated === true,
    orbitKnownCount: safeCount(body.orbitKnownCount),
    fetchedAt: typeof body.fetchedAt === 'string' ? body.fetchedAt : '',
    stale: body.stale === true,
    source: body.source === 'fallback' ? 'fallback' : 'll2',
    byOrbit: normalizeDistributionDimension(body.byOrbit),
    byOperator: normalizeDistributionDimension(body.byOperator),
    byManufacturer: normalizeDistributionDimension(body.byManufacturer),
    byType: normalizeDistributionDimension(body.byType),
  };
}

export const payloadDistributionApi = {
  getPayloadDistribution: async (): Promise<PayloadDistribution> =>
    normalizePayloadDistribution(await get<unknown>('/stats/payload-distribution')),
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
