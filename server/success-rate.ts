import { z } from 'zod'
import type { CacheStore } from './cache-store.js'
import { LL2_BASE_URL, ll2Headers } from './ll2-config.js'
import { round2 } from './stats-snapshot.js'
import { UpstreamError } from './upstream.js'

// ---------------------------------------------------------------------------
// Taux de succès par fusée — fenêtre glissante de 5 ans (validé 2026-12-06).
//
// Source : agrégation serveur des lancements LL2 SpaceX de la fenêtre,
// paginés par `next` en `mode=normal` (seul mode listé portant `rocket`).
// Les compteurs de configuration (`total_launch_count`…) sont TOUS TEMPS :
// ils ne peuvent pas produire une fenêtre de 5 ans. Ils servent de
// croisement manuel uniquement (voir la PR), pas de source de calcul.
//
// Statuts : lus depuis `/config/launch_statuses/`, mis en cache mémoire
// 24 h (config quasi-statique — voir STATUS_CATEGORIES_TTL_MS), jamais
// codés en dur comme seule vérité. Convention (proposée dans la carte) :
// dénominateur = statuts terminaux — succès (3), échec (4), partiel (7) ;
// « en vol » (6) et « payload déployé » (9) sont EXCLUS du taux et comptés
// à part. Tout autre statut (TBD, Hold, TBC…) est hors taux.
// ---------------------------------------------------------------------------

export const SUCCESS_RATE_WINDOW_YEARS = 5

// Refresh lent assumé : un taux quinquennal bouge lentement, et le quota
// anonyme LL2 (15 appels/heure) ne doit pas être consommé par ce panneau.
const CACHE_TTL_MS = 6 * 60 * 60 * 1_000
// Cooldown après échec de refresh, croissant entre échecs consécutifs :
// 1 h, 2 h, 4 h… plafonné à 6 h (= TTL). Le `retryAt` d'un 429 (premier
// créneau libéré côté LL2) est une borne BASSE seulement : un refresh a
// besoin de toutes ses pages dans la même fenêtre de quota, donc retenter
// dès le premier créneau libre re-brûle le quota sans aboutir (boucle
// observée en prod 2026-12-07, qualification t_cf6e099e). Reset au 1er succès.
const FAILURE_COOLDOWN_BASE_MS = 60 * 60 * 1_000
const FAILURE_COOLDOWN_MAX_MS = 6 * 60 * 60 * 1_000
// Config des statuts LL2 quasi-statique : la relire à chaque refresh
// coûtait 1 appel/refresh sur un quota anonyme de 15 appels/h partagé
// par tout le dashboard. Cache mémoire 24 h par instance ; en cas
// d'échec de lecture, rien n'est caché et les repères id/nom prennent
// le relais pour ce refresh.
const STATUS_CATEGORIES_TTL_MS = 24 * 60 * 60 * 1_000
const CACHE_KEY = 'll2:success-rate-by-rocket'
// Garde-fou de pagination : au-delà, on préfère le fallback à un total partiel.
const MAX_PAGES = 15
const FETCH_TIMEOUT_MS = 30_000

export type LaunchStatusCategory =
  | 'success'
  | 'failure'
  | 'partial'
  | 'payloadDeployed'
  | 'inFlight'
  | 'other'

export interface SuccessRateLaunchInput {
  rocketName: string
  statusId?: number
  statusName?: string
  statusAbbrev?: string
  net?: string | null
}

export interface RocketSuccessRate {
  rocket: string
  successfulLaunches: number
  failedLaunches: number
  partialLaunches: number
  /** Dénominateur du taux : succès + échecs + partiels. */
  terminalLaunches: number
  /** Pourcentage arrondi à 2 décimales ; null si aucun lancement terminal. */
  successRate: number | null
  /** Hors taux, affichés à part : lancements encore en vol… */
  inFlightLaunches: number
  /** …et payloads déjà déployés. */
  payloadDeployedLaunches: number
}

export interface SuccessRateByRocketPayload {
  windowYears: number
  windowStart: string
  windowEnd: string
  fetchedAt: string
  stale: boolean
  source: 'll2' | 'fallback'
  rockets: RocketSuccessRate[]
}

