import { z } from 'zod'
import type { CacheStore } from './cache-store.js'
import { LL2_BASE_URL, ll2Headers } from './ll2-config.js'
import { UpstreamError } from './upstream.js'

// ---------------------------------------------------------------------------
// Répartition des payloads LL2 — par orbite, opérateur, type et fabricant.
//
// Source : `/payloads/` en `mode=normal`, triés par lancement le plus récent
// (`-payloadflight__rocket__launch__net`), paginés par `next` (100/page).
// L'objet payload 2.3.0 ne porte NI orbite NI lancement (vérifié en live
// normal+detailed sur lldev le 2026-12-06 : champs = id/name/type/
// manufacturer/operator/program/mass/cost…). L'orbite se joint donc via
// `/payload_flights/` (`launch.mission.orbit`), dont la couverture est très
// partielle : les payloads sans vol joint sont comptés « Inconnu » et le
// taux de couverture est exposé (`orbitKnownCount`), jamais maquillé.
//
// Périmètre assumé : un échantillon borné des payloads les plus récents.
// Le quota anonyme LL2 (15 appels/heure) interdit de paginer l'intégralité
// du catalogue à chaque refresh ; `truncated`/`totalInLL2` rendent le
// caractère partiel explicite. LL2 n'est pas un SATCAT exhaustif : ces
// comptes ne valent pas recensement (notamment pour Starlink).
//
// Invariant vérifié par les tests : pour chaque dimension, la somme des
// catégories égale `fetchedCount` (payloads distincts conservés).
// ---------------------------------------------------------------------------

const CACHE_TTL_MS = 6 * 60 * 60 * 1_000
// Cooldown après échec de `fetchPayloads`, croissant entre échecs
// consécutifs : 1 h, 2 h, 4 h… plafonné à 6 h (= TTL), même patron que
// success-rate (#36). Le `retryAt` d'un 429 (premier créneau libéré côté
// LL2) est une borne BASSE seulement : un refresh a besoin de ses deux
// pages dans la même fenêtre de quota — retenter dès le premier créneau
// libre peut boucler (page payloads OK puis vols en 429, rien de caché,
// refresh complet retenté) et re-brûler le quota anonyme partagé.
// Reset au premier succès.
const FAILURE_COOLDOWN_BASE_MS = 60 * 60 * 1_000
const FAILURE_COOLDOWN_MAX_MS = 6 * 60 * 60 * 1_000
export const PAYLOAD_DISTRIBUTION_CACHE_KEY = 'll2:payload-distribution:v2'
const CACHE_KEY = PAYLOAD_DISTRIBUTION_CACHE_KEY
// Garde-fous de pagination : 5 pages × 100 = 500 payloads / vols maximum
// par refresh (payloads + vols joints ≤ 10 appels, quota anonyme tenu).
const MAX_PAYLOAD_PAGES = 5
const MAX_FLIGHT_PAGES = 5
const PAGE_LIMIT = '100'
const FETCH_TIMEOUT_MS = 30_000
const UNKNOWN_LABEL = 'Inconnu'

export interface PayloadDistributionInput {
  id?: number | null
  typeName?: string | null
  operatorName?: string | null
  manufacturerName?: string | null
}

export interface PayloadDistributionCategory {
  label: string
  count: number
}

export interface PayloadDistributionResult {
  /** Payloads distincts effectivement agrégés (somme de chaque dimension). */
  fetchedCount: number
  /** Total annoncé par LL2 (`count` de la 1re page), borne supérieure. */
  totalInLL2: number
  /** Vrai si l'échantillon est borné avant la fin du catalogue LL2. */
  truncated: boolean
  /** Payloads dont l'orbite a pu être jointe via `/payload_flights/`. */
  orbitKnownCount: number
  byOrbit: PayloadDistributionCategory[]
  byOperator: PayloadDistributionCategory[]
  byManufacturer: PayloadDistributionCategory[]
  byType: PayloadDistributionCategory[]
}

