import request from 'supertest'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'
import { createApp } from './app.js'
import { DiskCache } from './disk-cache.js'
import { PAYLOAD_DISTRIBUTION_CACHE_KEY } from './payload-distribution.js'
import { TEST_LAUNCH_ID } from './test-launch.js'

const launch = {
  id: 'launch-1',
  url: 'https://ll.thespacedevs.com/2.3.0/launches/launch-1/',
  name: 'Falcon 9 | Starlink',
  status: { id: 1, name: 'Go for Launch', abbrev: 'Go', description: 'Confirmed.' },
  last_updated: '2026-08-28T14:50:34Z',
  net: '2030-08-30T11:26:00Z',
  window_start: '2030-08-30T11:26:00Z',
  window_end: '2030-08-30T11:26:00Z',
  net_precision: { id: 1, name: 'Minute', abbrev: 'MIN', description: 'Minute precision.' },
  probability: 60,
  weather_concerns: null,
  failreason: '',
  launch_service_provider: { name: 'SpaceX' },
  rocket: {
    configuration: {
      families: [
        { id: 1, name: 'Falcon' },
        { id: 176, name: 'Falcon 9' },
      ],
      full_name: 'Falcon 9 Block 5',
      variant: 'Block 5',
    },
  },
  mission: {
    name: 'Starlink Group',
    description: 'A Starlink deployment.',
    type: 'Communications',
    orbit: { name: 'Low Earth Orbit', abbrev: 'LEO' },
  },
  pad: {
    name: 'SLC-40',
    latitude: 28.56,
    longitude: -80.57,
    location: { name: 'Cape Canaveral, FL, USA', timezone_name: 'America/New_York' },
  },
  webcast_live: false,
  image: {
    id: 42,
    name: 'Falcon 9 at SLC-40',
    image_url: 'https://example.com/falcon9.jpg',
    thumbnail_url: 'https://example.com/falcon9-thumb.jpg',
  },
}

const event = {
  id: 1512,
  url: 'https://ll.thespacedevs.com/2.3.0/events/1512/',
  name: 'Booster Static Fire',
  last_updated: '2026-08-28T19:41:11Z',
  type: { id: 7, name: 'Static Fire' },
  description: 'A test firing.',
  webcast_live: false,
  location: 'Starbase Texas',
  image: { id: 9, image_url: 'https://example.com/event.jpg' },
  info_urls: [
    {
      title: 'Static fire article',
      description: null,
      url: 'https://example.com/news',
      source: 'example.com',
      type: { name: 'Official Page' },
      start_time: null,
    },
  ],
  vid_urls: [
    {
      title: 'Static fire stream',
      description: null,
      url: 'https://example.com/watch',
      source: 'youtube.com',
      type: { name: 'Stream' },
      start_time: null,
    },
  ],
  date: '2030-08-29T18:10:00Z',
  date_precision: { id: 1, name: 'Minute', abbrev: 'MIN', description: 'Minute precision.' },
}

const orbitalRecords = [
  {
    OBJECT_NAME: 'STARLINK-1008',
    OBJECT_ID: '2019-074B',
    EPOCH: '2026-08-28T13:44:26Z',
    MEAN_MOTION: 15.62192031,
    ECCENTRICITY: 0.00037588,
    INCLINATION: 53.1472,
    RA_OF_ASC_NODE: 79.083,
    ARG_OF_PERICENTER: 86.6793,
    MEAN_ANOMALY: 273.4651,
    NORAD_CAT_ID: 44714,
    REV_AT_EPOCH: 37548,
    BSTAR: 0.00086239988,
  },
  {
    OBJECT_NAME: 'STARLINK-1012',
    OBJECT_ID: '2019-074F',
    EPOCH: '2026-08-28T13:34:52Z',
    MEAN_MOTION: 15.62603011,
    ECCENTRICITY: 0.00010033,
    INCLINATION: 53.1497,
    RA_OF_ASC_NODE: 179.3849,
    ARG_OF_PERICENTER: 200.4954,
    MEAN_ANOMALY: 159.6021,
    NORAD_CAT_ID: 44718,
    REV_AT_EPOCH: 37547,
    BSTAR: 0.00091396251,
  },
]