/** Fenêtre glissante [now − years, now] en ISO UTC (bornes incluses). */
export function successRateWindow(
  years: number,
  now: Date = new Date(),
): { start: string; end: string } {
  const start = new Date(now)
  start.setUTCFullYear(start.getUTCFullYear() - years)
  return { start: start.toISOString(), end: now.toISOString() }
}

/**
 * Classe un statut LL2 par son nom/abréviation. L'ordre compte : « Partial
 * Failure » contient « Failure » et doit être testé avant.
 */
export function classifyStatusName(
  name: string | undefined,
  abbrev?: string,
): LaunchStatusCategory {
  const label = `${name ?? ''} ${abbrev ?? ''}`.toLowerCase()
  if (label.includes('partial')) return 'partial'
  if (label.includes('payload deployed') || label.includes('deployed')) {
    return 'payloadDeployed'
  }
  if (label.includes('in flight') || label.includes('in-flight')) return 'inFlight'
  if (label.includes('successful') || label.includes('success')) return 'success'
  if (label.includes('failure') || label.includes('failed')) return 'failure'
  return 'other'
}

// Repères LL2 2.3.0 (vérifiés sur /config/launch_statuses/ le 2026-12-06) :
// utilisés UNIQUEMENT quand la configuration distante n'a pas pu être lue.
const FALLBACK_CATEGORY_BY_STATUS_ID = new Map<number, LaunchStatusCategory>([
  [3, 'success'],
  [4, 'failure'],
  [7, 'partial'],
  [9, 'payloadDeployed'],
  [6, 'inFlight'],
])

export function classifyLaunchStatus(
  launch: Pick<SuccessRateLaunchInput, 'statusId' | 'statusName' | 'statusAbbrev'>,
  categoriesById?: ReadonlyMap<number, LaunchStatusCategory> | null,
): LaunchStatusCategory {
  if (launch.statusId != null && Number.isFinite(launch.statusId)) {
    const fromConfig = categoriesById?.get(launch.statusId)
    if (fromConfig) return fromConfig
    const fallback = FALLBACK_CATEGORY_BY_STATUS_ID.get(launch.statusId)
    if (fallback) return fallback
  }
  return classifyStatusName(launch.statusName, launch.statusAbbrev)
}

/**
 * Agrège les lancements d'une fenêtre par nom de configuration de fusée.
 * Les variantes partagent le même `configuration.name` (« Falcon 9 ») et
 * sont donc regroupées. Hors fenêtre, date illisible ou nom vide : ignoré.
 * Pur et synchrone pour être testé sans réseau (cas vide, tous échoués,
 * tous réussis, statuts mixtes dont 6/9 exclus du taux).
 */
export function computeSuccessRateByRocket(
  launches: readonly SuccessRateLaunchInput[],
  window: { start: string; end: string },
  categoriesById?: ReadonlyMap<number, LaunchStatusCategory> | null,
): RocketSuccessRate[] {
  const startMs = Date.parse(window.start)
  const endMs = Date.parse(window.end)
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return []
  }

  const counters = new Map<
    string,
    {
      successfulLaunches: number
      failedLaunches: number
      partialLaunches: number
      inFlightLaunches: number
      payloadDeployedLaunches: number
    }
  >()

  for (const launch of launches) {
    const rocket = launch.rocketName?.trim()
    if (!rocket) continue
    const netMs = launch.net ? Date.parse(launch.net) : NaN
    if (!Number.isFinite(netMs) || netMs < startMs || netMs > endMs) continue

    let entry = counters.get(rocket)
    if (!entry) {
      entry = {
        successfulLaunches: 0,
        failedLaunches: 0,
        partialLaunches: 0,
        inFlightLaunches: 0,
        payloadDeployedLaunches: 0,
      }
      counters.set(rocket, entry)
    }

    switch (classifyLaunchStatus(launch, categoriesById)) {
      case 'success':
        entry.successfulLaunches++
        break
      case 'failure':
        entry.failedLaunches++
        break
      case 'partial':
        entry.partialLaunches++
        break
      case 'payloadDeployed':
        entry.payloadDeployedLaunches++
        break
      case 'inFlight':
        entry.inFlightLaunches++
        break
      default:
        break
    }
  }

  return [...counters.entries()]
    .map(([rocket, counts]) => {
      const terminalLaunches =
        counts.successfulLaunches + counts.failedLaunches + counts.partialLaunches
      return {
        rocket,
        ...counts,
        terminalLaunches,
        // Jamais NaN : sans lancement terminal, le taux est absent (null).
        successRate:
          terminalLaunches > 0
            ? round2((counts.successfulLaunches / terminalLaunches) * 100)
            : null,
      }
    })
    .sort(
      (a, b) =>
        b.terminalLaunches - a.terminalLaunches ||
        b.successfulLaunches - a.successfulLaunches ||
        a.rocket.localeCompare(b.rocket),
    )
}

