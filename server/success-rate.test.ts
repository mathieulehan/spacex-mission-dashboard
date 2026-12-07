import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CacheStore } from './cache-store.js'
import {
  classifyLaunchStatus,
  computeSuccessRateByRocket,
  SuccessRateService,
  successRateByRocketSchema,
  successRateWindow,
  SUCCESS_RATE_BOOTSTRAP,
  type SuccessRateLaunchInput,
} from './success-rate.js'

const WINDOW = { start: '2021-12-06T00:00:00.000Z', end: '2026-12-06T00:00:00.000Z' }
const IN_WINDOW = '2024-06-01T00:00:00.000Z'

function launch(
  overrides: Partial<SuccessRateLaunchInput> & { rocketName: string },
): SuccessRateLaunchInput {
  return { net: IN_WINDOW, ...overrides }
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

const STATUSES = {
  count: 3,
  next: null,
  previous: null,
  results: [
    { id: 3, name: 'Launch Successful', abbrev: 'Success' },
    { id: 4, name: 'Launch Failure', abbrev: 'Failure' },
    { id: 9, name: 'Payload Deployed', abbrev: 'Deployed' },
  ],
}

function ll2Launch(
  rocketName: string,
  statusId: number,
  net = IN_WINDOW,
  provider = 'SpaceX',
) {
  return {
    net,
    status: { id: statusId, name: '', abbrev: '' },
    launch_service_provider: { name: provider },
    rocket: { configuration: { name: rocketName } },
  }
}

type Ll2FetchOptions = {
  statusesStatus?: number
  launchesStatus?: number
  /** Pages à partir de cet index (0-based) qui répondent 429 throttled. */
  throttledFromPage?: number
  statusesPayload?: typeof STATUSES
}

function ll2Fetch(
  pages: Array<ReturnType<typeof ll2Launch>[]>,
  options: Ll2FetchOptions = {},
) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/config/launch_statuses/')) {
      if (options.statusesStatus && options.statusesStatus !== 200) {
        return new Response('rate limited', { status: options.statusesStatus })
      }
      return new Response(JSON.stringify(options.statusesPayload ?? STATUSES), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    if (url.includes('/launches/')) {
      const offsetMatch = url.match(/offset=(\d+)/)
      const pageIndex = offsetMatch ? Number(offsetMatch[1]) / 100 : 0
      if (
        options.throttledFromPage != null &&
        pageIndex >= options.throttledFromPage
      ) {
        return new Response(
          JSON.stringify({
            detail: 'Request was throttled. Expected available in 120 seconds.',
          }),
          { status: 429, headers: { 'content-type': 'application/json' } },
        )
      }
      if (options.launchesStatus && options.launchesStatus !== 200) {
        return new Response(
          JSON.stringify({
            detail: 'Request was throttled. Expected available in 120 seconds.',
          }),
          { status: options.launchesStatus, headers: { 'content-type': 'application/json' } },
        )
      }
      const results = pages[pageIndex] ?? []
      const next =
        pageIndex + 1 < pages.length
          ? `https://ll.thespacedevs.com/2.3.0/launches/?offset=${(pageIndex + 1) * 100}`
          : null
      return new Response(JSON.stringify({ count: pages.flat().length, next, results }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    throw new Error(`Unexpected fetch: ${url}`)
  })
}

describe('computeSuccessRateByRocket', () => {
  it('cas vide : aucun lancement, aucun taux fabriqué', () => {
    expect(computeSuccessRateByRocket([], WINDOW)).toEqual([])
  })

  it('tous réussis : 100 %', () => {
    const rockets = computeSuccessRateByRocket(
      [
        launch({ rocketName: 'Falcon 9', statusId: 3 }),
        launch({ rocketName: 'Falcon 9', statusId: 3 }),
      ],
      WINDOW,
    )
    expect(rockets).toEqual([
      expect.objectContaining({
        rocket: 'Falcon 9',
        successfulLaunches: 2,
        terminalLaunches: 2,
        successRate: 100,
      }),
    ])
  })

  it('tous échoués : 0 %, jamais NaN', () => {
    const [falcon] = computeSuccessRateByRocket(
      [launch({ rocketName: 'Falcon 9', statusId: 4 })],
      WINDOW,
    )
    expect(falcon.successRate).toBe(0)
    expect(falcon.terminalLaunches).toBe(1)
  })

  it('statuts mixtes : partiel au dénominateur, 6 et 9 hors taux mais comptés à part', () => {
    const [falcon] = computeSuccessRateByRocket(
      [
        launch({ rocketName: 'Falcon 9', statusId: 3 }),
        launch({ rocketName: 'Falcon 9', statusId: 3 }),
        launch({ rocketName: 'Falcon 9', statusId: 4 }),
        launch({ rocketName: 'Falcon 9', statusId: 7 }),
        launch({ rocketName: 'Falcon 9', statusId: 9 }),
        launch({ rocketName: 'Falcon 9', statusId: 6 }),
        launch({ rocketName: 'Falcon 9', statusId: 2 }),
      ],
      WINDOW,
    )
    expect(falcon).toMatchObject({
      successfulLaunches: 2,
      failedLaunches: 1,
      partialLaunches: 1,
      terminalLaunches: 4,
      successRate: 50,
      inFlightLaunches: 1,
      payloadDeployedLaunches: 1,
    })
  })

  it('uniquement des statuts exclus : taux null, pas 0 ni NaN', () => {
    const [starship] = computeSuccessRateByRocket(
      [
        launch({ rocketName: 'Starship', statusId: 9 }),
        launch({ rocketName: 'Starship', statusId: 6 }),
      ],
      WINDOW,
    )
    expect(starship.terminalLaunches).toBe(0)
    expect(starship.successRate).toBeNull()
  })

  it('arrondi propre à 2 décimales (2/3 = 66,67)', () => {
    const [falcon] = computeSuccessRateByRocket(
      [
        launch({ rocketName: 'Falcon 9', statusId: 3 }),
        launch({ rocketName: 'Falcon 9', statusId: 3 }),
        launch({ rocketName: 'Falcon 9', statusId: 4 }),
      ],
      WINDOW,
    )
    expect(falcon.successRate).toBe(66.67)
  })

  it('hors fenêtre et dates illisibles : ignorés, bornes incluses', () => {
    const rockets = computeSuccessRateByRocket(
      [
        launch({ rocketName: 'Falcon 9', statusId: 3, net: '2021-12-05T23:59:59.000Z' }),
        launch({ rocketName: 'Falcon 9', statusId: 3, net: '2026-12-06T00:00:01.000Z' }),
        launch({ rocketName: 'Falcon 9', statusId: 3, net: 'not-a-date' }),
        launch({ rocketName: 'Falcon 9', statusId: 4, net: WINDOW.start }),
        launch({ rocketName: 'Falcon 9', statusId: 3, net: WINDOW.end }),
      ],
      WINDOW,
    )
    expect(rockets).toHaveLength(1)
    expect(rockets[0]).toMatchObject({ terminalLaunches: 2, successRate: 50 })
  })

  it('groupe les variantes par nom de configuration et trie par volume terminal', () => {
    const rockets = computeSuccessRateByRocket(
      [
        launch({ rocketName: 'Starship', statusId: 3 }),
        launch({ rocketName: 'Falcon 9', statusId: 3 }),
        launch({ rocketName: 'Falcon 9', statusId: 3 }),
        launch({ rocketName: 'Falcon Heavy', statusId: 4 }),
      ],
      WINDOW,
    )
    // Volume terminal décroissant, puis succès décroissants à volume égal.
    expect(rockets.map((r) => r.rocket)).toEqual(['Falcon 9', 'Starship', 'Falcon Heavy'])
  })

  it('la configuration distante prime sur les ids codés en dur', () => {
    // Un hypothétique statut 42 « Launch Successful » côté API doit compter
    // comme un succès sans aucun changement de code.
    const categories = new Map([[42, 'success' as const]])
    expect(
      classifyLaunchStatus({ statusId: 42, statusName: 'Launch Successful' }, categories),
    ).toBe('success')
    const [rocket] = computeSuccessRateByRocket(
      [launch({ rocketName: 'Starship', statusId: 42, statusName: 'Launch Successful' })],
      WINDOW,
      categories,
    )
    expect(rocket.successRate).toBe(100)
  })

  it('repli par le nom quand l’id est absent (Partial Failure avant Failure)', () => {
    expect(classifyLaunchStatus({ statusName: 'Launch was a Partial Failure' })).toBe('partial')
    expect(classifyLaunchStatus({ statusName: 'Payload Deployed' })).toBe('payloadDeployed')
    expect(classifyLaunchStatus({ statusName: 'Launch in Flight' })).toBe('inFlight')
    expect(classifyLaunchStatus({ statusName: 'To Be Determined' })).toBe('other')
  })

  it('fenêtre invalide : résultat vide plutôt qu’une exception', () => {
    expect(
      computeSuccessRateByRocket([launch({ rocketName: 'Falcon 9', statusId: 3 })], {
        start: 'nope',
        end: WINDOW.end,
      }),
    ).toEqual([])
  })
})

describe('successRateWindow', () => {
  it('fenêtre glissante de 5 ans, bornes ISO', () => {
    expect(successRateWindow(5, new Date('2026-12-06T12:00:00.000Z'))).toEqual({
      start: '2021-12-06T12:00:00.000Z',
      end: '2026-12-06T12:00:00.000Z',
    })
  })
})

describe('SUCCESS_RATE_BOOTSTRAP', () => {
  it('snapshot prod réel du 2026-12-06 : contrat zod valide, totaux et taux cohérents', () => {
    expect(successRateByRocketSchema.parse(SUCCESS_RATE_BOOTSTRAP)).toEqual(
      SUCCESS_RATE_BOOTSTRAP,
    )
    expect(SUCCESS_RATE_BOOTSTRAP).toMatchObject({
      windowYears: 5,
      windowStart: '2021-12-06T21:19:53.219Z',
      windowEnd: '2026-12-06T21:19:53.219Z',
      fetchedAt: '2026-12-06T21:19:53.219Z',
      stale: true,
      source: 'fallback',
    })
    expect(SUCCESS_RATE_BOOTSTRAP.rockets).toEqual([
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
    ])
    for (const rocket of SUCCESS_RATE_BOOTSTRAP.rockets) {
      expect(rocket.terminalLaunches).toBe(
        rocket.successfulLaunches + rocket.failedLaunches + rocket.partialLaunches,
      )
    }
  })
})

describe('SuccessRateService', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  // Horloge contrôlée : le service lit Date.now() pour TTL/cooldown et
  // le `now` injecté pour la fenêtre. Les deux restent synchronisés.
  let nowMs = 0
  function useClock(startIso: string) {
    nowMs = Date.parse(startIso)
    vi.spyOn(Date, 'now').mockImplementation(() => nowMs)
  }
  function advanceClock(ms: number) {
    nowMs += ms
  }
  function clockedService(
    fetchMock: ReturnType<typeof ll2Fetch>,
    cache: MemoryCache,
  ) {
    return new SuccessRateService(
      fetchMock as unknown as typeof fetch,
      cache,
      () => new Date(nowMs),
    )
  }
  function countCalls(
    fetchMock: ReturnType<typeof ll2Fetch>,
    fragment: string,
  ) {
    return fetchMock.mock.calls.filter((call) =>
      String(call[0]).includes(fragment),
    ).length
  }

  it('paginer, filtrer le provider, classer via les statuts distants', async () => {
    const fetchMock = ll2Fetch([
      [ll2Launch('Falcon 9', 3), ll2Launch('Falcon 9', 4), ll2Launch('Ariane 6', 3, IN_WINDOW, 'Arianespace')],
      [ll2Launch('Falcon 9', 9), ll2Launch('Starship', 4)],
    ])
    const service = new SuccessRateService(fetchMock as unknown as typeof fetch, memoryCache())

    const { value, stale } = await service.getSuccessRateByRocket()

    expect(stale).toBe(false)
    expect(value).toMatchObject({ source: 'll2', stale: false, windowYears: 5 })
    const falcon = value.rockets.find((r) => r.rocket === 'Falcon 9')!
    expect(falcon).toMatchObject({
      successfulLaunches: 1,
      failedLaunches: 1,
      payloadDeployedLaunches: 1,
      terminalLaunches: 2,
      successRate: 50,
    })
    // Le provider non-SpaceX ne pollue pas le panneau.
    expect(value.rockets.map((r) => r.rocket)).not.toContain('Ariane 6')
    expect(value.rockets.find((r) => r.rocket === 'Starship')?.successRate).toBe(0)
    const launchCalls = fetchMock.mock.calls
      .map((call) => String(call[0]))
      .filter((url) => url.includes('/launches/'))
    expect(launchCalls).toHaveLength(2)
    expect(launchCalls[0]).toContain('mode=normal')
    expect(launchCalls[0]).toContain('net__gte=')
    expect(launchCalls[0]).toContain('net__lte=')
  })

  it('cache frais : aucun appel réseau au second passage', async () => {
    const fetchMock = ll2Fetch([[ll2Launch('Falcon 9', 3)]])
    const service = new SuccessRateService(fetchMock as unknown as typeof fetch, memoryCache())

    await service.getSuccessRateByRocket()
    const callsAfterFirst = fetchMock.mock.calls.length
    const second = await service.getSuccessRateByRocket()

    expect(second.stale).toBe(false)
    expect(fetchMock.mock.calls.length).toBe(callsAfterFirst)
  })

  it('429 sur les lancements : fallback daté cohérent, puis cooldown sans nouvel appel', async () => {
    const before = Date.now()
    const fetchMock = ll2Fetch([], { launchesStatus: 429 })
    const service = new SuccessRateService(fetchMock as unknown as typeof fetch, memoryCache())

    const first = await service.getSuccessRateByRocket()
    expect(first.stale).toBe(true)
    expect(first.value.source).toBe('fallback')
    expect(first.value.rockets).toEqual(SUCCESS_RATE_BOOTSTRAP.rockets)
    expect(first.value.rockets).toHaveLength(3)
    expect(first.value.rockets[0]).toMatchObject({
      rocket: 'Falcon 9',
      successfulLaunches: 578,
      terminalLaunches: 579,
      successRate: 99.83,
    })
    expect(first.value.fetchedAt).toBe(SUCCESS_RATE_BOOTSTRAP.fetchedAt)
    expect(first.value.rockets.every((r) => !Number.isNaN(r.successRate ?? 0))).toBe(true)
    // Cooldown : borne basse = retryAt lu dans le corps du 429
    // (« available in 120 seconds »), mais le 1er échec consécutif impose
    // déjà le backoff de base (1 h) — jamais de retentative au 1er créneau.
    const retryAt = service.getRetryAt()
    expect(retryAt).not.toBeNull()
    expect(retryAt!).toBeGreaterThanOrEqual(before + 120_000)
    expect(retryAt!).toBeLessThanOrEqual(before + 3_600_000 + 5_000)

    const callsAfterFirst = fetchMock.mock.calls.length
    const second = await service.getSuccessRateByRocket()
    expect(second.value.source).toBe('fallback')
    expect(fetchMock.mock.calls.length).toBe(callsAfterFirst)
  })

  it('statuts distants illisibles : les repères par id prennent le relais', async () => {
    const fetchMock = ll2Fetch([[ll2Launch('Falcon 9', 3), ll2Launch('Falcon 9', 4)]], {
      statusesStatus: 500,
    })
    const service = new SuccessRateService(fetchMock as unknown as typeof fetch, memoryCache())

    const { value } = await service.getSuccessRateByRocket()
    expect(value.source).toBe('ll2')
    expect(value.rockets[0]).toMatchObject({ rocket: 'Falcon 9', successRate: 50 })
  })

  it('échec réseau avec cache présent : sert le cache en stale', async () => {
    const cache = memoryCache()
    const good = new SuccessRateService(
      ll2Fetch([[ll2Launch('Falcon 9', 3)]]) as unknown as typeof fetch,
      cache,
    )
    await good.getSuccessRateByRocket()
    // Vieillir l'entrée au-delà du TTL pour forcer un refresh… qui échoue.
    const entry = cache.entries.get('ll2:success-rate-by-rocket') as {
      value: unknown
      fetchedAt: number
    }
    entry.fetchedAt = Date.now() - 7 * 60 * 60 * 1_000

    const failing = new SuccessRateService(
      vi.fn(async () => {
        throw new Error('ECONNRESET')
      }) as unknown as typeof fetch,
      cache,
    )
    const degraded = await failing.getSuccessRateByRocket()
    expect(degraded.stale).toBe(true)
    expect(degraded.value.rockets[0]).toMatchObject({ rocket: 'Falcon 9', successRate: 100 })
  })

  it('429 en page 2 : aucun cache écrit, cooldown croissant, reset au succès', async () => {
    useClock('2026-12-07T00:00:00.000Z')
    const t0 = nowMs
    const options: Ll2FetchOptions = { throttledFromPage: 1 }
    const fetchMock = ll2Fetch(
      [[ll2Launch('Falcon 9', 3)], [ll2Launch('Falcon 9', 4)]],
      options,
    )
    const cache = memoryCache()
    const service = clockedService(fetchMock, cache)

    // 1er échec : page 1 OK puis 429 en page 2 (« available in 120 s »).
    const first = await service.getSuccessRateByRocket()
    expect(first.stale).toBe(true)
    expect(first.value.source).toBe('fallback')
    expect(countCalls(fetchMock, '/launches/')).toBe(2)
    // Tout-ou-rien : le progrès de la page 1 n'est jamais caché.
    expect(cache.entries.has('ll2:success-rate-by-rocket')).toBe(false)
    const retryAt1 = service.getRetryAt()
    expect(retryAt1).not.toBeNull()
    // Borne basse retryAt (t0+120 s) dépassée par le backoff de base (1 h).
    expect(retryAt1!).toBeGreaterThanOrEqual(t0 + 120_000)
    expect(retryAt1).toBe(t0 + 3_600_000)

    // 2e échec consécutif, juste après la fenêtre : cooldown plus long (2 h),
    // et toujours aucun appel statuts supplémentaire (cache 24 h).
    advanceClock(3_600_000)
    expect(countCalls(fetchMock, '/config/launch_statuses/')).toBe(1)
    const second = await service.getSuccessRateByRocket()
    expect(second.stale).toBe(true)
    expect(cache.entries.has('ll2:success-rate-by-rocket')).toBe(false)
    const retryAt2 = service.getRetryAt()
    expect(retryAt2).toBe(nowMs + 7_200_000)
    expect(retryAt2! - nowMs).toBeGreaterThan(retryAt1! - t0)
    expect(countCalls(fetchMock, '/config/launch_statuses/')).toBe(1)

    // Après la fenêtre, le throttle se lève : succès complet, stale:false.
    options.throttledFromPage = undefined
    advanceClock(7_200_000)
    const third = await service.getSuccessRateByRocket()
    expect(third.stale).toBe(false)
    expect(third.value).toMatchObject({
      source: 'll2',
      stale: false,
      fetchedAt: new Date(nowMs).toISOString(),
    })
    expect(third.value.rockets[0]).toMatchObject({
      rocket: 'Falcon 9',
      successfulLaunches: 1,
      failedLaunches: 1,
      successRate: 50,
    })
    expect(cache.entries.has('ll2:success-rate-by-rocket')).toBe(true)
    expect(service.getRetryAt()).toBeNull()

    // Reset prouvé : après expiration du TTL (6 h) et nouvel échec, le
    // cooldown repart de la base (1 h), pas de 4 h.
    advanceClock(6 * 3_600_000 + 1_000)
    options.throttledFromPage = 0
    const fourth = await service.getSuccessRateByRocket()
    expect(fourth.stale).toBe(true)
    expect(service.getRetryAt()).toBe(nowMs + 3_600_000)
  })

  it('statuts distants : cache 24 h, repli inchangé si lecture en échec', async () => {
    useClock('2026-12-07T00:00:00.000Z')
    // Statut distant exotique : seul l'appel /config/ peut classer 42
    // en succès (le nom porté par le lancement est vide). Si le cache
    // 24 h réutilise la map, le taux reste 100 sans nouvel appel statuts.
    const statusesPayload = {
      count: 1,
      next: null,
      previous: null,
      results: [{ id: 42, name: 'Launch Successful', abbrev: 'Success' }],
    }
    const fetchMock = ll2Fetch([[ll2Launch('Starship', 42)]], { statusesPayload })
    const service = clockedService(fetchMock, memoryCache())

    const first = await service.getSuccessRateByRocket()
    expect(first.value.rockets[0]).toMatchObject({ rocket: 'Starship', successRate: 100 })
    expect(countCalls(fetchMock, '/config/launch_statuses/')).toBe(1)

    // TTL cache (6 h) expiré, TTL statuts (24 h) non : refresh des
    // lancements seuls, classification distante toujours appliquée.
    advanceClock(6 * 3_600_000 + 1_000)
    const second = await service.getSuccessRateByRocket()
    expect(second.stale).toBe(false)
    expect(second.value.rockets[0]).toMatchObject({ rocket: 'Starship', successRate: 100 })
    expect(countCalls(fetchMock, '/config/launch_statuses/')).toBe(1)
    expect(countCalls(fetchMock, '/launches/')).toBe(2)

    // Au-delà des 24 h : la config des statuts est relue une fois.
    advanceClock(18 * 3_600_000 + 1_000)
    const third = await service.getSuccessRateByRocket()
    expect(third.stale).toBe(false)
    expect(countCalls(fetchMock, '/config/launch_statuses/')).toBe(2)
  })
})
