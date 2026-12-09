import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { Badge, Countdown, ErrorState, ExternalLink, Loading, SectionHeading } from './components'
import { StatsDashboard } from './StatsDashboard'
import MobileNav from './MobileNav'
import { BoostersSection } from './BoostersSection'
import { missionApi } from './api'
import { isFreshEmptyEvents, useEventsQuery } from './eventsQuery'
import { launchCalendarHref } from './calendar'
import { LanguageToggle } from './i18n/LocaleProvider'
import { useLocale } from './i18n/localeContext'
import type { TKey } from './i18n/fr'
import type { Events, Launch, LaunchDetail, SpaceEvent, StarlinkSummary } from './types'
import './styles.css'

const queryDefaults = { retry: 1, refetchOnWindowFocus: false }
const EarthGlobe = lazy(async () => {
  const module = await import('./EarthGlobe')
  return { default: module.EarthGlobe }
})

function statusTone(status: string) {
  const value = status.toLowerCase()
  if (value.includes('hold') || value.includes('fail')) return 'warning' as const
  if (value.includes('go') || value.includes('success')) return 'go' as const
  return 'neutral' as const
}

function DetailButton({
  launch,
  children,
  onSelect,
}: {
  launch: Launch
  children: string
  onSelect: (launch: Launch) => void
}) {
  return (
    <button className="detail-button" type="button" onClick={() => onSelect(launch)}>
      {children} <span aria-hidden="true">→</span>
    </button>
  )
}

function CalendarLink({ launch }: { launch: Launch }) {
  const { t, locale } = useLocale()
  const href = launchCalendarHref(launch, locale)
  if (!href) return null
  const filename = `${(launch.missionName ?? launch.name)
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase() || 'launch'}.ics`

  return (
    <a
      className="calendar-link"
      href={href}
      download={filename}
      aria-label={t('calendar.addAria', { name: launch.missionName ?? launch.name })}
    >
      {t('calendar.addToCalendar')} <span aria-hidden="true">＋</span>
    </a>
  )
}

function MissionHero({
  launch,
  onSelect,
}: {
  launch: Launch
  onSelect: (launch: Launch) => void
}) {
  const { t, formatDate, formatPercent } = useLocale()
  return (
    <article className="mission-hero">
      <div className="mission-hero__image">
        {launch.imageUrl ? <img src={launch.imageUrl} alt="" /> : <div />}
        <div className="mission-hero__shade" />
      </div>
      <div className="mission-hero__content">
        <div className="badge-row">
          <Badge tone={statusTone(launch.status.name)}>{launch.status.name}</Badge>
          {launch.webcastLive && <Badge tone="live">{t('hero.webcastLive')}</Badge>}
        </div>
        <p className="eyebrow">{t('hero.nextMission')}</p>
        <h1>{launch.missionName ?? launch.name}</h1>
        <p className="hero-vehicle">{launch.rocket} / {launch.orbit ?? t('hero.trajectoryPending')}</p>
        <Countdown target={launch.net} />
        <div className="hero-meta">
          <div><span>{t('hero.target')}</span><strong>{formatDate(launch.net, launch.precision.name)}</strong></div>
          <div><span>{t('hero.launchSite')}</span><strong>{launch.location ?? launch.pad ?? t('common.pending')}</strong></div>
          <div><span>{t('hero.weather')}</span><strong>{launch.probability === null ? t('common.pending') : t('hero.percentFavorable', { percent: formatPercent(launch.probability, 0) })}</strong></div>
        </div>
        <p className="hero-description">{launch.missionDescription ?? launch.status.description}</p>
        <div className="mission-actions">
          <DetailButton launch={launch} onSelect={onSelect}>{t('hero.missionDetails')}</DetailButton>
          <CalendarLink launch={launch} />
        </div>
      </div>
    </article>
  )
}

