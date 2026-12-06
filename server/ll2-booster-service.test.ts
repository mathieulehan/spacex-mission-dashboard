import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CacheStore } from './cache-store.js'
import {
  LL2BoosterService,
  boosterListItemSchema,
  ll2BoosterStatsSchema,
  mapBoosterStatus,
  parseTurnAroundDays,
  toBoosterListItem,
  type LL2Launcher,
} from './ll2-booster-service.js'
import { scrapeSpacexnowStats, StatsService, statsSchema } from './stats.js'
import { SPACEXNOW_BOOTSTRAP, type BoosterStats } from './stats-snapshot.js'

// Aucun appel réseau : toutes les réponses LL2 viennent de ces fixtures.
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(resolve(process.cwd(), 'server/fixtures', name), 'utf8'))
const PAGE_1 = fixture('ll2-launchers-page1.json')
const PAGE_2 = fixture('ll2-launchers-page2.json')
const LANDINGS = fixture('ll2-landings-boosters.json')
const SPACEXNOW_HTML = readFileSync(
  resolve(process.cwd(), 'server/fixtures/spacexnow-stats.html'),
  'utf8',
)

const LAUNCHERS_URL = 'https://ll.thespacedevs.com/2.3.0/launchers/?mode=detailed&limit=100'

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