export interface PayloadDistributionPayload extends PayloadDistributionResult {
  fetchedAt: string
  stale: boolean
  source: 'll2' | 'fallback'
}

function categoryLabel(value: string | null | undefined): string {
  const label = value?.trim()
  return label ? label : UNKNOWN_LABEL
}

function sortedCategories(
  counts: ReadonlyMap<string, number>,
): PayloadDistributionCategory[] {
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
}

function bump(counts: Map<string, number>, label: string): void {
  counts.set(label, (counts.get(label) ?? 0) + 1)
}

/**
 * Agrège les payloads par orbite/opérateur/fabricant/type. Les payloads
 * sont dédupliqués par `id` quand il est présent : le tri par jointure
 * `payloadflight` peut répéter un même payload (plusieurs vols — observé
 * sur lldev le 2026-12-06 : 54 lignes pour 52 payloads) et la pagination
 * peut se chevaucher entre deux pages. Sans `id`, pas de déduplication.
 * Sans orbite jointe ou avec un champ absent/vide : catégorie « Inconnu ».
 * Pur et synchrone pour être testé sans réseau (cas vide inclus).
 */
export function computePayloadDistribution(
  payloads: readonly PayloadDistributionInput[],
  orbitByPayloadId: ReadonlyMap<number, string> = new Map(),
): PayloadDistributionResult {
  const seenIds = new Set<number>()
  const byOrbit = new Map<string, number>()
  const byOperator = new Map<string, number>()
  const byManufacturer = new Map<string, number>()
  const byType = new Map<string, number>()
  let fetchedCount = 0
  let orbitKnownCount = 0

  for (const payload of payloads) {
    const id =
      payload.id != null && Number.isFinite(payload.id) ? payload.id : null
    if (id !== null) {
      if (seenIds.has(id)) continue
      seenIds.add(id)
    }
    fetchedCount++

    const orbit =
      id !== null ? orbitByPayloadId.get(id)?.trim() : undefined
    if (orbit) orbitKnownCount++
    bump(byOrbit, categoryLabel(orbit))
    bump(byOperator, categoryLabel(payload.operatorName))
    bump(byManufacturer, categoryLabel(payload.manufacturerName))
    bump(byType, categoryLabel(payload.typeName))
  }

  return {
    fetchedCount,
    totalInLL2: fetchedCount,
    truncated: false,
    orbitKnownCount,
    byOrbit: fetchedCount > 0 ? sortedCategories(byOrbit) : [],
    byOperator: fetchedCount > 0 ? sortedCategories(byOperator) : [],
    byManufacturer: fetchedCount > 0 ? sortedCategories(byManufacturer) : [],
    byType: fetchedCount > 0 ? sortedCategories(byType) : [],
  }
}

// ---------------------------------------------------------------------------
// Schémas LL2 minimaux (mode=normal) et contrat de cache.
// ---------------------------------------------------------------------------

const ll2NamedSchema = z.object({
  name: z.string().nullable().optional(),
})

const ll2PayloadSchema = z.object({
  id: z.number().nullable().optional(),
  type: ll2NamedSchema.nullable().optional(),
  manufacturer: ll2NamedSchema.nullable().optional(),
  operator: ll2NamedSchema.nullable().optional(),
})

const ll2PayloadsPageSchema = z.object({
  count: z.number(),
  next: z.string().nullable(),
  results: z.array(ll2PayloadSchema),
})

const ll2OrbitSchema = z.object({
  name: z.string().nullable().optional(),
  abbrev: z.string().nullable().optional(),
})