function MissionCard({
  launch,
  index,
  onSelect,
}: {
  launch: Launch
  index: number
  onSelect: (launch: Launch) => void
}) {
  const { t, formatDate, formatRelative } = useLocale()
  return (
    <article className="mission-card">
      <div className="mission-card__image">
        {launch.imageUrl && <img src={launch.imageUrl} alt="" loading="lazy" />}
        <span>{String(index + 1).padStart(2, '0')}</span>
      </div>
      <div className="mission-card__body">
        <div className="badge-row">
          <Badge tone={statusTone(launch.status.name)}>{launch.status.abbrev}</Badge>
          <span className="updated">{t('hero.updated', { time: formatRelative(launch.lastUpdated) })}</span>
        </div>
        <h3>{launch.missionName ?? launch.name}</h3>
        <p>{launch.rocket} · {launch.orbitAbbrev ?? t('hero.orbitTbd')}</p>
        <dl>
          <div><dt>{t('hero.target')}</dt><dd>{formatDate(launch.net, launch.precision.name)}</dd></div>
          <div><dt>{t('hero.site')}</dt><dd>{launch.pad ?? t('common.pending')}</dd></div>
        </dl>
        <div className="mission-actions">
          <DetailButton launch={launch} onSelect={onSelect}>{t('manifest.viewMission')}</DetailButton>
          <CalendarLink launch={launch} />
        </div>
      </div>
    </article>
  )
}

