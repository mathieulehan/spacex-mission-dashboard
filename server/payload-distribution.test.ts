import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CacheStore } from './cache-store.js'
import {
  computePayloadDistribution,
  PayloadDistributionService,
  payloadDistributionSchema,
  PAYLOAD_DISTRIBUTION_BOOTSTRAP,
  PAYLOAD_DISTRIBUTION_CACHE_KEY,
  type PayloadDistributionInput,
} from './payload-distribution.js'

function payload(
  overrides: Partial<PayloadDistributionInput> & { id: number },
): PayloadDistributionInput {
  return {
    typeName: 'Communications Satellite',
    operatorName: 'SpaceX',
    manufacturerName: 'SpaceX',
    ...overrides,
  }
}

function assertSums(
  result: ReturnType<typeof computePayloadDistribution>,
  expected: number,
): void {
  expect(result.fetchedCount).toBe(expected)
  for (const dimension of [
    result.byOrbit,
    result.byOperator,
    result.byManufacturer,
    result.byType,
  ]) {
    expect(dimension.reduce((acc, c) => acc + c.count, 0)).toBe(expected)
  }
}

type MemoryCache = CacheStore & { entries: Map<string, unknown> }

function memoryCache(): MemoryCache {
  const entries = new Map<string, unknown>()
  return {
    entries,
    async get(key, schema) {
      const entry = entries.get(key) as { value: unknown; fetchedAt: number } | undefined
      if (!entry) return null
      const parsed = schema.safeParse(entry.value)
      return parsed.success ? { value: parsed.data, fetchedAt: entry.fetchedAt } : null
    },
    async set(key, value, fetchedAt) {
      entries.set(key, { value, fetchedAt: fetchedAt ?? Date.now() })
    },
    async metadata() {
      return []
    },
  }
}

function ll2Payload(
  id: number,
  overrides: { type?: string | null; operator?: string | null; manufacturer?: string | null } = {},
) {
  const named = (name?: string | null) => (name ? { name } : null)
  return {
    id,
    name: `Payload-${id}`,
    type: named(overrides.type === undefined ? 'Communications Satellite' : overrides.type),
    operator: named(overrides.operator === undefined ? 'SpaceX' : overrides.operator),
    manufacturer: named(
      overrides.manufacturer === undefined ? 'SpaceX' : overrides.manufacturer,
    ),
  }
}

function ll2Flight(
  payloadId: number,
  orbitName?: string | null,
  destination?: string | null,
) {
  return {
    payload: { id: payloadId },
    ...(destination !== undefined ? { destination } : {}),
    launch: {
      mission: {
        orbit: orbitName ? { name: orbitName, abbrev: null } : null,
      },
    },
  }
}

function paged(pages: unknown[][], totalCount: number | undefined, path: string) {
  return (url: string) => {
    const offsetMatch = url.match(/offset=(\d+)/)
    const pageIndex = offsetMatch ? Number(offsetMatch[1]) / 100 : 0
    const results = pages[pageIndex] ?? []
    const next =
      pageIndex + 1 < pages.length
        ? `https://ll.thespacedevs.com/2.3.0${path}?offset=${(pageIndex + 1) * 100}&limit=100`
        : null
    return new Response(
      JSON.stringify({ count: totalCount ?? pages.flat().length, next, results }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  }
}

function ll2Fetch(
  options: {
    payloadPages: Array<Array<ReturnType<typeof ll2Payload>>>
    flightPages?: Array<Array<ReturnType<typeof ll2Flight>>>
    totalCount?: number
    payloadsStatus?: number
    flightsStatus?: number
  },
) {
  const payloads = paged(options.payloadPages, options.totalCount, '/payloads/')
  const flights = paged(options.flightPages ?? [[]], undefined, '/payload_flights/')
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/payloads/')) {
      if (options.payloadsStatus && options.payloadsStatus !== 200) {
        return new Response(
          JSON.stringify({
            detail: 'Request was throttled. Expected available in 120 seconds.',
          }),
          { status: options.payloadsStatus, headers: { 'content-type': 'application/json' } },
        )
      }
      return payloads(url)
    }
    if (url.includes('/payload_flights/')) {
      if (options.flightsStatus && options.flightsStatus !== 200) {
        return new Response(
          JSON.stringify({
            detail: 'Request was throttled. Expected available in 120 seconds.',
          }),
          { status: options.flightsStatus, headers: { 'content-type': 'application/json' } },
        )
      }
      return flights(url)
    }
    throw new Error(`Unexpected fetch: ${url}`)
  })
}

