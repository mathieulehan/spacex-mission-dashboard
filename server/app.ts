import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express, {
  type ErrorRequestHandler,
  type NextFunction,
  type Request,
  type Response,
} from 'express'
import helmet from 'helmet'
import { z, type ZodType } from 'zod'
import type { CacheStore } from './cache-store.js'
import { DiskCache } from './disk-cache.js'
import {
  LL2_BOOTSTRAP_LAUNCHES,
} from './ll2-bootstrap.js'
import {
  normalizeEvent,
  normalizeLaunch,
  normalizeLaunchDetail,
} from './normalize.js'
import {
  ll2EventsSchema,
  ll2LaunchDetailSchema,
  ll2LaunchesSchema,
} from './schemas.js'
import { StarlinkService, type SpaceTrackCredentials } from './starlink.js'
import { TursoCache } from './turso-cache.js'
import { UpstreamClient, UpstreamError } from './upstream.js'
import { StatsService } from './stats.js'
import { LL2BoosterService } from './ll2-booster-service.js'
import {
  PAYLOAD_DISTRIBUTION_CACHE_KEY,
  PayloadDistributionService,
} from './payload-distribution.js'
import { SuccessRateService } from './success-rate.js'
import { LL2_BASE_URL, ll2Headers } from './ll2-config.js'
import {
  TEST_LAUNCH_ID,
  setTestLaunchWindow,
  testLaunch,
  testLaunchDetail,
} from './test-launch.js'

const LL2_CACHE_TTL_MS = 10 * 60 * 1_000
/** TTL court pour une réponse vide (count===0) : un événement fraîchement créé
 * chez LL2 ne doit pas rester invisible pendant le TTL plein de 10 min. */
const LL2_EMPTY_CACHE_TTL_MS = 60 * 1_000
const LL2_RATE_LIMIT_FALLBACK_MS = 60 * 60 * 1_000

function hasZeroCount(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'count' in value &&
    (value as { count: unknown }).count === 0
  )
}

type AppOptions = {
  fetchImpl?: typeof fetch
  serveStatic?: boolean
  starlinkCachePath?: string | null
  ll2CachePath?: string | null
  spacetrackCredentials?: SpaceTrackCredentials | null
}

function route(
  handler: (request: Request, response: Response) => Promise<void>,
) {
  return (request: Request, response: Response, next: NextFunction) => {
    handler(request, response).catch(next)
  }
}

