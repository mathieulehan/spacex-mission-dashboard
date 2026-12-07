import type {
  GpRecord,
  Ll2Event,
  Ll2Launch,
  Ll2LaunchDetail,
} from './schemas.js'

const EARTH_RADIUS_KM = 6_378.137
const EARTH_GRAVITATIONAL_PARAMETER = 398_600.4418

/** Extrait l'URL d'une image LL2 2.3.0 (objet `Image`, string tolérée, ou null). */
function imageUrlOf(
  image: Ll2Launch['image'] | Ll2Event['image'],
): string | null {
  if (!image) return null
  if (typeof image === 'string') return image
  return image.image_url ?? image.thumbnail_url ?? null
}

export function normalizeLaunch(launch: Ll2Launch) {
  return {
    id: launch.id,
    sourceUrl: launch.url,
    name: launch.name,
    status: launch.status,
    lastUpdated: launch.last_updated,
    net: launch.net,
    windowStart: launch.window_start ?? launch.net,
    windowEnd: launch.window_end ?? launch.net,
    precision: launch.net_precision,
    probability: launch.probability ?? null,
    weatherConcerns: launch.weather_concerns ?? null,
    // 2.3.0 : `holdreason` n'existe plus dans l'API. Champ conservé à null
    // pour ne pas changer le schéma de réponse exposé au frontend.
    holdReason: null as string | null,
    failReason: launch.failreason || null,
    provider: launch.launch_service_provider.name,
    rocket: launch.rocket.configuration.full_name,
    // 2.3.0 : ancien `configuration.family` -> `families[0].name`
    // (vérifié en live lldev : Falcon 9 -> [{1,Falcon},{176,Falcon 9}]).
    rocketFamily: launch.rocket.configuration.families.at(0)?.name ?? '',
    missionName: launch.mission?.name ?? null,
    missionDescription: launch.mission?.description ?? null,
    missionType: launch.mission?.type ?? null,
    orbit: launch.mission?.orbit?.name ?? null,
    orbitAbbrev: launch.mission?.orbit?.abbrev ?? null,
    pad: launch.pad?.name ?? null,
    location: launch.pad?.location?.name ?? null,
    latitude: toNumber(launch.pad?.latitude),
    longitude: toNumber(launch.pad?.longitude),
    webcastLive: launch.webcast_live,
    // 2.3.0 : `image` est un objet Image (ou null), plus une string.
    imageUrl: imageUrlOf(launch.image),
  }
}

export function normalizeEvent(event: Ll2Event) {
  return {
    id: event.id,
    sourceUrl: event.url,
    name: event.name,
    type: event.type.name,
    description: event.description ?? null,
    date: event.date,
    precision: event.date_precision.name,
    location: event.location ?? null,
    webcastLive: event.webcast_live,
    // 2.3.0 : les champs plats `video_url`/`news_url`/`feature_image`
    // ont disparu. Mapping documenté vers le contrat de sortie inchangé :
    // premier lien vidéo / info, image objet Image.
    videoUrl: event.vid_urls.at(0)?.url ?? null,
    newsUrl: event.info_urls.at(0)?.url ?? null,
    imageUrl: imageUrlOf(event.image),
    // `last_updated` n'existe qu'en mode normal/detailed ; repli sur `date`.
    lastUpdated: event.last_updated ?? event.date,
  }
}

export function normalizeLaunchDetail(launch: Ll2LaunchDetail) {
  const base = normalizeLaunch(launch)
  const configuration = launch.rocket.configuration
  return {
      ...base,
      flightClubUrl: launch.flightclub_url ?? null,
      rocketDetails: {
        description: configuration.description ?? null,
        reusable: configuration.reusable ?? null,
        lengthMeters: configuration.length ?? null,
        diameterMeters: configuration.diameter ?? null,
        // 2.3.0 : `launch_cost` entier (number) ; Number() tolère aussi
        // une string résiduelle d'ancienne entrée de cache.
        launchCostUsd: configuration.launch_cost
          ? Number(configuration.launch_cost)
          : null,
        leoCapacityKg: configuration.leo_capacity ?? null,
        gtoCapacityKg: configuration.gto_capacity ?? null,
        launches: configuration.total_launch_count ?? null,
        successes: configuration.successful_launches ?? null,
        infoUrl: configuration.info_url ?? null,
        wikiUrl: configuration.wiki_url ?? null,
      },
      stages: launch.rocket.launcher_stage.map((stage) => ({
        type: stage.type,
        serialNumber: stage.launcher.serial_number,
        details: stage.launcher.details ?? null,
        reused: stage.reused ?? null,
        flightNumber: stage.launcher_flight_number ?? null,
        landing: stage.landing
          ? {
              attempted: stage.landing.attempt,
              description: stage.landing.description ?? null,
              type: stage.landing.type?.name ?? null,
              // 2.3.0 : `landing.location` -> `landing_location`.
              location: stage.landing.landing_location?.name ?? null,
            }
          : null,
      })),
      padDetails: launch.pad
        ? {
            description: launch.pad.description ?? null,
            mapUrl: launch.pad.map_url ?? null,
            wikiUrl: launch.pad.wiki_url ?? null,
          }
        : null,
      links: launch.info_urls.map((link) => ({
        title: link.title ?? '',
        description: link.description ?? null,
        url: link.url,
        source: link.source ?? '',
        type: link.type?.name ?? '',
      })),
      videos: launch.vid_urls.map((link) => ({
        title: link.title ?? '',
        description: link.description ?? null,
        url: link.url,
        source: link.source ?? '',
        type: link.type?.name ?? '',
        startsAt: link.start_time ?? null,
      })),
      timeline: launch.timeline.map((item) => ({
        label: item.type.abbrev,
        description: item.type.description,
        relativeTime: item.relative_time,
      })),
      updates: launch.updates.slice(0, 8).map((update) => ({
        comment: update.comment,
        url: update.info_url ?? null,
        createdAt: update.created_on,
      })),
  }
}