describe('computePayloadDistribution', () => {
  it('cas vide : aucun total fabriqué, dimensions vides', () => {
    const result = computePayloadDistribution([])
    expect(result.fetchedCount).toBe(0)
    expect(result.orbitKnownCount).toBe(0)
    expect(result.byOrbit).toEqual([])
    expect(result.byOperator).toEqual([])
    expect(result.byManufacturer).toEqual([])
    expect(result.byType).toEqual([])
    assertSums(result, 0)
  })

  it('agrège chaque dimension avec « Inconnu » pour les champs absents', () => {
    const result = computePayloadDistribution(
      [
        payload({ id: 1 }),
        payload({ id: 2, operatorName: null, manufacturerName: '  ', typeName: undefined }),
        payload({ id: 3, operatorName: 'NASA', typeName: 'Space Telescope' }),
      ],
      new Map([[1, 'LEO']]),
    )
    assertSums(result, 3)
    expect(result.byOperator).toEqual([
      { label: 'Inconnu', count: 1 },
      { label: 'NASA', count: 1 },
      { label: 'SpaceX', count: 1 },
    ])
    expect(result.byManufacturer).toEqual([
      { label: 'SpaceX', count: 2 },
      { label: 'Inconnu', count: 1 },
    ])
    expect(result.byType).toEqual([
      { label: 'Communications Satellite', count: 1 },
      { label: 'Inconnu', count: 1 },
      { label: 'Space Telescope', count: 1 },
    ])
    // Orbite jointe pour 1 payload seulement ; les 2 autres en « Inconnu ».
    expect(result.byOrbit).toEqual([
      { label: 'Inconnu', count: 2 },
      { label: 'LEO', count: 1 },
    ])
    expect(result.orbitKnownCount).toBe(1)
  })

  it('déduplique les payloads par id (overlap de pagination)', () => {
    const result = computePayloadDistribution([
      payload({ id: 7 }),
      payload({ id: 7, operatorName: 'Autre' }),
      payload({ id: 8 }),
    ])
    assertSums(result, 2)
    expect(result.byOperator).toEqual([{ label: 'SpaceX', count: 2 }])
  })

  it('les payloads sans id sont comptés sans déduplication', () => {
    const result = computePayloadDistribution([
      payload({ id: null }),
      payload({ id: null }),
    ])
    assertSums(result, 2)
  })

  it('trie par compte décroissant puis libellé', () => {
    const result = computePayloadDistribution([
      payload({ id: 1, operatorName: 'Bravo' }),
      payload({ id: 2, operatorName: 'Alpha' }),
      payload({ id: 3, operatorName: 'Alpha' }),
      payload({ id: 4, operatorName: 'Charlie' }),
    ])
    expect(result.byOperator.map((c) => c.label)).toEqual(['Alpha', 'Bravo', 'Charlie'])
  })
})

describe('PAYLOAD_DISTRIBUTION_BOOTSTRAP', () => {
  it('snapshot prod réel du 2026-12-06 : contrat zod valide, chaque dimension somme à 52', () => {
    expect(payloadDistributionSchema.parse(PAYLOAD_DISTRIBUTION_BOOTSTRAP)).toEqual(
      PAYLOAD_DISTRIBUTION_BOOTSTRAP,
    )
    expect(PAYLOAD_DISTRIBUTION_BOOTSTRAP).toMatchObject({
      fetchedCount: 52,
      totalInLL2: 52,
      truncated: false,
      orbitKnownCount: 51,
      fetchedAt: '2026-12-06T21:20:35.837Z',
      stale: true,
      source: 'fallback',
    })
    assertSums(PAYLOAD_DISTRIBUTION_BOOTSTRAP, 52)
    expect(PAYLOAD_DISTRIBUTION_BOOTSTRAP.byOrbit[0]).toEqual({
      label: 'Lunar Orbit',
      count: 15,
    })
    expect(
      PAYLOAD_DISTRIBUTION_BOOTSTRAP.byOrbit.find((c) => c.label === 'Inconnu')?.count,
    ).toBe(1)
    expect(PAYLOAD_DISTRIBUTION_BOOTSTRAP.byType[0]).toEqual({
      label: 'Lunar Lander',
      count: 14,
    })
  })
})