const spacetrackCredentials = { identity: 'test-user', password: 'test-pass' }

function createSpaceTrackFetchMock(queryResponse: () => Response) {
  return vi.fn<typeof fetch>().mockImplementation(async (url) => {
    if (String(url).includes('ajaxauth/login')) {
      return new Response('', {
        status: 200,
        headers: { 'set-cookie': 'chocolatechip=test-session; Path=/; HttpOnly' },
      })
    }
    return queryResponse()
  })
}

describe('fresh mission data API', () => {
  it('normalizes Launch Library 2 launches', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ count: 127, results: [launch] }), { status: 200 }),
    )
    const app = createApp({ fetchImpl: fetchMock, starlinkCachePath: null, ll2CachePath: null })

    const response = await request(app).get('/api/launches').expect(200)

    expect(response.body.results[0]).toMatchObject({
      id: TEST_LAUNCH_ID,
      name: 'Falcon 9 Block 5 | test Line',
      missionName: 'test Line',
      rocket: 'Falcon 9 Block 5',
    })
    expect(response.body.results).toHaveLength(2)
    expect(response.body.results[1]).toMatchObject({
      missionName: 'Starlink Group',
      rocket: 'Falcon 9 Block 5',
      probability: 60,
      // 2.3.0 : statut avec id, famille depuis families[0], image objet.
      status: { id: 1, name: 'Go for Launch' },
      rocketFamily: 'Falcon',
      imageUrl: 'https://example.com/falcon9.jpg',
      latitude: 28.56,
      longitude: -80.57,
      holdReason: null,
    })
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      'll.thespacedevs.com/2.3.0/launches/upcoming/',
    )
    expect(String(fetchMock.mock.calls[0][0])).toContain('mode=normal')
  })

  it('serves the synthetic "test Line" detail without calling LL2', async () => {
    const fetchMock = vi.fn<typeof fetch>()
    const app = createApp({ fetchImpl: fetchMock, starlinkCachePath: null, ll2CachePath: null })

    const response = await request(app)
      .get(`/api/launches/${TEST_LAUNCH_ID}`)
      .expect(200)

    expect(response.body).toMatchObject({
      id: TEST_LAUNCH_ID,
      missionName: 'test Line',
      stages: [],
      links: [],
      updates: [],
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns the bounded LL2 snapshot when the anonymous limit is active', async () => {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response('Rate limit exceeded', {
          status: 429,
          headers: { 'retry-after': '120' },
        }),
      )
      const app = createApp({ fetchImpl: fetchMock, starlinkCachePath: null, ll2CachePath: null })

      const response = await request(app).get('/api/launches').expect(200)

      expect(response.body).toMatchObject({
        stale: true,
        sampled: true,
        total: 127,
      })
      expect(response.body.results[0].id).toBe(
        '521f3a1c-f977-4306-9b7f-495858719adf',
      )
      const cacheStatus = await request(app).get('/api/cache').expect(200)
      const launchStatus = cacheStatus.body.sources.find(
        (source: { key: string }) => source.key === 'll2:launches',
      )
      expect(launchStatus.nextAttemptReason).toBe('LL2 rate-limit window')
      expect(Date.parse(launchStatus.nextAttemptAt)).toBeGreaterThan(Date.now())
  })

  it('persists LL2 data and serves it after a rate limit across restarts', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'll2-cache-'))
    const cachePath = path.join(directory, 'mission-data.sqlite')
    try {
      const successfulFetch = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify({ count: 127, results: [launch] }), { status: 200 }),
      )
      const firstApp = createApp({
        fetchImpl: successfulFetch,
        starlinkCachePath: null,
        ll2CachePath: cachePath,
      })
      await request(firstApp).get('/api/launches').expect(200)

      const database = new DatabaseSync(cachePath)
      database.exec('UPDATE api_cache SET fetched_at = 0')
      database.close()

      const limitedFetch = vi.fn<typeof fetch>().mockResolvedValue(
        new Response('Rate limit exceeded', { status: 429 }),
      )
      const restartedApp = createApp({
        fetchImpl: limitedFetch,
        starlinkCachePath: null,
        ll2CachePath: cachePath,
      })
      const response = await request(restartedApp).get('/api/launches').expect(200)

      expect(response.body).toMatchObject({
        stale: true,
        sampled: false,
        total: 127,
      })
      expect(response.body.results[0].id).toBe(TEST_LAUNCH_ID)
      expect(response.body.results[1].id).toBe('launch-1')
      expect(limitedFetch).toHaveBeenCalledOnce()
    } finally {
      await rm(directory, { recursive: true })
    }
  })

  it('normalizes Launch Library 2 events', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ count: 1, results: [event] }), { status: 200 }),
    )
    const app = createApp({ fetchImpl: fetchMock, starlinkCachePath: null, ll2CachePath: null })

    const response = await request(app).get('/api/events').expect(200)

    expect(response.body.results[0]).toMatchObject({
      name: 'Booster Static Fire',
      type: 'Static Fire',
      // 2.3.0 : mapping documenté depuis vid_urls[0]/info_urls[0]/image.
      videoUrl: 'https://example.com/watch',
      newsUrl: 'https://example.com/news',
      imageUrl: 'https://example.com/event.jpg',
    })
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      '/2.3.0/events/upcoming/',
    )
    expect(String(fetchMock.mock.calls[0][0])).toContain('mode=normal')
  })

  it('passes through an empty LL2 events response as a fresh empty', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ count: 0, results: [] }), { status: 200 }),
    )
    const app = createApp({ fetchImpl: fetchMock, starlinkCachePath: null, ll2CachePath: null })

    const response = await request(app).get('/api/events').expect(200)

    expect(response.body).toEqual({ total: 0, stale: false, sampled: false, results: [] })
    expect(String(fetchMock.mock.calls[0][0])).toContain('/2.3.0/events/upcoming/')
  })

  it('does not serve the dated bootstrap snapshot as upcoming on a 429 without cache', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('Rate limit exceeded', {
        status: 429,
        headers: { 'retry-after': '120' },
      }),
    )
    const app = createApp({ fetchImpl: fetchMock, starlinkCachePath: null, ll2CachePath: null })

    const response = await request(app).get('/api/events').expect(502)

    expect(response.body.results).toBeUndefined()
    expect(response.body.error.code).toBe('UPSTREAM_RESPONSE_ERROR')
  })

  it('propagates stale=true when an empty cached events response cannot be refreshed', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'll2-events-stale-'))
    const cachePath = path.join(directory, 'mission-data.sqlite')
    try {
      const elevenMinutesAgo = Date.now() - 11 * 60 * 1_000
      new DiskCache(cachePath).set('ll2:events', { count: 0, results: [] }, elevenMinutesAgo)
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response('upstream down', { status: 500 }),
      )
      const app = createApp({
        fetchImpl: fetchMock,
        starlinkCachePath: null,
        ll2CachePath: cachePath,
      })

      const response = await request(app).get('/api/events').expect(200)

      expect(response.body).toEqual({ total: 0, stale: true, sampled: false, results: [] })
      expect(fetchMock).toHaveBeenCalled()
    } finally {
      await rm(directory, { recursive: true })
    }
  })

  it('refreshes an empty cached events response after the short empty TTL', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'll2-events-empty-ttl-'))
    const cachePath = path.join(directory, 'mission-data.sqlite')
    try {
      // Deux minutes : frais sous le TTL plein (10 min), périmé sous le TTL du vide (60 s).
      const twoMinutesAgo = Date.now() - 2 * 60 * 1_000
      new DiskCache(cachePath).set('ll2:events', { count: 0, results: [] }, twoMinutesAgo)
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify({ count: 1, results: [event] }), { status: 200 }),
      )
      const app = createApp({
        fetchImpl: fetchMock,
        starlinkCachePath: null,
        ll2CachePath: cachePath,
      })

      const response = await request(app).get('/api/events').expect(200)

      expect(response.body.stale).toBe(false)
      expect(response.body.results).toHaveLength(1)
      expect(response.body.results[0].name).toBe('Booster Static Fire')
      expect(fetchMock).toHaveBeenCalled()
    } finally {
      await rm(directory, { recursive: true })
    }
  })

  it('returns rich mission detail for a safe launch UUID', async () => {
      const detail = {
        ...launch,
        id: '521f3a1c-f977-4306-9b7f-495858719adf',
        flightclub_url: 'https://flightclub.io/result',
        updates: [
          {
            comment: 'GO for launch.',
            info_url: 'https://example.com/update',
            created_on: '2026-08-28T14:50:00Z',
          },
        ],
        rocket: {
          configuration: {
            ...launch.rocket.configuration,
            description: 'Heavy-lift reusable vehicle.',
            reusable: true,
            length: 70,
            diameter: 12.2,
            launch_cost: 90000000,
            leo_capacity: 63800,
            gto_capacity: 26700,
            total_launch_count: 12,
            successful_launches: 12,
            info_url: 'https://example.com/rocket',
            wiki_url: 'https://example.com/wiki',
          },
          launcher_stage: [
            {
              type: 'Booster',
              reused: true,
              launcher_flight_number: 3,
              launcher: { serial_number: 'B1072', details: 'Flight proven.' },
              landing: {
                attempt: true,
                description: 'Return to launch site.',
                type: { name: 'Return to Launch Site', abbrev: 'RTLS' },
                landing_location: { name: 'Landing Zone 2' },
              },
            },
          ],
        },
        pad: {
          ...launch.pad,
          description: 'Historic launch complex.',
          wiki_url: 'https://example.com/pad',
          map_url: 'https://example.com/map',
        },
        info_urls: [
          {
            title: 'Official mission page',
            description: null,
            url: 'https://example.com/mission',
            source: 'spacex.com',
            type: { name: 'Official Page' },
            start_time: null,
          },
        ],
        vid_urls: [],
        timeline: [
          {
            type: { abbrev: 'Liftoff', description: 'First upward movement.' },
            relative_time: 'P0D',
          },
        ],
      }
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify(detail), { status: 200 }),
      )
      const app = createApp({ fetchImpl: fetchMock, starlinkCachePath: null, ll2CachePath: null })

      const response = await request(app)
        .get('/api/launches/521f3a1c-f977-4306-9b7f-495858719adf')
        .expect(200)

      expect(response.body.rocketDetails.leoCapacityKg).toBe(63800)
      expect(response.body.rocketDetails.launchCostUsd).toBe(90000000)
      expect(response.body.stages[0].serialNumber).toBe('B1072')
      expect(response.body.stages[0].landing.location).toBe('Landing Zone 2')
      expect(response.body.links[0].url).toBe('https://example.com/mission')
      expect(response.body.timeline[0].label).toBe('Liftoff')
      expect(String(fetchMock.mock.calls[0][0])).toContain(
        '/2.3.0/launches/521f3a1c-f977-4306-9b7f-495858719adf/',
      )
  })

  it('rejects unsafe mission detail identifiers without calling LL2', async () => {
      const fetchMock = vi.fn<typeof fetch>()
      const app = createApp({ fetchImpl: fetchMock, starlinkCachePath: null, ll2CachePath: null })

      await request(app).get('/api/launches/not-a-uuid').expect(400)
      expect(fetchMock).not.toHaveBeenCalled()
  })

  it('summarizes Space-Track orbital elements', async () => {
    const fetchMock = createSpaceTrackFetchMock(
      () => new Response(JSON.stringify(orbitalRecords), { status: 200 }),
    )
    const app = createApp({
      fetchImpl: fetchMock,
      starlinkCachePath: null,
      ll2CachePath: null,
      spacetrackCredentials,
    })

    const response = await request(app).get('/api/starlink').expect(200)

    expect(response.body.count).toBe(2)
    expect(response.body.averageInclination).toBeCloseTo(53.14845)
    expect(response.body.averageAltitudeKm).toBeGreaterThan(300)
    expect(response.body.satellites[0].noradId).toBe(44714)
    expect(response.body.positions).toHaveLength(2)
    expect(response.body.positions[0].latitude).toBeGreaterThanOrEqual(-90)
    expect(response.body.positions[0].latitude).toBeLessThanOrEqual(90)
    expect(response.body.positions[0].longitude).toBeGreaterThanOrEqual(-180)
    expect(response.body.positions[0].longitude).toBeLessThanOrEqual(180)
    expect(String(fetchMock.mock.calls[0][0])).toContain('space-track.org')
    expect(String(fetchMock.mock.calls[1][0])).toContain('space-track.org')
  })

  it('falls back to bootstrap data when Space-Track returns invalid JSON', async () => {
    const fetchMock = createSpaceTrackFetchMock(() => new Response('not json', { status: 200 }))
    const app = createApp({
      fetchImpl: fetchMock,
      starlinkCachePath: null,
      ll2CachePath: null,
      spacetrackCredentials,
    })

    const response = await request(app).get('/api/starlink').expect(200)

    expect(response.body).toMatchObject({ stale: true, sampled: true, count: 6 })
  })

  it('falls back to bootstrap data when Space-Track returns an unexpected shape', async () => {
    const fetchMock = createSpaceTrackFetchMock(
      () => new Response(JSON.stringify({ unexpected: true }), { status: 200 }),
    )
    const app = createApp({
      fetchImpl: fetchMock,
      starlinkCachePath: null,
      ll2CachePath: null,
      spacetrackCredentials,
    })

    const response = await request(app).get('/api/starlink').expect(200)

    expect(response.body).toMatchObject({ stale: true, sampled: true, count: 6 })
  })

  it('reuses a fresh persistent Space-Track cache without downloading again', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'starlink-cache-'))
    const cachePath = path.join(directory, 'mission-data.sqlite')
    try {
      new DiskCache(cachePath).set('spacetrack:starlink', orbitalRecords)
      const fetchMock = vi.fn<typeof fetch>()
      const app = createApp({
        fetchImpl: fetchMock,
        starlinkCachePath: cachePath,
        ll2CachePath: null,
        spacetrackCredentials,
      })

      const response = await request(app).get('/api/starlink').expect(200)

      expect(response.body.count).toBe(2)
      expect(response.body.stale).toBe(false)
      expect(fetchMock).not.toHaveBeenCalled()
    } finally {
      await rm(directory, { recursive: true })
    }
  })

  it('reports safe metadata for the shared cache database', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'cache-status-'))
    const cachePath = path.join(directory, 'mission-data.sqlite')
    try {
      const cache = new DiskCache(cachePath)
      cache.set('ll2:launches', { count: 127, results: [launch] })
      cache.set('spacetrack:starlink', orbitalRecords)
      cache.set(
        'll2:launch:521f3a1c-f977-4306-9b7f-495858719adf',
        { privatePayload: 'not returned' },
      )
      const app = createApp({
        fetchImpl: vi.fn<typeof fetch>(),
        ll2CachePath: cachePath,
      })

      const response = await request(app).get('/api/cache').expect(200)

      expect(response.body.missionDetailsStored).toBe(1)
      expect(response.body.sources).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: 'll2:launches',
            fresh: true,
          }),
          expect.objectContaining({
            key: 'spacetrack:starlink',
            fresh: true,
          }),
        ]),
      )
      expect(JSON.stringify(response.body)).not.toContain('privatePayload')
    } finally {
      await rm(directory, { recursive: true })
    }
  })

  it('reports the v2 payload-distribution entry in /api/cache after a successful refresh', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'cache-payload-v2-'))
    const cachePath = path.join(directory, 'mission-data.sqlite')
    try {
      // Ligne v1 orpheline du pré-#32 : présente en base mais plus jamais
      // écrite par le service — /api/cache ne doit jamais la rapporter.
      const orphanFetchedAt = Date.now() - 26 * 60 * 60 * 1_000
      new DiskCache(cachePath).set(
        'll2:payload-distribution',
        { orphan: true },
        orphanFetchedAt,
      )

      const payloadsPage = {
        count: 1,
        next: null,
        results: [
          {
            id: 1,
            type: { name: 'Communications Satellite' },
            operator: { name: 'SpaceX' },
            manufacturer: { name: 'SpaceX' },
          },
        ],
      }
      const flightsPage = {
        count: 1,
        next: null,
        results: [
          {
            payload: { id: 1 },
            destination: 'Low Earth Orbit',
            launch: { mission: { orbit: { name: 'LEO', abbrev: 'LEO' } } },
          },
        ],
      }
      const fetchMock = vi.fn<typeof fetch>(async (input) => {
        const url = String(input)
        if (url.includes('/payloads/')) {
          return new Response(JSON.stringify(payloadsPage), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        if (url.includes('/payload_flights/')) {
          return new Response(JSON.stringify(flightsPage), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        throw new Error(`Unexpected fetch: ${url}`)
      })
      const app = createApp({ fetchImpl: fetchMock, ll2CachePath: cachePath })

      const before = Date.now()
      const payload = await request(app)
        .get('/api/stats/payload-distribution')
        .expect(200)
      const after = Date.now()
      expect(payload.body).toMatchObject({
        fetchedCount: 1,
        orbitKnownCount: 1,
        stale: false,
        source: 'll2',
      })

      const cacheStatus = await request(app).get('/api/cache').expect(200)
      const source = cacheStatus.body.sources.find(
        (entry: { key: string }) => entry.key === PAYLOAD_DISTRIBUTION_CACHE_KEY,
      )

      expect(source).toBeTruthy()
      const fetchedAt = Date.parse(source.fetchedAt)
      expect(fetchedAt).toBeGreaterThanOrEqual(before)
      expect(fetchedAt).toBeLessThanOrEqual(after)
      expect(source.fresh).toBe(true)
      expect(Date.parse(source.refreshAfter)).toBe(fetchedAt + 6 * 60 * 60 * 1_000)
      expect(source.sizeBytes).toBeGreaterThan(0)
    } finally {
      await rm(directory, { recursive: true })
    }
  })

  it('rejects malformed upstream payloads', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ unexpected: true }), { status: 200 }),
    )
    const app = createApp({ fetchImpl: fetchMock, starlinkCachePath: null, ll2CachePath: null })

    const response = await request(app).get('/api/launches').expect(502)
    expect(response.body.error.code).toBe('UPSTREAM_INVALID_SHAPE')
  })

  it('serves the dated fallback for success rate when LL2 throttles (429)', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          detail: 'Request was throttled. Expected available in 600 seconds.',
        }),
        { status: 429, headers: { 'content-type': 'application/json' } },
      ),
    )
    const app = createApp({ fetchImpl: fetchMock, starlinkCachePath: null, ll2CachePath: null })

    const response = await request(app)
      .get('/api/stats/success-rate-by-rocket')
      .expect(200)
    expect(response.body).toMatchObject({
      windowYears: 5,
      stale: true,
      source: 'fallback',
    })
    expect(Array.isArray(response.body.rockets)).toBe(true)
    for (const rocket of response.body.rockets) {
      expect(Number.isFinite(rocket.successRate ?? 0)).toBe(true)
      expect(rocket.terminalLaunches).toBe(
        rocket.successfulLaunches + rocket.failedLaunches + rocket.partialLaunches,
      )
    }

    const cacheStatus = await request(app).get('/api/cache').expect(200)
    const source = cacheStatus.body.sources.find(
      (entry: { key: string }) => entry.key === 'll2:success-rate-by-rocket',
    )
    expect(source).toBeTruthy()
    expect(source.nextAttemptReason).toBe('LL2 rate-limit window')
    expect(Date.parse(source.nextAttemptAt)).toBeGreaterThan(Date.now())
  })

  it('backs off after a Space-Track cooldown response', async () => {
    const fetchMock = createSpaceTrackFetchMock(
      () => new Response('Download cooldown active', { status: 403 }),
    )
    const app = createApp({
      fetchImpl: fetchMock,
      starlinkCachePath: null,
      ll2CachePath: null,
      spacetrackCredentials,
    })

    const first = await request(app).get('/api/starlink').expect(200)
    const second = await request(app).get('/api/starlink').expect(200)

    expect(first.body).toMatchObject({ stale: true, sampled: true, count: 6 })
    expect(second.body).toMatchObject({ stale: true, sampled: true, count: 6 })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const cacheStatus = await request(app).get('/api/cache').expect(200)
    const starlinkStatus = cacheStatus.body.sources.find(
      (source: { key: string }) => source.key === 'spacetrack:starlink',
    )
    expect(starlinkStatus.nextAttemptReason).toBe('Space-Track cooldown')
    expect(Date.parse(starlinkStatus.nextAttemptAt)).toBeGreaterThan(Date.now())
  })

  it('serves a stale cached dataset when a refresh attempt fails', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'starlink-stale-cache-'))
    const cachePath = path.join(directory, 'mission-data.sqlite')
    try {
      const threeHoursAgo = Date.now() - 3 * 60 * 60 * 1_000
      new DiskCache(cachePath).set('spacetrack:starlink', orbitalRecords, threeHoursAgo)
      const fetchMock = createSpaceTrackFetchMock(
        () => new Response('Download cooldown active', { status: 403 }),
      )
      const app = createApp({
        fetchImpl: fetchMock,
        starlinkCachePath: cachePath,
        ll2CachePath: null,
        spacetrackCredentials,
      })

      const response = await request(app).get('/api/starlink').expect(200)

      expect(response.body).toMatchObject({ stale: true, sampled: false, count: 2 })
      expect(fetchMock).toHaveBeenCalledTimes(2)
    } finally {
      await rm(directory, { recursive: true })
    }
  })

  it('keeps serving the stale cache without retrying while a cooldown is active', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'starlink-stale-cooldown-'))
    const cachePath = path.join(directory, 'mission-data.sqlite')
    try {
      const threeHoursAgo = Date.now() - 3 * 60 * 60 * 1_000
      new DiskCache(cachePath).set('spacetrack:starlink', orbitalRecords, threeHoursAgo)
      const fetchMock = createSpaceTrackFetchMock(
        () => new Response('Download cooldown active', { status: 403 }),
      )
      const app = createApp({
        fetchImpl: fetchMock,
        starlinkCachePath: cachePath,
        ll2CachePath: null,
        spacetrackCredentials,
      })

      const first = await request(app).get('/api/starlink').expect(200)
      const second = await request(app).get('/api/starlink').expect(200)

      expect(first.body).toMatchObject({ stale: true, sampled: false, count: 2 })
      expect(second.body).toMatchObject({ stale: true, sampled: false, count: 2 })
      // The second request is blocked by the in-memory cooldown and must not
      // trigger another Space-Track login/query round trip.
      expect(fetchMock).toHaveBeenCalledTimes(2)
    } finally {
      await rm(directory, { recursive: true })
    }
  })
})