function LaunchesSection() {
  const { t, formatNumber } = useLocale()
  const [selected, setSelected] = useState<Launch | null>(null)
  const [search, setSearch] = useState('')
  const [rocket, setRocket] = useState('all')
  const launches = useQuery({
    queryKey: ['launches'],
    queryFn: missionApi.launches,
    staleTime: 600_000,
    ...queryDefaults,
  })
  const searchValue = useMemo(
    () => search.trim().toLowerCase(),
    [search],
  )
  const rockets = useMemo(
    () =>
      Array.from(
        new Set(launches.data?.results.map((launch) => launch.rocket) ?? []),
      ).sort(),
    [launches.data?.results],
  )
  const filteredLaunches = useMemo(
    () =>
      launches.data?.results.filter((launch) => {
        const searchable = [
          launch.name,
          launch.missionName,
          launch.rocket,
          launch.location,
          launch.orbit,
          launch.status.name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        return (
          (!searchValue || searchable.includes(searchValue)) &&
          (rocket === 'all' || launch.rocket === rocket)
        )
      }) ?? [],
    [launches.data?.results, searchValue, rocket],
  )
  const manifestLaunches = useMemo(
    () =>
      searchValue || rocket !== 'all' ? filteredLaunches : filteredLaunches.slice(1),
    [filteredLaunches, searchValue, rocket],
  )

  return (
    <>
      <section className="hero-section" id="top">
        {launches.isPending ? <Loading count={1} /> : launches.isError ? (
          <ErrorState message={t('common.errorGeneric')} retry={launches.refetch} />
        ) : launches.data.results[0] ? (
          <MissionHero launch={launches.data.results[0]} onSelect={setSelected} />
        ) : <div className="empty">{t('manifest.emptyUpcoming')}</div>}
      </section>
      <section className="section" id="manifest">
        <SectionHeading
          index="01"
          eyebrow={t('manifest.eyebrow')}
          title={t('manifest.title')}
          description={
            launches.data?.sampled
              ? t('manifest.descSnapshot', { count: formatNumber(launches.data.results.length) })
              : t('manifest.descLive', { count: launches.data?.total ?? 0 })
          }
        />
        {launches.isPending ? <Loading count={3} /> : launches.isError ? (
          <ErrorState message={t('common.errorGeneric')} retry={launches.refetch} />
        ) : (
          <>
            {launches.data.stale && (
              <p className="sample-notice">
                {launches.data.sampled
                  ? t('manifest.snapshotNotice')
                  : t('manifest.staleNotice')}
              </p>
            )}
            <div className="filter-bar" aria-label={t('manifest.filtersAria')}>
              <label>
                <span>{t('manifest.searchLabel')}</span>
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={t('manifest.searchPlaceholder')}
                />
              </label>
              <label>
                <span>{t('manifest.rocketLabel')}</span>
                <select value={rocket} onChange={(event) => setRocket(event.target.value)}>
                  <option value="all">{t('manifest.allRockets')}</option>
                  {rockets.map((name) => <option value={name} key={name}>{name}</option>)}
                </select>
              </label>
              <span className="filter-count">{t('common.shown', { count: manifestLaunches.length })}</span>
            </div>
            {manifestLaunches.length ? <div className="mission-grid">
              {manifestLaunches.map((launch) => (
                <MissionCard
                  launch={launch}
                  index={launches.data.results.indexOf(launch)}
                  onSelect={setSelected}
                  key={launch.id}
                />
              ))}
            </div> : <div className="empty">{t('manifest.noMatch')}</div>}
          </>
        )}
      </section>
      {selected && (
        <MissionDetailPanel launch={selected} onClose={() => setSelected(null)} />
      )}
    </>
  )
}

function MissionDetailContent({ detail }: { detail: LaunchDetail }) {
  const { t, formatDate, formatNumber, formatPercent, formatMoney, formatRelative } = useLocale()
  const usefulTimeline = detail.timeline.filter((_item, index, values) => {
    if (values.length <= 10) return true
    return index === 0 || index === values.length - 1 || index % 3 === 0
  })

  return (
    <>
      <div className="detail-hero">
        {detail.imageUrl && <img src={detail.imageUrl} alt="" />}
        <div>
          <div className="badge-row">
            <Badge tone={statusTone(detail.status.name)}>{detail.status.name}</Badge>
            <Badge>{t('detail.precision', { precision: detail.precision.name })}</Badge>
            {detail.stale && <Badge tone="warning">{t('detail.savedData')}</Badge>}
          </div>
          <p className="eyebrow">{detail.rocket} / {detail.orbit ?? t('detail.orbitPending')}</p>
          <h2 id="mission-detail-title">{detail.missionName ?? detail.name}</h2>
          <p>{detail.missionDescription ?? detail.status.description}</p>
        </div>
      </div>

      <dl className="detail-metrics">
        <div><dt>{t('detail.launchTarget')}</dt><dd>{formatDate(detail.net, detail.precision.name)}</dd></div>
        <div><dt>{t('detail.window')}</dt><dd>{formatDate(detail.windowStart, detail.precision.name)} – {formatDate(detail.windowEnd, detail.precision.name)}</dd></div>
        <div><dt>{t('detail.pad')}</dt><dd>{detail.pad ?? t('common.pending')}<small>{detail.location}</small></dd></div>
        <div><dt>{t('detail.weather')}</dt><dd>{detail.probability === null ? t('common.pending') : t('hero.percentFavorable', { percent: formatPercent(detail.probability, 0) })}<small>{detail.weatherConcerns}</small></dd></div>
      </dl>

      <div className="detail-columns">
        <section>
          <p className="panel-label">{t('detail.launchVehicle')}</p>
          <h3>{detail.rocket}</h3>
          <p>{detail.rocketDetails.description ?? t('detail.vehicleNotPublished')}</p>
          <dl className="vehicle-specs">
            <div><dt>{t('detail.reusable')}</dt><dd>{detail.rocketDetails.reusable === null ? t('common.unknown') : detail.rocketDetails.reusable ? t('common.yes') : t('common.no')}</dd></div>
            <div><dt>{t('detail.height')}</dt><dd>{detail.rocketDetails.lengthMeters ? `${formatNumber(detail.rocketDetails.lengthMeters)} m` : t('common.na')}</dd></div>
            <div><dt>{t('detail.leoCapacity')}</dt><dd>{detail.rocketDetails.leoCapacityKg ? `${formatNumber(detail.rocketDetails.leoCapacityKg)} kg` : t('common.na')}</dd></div>
            <div><dt>{t('detail.launchCost')}</dt><dd>{formatMoney(detail.rocketDetails.launchCostUsd)}</dd></div>
          </dl>
        </section>
        <section>
          <p className="panel-label">{t('detail.assignedStages')}</p>
          <div className="stage-list">
            {detail.stages.length ? detail.stages.map((stage, index) => (
              <article key={`${stage.type}-${index}`}>
                <div><strong>{stage.serialNumber}</strong><span>{stage.type}{stage.flightNumber ? ` · ${t('detail.flightNumber', { number: formatNumber(stage.flightNumber) })}` : ''}</span></div>
                <Badge tone={stage.reused ? 'go' : 'neutral'}>{stage.reused ? t('detail.flightProven') : t('detail.newUnknown')}</Badge>
                <p>{stage.landing?.description ?? stage.details ?? t('detail.noRecoveryDetails')}</p>
              </article>
            )) : <p className="detail-muted">{t('detail.stagesPending')}</p>}
          </div>
        </section>
      </div>

      {usefulTimeline.length > 0 && (
        <section className="timeline-section">
          <p className="panel-label">{t('detail.flightTimeline')}</p>
          <div className="timeline-list">
            {usefulTimeline.map((item, index) => (
              <article key={`${item.relativeTime}-${index}`}>
                <time>{item.relativeTime}</time>
                <div><strong>{item.label}</strong><span>{item.description}</span></div>
              </article>
            ))}
          </div>
        </section>
      )}

      <div className="detail-columns detail-links">
        <section>
          <p className="panel-label">{t('detail.watchRead')}</p>
          {[...detail.videos, ...detail.links].slice(0, 6).map((link) => (
            <a href={link.url} target="_blank" rel="noreferrer" key={link.url}>
              <div><strong>{link.title}</strong><span>{link.type} · {link.source}</span></div>
              <span aria-hidden="true">↗</span>
            </a>
          ))}
          {detail.videos.length + detail.links.length === 0 && <p className="detail-muted">{t('detail.noMediaLinks')}</p>}
        </section>
        <section>
          <p className="panel-label">{t('detail.latestUpdates')}</p>
          {detail.updates.slice(0, 4).map((update) => (
            <article className="update-row" key={`${update.createdAt}-${update.comment}`}>
              <time>{formatRelative(update.createdAt)}</time>
              {update.url ? <a href={update.url} target="_blank" rel="noreferrer">{update.comment} ↗</a> : <span>{update.comment}</span>}
            </article>
          ))}
        </section>
      </div>

      <div className="detail-footer-links">
        <CalendarLink launch={detail} />
        {detail.flightClubUrl && <ExternalLink href={detail.flightClubUrl}>{t('detail.flightClub')}</ExternalLink>}
        {detail.padDetails?.mapUrl && <ExternalLink href={detail.padDetails.mapUrl}>{t('detail.launchSiteMap')}</ExternalLink>}
        <ExternalLink href={detail.sourceUrl}>{t('detail.rawLl2')}</ExternalLink>
      </div>
    </>
  )
}

function MissionDetailPanel({ launch, onClose }: { launch: Launch; onClose: () => void }) {
  const { t } = useLocale()
  const detail = useQuery({ queryKey: ['launch', launch.id], queryFn: () => missionApi.launch(launch.id), staleTime: 600_000, retry: 1 })
  const labelledById = detail.isPending || detail.isError ? 'mission-summary-title' : 'mission-detail-title'

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKeyDown)
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener('keydown', onKeyDown) }
  }, [onClose])

  return (
    <div className="detail-backdrop" onMouseDown={onClose}>
      <div
        className="detail-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledById}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button className="detail-close" type="button" onClick={onClose} aria-label={t('detail.closeAria')}>×</button>
        {detail.isPending ? (
          <>
            <MissionSummary launch={launch} />
            <Loading count={2} />
          </>
        ) : detail.isError ? (
          <>
            <MissionSummary launch={launch} />
            <div className="detail-enrichment-error">
              <strong>{t('detail.enrichmentErrorTitle')}</strong>
              <p>{t('common.errorGeneric')}</p>
              <button type="button" onClick={() => detail.refetch()}>{t('detail.retryEnrichment')}</button>
            </div>
          </>
        ) : <MissionDetailContent detail={detail.data} />}
      </div>
    </div>
  )
}