describe('PayloadDistributionService', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('paginer payloads + vols joints : totaux cohérents, non tronqué', async () => {
    const cache = memoryCache()
    const fetchImpl = ll2Fetch({
      payloadPages: [
        [ll2Payload(1), ll2Payload(2, { operator: null })],
        [ll2Payload(3, { type: 'Space Telescope', operator: 'NASA' })],
      ],
      flightPages: [[ll2Flight(1, 'LEO'), ll2Flight(3, 'Sun-Earth L2'), ll2Flight(2, null)]],
      totalCount: 3,
    })
    const service = new PayloadDistributionService(fetchImpl, cache)
    const { value, stale } = await service.getPayloadDistribution()

    expect(stale).toBe(false)
    expect(value.source).toBe('ll2')
    expect(value.fetchedCount).toBe(3)
    expect(value.totalInLL2).toBe(3)
    expect(value.truncated).toBe(false)
    expect(value.orbitKnownCount).toBe(2)
    expect(value.byOrbit).toEqual([
      { label: 'Inconnu', count: 1 },
      { label: 'LEO', count: 1 },
      { label: 'Sun-Earth L2', count: 1 },
    ])
    expect(value.byOperator).toEqual([
      { label: 'Inconnu', count: 1 },
      { label: 'NASA', count: 1 },
      { label: 'SpaceX', count: 1 },
    ])
    for (const dimension of [value.byOrbit, value.byOperator, value.byManufacturer, value.byType]) {
      expect(dimension.reduce((acc, c) => acc + c.count, 0)).toBe(3)
    }
    // Le contrat de cache est réutilisable tel quel.
    const cached = await cache.get(PAYLOAD_DISTRIBUTION_CACHE_KEY, (await import('./payload-distribution.js')).payloadDistributionSchema)
    expect(cached?.value.fetchedCount).toBe(3)
  })

  it('borne la pagination à 5 pages et signale truncated', async () => {
    const pages = Array.from({ length: 6 }, (_unused, pageIndex) =>
      Array.from({ length: 100 }, (_u2, i) => ll2Payload(pageIndex * 100 + i + 1)),
    )
    const fetchImpl = ll2Fetch({ payloadPages: pages, totalCount: 600 })
    const service = new PayloadDistributionService(fetchImpl, memoryCache())
    const { value } = await service.getPayloadDistribution()

    expect(value.fetchedCount).toBe(500)
    expect(value.totalInLL2).toBe(600)
    expect(value.truncated).toBe(true)
    expect(value.byOperator).toEqual([{ label: 'SpaceX', count: 500 }])
  })

  it('utilise destination quand l\'orbite du lancement est absente', async () => {
    const fetchImpl = ll2Fetch({
      payloadPages: [[ll2Payload(1), ll2Payload(2)]],
      flightPages: [
        [
          // Pas de `launch` du tout : le champ `destination` suffit.
          { payload: { id: 1 }, destination: 'Sun–Earth L2' },
          ll2Flight(2, 'LEO'),
        ],
      ],
      totalCount: 2,
    })
    const service = new PayloadDistributionService(fetchImpl, memoryCache())
    const { value } = await service.getPayloadDistribution()

    expect(value.orbitKnownCount).toBe(2)
    expect(value.byOrbit).toEqual([
      { label: 'LEO', count: 1 },
      { label: 'Sun–Earth L2', count: 1 },
    ])
  })

  it('vols en échec (best-effort) : résultat stale, non mis en cache, retenté', async () => {
    const cache = memoryCache()
    const fetchImpl = ll2Fetch({
      payloadPages: [[ll2Payload(1), ll2Payload(2)]],
      flightsStatus: 429,
    })
    const service = new PayloadDistributionService(fetchImpl, cache)
    const first = await service.getPayloadDistribution()

    expect(first.value.source).toBe('ll2')
    expect(first.value.fetchedCount).toBe(2)
    expect(first.value.orbitKnownCount).toBe(0)
    expect(first.value.byOrbit).toEqual([{ label: 'Inconnu', count: 2 }])
    expect(first.stale).toBe(true)
    // Un 0 connu n'est pas figé 6 h : la prochaine requête retente.
    expect(cache.entries.has(PAYLOAD_DISTRIBUTION_CACHE_KEY)).toBe(false)

    const callsAfterFirst = fetchImpl.mock.calls.length
    const second = await service.getPayloadDistribution()
    expect(fetchImpl.mock.calls.length).toBe(callsAfterFirst + 2)
    expect(second.stale).toBe(true)
    expect(second.value.orbitKnownCount).toBe(0)
  })

  it('429 amont (délai lu dans le corps) : fallback embarqué + cooldown sans nouvel appel', async () => {
    const fetchImpl = ll2Fetch({ payloadPages: [[]], payloadsStatus: 429 })
    const service = new PayloadDistributionService(fetchImpl, memoryCache())

    const before = Date.now()
    const first = await service.getPayloadDistribution()
    expect(first.value).toEqual(PAYLOAD_DISTRIBUTION_BOOTSTRAP)
    expect(first.stale).toBe(true)

    const retryAt = service.getRetryAt()
    expect(retryAt).not.toBeNull()
    // Borne basse = retryAt lu dans le corps du 429 (« available in 120 s »),
    // mais le 1er échec consécutif impose déjà le backoff de base (1 h) —
    // jamais de retentative au 1er créneau (parité success-rate, #36).
    expect(retryAt!).toBeGreaterThanOrEqual(before + 120_000)
    expect(retryAt!).toBeLessThanOrEqual(before + 3_600_000 + 5_000)

    const callsAfterFirst = fetchImpl.mock.calls.length
    const second = await service.getPayloadDistribution()
    // Le cooldown sert toujours le snapshot embarqué (52 payloads prod).
    expect(second.value).toEqual(PAYLOAD_DISTRIBUTION_BOOTSTRAP)
    expect(second.value.fetchedCount).toBe(52)
    expect(fetchImpl.mock.calls.length).toBe(callsAfterFirst)
  })

  it('échecs fetchPayloads consécutifs : backoff croissant 1 h → 2 h, reset au succès', async () => {
    const options = {
      payloadPages: [[ll2Payload(1)]],
      payloadsStatus: 429 as number,
    }
    const fetchImpl = ll2Fetch(options)
    const cache = memoryCache()
    const service = new PayloadDistributionService(fetchImpl, cache)
    let nowMs = Date.parse('2026-12-08T00:00:00.000Z')
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => nowMs)
    try {
      // 1er échec (« available in 120 s ») : le backoff de base (1 h)
      // domine la borne basse retryAt.
      const first = await service.getPayloadDistribution()
      expect(first.value).toEqual(PAYLOAD_DISTRIBUTION_BOOTSTRAP)
      expect(first.stale).toBe(true)
      expect(service.getRetryAt()).toBe(nowMs + 3_600_000)
      expect(cache.entries.has(PAYLOAD_DISTRIBUTION_CACHE_KEY)).toBe(false)

      // 2e échec consécutif, juste après la fenêtre : cooldown plus long (2 h).
      nowMs += 3_600_000
      const second = await service.getPayloadDistribution()
      expect(second.stale).toBe(true)
      expect(service.getRetryAt()).toBe(nowMs + 7_200_000)

      // Après la fenêtre, le throttle se lève : succès, cache écrit.
      options.payloadsStatus = 200
      nowMs += 7_200_000
      const third = await service.getPayloadDistribution()
      expect(third.stale).toBe(false)
      expect(third.value.fetchedCount).toBe(1)
      expect(cache.entries.has(PAYLOAD_DISTRIBUTION_CACHE_KEY)).toBe(true)
      expect(service.getRetryAt()).toBeNull()

      // Reset prouvé : TTL expiré + nouvel échec, le cooldown repart de
      // la base (1 h), pas de 4 h.
      nowMs += 6 * 3_600_000 + 1_000
      options.payloadsStatus = 429
      const fourth = await service.getPayloadDistribution()
      expect(fourth.stale).toBe(true)
      expect(service.getRetryAt()).toBe(nowMs + 3_600_000)
    } finally {
      nowSpy.mockRestore()
    }
  })

  it('cache frais : aucun appel amont', async () => {
    const cache = memoryCache()
    const service = new PayloadDistributionService(
      ll2Fetch({ payloadPages: [[ll2Payload(1)]] }),
      cache,
    )
    const first = await service.getPayloadDistribution()
    expect(first.value.fetchedCount).toBe(1)

    const countingFetch = ll2Fetch({ payloadPages: [[ll2Payload(99)]] })
    const cachedService = new PayloadDistributionService(countingFetch, cache)
    const second = await cachedService.getPayloadDistribution()
    expect(second.value.fetchedCount).toBe(1)
    expect(second.stale).toBe(false)
    expect(countingFetch).not.toHaveBeenCalled()
  })

  it('amont en échec avec cache périmé : valeur cache servie en stale', async () => {
    const cache = memoryCache()
    cache.entries.set(PAYLOAD_DISTRIBUTION_CACHE_KEY, {
      value: {
        ...PAYLOAD_DISTRIBUTION_BOOTSTRAP,
        fetchedCount: 4,
        totalInLL2: 4,
        orbitKnownCount: 1,
        source: 'll2',
        stale: false,
        fetchedAt: new Date(Date.now() - 7 * 60 * 60 * 1_000).toISOString(),
        byOrbit: [{ label: 'LEO', count: 4 }],
        byOperator: [{ label: 'SpaceX', count: 4 }],
        byManufacturer: [{ label: 'SpaceX', count: 4 }],
        byType: [{ label: 'Communications Satellite', count: 4 }],
      },
      fetchedAt: Date.now() - 7 * 60 * 60 * 1_000,
    })
    const service = new PayloadDistributionService(
      ll2Fetch({ payloadPages: [[]], payloadsStatus: 500 }),
      cache,
    )
    const { value, stale } = await service.getPayloadDistribution()
    expect(stale).toBe(true)
    expect(value.fetchedCount).toBe(4)
    expect(value.byOperator).toEqual([{ label: 'SpaceX', count: 4 }])
  })
})