// ---------------------------------------------------------------------------
// Schémas LL2 minimaux (mode=normal) et contrat de cache.
// ---------------------------------------------------------------------------

const ll2StatusSchema = z.object({
  id: z.number(),
  name: z.string(),
  abbrev: z.string().nullable().optional(),
})

const ll2LaunchStatusConfigSchema = z.object({
  results: z.array(ll2StatusSchema),
})

const ll2SuccessRateLaunchSchema = z.object({
  net: z.string(),
  status: z.object({
    id: z.number().optional(),
    name: z.string().optional().default(''),
    abbrev: z.string().nullable().optional(),
  }),
  launch_service_provider: z.object({ name: z.string() }),
  rocket: z.object({
    configuration: z.object({ name: z.string() }),
  }),
})

const ll2SuccessRateLaunchesSchema = z.object({
  count: z.number(),
  next: z.string().nullable(),
  results: z.array(ll2SuccessRateLaunchSchema),
})

const rocketSuccessRateSchema = z.object({
  rocket: z.string(),
  successfulLaunches: z.number(),
  failedLaunches: z.number(),
  partialLaunches: z.number(),
  terminalLaunches: z.number(),
  successRate: z.number().nullable(),
  inFlightLaunches: z.number(),
  payloadDeployedLaunches: z.number(),
})

export const successRateByRocketSchema = z.object({
  windowYears: z.number(),
  windowStart: z.string(),
  windowEnd: z.string(),
  fetchedAt: z.string(),
  stale: z.boolean(),
  source: z.enum(['ll2', 'fallback']),
  rockets: z.array(rocketSuccessRateSchema),
})

// Snapshot de secours embarqué : relevé prod réel du 2026-12-06
// (GET /api/stats/success-rate-by-rocket sur Render, source « ll2 »,
// fetchedAt 2026-12-06T21:19:53.219Z), jamais lldev. Servi uniquement sans
// cache ni réponse amont, toujours étiqueté « fallback »/stale ; au
// premier refresh réussi, le cache (6 h) prend le relais. Fenêtre
// glissante de 5 ans au moment du relevé.
const BOOTSTRAP_FETCHED_AT = '2026-12-06T21:19:53.219Z'
export const SUCCESS_RATE_BOOTSTRAP: SuccessRateByRocketPayload = {
  windowYears: SUCCESS_RATE_WINDOW_YEARS,
  windowStart: '2021-12-06T21:19:53.219Z',
  windowEnd: '2026-12-06T21:19:53.219Z',
  fetchedAt: BOOTSTRAP_FETCHED_AT,
  stale: true,
  source: 'fallback',
  rockets: [
    {
      rocket: 'Falcon 9',
      successfulLaunches: 578,
      failedLaunches: 1,
      partialLaunches: 0,
      terminalLaunches: 579,
      successRate: 99.83,
      inFlightLaunches: 0,
      payloadDeployedLaunches: 0,
    },
    {
      rocket: 'Starship',
      successfulLaunches: 10,
      failedLaunches: 4,
      partialLaunches: 1,
      terminalLaunches: 15,
      successRate: 66.67,
      inFlightLaunches: 0,
      payloadDeployedLaunches: 0,
    },
    {
      rocket: 'Falcon Heavy',
      successfulLaunches: 11,
      failedLaunches: 0,
      partialLaunches: 0,
      terminalLaunches: 11,
      successRate: 100,
      inFlightLaunches: 0,
      payloadDeployedLaunches: 0,
    },
  ],
}