const ll2FlightSchema = z.object({
  payload: z.object({ id: z.number() }).nullable().optional(),
  destination: z.string().nullable().optional(),
  launch: z
    .object({
      mission: z
        .object({
          orbit: ll2OrbitSchema.nullable().optional(),
        })
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
})

const ll2FlightsPageSchema = z.object({
  count: z.number(),
  next: z.string().nullable(),
  results: z.array(ll2FlightSchema),
})

const payloadCategorySchema = z.object({
  label: z.string(),
  count: z.number(),
})

export const payloadDistributionSchema = z.object({
  fetchedCount: z.number(),
  totalInLL2: z.number(),
  truncated: z.boolean(),
  orbitKnownCount: z.number(),
  fetchedAt: z.string(),
  stale: z.boolean(),
  source: z.enum(['ll2', 'fallback']),
  byOrbit: z.array(payloadCategorySchema),
  byOperator: z.array(payloadCategorySchema),
  byManufacturer: z.array(payloadCategorySchema),
  byType: z.array(payloadCategorySchema),
})

// Snapshot de secours embarqué : relevé prod réel du 2026-12-06
// (GET /api/stats/payload-distribution sur Render, source « ll2 »,
// fetchedAt 2026-12-06T21:20:35.837Z : 52 payloads,
// orbite connue pour 51), jamais lldev. Servi uniquement sans cache ni
// réponse amont, toujours étiqueté « fallback »/stale ; au premier
// refresh réussi, le cache (6 h) prend le relais.
const BOOTSTRAP_FETCHED_AT = '2026-12-06T21:20:35.837Z'
export const PAYLOAD_DISTRIBUTION_BOOTSTRAP: PayloadDistributionPayload = {
  fetchedCount: 52,
  totalInLL2: 52,
  truncated: false,
  orbitKnownCount: 51,
  fetchedAt: BOOTSTRAP_FETCHED_AT,
  stale: true,
  source: 'fallback',
  byOrbit: [
    { label: 'Lunar Orbit', count: 15 },
    { label: 'Sun-Synchronous Orbit', count: 12 },
    { label: 'Low Earth Orbit', count: 9 },
    { label: 'Geostationary Transfer Orbit', count: 4 },
    { label: 'Geostationary Orbit', count: 3 },
    { label: 'Mars Orbit', count: 2 },
    { label: 'Sun-Earth L2', count: 2 },
    { label: 'Asteroid', count: 1 },
    { label: 'Elliptical Orbit', count: 1 },
    { label: 'Heliocentric N/A', count: 1 },
    { label: 'Inconnu', count: 1 },
    { label: 'Lunar Impactor', count: 1 },
  ],
  byOperator: [
    { label: 'European Space Agency', count: 8 },
    { label: 'National Aeronautics and Space Administration', count: 8 },
    { label: 'China National Space Administration', count: 4 },
    { label: 'Indian Space Research Organization', count: 4 },
    { label: 'Soviet Space Program', count: 4 },
    { label: 'Intelsat', count: 3 },
    { label: 'Northrop Grumman Space Systems', count: 3 },
    { label: 'Varda Space Industries', count: 3 },
    { label: 'ispace', count: 2 },
    { label: 'Viasat', count: 2 },
    { label: 'Airbus Defence and Space', count: 1 },
    { label: 'European Organisation for the Exploitation of Meteorological Satellites', count: 1 },
    { label: 'Firefly Aerospace', count: 1 },
    { label: 'Intuitive Machines', count: 1 },
    { label: 'Japan Aerospace Exploration Agency', count: 1 },
    { label: 'Katalyst Space', count: 1 },
    { label: 'NASA Goddard Space Flight Center', count: 1 },
    { label: 'National Center of Space Research', count: 1 },
    { label: 'Russian Federal Space Agency (ROSCOSMOS)', count: 1 },
    { label: 'SpaceX', count: 1 },
    { label: 'Voyager Technologies', count: 1 },
  ],
  byManufacturer: [
    { label: 'Airbus Defence and Space', count: 5 },
    { label: 'China Aerospace Science and Technology Corporation', count: 4 },
    { label: 'Indian Space Research Organization', count: 4 },
    { label: 'Northrop Grumman Space Systems', count: 4 },
    { label: 'NPO Lavochkin', count: 4 },
    { label: 'Thales Alenia Space', count: 4 },
    { label: 'Varda Space Industries', count: 3 },
    { label: 'Astrium Satellites', count: 2 },
    { label: 'Boeing', count: 2 },
    { label: 'ispace', count: 2 },
    { label: 'Lockheed Martin', count: 2 },
    { label: 'NASA Goddard Space Flight Center', count: 2 },
    { label: 'Rocket Lab', count: 2 },
    { label: 'Energia', count: 1 },
    { label: 'Fairchild Space and Electronics Division', count: 1 },
    { label: 'Firefly Aerospace', count: 1 },
    { label: 'Hughes', count: 1 },
    { label: 'Intuitive Machines', count: 1 },
    { label: 'Jet Propulsion Laboratory', count: 1 },
    { label: 'Katalyst Space', count: 1 },
    { label: 'Mitsubishi Electric Corporation', count: 1 },
    { label: 'OHB System', count: 1 },
    { label: 'Space Systems/Loral', count: 1 },
    { label: 'SpaceX', count: 1 },
    { label: 'Voyager Technologies', count: 1 },
  ],
  byType: [
    { label: 'Lunar Lander', count: 14 },
    { label: 'Earth Observation Satellite', count: 10 },
    { label: 'In-Orbit Servicing', count: 5 },
    { label: 'Re-Entry Demonstrator', count: 4 },
    { label: 'Orbiter', count: 3 },
    { label: 'Space Telescope', count: 3 },
    { label: 'Technology Demonstrator', count: 3 },
    { label: 'Communication', count: 2 },
    { label: 'Sample Ascender', count: 2 },
    { label: 'Unknown', count: 2 },
    { label: 'Earth Science', count: 1 },
    { label: 'Probe', count: 1 },
    { label: 'Solar Physics', count: 1 },
    { label: 'Space Tug', count: 1 },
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

export class PayloadDistributionService {
  private blockedUntil = 0
  private consecutiveFailures = 0
  private inFlight: Promise<{ value: PayloadDistributionPayload; stale: boolean }> | null = null

  constructor(
    private readonly fetchImpl: typeof fetch,
    private readonly cache: CacheStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  getRetryAt(): number | null {
    return this.blockedUntil > Date.now() ? this.blockedUntil : null
  }

  async getPayloadDistribution(): Promise<{
    value: PayloadDistributionPayload
    stale: boolean
  }> {
    const cached = await this.cache.get(CACHE_KEY, payloadDistributionSchema)
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      return { value: { ...cached.value, stale: false, source: 'll2' }, stale: false }
    }
    if (this.inFlight) {
      const result = await this.inFlight
      return { value: result.value, stale: result.stale }
    }
    if (Date.now() < this.blockedUntil) {
      return this.serveDegraded(cached?.value ?? null)
    }

    this.inFlight = this.refresh()
      .then(async ({ value, orbitOk }) => {
        this.blockedUntil = 0
        this.consecutiveFailures = 0
        // Ne pas figer en cache un résultat entièrement dégradé (0 orbite
        // connue) : sinon le 0 serait servi 6 h. On retentera à la requête
        // suivante, en rendant le résultat honnêtement stale.
        if (orbitOk) {
          await this.cache.set(CACHE_KEY, value)
        }
        return { value: { ...value, stale: !orbitOk }, stale: !orbitOk }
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
            event: 'll2_payload_distribution_unavailable',
            reason: error instanceof Error ? error.message : String(error),
          }),
        )
        const degraded = this.serveDegraded(cached?.value ?? null)
        return { value: degraded.value, stale: degraded.stale }
      })
      .finally(() => {
        this.inFlight = null
      })

    const result = await this.inFlight
    return { value: result.value, stale: result.stale }
  }

  private serveDegraded(
    cached: PayloadDistributionPayload | null,
  ): { value: PayloadDistributionPayload; stale: boolean } {
    if (cached) {
      return { value: { ...cached, stale: true }, stale: true }
    }
    return { value: PAYLOAD_DISTRIBUTION_BOOTSTRAP, stale: true }
  }

  private async refresh(): Promise<{
    value: PayloadDistributionPayload
    orbitOk: boolean
  }> {
    const now = this.now()
    const { inputs, totalInLL2, truncated } = await this.fetchPayloads()
    // Orbite en best-effort (même patron que les statuts du taux de succès) :
    // l'échec des vols joints dégrade la seule dimension orbite, jamais les
    // autres — `orbitOk` permet à l'appelant de ne pas figer le résultat
    // entièrement dégradé en cache.
    let orbitOk = true
    const orbitByPayloadId = await this.fetchOrbitByPayloadId().catch(
      (error: unknown) => {
        orbitOk = false
        console.warn(
          JSON.stringify({
            timestamp: new Date().toISOString(),
            event: 'll2_payload_orbits_unavailable',
            reason: error instanceof Error ? error.message : String(error),
          }),
        )
        return new Map<number, string>()
      },
    )
    const distribution = computePayloadDistribution(inputs, orbitByPayloadId)
    return {
      value: {
        ...distribution,
        totalInLL2: Math.max(totalInLL2, distribution.fetchedCount),
        truncated:
          truncated || distribution.fetchedCount < Math.max(totalInLL2, distribution.fetchedCount),
        fetchedAt: now.toISOString(),
        stale: false,
        source: 'll2',
      },
      orbitOk,
    }
  }

  private async fetchPayloads(): Promise<{
    inputs: PayloadDistributionInput[]
    totalInLL2: number
    truncated: boolean
  }> {
    const first = new URL(`${LL2_BASE_URL}/payloads/`)
    first.search = new URLSearchParams({
      ordering: '-payloadflight__rocket__launch__net',
      mode: 'normal',
      limit: PAGE_LIMIT,
    }).toString()

    const inputs: PayloadDistributionInput[] = []
    let next: string | null = first.toString()
    let totalInLL2: number | null = null
    let truncated = false
    let pages = 0
    while (next) {
      if (pages >= MAX_PAYLOAD_PAGES) {
        truncated = true
        break
      }
      pages++
      const page: z.infer<typeof ll2PayloadsPageSchema> = await this.fetchJson(
        next,
        ll2PayloadsPageSchema,
      )
      if (totalInLL2 === null) {
        totalInLL2 =
          Number.isFinite(page.count) && page.count > 0 ? page.count : null
      }
      for (const payload of page.results) {
        inputs.push({
          id: payload.id ?? null,
          typeName: payload.type?.name ?? null,
          operatorName: payload.operator?.name ?? null,
          manufacturerName: payload.manufacturer?.name ?? null,
        })
      }
      next = page.next
    }

    return {
      inputs,
      totalInLL2: totalInLL2 ?? inputs.length,
      truncated: truncated || (totalInLL2 !== null && inputs.length < totalInLL2 && next !== null),
    }
  }

  private async fetchOrbitByPayloadId(): Promise<Map<number, string>> {
    const first = new URL(`${LL2_BASE_URL}/payload_flights/`)
    first.search = new URLSearchParams({
      mode: 'normal',
      limit: PAGE_LIMIT,
    }).toString()

    const orbitByPayloadId = new Map<number, string>()
    let next: string | null = first.toString()
    let pages = 0
    while (next) {
      if (pages >= MAX_FLIGHT_PAGES) break
      pages++
      const page: z.infer<typeof ll2FlightsPageSchema> = await this.fetchJson(
        next,
        ll2FlightsPageSchema,
      )
      for (const flight of page.results) {
        const payloadId = flight.payload?.id
        if (payloadId === undefined) continue
        const orbit = flight.launch?.mission?.orbit
        const label =
          flight.destination?.trim() ||
          orbit?.name?.trim() ||
          orbit?.abbrev?.trim()
        if (label && !orbitByPayloadId.has(payloadId)) {
          orbitByPayloadId.set(payloadId, label)
        }
      }
      next = page.next
    }
    return orbitByPayloadId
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