function ll2Fetch(options: { launchersStatus?: number; landingsStatus?: number } = {}): ReturnType<typeof vi.fn> {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/launchers/')) {
      if (options.launchersStatus && options.launchersStatus !== 200) {
        return new Response('rate limited', { status: options.launchersStatus })
      }
      return new Response(JSON.stringify(url.includes('offset=100') ? PAGE_2 : PAGE_1), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    if (url.includes('/landings/')) {
      if (options.landingsStatus && options.landingsStatus !== 200) {
        return new Response('rate limited', { status: options.landingsStatus })
      }
      return new Response(JSON.stringify(LANDINGS), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    throw new Error(`Unexpected fetch: ${url}`)
  })
}

describe('liste des boosters LL2', () => {
  let warn: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  })

  it('paginate les 2 pages et ne garde que les Falcon 9 (filtre name strict)', async () => {
    const fetchMock = ll2Fetch()
    const service = new LL2BoosterService(fetchMock as unknown as typeof fetch, memoryCache())

    const { value, stale } = await service.getBoosterStats()

    expect(stale).toBe(false)
    const launcherCalls = fetchMock.mock.calls
      .map((call) => String(call[0]))
      .filter((url) => url.includes('/launchers/'))
    expect(launcherCalls).toEqual([
      LAUNCHERS_URL,
      'https://ll.thespacedevs.com/2.3.0/launchers/?mode=detailed&limit=100&offset=100',
    ])
    // Landings : mode explicite (compteurs du launcher imbriqué), limit 100.
    const landingCalls = fetchMock.mock.calls
      .map((call) => String(call[0]))
      .filter((url) => url.includes('/landings/'))
    expect(landingCalls).toEqual([
      'https://ll.thespacedevs.com/2.3.0/landings/?mode=normal&limit=100',
    ])
    expect(value.list).toHaveLength(7)
    const serials = (value.list ?? []).map((item) => item.serialNumber)
    expect(serials).toEqual([
      'B1067',
      'B1061',
      'B1058',
      'B1056',
      'B1047',
      'B1023',
      'B1005',
    ])
    expect(serials).not.toContain('FH-1') // Falcon Heavy
    expect(serials).not.toContain('B1099') // launcher_config.name = "Falcon 9 Block 5"
    expect(serials).not.toContain('') // serial_number vide
  })

  it('mappe les champs et tous les statuts LL2 vers le contrat UI', async () => {
    const service = new LL2BoosterService(
      ll2Fetch() as unknown as typeof fetch,
      memoryCache(),
    )
    const { value } = await service.getBoosterStats()
    const list = value.list ?? []
    const bySerial = (serial: string) => list.find((item) => item.serialNumber === serial)

    expect(bySerial('B1067')).toEqual({
      serialNumber: 'B1067',
      type: 'Falcon 9 Block 5',
      flights: 37,
      landed: 36,
      attempted: 37,
      landingRate: 97.3,
      status: 'active',
      lastFlight: '2026-11-20T12:00:00Z',
    })
    expect(bySerial('B1061')?.status).toBe('lost')
    expect(bySerial('B1058')).toMatchObject({
      type: 'Falcon 9 Block 5',
      status: 'retired', // objet 2.3.0 { id, name: "expended" }
      landingRate: 84.21,
    })
    expect(bySerial('B1056')).toMatchObject({ status: 'lost', landingRate: 0 }) // destroyed
    expect(bySerial('B1047')?.status).toBe('retired') // scrapped
    expect(bySerial('B1023')).toMatchObject({ status: 'retired', type: 'Falcon 9' }) // converted
    expect(bySerial('B1005')).toMatchObject({ status: 'retired', type: 'FT' }) // full_name null
    expect(boosterListItemSchema.array().safeParse(list).success).toBe(true)

    // Mapping direct des synonymes, y compris un statut inattendu.
    for (const status of ['lost', 'destroyed']) expect(mapBoosterStatus(status)).toBe('lost')
    for (const status of ['retired', 'expended', 'scrapped', 'converted']) {
      expect(mapBoosterStatus(status)).toBe('retired')
    }
    expect(mapBoosterStatus('Active')).toBe('active')
    expect(mapBoosterStatus(null)).toBe('retired')
    // Forme 2.3.0 : objet { id, name } en minuscules.
    expect(mapBoosterStatus({ id: 3, name: 'active' })).toBe('active')
    expect(mapBoosterStatus({ id: 4, name: 'lost' })).toBe('lost')
    expect(mapBoosterStatus({ id: 2, name: 'expended' })).toBe('retired')
    expect(mapBoosterStatus({ id: 8, name: 'N/A' })).toBe('retired')
  })

  it('parse les turnarounds ISO8601 2.3.0 en jours, sans jamais NaN', () => {
    expect(parseTurnAroundDays('P21DT12H')).toBe(21.5)
    expect(parseTurnAroundDays('P2W')).toBe(14)
    expect(parseTurnAroundDays('PT38M31S')).toBeCloseTo(38 / 1440 + 31 / 86400, 10)
    expect(parseTurnAroundDays('P40DT3H27M46S')).toBeCloseTo(
      40 + 3 / 24 + 27 / 1440 + 46 / 86400,
      10,
    )
    // Tolérance ancien format numérique (jours) et valeurs invalides.
    expect(parseTurnAroundDays(21.5)).toBe(21.5)
    expect(parseTurnAroundDays(null)).toBeNull()
    expect(parseTurnAroundDays(undefined)).toBeNull()
    expect(parseTurnAroundDays('')).toBeNull()
    expect(parseTurnAroundDays('not-a-duration')).toBeNull()
    expect(parseTurnAroundDays('P')).toBeNull()
  })

  it('ne divise jamais par zéro et ignore les launchers sans serial', () => {
    const launcher = (serial: string | null, landed: number, attempted: number) =>
      ({
        serial_number: serial,
        status: { id: 3, name: 'active' },
        flights: 0,
        successful_landings: landed,
        attempted_landings: attempted,
        last_launch_date: null,
        launcher_config: { id: 164, name: 'Falcon 9', full_name: 'Falcon 9', variant: null },
      }) as LL2Launcher

    expect(toBoosterListItem(launcher('B1', 0, 0))).toMatchObject({
      landed: 0,
      attempted: 0,
      landingRate: 0,
      lastFlight: '',
    })
    expect(toBoosterListItem(launcher(null, 3, 3))).toBeNull()
    const partial = toBoosterListItem({
      ...launcher('B2', 3, 3),
      successful_landings: null,
      attempted_landings: null,
      flights: null,
    })
    expect(partial).toMatchObject({ landingRate: 0, landed: 0, attempted: 0, flights: 0 })
  })

  it('garde les agrégats existants intacts et sert la liste depuis le cache 1h', async () => {
    const fetchMock = ll2Fetch()
    const cache = memoryCache()
    const service = new LL2BoosterService(fetchMock as unknown as typeof fetch, cache)

    const first = await service.getBoosterStats()
    expect(first.value).toMatchObject({
      totalLanded: 2,
      totalAttempts: 2,
      landingRate: 100,
      mostFlights: { booster: 'B1067', flights: 37 },
      reflown: 2,
    })

    // Le cache est relu via ll2BoosterStatsSchema : le sous-schéma `list`
    // doit être conservé, sinon la section Boosters disparaît au 2e appel.
    const cached = await cache.get('ll2:booster-stats', ll2BoosterStatsSchema)
    expect(cached?.value.list).toHaveLength(7)

    const second = await service.getBoosterStats()
    expect(second.stale).toBe(false)
    expect(second.value.list).toEqual(first.value.list)
    expect(fetchMock).toHaveBeenCalledTimes(3) // 1 landing + 2 launchers, une seule fois
  })

  it('sert la liste même quand /landings/ est en 429 (agrégats en fallback daté)', async () => {
    const fetchMock = ll2Fetch({ landingsStatus: 429 })
    const service = new LL2BoosterService(fetchMock as unknown as typeof fetch, memoryCache())

    const { value, stale } = await service.getBoosterStats()

    expect(stale).toBe(true)
    expect(value.list).toHaveLength(7)
    expect(value.list?.[0]).toEqual({
      serialNumber: 'B1067',
      type: 'Falcon 9 Block 5',
      flights: 37,
      landed: 36,
      attempted: 37,
      landingRate: 97.3,
      status: 'active',
      lastFlight: '2026-11-20T12:00:00Z',
    })
    // Les agrégats restent le bootstrap daté, aucune valeur inventée.
    expect(value.totalLanded).toBe(SPACEXNOW_BOOTSTRAP.boosters.totalLanded)
    expect(service.getRetryAt()).not.toBeNull()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ll2_boosters_dated_fallback'))

    // La liste a son propre cache : un 2e appel ne recontacte pas /launchers/.
    const callsBefore = fetchMock.mock.calls.length
    await service.getBoosterStats()
    expect(fetchMock).toHaveBeenCalledTimes(callsBefore)
  })

  it('/launchers/ en 429 ne casse pas les agrégats et ne fabrique pas de liste', async () => {
    const fetchMock = ll2Fetch({ launchersStatus: 429 })
    const service = new LL2BoosterService(fetchMock as unknown as typeof fetch, memoryCache())

    const { value, stale } = await service.getBoosterStats()

    expect(stale).toBe(false)
    expect(value.list).toBeUndefined()
    expect(value.totalLanded).toBe(2) // agrégats calculés depuis /landings/
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ll2_booster_list_unavailable'))
  })
})