/** Délai de retry d'un 429 LL2 : header sinon corps (« available in N seconds »). */
async function retryAtFromResponse(response: Response): Promise<number | null> {
  const retryAfter = response.headers.get('retry-after')
  if (retryAfter) {
    const seconds = Number(retryAfter)
    if (Number.isFinite(seconds)) return Date.now() + seconds * 1_000
    const timestamp = Date.parse(retryAfter)
    if (Number.isFinite(timestamp)) return timestamp
  }
  if (response.status === 429) {
    try {
      const body = await response.text()
      const match = body.match(/available in\s+(\d+)\s+seconds?/i)
      if (match) return Date.now() + Number(match[1]) * 1_000
    } catch {
      // Corps illisible : cooldown forfaitaire côté appelant.
    }
  }
  return null
}

export class SuccessRateService {
  private blockedUntil = 0
  private consecutiveFailures = 0
  private statusCategories: {
    categories: Map<number, LaunchStatusCategory>
    fetchedAtMs: number
  } | null = null
  private inFlight: Promise<SuccessRateByRocketPayload> | null = null

  constructor(
    private readonly fetchImpl: typeof fetch,
    private readonly cache: CacheStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  getRetryAt(): number | null {
    return this.blockedUntil > Date.now() ? this.blockedUntil : null
  }

  async getSuccessRateByRocket(): Promise<{
    value: SuccessRateByRocketPayload
    stale: boolean
  }> {
    const cached = await this.cache.get(CACHE_KEY, successRateByRocketSchema)
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      return { value: { ...cached.value, stale: false, source: 'll2' }, stale: false }
    }
    if (this.inFlight) {
      const value = await this.inFlight
      return { value, stale: value.stale }
    }
    if (Date.now() < this.blockedUntil) {
      return this.serveDegraded(cached?.value ?? null)
    }

    this.inFlight = this.refresh()
      .then(async (value) => {
        this.blockedUntil = 0
        this.consecutiveFailures = 0
        await this.cache.set(CACHE_KEY, value)
        return value
      })
      .catch(async (error: unknown) => {
        this.consecutiveFailures++
        const backoffMs = Math.min(
          FAILURE_COOLDOWN_BASE_MS * 2 ** (this.consecutiveFailures - 1),
          FAILURE_COOLDOWN_MAX_MS,
        )
        const retryAt =
          error instanceof UpstreamError ? error.retryAt : null
        // Borne basse = retryAt parsé (1er créneau libre) ; le backoff
        // croissant laisse le quota se reconstituer avant de retenter
        // un refresh complet. Aucun cache écrit sur échec (inchangé).
        this.blockedUntil = Math.max(Date.now() + backoffMs, retryAt ?? 0)
        console.warn(
          JSON.stringify({
            timestamp: new Date().toISOString(),
            event: 'll2_success_rate_unavailable',
            reason: error instanceof Error ? error.message : String(error),
          }),
        )
        return this.serveDegraded(cached?.value ?? null).value
      })
      .finally(() => {
        this.inFlight = null
      })

    const value = await this.inFlight
    return { value, stale: value.stale }
  }

  private serveDegraded(
    cached: SuccessRateByRocketPayload | null,
  ): { value: SuccessRateByRocketPayload; stale: boolean } {
    if (cached) {
      return { value: { ...cached, stale: true }, stale: true }
    }
    return { value: SUCCESS_RATE_BOOTSTRAP, stale: true }
  }

  private async refresh(): Promise<SuccessRateByRocketPayload> {
    const now = this.now()
    const window = successRateWindow(SUCCESS_RATE_WINDOW_YEARS, now)
    // Statuts distants en best-effort : leur échec ne doit pas priver le
    // panneau de données (repères par nom/id en repli dans le calcul).
    // Cache longue durée : hors première lecture, aucun appel réseau.
    const categoriesById = await this.getStatusCategories().catch(() => null)
    const launches = await this.fetchWindowLaunches(window)
    const rockets = computeSuccessRateByRocket(launches, window, categoriesById)
    return {
      ...windowYearsShape(window),
      fetchedAt: now.toISOString(),
      stale: false,
      source: 'll2',
      rockets,
    }
  }