function MissionSummary({ launch }: { launch: Launch }) {
  const { t, formatDate, formatPercent } = useLocale()
  return (
    <>
      <div className="detail-hero detail-hero--summary">
        {launch.imageUrl && <img src={launch.imageUrl} alt="" />}
        <div>
          <div className="badge-row">
            <Badge tone={statusTone(launch.status.name)}>{launch.status.name}</Badge>
            <Badge>{t('detail.precision', { precision: launch.precision.name })}</Badge>
          </div>
          <p className="eyebrow">{launch.rocket} / {launch.orbit ?? t('detail.orbitPending')}</p>
          <h2 id="mission-summary-title">{launch.missionName ?? launch.name}</h2>
          <p>{launch.missionDescription ?? launch.status.description}</p>
        </div>
      </div>
      <dl className="detail-metrics">
        <div><dt>{t('detail.launchTarget')}</dt><dd>{formatDate(launch.net, launch.precision.name)}</dd></div>
        <div><dt>{t('detail.window')}</dt><dd>{formatDate(launch.windowStart, launch.precision.name)} – {formatDate(launch.windowEnd, launch.precision.name)}</dd></div>
        <div><dt>{t('detail.pad')}</dt><dd>{launch.pad ?? t('common.pending')}<small>{launch.location}</small></dd></div>
        <div><dt>{t('detail.weather')}</dt><dd>{launch.probability === null ? t('common.pending') : t('hero.percentFavorable', { percent: formatPercent(launch.probability, 0) })}<small>{launch.weatherConcerns}</small></dd></div>
      </dl>
    </>
  )
}