describe('propagation de la liste dans /api/stats', () => {
  let warn: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  })

  const freshList = () => boosterListItemSchema.array().parse([
    {
      serialNumber: 'B1067',
      type: 'Falcon 9 Block 5',
      flights: 37,
      landed: 36,
      attempted: 37,
      landingRate: 97.3,
      status: 'active',
      lastFlight: '2026-11-20T12:00:00Z',
    },
  ])

  // Les agrégats LL2 doivent rester cohérents avec les landingSites live,
  // sinon les invariants /api/stats rejettent le remplacement (comportement
  // préexistant, hors périmètre de cette liste).
  const freshLl2Stub = (boosters: BoosterStats, list: ReturnType<typeof freshList> | undefined) =>
    ({
      getBoosterStats: vi.fn(async () => ({
        value: { ...boosters, ...(list ? { list } : {}) },
        stale: false,
      })),
      getRetryAt: () => null,
    }) as unknown as LL2BoosterService

  const statsFetch = () =>
    vi.fn(async () =>
      new Response(SPACEXNOW_HTML, {
        status: 200,
        headers: { 'content-type': 'text/html' },
      }),
    ) as unknown as typeof fetch

  it('traverse statsSchema et le cache sans être supprimée par Zod', async () => {
    const cache = memoryCache()
    const live = await scrapeSpacexnowStats(
      (async () =>
        new Response(SPACEXNOW_HTML, {
          status: 200,
          headers: { 'content-type': 'text/html' },
        })) as unknown as typeof fetch,
    )
    const service = new StatsService(statsFetch(), cache, freshLl2Stub(live.boosters, freshList()))

    const first = await service.getStats()
    expect(first.value.boosters.list).toEqual(freshList())
    expect(first.value.boosters.totalAttempts).toBe(live.boosters.totalAttempts)

    // Lecture du cache : c'est ici que Zod supprimait la clé `list`.
    const cached = await cache.get('spacexnow:stats', statsSchema)
    expect(cached?.value.boosters.list).toEqual(freshList())

    const second = await service.getStats()
    expect(second.value.boosters.list).toEqual(freshList())
    expect(statsSchema.safeParse(second.value).success).toBe(true)
  })

  it('laisse la section sans liste quand LL2 échoue, sans planter', async () => {
    const ll2 = new LL2BoosterService(
      ll2Fetch({ launchersStatus: 429 }) as unknown as typeof fetch,
      memoryCache(),
    )
    const service = new StatsService(statsFetch(), memoryCache(), ll2)

    const result = await service.getStats()

    expect(result.stale).toBe(false)
    expect(result.value.boosters.list).toBeUndefined()
    expect(result.value.boosters.totalAttempts).toBe(704)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ll2_boosters_stale_ignored'))
  })

  it('sert boosters.list même quand /landings/ est rate-limité (429)', async () => {
    const ll2FetchMock = ll2Fetch({ landingsStatus: 429 })
    const ll2 = new LL2BoosterService(
      ll2FetchMock as unknown as typeof fetch,
      memoryCache(),
    )
    const service = new StatsService(statsFetch(), memoryCache(), ll2)

    const result = await service.getStats()

    expect(result.stale).toBe(false)
    expect(result.value.boosters.list?.[0]).toEqual({
      serialNumber: 'B1067',
      type: 'Falcon 9 Block 5',
      flights: 37,
      landed: 36,
      attempted: 37,
      landingRate: 97.3,
      status: 'active',
      lastFlight: '2026-11-20T12:00:00Z',
    })
    expect(result.value.boosters.list).toHaveLength(7)
    expect(result.value.boosters.list?.map((item) => item.serialNumber)).toEqual([
      'B1067', 'B1061', 'B1058', 'B1056', 'B1047', 'B1023', 'B1005',
    ])
    expect(boosterListItemSchema.array().safeParse(result.value.boosters.list).success).toBe(true)
    expect(statsSchema.safeParse(result.value).success).toBe(true)
    // Les agrégats live restent intacts : les invariants /api/stats tiennent.
    expect(result.value.boosters.totalAttempts).toBe(704)
    expect(
      ll2FetchMock.mock.calls.filter((call) => String(call[0]).includes('/landings/')),
    ).toHaveLength(1)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ll2_boosters_stale_ignored'))
  })

  it('garde boosters.list sur le chemin stale quand /landings/ est rate-limité', async () => {
    const ll2 = new LL2BoosterService(
      ll2Fetch({ landingsStatus: 429 }) as unknown as typeof fetch,
      memoryCache(),
    )
    const failingStatsFetch = vi.fn(async () => {
      throw new Error('ECONNREFUSED')
    }) as unknown as typeof fetch
    const service = new StatsService(failingStatsFetch, memoryCache(), ll2)

    const result = await service.getStats()

    expect(result.stale).toBe(true)
    expect(result.value.source).toBe('fallback')
    expect(result.value.boosters.list).toHaveLength(7)
    expect(statsSchema.safeParse(result.value).success).toBe(true)
  })
})