  /**
   * Catégories de statuts distants, en cache mémoire 24 h. Un échec de
   * lecture lève (l'appelant retombe sur les repères) sans rien cacher :
   * le prochain refresh retentera la lecture distante.
   */
  private async getStatusCategories(): Promise<Map<number, LaunchStatusCategory> | null> {
    if (
      this.statusCategories &&
      Date.now() - this.statusCategories.fetchedAtMs < STATUS_CATEGORIES_TTL_MS
    ) {
      return this.statusCategories.categories
    }
    const categories = await this.fetchStatusCategories()
    if (categories) {
      this.statusCategories = { categories, fetchedAtMs: Date.now() }
    }
    return categories
  }

  private async fetchStatusCategories(): Promise<Map<number, LaunchStatusCategory> | null> {
    const payload = await this.fetchJson(
      `${LL2_BASE_URL}/config/launch_statuses/`,
      ll2LaunchStatusConfigSchema,
    )
    const categories = new Map<number, LaunchStatusCategory>()
    for (const status of payload.results) {
      categories.set(status.id, classifyStatusName(status.name, status.abbrev ?? undefined))
    }
    return categories.size > 0 ? categories : null
  }

  private async fetchWindowLaunches(
    window: { start: string; end: string },
  ): Promise<SuccessRateLaunchInput[]> {
    const first = new URL(`${LL2_BASE_URL}/launches/`)
    first.search = new URLSearchParams({
      search: 'SpaceX',
      ordering: 'net',
      limit: '100',
      mode: 'normal',
      net__gte: window.start,
      net__lte: window.end,
    }).toString()

    const launches: SuccessRateLaunchInput[] = []
    let next: string | null = first.toString()
    let pages = 0
    while (next) {
      if (pages >= MAX_PAGES) {
        // Total tronqué = taux faux : on échoue vers le fallback daté.
        throw new UpstreamError(
          `LL2 success-rate pagination exceeded ${MAX_PAGES} pages`,
          502,
          'LL2_RESPONSE_ERROR',
        )
      }
      pages++
      const page: z.infer<typeof ll2SuccessRateLaunchesSchema> = await this.fetchJson(
        next,
        ll2SuccessRateLaunchesSchema,
      )
      for (const launch of page.results) {
        // `search=SpaceX` est un filtre texte : on resserre sur le provider.
        if (launch.launch_service_provider.name.trim().toLowerCase() !== 'spacex') {
          continue
        }
        launches.push({
          rocketName: launch.rocket.configuration.name,
          statusId: launch.status.id,
          statusName: launch.status.name,
          statusAbbrev: launch.status.abbrev ?? undefined,
          net: launch.net,
        })
      }
      next = page.next
    }
    return launches
  }

  private async fetchJson<T>(url: string, schema: z.ZodType<T>): Promise<T> {
    let response: Response
    try {
      response = await this.fetchImpl(url, {
        headers: ll2Headers(),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      })
    } catch {
      throw new UpstreamError(
        'The upstream service could not be reached',
        502,
        'UPSTREAM_UNAVAILABLE',
      )
    }
    if (!response.ok) {
      throw new UpstreamError(
        `LL2 returned ${response.status}`,
        502,
        'LL2_RESPONSE_ERROR',
        response.status,
        await retryAtFromResponse(response),
      )
    }
    let payload: unknown
    try {
      payload = await response.json()
    } catch {
      throw new UpstreamError(
        'The upstream service returned invalid JSON',
        502,
        'UPSTREAM_INVALID_JSON',
      )
    }
    const parsed = schema.safeParse(payload)
    if (!parsed.success) {
      throw new UpstreamError(
        'The upstream response did not match the expected format',
        502,
        'UPSTREAM_INVALID_SHAPE',
      )
    }
    return parsed.data
  }
}

function windowYearsShape(window: { start: string; end: string }) {
  return {
    windowYears: SUCCESS_RATE_WINDOW_YEARS,
    windowStart: window.start,
    windowEnd: window.end,
  }
}