function toNumber(value: string | number | null | undefined) {
  if (value == null || value === '') return null
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function altitudeFromMeanMotion(meanMotion: number) {
  const radiansPerSecond = (meanMotion * 2 * Math.PI) / 86_400
  const semiMajorAxis = Math.cbrt(
    EARTH_GRAVITATIONAL_PARAMETER / radiansPerSecond ** 2,
  )
  return semiMajorAxis - EARTH_RADIUS_KM
}

function average(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function normalizeDegrees(value: number) {
  return ((value + 180) % 360 + 360) % 360 - 180
}

function greenwichSiderealDegrees(at: Date) {
  const julianDate = at.getTime() / 86_400_000 + 2_440_587.5
  const daysSinceJ2000 = julianDate - 2_451_545
  return normalizeDegrees(280.46061837 + 360.98564736629 * daysSinceJ2000)
}

export function estimateOrbitalPosition(record: GpRecord, at: Date) {
  const radians = Math.PI / 180
  const epoch = Date.parse(record.EPOCH)
  const elapsedDays = Number.isFinite(epoch)
    ? (at.getTime() - epoch) / 86_400_000
    : 0
  const meanAnomaly =
    (record.MEAN_ANOMALY + record.MEAN_MOTION * 360 * elapsedDays) * radians
  const argumentOfLatitude =
    record.ARG_OF_PERICENTER * radians + meanAnomaly
  const inclination = record.INCLINATION * radians
  const raan = record.RA_OF_ASC_NODE * radians
  const x =
    Math.cos(raan) * Math.cos(argumentOfLatitude) -
    Math.sin(raan) * Math.sin(argumentOfLatitude) * Math.cos(inclination)
  const y =
    Math.sin(raan) * Math.cos(argumentOfLatitude) +
    Math.cos(raan) * Math.sin(argumentOfLatitude) * Math.cos(inclination)
  const z = Math.sin(argumentOfLatitude) * Math.sin(inclination)
  const inertialLongitude = Math.atan2(y, x) / radians

  return {
    id: record.NORAD_CAT_ID,
    name: record.OBJECT_NAME,
    latitude: Math.asin(Math.max(-1, Math.min(1, z))) / radians,
    longitude: normalizeDegrees(
      inertialLongitude - greenwichSiderealDegrees(at),
    ),
    altitudeKm: altitudeFromMeanMotion(record.MEAN_MOTION),
  }
}

export function summarizeStarlink(
  records: GpRecord[],
  fetchedAt: string,
  stale: boolean,
  sampled = false,
) {
  const epochs = records
    .map((record) => Date.parse(record.EPOCH))
    .filter(Number.isFinite)
  const inclinations = records.map((record) => record.INCLINATION)
  const meanMotions = records.map((record) => record.MEAN_MOTION)
  const altitudes = meanMotions.map(altitudeFromMeanMotion)

  const inclinationBands = new Map<number, number>()
  for (const inclination of inclinations) {
    const band = Math.round(inclination)
    inclinationBands.set(band, (inclinationBands.get(band) ?? 0) + 1)
  }

  const stride = Math.max(1, Math.floor(records.length / 360))
  const plot = records
    .filter((_record, index) => index % stride === 0)
    .slice(0, 360)
    .map((record) => ({
      id: record.NORAD_CAT_ID,
      name: record.OBJECT_NAME,
      raan: record.RA_OF_ASC_NODE,
      inclination: record.INCLINATION,
      anomaly: record.MEAN_ANOMALY,
    }))

  const calculatedAt = new Date()
  const positionStride = Math.max(1, Math.floor(records.length / 180))
  const positions = records
    .filter((_record, index) => index % positionStride === 0)
    .slice(0, 180)
    .map((record) => estimateOrbitalPosition(record, calculatedAt))

  const satellites = [...records]
    .sort((left, right) => Date.parse(right.EPOCH) - Date.parse(left.EPOCH))
    .slice(0, 12)
    .map((record) => ({
      name: record.OBJECT_NAME,
      objectId: record.OBJECT_ID,
      noradId: record.NORAD_CAT_ID,
      epoch: record.EPOCH,
      inclination: record.INCLINATION,
      eccentricity: record.ECCENTRICITY,
      periodMinutes: 1_440 / record.MEAN_MOTION,
      altitudeKm: altitudeFromMeanMotion(record.MEAN_MOTION),
    }))

  return {
    fetchedAt,
    stale,
    sampled,
    calculatedAt: calculatedAt.toISOString(),
    count: records.length,
    newestEpoch: epochs.length ? new Date(Math.max(...epochs)).toISOString() : null,
    averageInclination: average(inclinations),
    averageAltitudeKm: average(altitudes),
    averagePeriodMinutes: average(meanMotions.map((motion) => 1_440 / motion)),
    inclinationBands: [...inclinationBands.entries()]
      .map(([inclination, count]) => ({ inclination, count }))
      .sort((left, right) => left.inclination - right.inclination),
    plot,
    positions,
    satellites,
  }
}