describe('/api/stats — roster des boosters sous rate limit LL2', () => {
  it('expose boosters.list quand /landings/ répond 429', async () => {
    const fixture = (name: string): unknown =>
      JSON.parse(
        readFileSync(path.resolve(process.cwd(), 'server/fixtures', name), 'utf8'),
      )
    const html = readFileSync(
      path.resolve(process.cwd(), 'server/fixtures/spacexnow-stats.html'),
      'utf8',
    )
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input)
      if (url === 'https://spacexnow.com/stats') {
        return new Response(html, { status: 200 })
      }
      if (url.includes('/landings/')) {
        return new Response('rate limited', { status: 429 })
      }
      if (url.includes('/launchers/')) {
        return new Response(
          JSON.stringify(
            fixture(
              url.includes('offset=100')
                ? 'll2-launchers-page2.json'
                : 'll2-launchers-page1.json',
            ),
          ),
          { status: 200 },
        )
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    const app = createApp({
      fetchImpl: fetchMock,
      starlinkCachePath: null,
      ll2CachePath: null,
    })

    const response = await request(app).get('/api/stats').expect(200)

    expect(response.body.boosters.list).toHaveLength(7)
    expect(response.body.boosters.list[0]).toEqual({
      serialNumber: 'B1067',
      type: 'Falcon 9 Block 5',
      flights: 37,
      landed: 36,
      attempted: 37,
      landingRate: 97.3,
      status: 'active',
      lastFlight: '2026-11-20T12:00:00Z',
    })
    // Les agrégats live restent ceux de spacexnow : invariants préservés.
    expect(response.body.boosters.totalAttempts).toBe(704)
    expect(
      fetchMock.mock.calls.filter((call) => String(call[0]).includes('/landings/')),
    ).toHaveLength(1)
  })
})