function EventCard({ event }: { event: SpaceEvent }) {
  const { t, formatDate } = useLocale()
  return (
    <article className="event-card">
      <div>
        <Badge tone={event.webcastLive ? 'live' : 'neutral'}>{event.type}</Badge>
        <span className="event-date">{formatDate(event.date, event.precision)}</span>
      </div>
      <h3>{event.name}</h3>
      <p>{event.description ?? t('events.noDetails')}</p>
      <div className="event-footer">
        <span>{event.location ?? t('events.locationPending')}</span>
        <div className="link-row event-actions">
          {event.videoUrl ? (
            <ExternalLink href={event.videoUrl}>{t('events.watch')}</ExternalLink>
          ) : (
            <span className="event-action--disabled" aria-label={t('events.watchUnavailable')}>
              {t('events.watchUnavailable')}
            </span>
          )}
          <ExternalLink href={event.sourceUrl}>{t('events.details')}</ExternalLink>
        </div>
      </div>
    </article>
  )
}

function EventsSection({ events }: { events: UseQueryResult<Events, Error> }) {
  const { t } = useLocale()
  const [search, setSearch] = useState('')
  const [eventType, setEventType] = useState('all')
  const searchValue = useMemo(
    () => search.trim().toLowerCase(),
    [search],
  )
  const eventTypes = useMemo(
    () =>
      Array.from(
        new Set(events.data?.results.map((event) => event.type) ?? []),
      ).sort(),
    [events.data?.results],
  )
  const filteredEvents = useMemo(
    () =>
      events.data?.results.filter((event) => {
        const searchable = [
          event.name,
          event.description,
          event.location,
          event.type,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        return (
          (!searchValue || searchable.includes(searchValue)) &&
          (eventType === 'all' || event.type === eventType)
        )
      }) ?? [],
    [events.data?.results, searchValue, eventType],
  )
  // Vide frais avéré uniquement : la section disparaît entièrement (aucune
  // ancre morte côté nav — voir MissionApp/MobileNav). Les hooks ci-dessus
  // ont déjà tourné. Pending/erreur/stale/sampled restent visibles.
  if (!events.isPending && !events.isError && isFreshEmptyEvents(events.data)) {
    return null
  }
  return (
    <section className="section" id="events">
      <SectionHeading index="02" eyebrow={t('events.eyebrow')} title={t('events.title')} description={t('events.description')} />
      {events.isPending ? <Loading count={2} /> : events.isError ? (
        <ErrorState message={t('common.errorGeneric')} retry={events.refetch} />
      ) : (
        <>
          {(events.data.stale || events.data.sampled) && (
            <p className="sample-notice">
              {events.data.sampled
                ? t('events.snapshotNotice')
                : t('events.staleNotice')}
            </p>
          )}
          {events.data.results.length ? (
            <>
              <div className="filter-bar" aria-label={t('events.filtersAria')}>
                <label>
                  <span>{t('events.searchLabel')}</span>
                  <input
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={t('events.searchPlaceholder')}
                  />
                </label>
                <label>
                  <span>{t('events.typeLabel')}</span>
                  <select value={eventType} onChange={(event) => setEventType(event.target.value)}>
                    <option value="all">{t('events.allTypes')}</option>
                    {eventTypes.map((type) => <option value={type} key={type}>{type}</option>)}
                  </select>
                </label>
                <span className="filter-count">{t('common.shown', { count: filteredEvents.length })}</span>
              </div>
              {filteredEvents.length ? (
                <div className="event-grid">{filteredEvents.map((event) => <EventCard event={event} key={event.id} />)}</div>
              ) : <div className="empty">{t('events.noMatch')}</div>}
            </>
          ) : (
            <div className="events-stale-empty">
              <div className="empty">{t('events.staleEmpty')}</div>
              <button type="button" onClick={() => void events.refetch()}>
                {t('common.retry')}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}

function inclinationColor(inclination: number): string {
  const clamped = Math.min(Math.max(inclination, 0), 180)
  // 53° family (Starlink shells) → blue; 97.6° family (polar shells) → amber; else neutral
  if (Math.abs(clamped - 53) <= 6) return 'var(--blue)'
  if (Math.abs(clamped - 97.6) <= 6) return 'var(--amber)'
  return '#8b96a6'
}

function orbitStatus(altitudeKm: number): { labelKey: TKey; tone: 'go' | 'warning' | 'neutral' } {
  if (altitudeKm < 400) return { labelKey: 'starlink.statusRaising', tone: 'warning' }
  if (altitudeKm >= 500 && altitudeKm <= 600) return { labelKey: 'starlink.statusOperational', tone: 'go' }
  return { labelKey: 'starlink.statusOther', tone: 'neutral' }
}

function OrbitPlot({ data }: { data: StarlinkSummary }) {
  const { t, formatNumber } = useLocale()
  const yTicks = [0, 30, 60, 90]
  const xTicks = [0, 90, 180, 270, 360]
  return (
    <div className="orbit-plot">
      <div className="orbit-plot__grid" />
      {/* Y-axis ticks */}
      {yTicks.map((v) => (
        <div key={`y-${v}`} className="orbit-tick orbit-tick--y" style={{ bottom: `${v}%` }}>
          <span className="orbit-tick__line" />
          <span className="orbit-tick__label">{v}°</span>
        </div>
      ))}
      {/* X-axis ticks */}
      {xTicks.map((v) => (
        <div key={`x-${v}`} className="orbit-tick orbit-tick--x" style={{ left: `${(v / 360) * 100}%` }}>
          <span className="orbit-tick__line" />
          <span className="orbit-tick__label">{v}°</span>
        </div>
      ))}
      {/* Data points */}
      {data.plot.map((point) => (
        <i
          key={point.id}
          className="orbit-dot"
          title={t('starlink.pointTitle', {
            name: point.name,
            altitude: formatNumber(Math.round(point.altitudeKm ?? 0)),
            inclination: formatNumber(point.inclination, 1),
          })}
          style={{
            left: `${(point.raan / 360) * 100}%`,
            top: `${100 - (Math.min(point.inclination, 100) / 100) * 100}%`,
            opacity: 0.35 + (point.anomaly / 360) * 0.65,
            background: inclinationColor(point.inclination),
          }}
        />
      ))}
      {/* Axis labels */}
      <span className="axis-label axis-label--x" title={t('starlink.axisRaanTitle')}>{t('starlink.axisRaan')}</span>
      <span className="axis-label axis-label--y" title={t('starlink.axisInclinationTitle')}>{t('starlink.axisInclination')}</span>
      {/* Legend */}
      <div className="orbit-legend">
        <div className="orbit-legend__row">
          <span className="orbit-legend__dot" style={{ background: 'var(--blue)' }} />
          <span>{t('starlink.legend53')}</span>
        </div>
        <div className="orbit-legend__row">
          <span className="orbit-legend__dot" style={{ background: 'var(--amber)' }} />
          <span>{t('starlink.legendPolar')}</span>
        </div>
        <div className="orbit-legend__row">
          <span className="orbit-legend__dot" style={{ background: '#8b96a6' }} />
          <span>{t('starlink.legendOther')}</span>
        </div>
        <div className="orbit-legend__row orbit-legend__row--muted">
          <span className="orbit-legend__opacity" />
          <span>{t('starlink.legendDarker')}</span>
        </div>
      </div>
    </div>
  )
}

function StarlinkSection() {
  const { t, formatDate, formatNumber, formatRelative } = useLocale()
  const starlink = useQuery({
    queryKey: ['starlink'],
    queryFn: missionApi.starlink,
    staleTime: 7_200_000,
    ...queryDefaults,
  })
  return (
    <section className="section" id="starlink">
      <SectionHeading index="03" eyebrow={t('starlink.eyebrow')} title={t('starlink.title')} description={t('starlink.description')} />
      {starlink.isPending ? <Loading count={3} /> : starlink.isError ? (
        <ErrorState message={t('common.errorGeneric')} retry={starlink.refetch} />
      ) : (
        <>
          <div className="starlink-status">
            <div className="starlink-timestamp">
              <span className="starlink-timestamp__label">{t('starlink.lastUpdated')}</span>
              <time className="starlink-timestamp__value" dateTime={starlink.data.fetchedAt}>
                {formatDate(starlink.data.fetchedAt, 'short')}
              </time>
            </div>
            <div className="starlink-status__right">
              <Badge tone={starlink.data.stale ? 'warning' : 'go'}>
                {starlink.data.sampled
                  ? t('starlink.badgeSampled')
                  : starlink.data.stale
                    ? t('starlink.badgeCached')
                    : t('starlink.badgeCurrent')}
              </Badge>
              <span>{t('starlink.fetchedAgo', { time: formatRelative(starlink.data.fetchedAt) })}</span>
            </div>
          </div>
          {starlink.data.sampled && (
            <p className="sample-notice">
              {t('starlink.sampleNotice', { count: formatNumber(starlink.data.count) })}
            </p>
          )}
          <div className="orbital-metrics">
            <div><span title={t('starlink.trackedObjectsTitle')}>{t('starlink.trackedObjects')}</span><strong>{formatNumber(starlink.data.count)}</strong></div>
            <div><span title={t('starlink.meanAltitudeTitle')}>{t('starlink.meanAltitude')}</span><strong>{formatNumber(starlink.data.averageAltitudeKm)} <small>km</small></strong></div>
            <div><span title={t('starlink.meanInclinationTitle')}>{t('starlink.meanInclination')}</span><strong>{formatNumber(starlink.data.averageInclination, 1)}<small>°</small></strong></div>
            <div><span title={t('starlink.meanPeriodTitle')}>{t('starlink.meanPeriod')}</span><strong>{formatNumber(starlink.data.averagePeriodMinutes, 1)} <small>min</small></strong></div>
          </div>
          <div className="position-panel">
            <div title={t('starlink.positionTooltip')}>
              <p className="panel-label">{t('starlink.positionLabel')}</p>
              <p>{t('starlink.positionText', { date: formatDate(starlink.data.calculatedAt) })}</p>
            </div>
            <Suspense fallback={<div className="earth-globe earth-globe--loading">{t('starlink.globePreparing')}</div>}>
              <EarthGlobe data={starlink.data} />
            </Suspense>
          </div>
          <div className="orbit-layout">
            <div>
              <p className="panel-label">{t('starlink.orbitPlotLabel')}</p>
              <span className="orbit-plot-help" title={t('starlink.orbitPlotHelp')}>
                <OrbitPlot data={starlink.data} />
              </span>
            </div>
            <div>
              <p className="panel-label">{t('starlink.freshestLabel')}</p>
              <p className="satellite-list-note">{t('starlink.freshestNote')}</p>
              <div className="satellite-list">
                {starlink.data.satellites.slice(0, 7).map((satellite) => {
                  const status = orbitStatus(satellite.altitudeKm)
                  const altitudeLabel = formatNumber(Math.round(satellite.altitudeKm))
                  const altitudeTooltip = satellite.altitudeKm < 350
                    ? t('starlink.altitudeRaisingTooltip', { altitude: altitudeLabel })
                    : t('starlink.altitudeOperationalTooltip', { altitude: altitudeLabel })
                  const inclinationLabel = formatNumber(satellite.inclination, 1)
                  const inclinationTooltip = Math.abs(satellite.inclination - 53) <= 6
                    ? t('starlink.inclinationMainTooltip', { inclination: inclinationLabel })
                    : Math.abs(satellite.inclination - 97.6) <= 6
                      ? t('starlink.inclinationPolarTooltip', { inclination: inclinationLabel })
                      : t('starlink.inclinationGenericTooltip', { inclination: inclinationLabel })
                  const statusTooltip = status.labelKey === 'starlink.statusRaising'
                    ? t('starlink.statusRaisingTooltip')
                    : status.labelKey === 'starlink.statusOperational'
                      ? t('starlink.statusOperationalTooltip')
                      : t('starlink.statusOtherTooltip')
                  return (
                    <article
                      key={satellite.noradId}
                      className="satellite-row"
                      style={{ borderLeftColor: inclinationColor(satellite.inclination) }}
                    >
                      <div>
                        <strong>{satellite.name}</strong>
                        <span>NORAD {satellite.noradId}</span>
                      </div>
                      <div>
                        <strong title={altitudeTooltip}>{formatNumber(satellite.altitudeKm)} km</strong>
                        <Badge tone={status.tone} className="satellite-status" title={statusTooltip}>
                          {t(status.labelKey)}
                        </Badge>
                      </div>
                      <div className="satellite-inclination" style={{ color: inclinationColor(satellite.inclination) }} title={inclinationTooltip}>
                        {t('starlink.inclinationShort', { value: inclinationLabel })}
                      </div>
                    </article>
                  )
                })}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  )
}

/** Labels data-status mappés par clé serveur stable (D7) ; repli label serveur. */
const CACHE_SOURCE_LABEL_KEYS: Record<string, TKey> = {
  'll2:launches': 'dataStatus.source.ll2Launches',
  'll2:events': 'dataStatus.source.ll2Events',
  'spacetrack:starlink': 'dataStatus.source.spacetrackStarlink',
  'll2:success-rate-by-rocket': 'dataStatus.source.ll2SuccessRate',
  // Clé réelle renvoyée par /api/cache (constante PAYLOAD_DISTRIBUTION_CACHE_KEY
  // côté serveur) ; en cas de divergence, repli sur le label serveur.
  'll2:payload-distribution:v2': 'dataStatus.source.ll2PayloadDistribution',
}

function CacheStatusSection() {
  const { t, formatNumber, formatRelative, formatTimeUntil } = useLocale()
  const cache = useQuery({
    queryKey: ['cache-status'],
    queryFn: missionApi.cacheStatus,
    staleTime: 5_000,
    refetchInterval: 5_000,
    ...queryDefaults,
  })

  return (
    <section className="section" id="data-status">
      <SectionHeading
        index="06"
        eyebrow={t('dataStatus.eyebrow')}
        title={t('dataStatus.title')}
        description={t('dataStatus.description')}
      />
      {cache.isPending ? <Loading count={3} /> : cache.isError ? (
        <ErrorState message={t('common.errorGeneric')} retry={cache.refetch} />
      ) : (
        <>
          <div className="cache-grid">
            {cache.data.sources.map((source) => (
              <article className="cache-card" key={source.key}>
                <Badge tone={source.fresh ? 'go' : 'warning'}>
                  {source.fetchedAt ? (source.fresh ? t('dataStatus.fresh') : t('dataStatus.refreshDue')) : t('dataStatus.empty')}
                </Badge>
                <h3>{CACHE_SOURCE_LABEL_KEYS[source.key] ? t(CACHE_SOURCE_LABEL_KEYS[source.key]) : source.label}</h3>
                <dl>
                  <div>
                    <dt>{t('dataStatus.stored')}</dt>
                    <dd>{source.fetchedAt ? formatRelative(source.fetchedAt) : t('dataStatus.awaitingFirst')}</dd>
                  </div>
                  <div>
                    <dt>{t('dataStatus.payload')}</dt>
                    <dd>{source.sizeBytes ? t('dataStatus.bytes', { count: source.sizeBytes }) : t('dataStatus.noRow')}</dd>
                  </div>
                  <div>
                    <dt>{t('dataStatus.nextRefresh')}</dt>
                    <dd>
                      {formatTimeUntil(source.nextAttemptAt)}
                      <small>{source.nextAttemptReason}</small>
                    </dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>
          <p className="cache-summary">
            {t('dataStatus.richStored')} <strong>{formatNumber(cache.data.missionDetailsStored)}</strong>
          </p>
        </>
      )}
    </section>
  )
}

export default function MissionApp() {
  const { t } = useLocale()
  const events = useEventsQuery()
  const hideEvents = isFreshEmptyEvents(events.data)
  return (
    <div className="app">
      <header className="header">
        <a className="brand" href="#top"><strong>SPACEX</strong><span>MISSION DATA</span></a>
        <nav><a href="#manifest">{t('nav.manifest')}</a>{!hideEvents && <a href="#events">{t('nav.events')}</a>}<a href="#starlink">{t('nav.starlink')}</a><a href="#stats">{t('nav.stats')}</a><a href="#data-status">{t('nav.dataStatus')}</a></nav>
        <div className="header-cluster">
          <div className="source-state"><i /> LL2 + SPACE-TRACK</div>
          <LanguageToggle />
        </div>
      </header>
      <main><LaunchesSection /><EventsSection events={events} /><StarlinkSection /><StatsDashboard /><BoostersSection /><CacheStatusSection /></main>
      <MobileNav eventsVisible={!hideEvents} />
      <footer>
        <div className="brand"><strong>SPACEX</strong><span>{t('footer.communityData')}</span></div>
        <p>{t('footer.legal')}</p>
        <a href="#top">{t('footer.backToTop')}</a>
      </footer>
    </div>
  )
}