export function createApp(options: AppOptions = {}) {
  const app = express()
  const upstream = new UpstreamClient(options.fetchImpl, 30_000)
  const tursoUrl = process.env.TURSO_DATABASE_URL
  const tursoToken = process.env.TURSO_AUTH_TOKEN
  if (tursoUrl && !tursoToken) {
    throw new Error('TURSO_AUTH_TOKEN is required with TURSO_DATABASE_URL')
  }
  const ll2Cache: CacheStore =
    options.ll2CachePath !== undefined
      ? new DiskCache(options.ll2CachePath)
      : tursoUrl
        ? new TursoCache(tursoUrl, tursoToken)
        : new DiskCache(path.resolve('.cache/mission-data.sqlite'))
  const starlinkCache =
    options.starlinkCachePath === undefined
      ? ll2Cache
      : new DiskCache(options.starlinkCachePath)
  const spacetrackCredentials =
    options.spacetrackCredentials !== undefined
      ? options.spacetrackCredentials
      : process.env.SPACETRACK_IDENTITY && process.env.SPACETRACK_PASSWORD
        ? {
            identity: process.env.SPACETRACK_IDENTITY,
            password: process.env.SPACETRACK_PASSWORD,
          }
        : null
  const starlink = new StarlinkService(
    options.fetchImpl ?? fetch,
    starlinkCache,
    spacetrackCredentials,
  )
  const ll2BoosterService = new LL2BoosterService(
    options.fetchImpl ?? fetch,
    ll2Cache,
  )
  const statsService = new StatsService(
    options.fetchImpl ?? fetch,
    ll2Cache,
    ll2BoosterService,
  )
  const successRateService = new SuccessRateService(
    options.fetchImpl ?? fetch,
    ll2Cache,
  )
  const payloadDistributionService = new PayloadDistributionService(
    options.fetchImpl ?? fetch,
    ll2Cache,
  )
  const ll2RetryAt = new Map<string, number>()

  async function getLl2<T>(
    cacheKey: string,
    url: string,
    schema: ZodType<T>,
    options: { emptyTtlMs?: number } = {},
  ): Promise<{ value: T; stale: boolean }> {
    const cached = await ll2Cache.get(cacheKey, schema)
    const cachedTtlMs =
      cached && options.emptyTtlMs !== undefined && hasZeroCount(cached.value)
        ? options.emptyTtlMs
        : LL2_CACHE_TTL_MS
    if (cached && Date.now() - cached.fetchedAt < cachedTtlMs) {
      return { value: cached.value, stale: false }
    }
    const retryAt = ll2RetryAt.get(cacheKey)
    if (retryAt && retryAt > Date.now()) {
      if (cached) return { value: cached.value, stale: true }
      throw new UpstreamError(
        'The upstream service returned 429; waiting for its rate-limit window',
        502,
        'UPSTREAM_RATE_LIMITED',
        429,
        retryAt,
      )
    }

    try {
      const value = await upstream.get(
        url,
        schema,
        { headers: ll2Headers() },
        // Cache mémoire upstream : pour une route à TTL du vide court
        // (events), tout fetch y est mis en cache 60 s — pas seulement les
        // réponses vides. Impact quasi nul : le cache disque/Turso devant
        // (getLl2 ci-dessus) reste la source de fraîcheur à 10 min.
        (options.emptyTtlMs ?? LL2_CACHE_TTL_MS) / 1_000,
      )
      await ll2Cache.set(cacheKey, value)
      ll2RetryAt.delete(cacheKey)
      return { value, stale: false }
    } catch (error) {
      if (error instanceof UpstreamError && error.upstreamStatus === 429) {
        ll2RetryAt.set(
          cacheKey,
          error.retryAt ?? Date.now() + LL2_RATE_LIMIT_FALLBACK_MS,
        )
      }
      if (cached && error instanceof UpstreamError) {
        return { value: cached.value, stale: true }
      }
      throw error
    }
  }

  app.disable('x-powered-by')
  app.use(helmet({ contentSecurityPolicy: false }))
  app.use(express.json({ limit: '32kb' }))

  app.get('/api/health', (_request, response) => {
    response.json({ status: 'ok' })
  })

  app.get('/api/cache', route(async (_request, response) => {
    const metadata = await ll2Cache.metadata()
    const byKey = new Map(metadata.map((entry) => [entry.key, entry]))
    const sources = [
      { key: 'll2:launches', label: 'LL2 launches', ttlMs: LL2_CACHE_TTL_MS },
      { key: 'll2:events', label: 'LL2 events', ttlMs: LL2_CACHE_TTL_MS },
      {
        key: 'spacetrack:starlink',
        label: 'Space-Track Starlink',
        ttlMs: 2 * 60 * 60 * 1_000,
      },
      {
        key: 'll2:success-rate-by-rocket',
        label: 'LL2 success rate by rocket',
        ttlMs: 6 * 60 * 60 * 1_000,
      },
      {
        // Clé réelle du cache du service (constante partagée) : un littéral
        // dupliqué ici a désynchronisé le reporting lors du bump v1→v2 (#32).
        key: PAYLOAD_DISTRIBUTION_CACHE_KEY,
        label: 'LL2 payload distribution',
        ttlMs: 6 * 60 * 60 * 1_000,
      },
    ].map(({ key, label, ttlMs }) => {
      const entry = byKey.get(key)
      const providerRetryAt =
        key === 'spacetrack:starlink'
          ? starlink.getRetryAt()
          : key === 'll2:success-rate-by-rocket'
            ? successRateService.getRetryAt()
            : key === PAYLOAD_DISTRIBUTION_CACHE_KEY
              ? payloadDistributionService.getRetryAt()
              : ll2RetryAt.get(key) ?? null
      const refreshAt = entry ? entry.fetchedAt + ttlMs : Date.now()
      const nextAttemptAt =
        providerRetryAt && providerRetryAt > Date.now()
          ? providerRetryAt
          : refreshAt
      return {
        key,
        label,
        fetchedAt: entry ? new Date(entry.fetchedAt).toISOString() : null,
        refreshAfter: entry
          ? new Date(entry.fetchedAt + ttlMs).toISOString()
          : null,
        sizeBytes: entry?.sizeBytes ?? 0,
        fresh: Boolean(entry && Date.now() - entry.fetchedAt < ttlMs),
        nextAttemptAt: new Date(nextAttemptAt).toISOString(),
        nextAttemptReason:
          providerRetryAt && providerRetryAt > Date.now()
            ? key === 'spacetrack:starlink'
              ? 'Space-Track cooldown'
              : 'LL2 rate-limit window'
            : entry
              ? 'Cache freshness window'
              : 'Next dashboard request',
      }
    })

    response.json({
      sources,
      missionDetailsStored: metadata.filter((entry) =>
        entry.key.startsWith('ll2:launch:'),
      ).length,
    })
  }))

  app.get(
    '/api/launches',
    route(async (_request, response) => {
      // LL2 2.3.0 : `/launch/upcoming/` -> `/launches/upcoming/`, mode explicite.
      const url = new URL(`${LL2_BASE_URL}/launches/upcoming/`)
      url.search = new URLSearchParams({
        search: 'SpaceX',
        limit: '6',
        ordering: 'net',
        mode: 'normal',
      }).toString()
      try {
        const launches = await getLl2(
          'll2:launches',
          url.toString(),
          ll2LaunchesSchema,
        )
        const realResults = launches.value.results.map(normalizeLaunch)
        // Aligne le lancement fictif sur le vrai prochain lancement (une
        // heure avant) pour qu'il reste cohérent en tête de fil.
        setTestLaunchWindow(realResults[0]?.net)
        response.json({
          total: launches.value.count,
          stale: launches.stale,
          sampled: false,
          // Le lancement fictif « test Line » reste visible en haut du fil
          // d'accueil, devant les lancements réels de Launch Library 2.
          results: [testLaunch(), ...realResults],
        })
      } catch (error) {
        if (error instanceof UpstreamError && error.upstreamStatus === 429) {
          response.json(LL2_BOOTSTRAP_LAUNCHES)
          return
        }
        throw error
      }
    }),
  )

  app.get(
    '/api/launches/:id',
    route(async (request, response) => {
      const id = z.string().uuid().parse(request.params.id)
      if (id === TEST_LAUNCH_ID) {
        response.json({ ...testLaunchDetail(), stale: false })
        return
      }
      const detail = await getLl2(
        `ll2:launch:${id}`,
        // LL2 2.3.0 : `/launch/{id}/` -> `/launches/{id}/` (detailed d'office).
        `${LL2_BASE_URL}/launches/${id}/`,
        ll2LaunchDetailSchema,
      )
      response.json({
        ...normalizeLaunchDetail(detail.value),
        stale: detail.stale,
      })
    }),
  )

  app.get(
    '/api/events',
    route(async (_request, response) => {
      // LL2 2.3.0 : `/event/upcoming/` -> `/events/upcoming/`.
      // `mode=normal` explicite : `last_updated` n'existe pas en mode list.
      const url = new URL(`${LL2_BASE_URL}/events/upcoming/`)
      url.search = new URLSearchParams({
        search: 'SpaceX',
        limit: '4',
        ordering: 'date',
        mode: 'normal',
      }).toString()
      // Sans cache, un 429 (ou tout échec amont) remonte en erreur (502) :
      // le snapshot bootstrap daté ne doit jamais être servi comme « à venir ».
      const events = await getLl2(
        'll2:events',
        url.toString(),
        ll2EventsSchema,
        { emptyTtlMs: LL2_EMPTY_CACHE_TTL_MS },
      )
      response.json({
        total: events.value.count,
        stale: events.stale,
        sampled: false,
        results: events.value.results.map(normalizeEvent),
      })
    }),
  )

  app.get(
    '/api/starlink',
    route(async (_request, response) => {
      response.json(await starlink.getSummary())
    }),
  )

  app.get(
    '/api/stats',
    route(async (_request, response) => {
      const stats = await statsService.getStats()
      response.json({ ...stats.value, stale: stats.stale })
    }),
  )

  app.get(
    '/api/stats/success-rate-by-rocket',
    route(async (_request, response) => {
      const result = await successRateService.getSuccessRateByRocket()
      response.json(result.value)
    }),
  )

  app.get(
    '/api/stats/payload-distribution',
    route(async (_request, response) => {
      const result = await payloadDistributionService.getPayloadDistribution()
      response.json(result.value)
    }),
  )

  const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
    void _next
    if (error instanceof z.ZodError) {
      response.status(400).json({
        error: { code: 'INVALID_REQUEST', message: 'The request is invalid' },
      })
      return
    }
    if (error instanceof UpstreamError) {
      response.status(error.status).json({
        error: { code: error.code, message: error.message },
      })
      return
    }
    console.error(error)
    response.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' },
    })
  }

  app.use(errorHandler)

  if (options.serveStatic) {
    const currentDirectory = path.dirname(fileURLToPath(import.meta.url))
    const clientDirectory = path.resolve(currentDirectory, '../dist')
    app.use(express.static(clientDirectory))
    app.get('/{*path}', (_request, response) => {
      response.sendFile(path.join(clientDirectory, 'index.html'))
    })
  }

  return app
}
