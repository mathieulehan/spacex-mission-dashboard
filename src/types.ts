export type Launch = {
  id: string
  sourceUrl: string
  name: string
  // LL2 2.3.0 : le statut porte un id numérique (3 = succès, 4 = échec,
  // 7 = partiel, 9 = Payload Deployed). Optionnel pour tolérer le fallback
  // embarqué et d'anciennes réponses en cache.
  status: { id?: number; name: string; abbrev: string; description: string }
  lastUpdated: string
  net: string
  windowStart: string
  windowEnd: string
  precision: { id?: number; name: string; abbrev: string; description: string }
  probability: number | null
  weatherConcerns: string | null
  holdReason: string | null
  failReason: string | null
  provider: string
  rocket: string
  rocketFamily: string
  missionName: string | null
  missionDescription: string | null
  missionType: string | null
  orbit: string | null
  orbitAbbrev: string | null
  pad: string | null
  location: string | null
  latitude: number | null
  longitude: number | null
  webcastLive: boolean
  imageUrl: string | null
}

export type Launches = {
  total: number
  stale: boolean
  sampled: boolean
  results: Launch[]
}

export type LaunchDetail = Launch & {
  stale?: boolean
  flightClubUrl: string | null
  rocketDetails: {
    description: string | null
    reusable: boolean | null
    lengthMeters: number | null
    diameterMeters: number | null
    launchCostUsd: number | null
    leoCapacityKg: number | null
    gtoCapacityKg: number | null
    launches: number | null
    successes: number | null
    infoUrl: string | null
    wikiUrl: string | null
  }
  stages: Array<{
    type: string
    serialNumber: string
    details: string | null
    reused: boolean | null
    flightNumber: number | null
    landing: {
      attempted: boolean
      description: string | null
      type: string | null
      location: string | null
    } | null
  }>
  padDetails: {
    description: string | null
    mapUrl: string | null
    wikiUrl: string | null
  } | null
  links: Array<{
    title: string
    description: string | null
    url: string
    source: string
    type: string
  }>
  videos: Array<{
    title: string
    description: string | null
    url: string
    source: string
    type: string
    startsAt: string | null
  }>
  timeline: Array<{
    label: string
    description: string
    relativeTime: string
  }>
  updates: Array<{
    comment: string
    url: string | null
    createdAt: string
  }>
}

export type SpaceEvent = {
  id: number
  sourceUrl: string
  name: string
  type: string
  description: string | null
  date: string
  precision: string
  location: string | null
  webcastLive: boolean
  videoUrl: string | null
  newsUrl: string | null
  imageUrl: string | null
  lastUpdated: string
}

export type Events = {
  total: number
  stale: boolean
  sampled: boolean
  results: SpaceEvent[]
}

export type StarlinkSummary = {
  fetchedAt: string
  calculatedAt: string
  stale: boolean
  sampled: boolean
  count: number
  newestEpoch: string | null
  averageInclination: number
  averageAltitudeKm: number
  averagePeriodMinutes: number
  inclinationBands: Array<{ inclination: number; count: number }>
  plot: Array<{
    id: number
    name: string
    raan: number
    inclination: number
    anomaly: number
    altitudeKm?: number
  }>
  positions: Array<{
    id: number
    name: string
    latitude: number
    longitude: number
    altitudeKm: number
  }>
  satellites: Array<{
    name: string
    objectId: string
    noradId: number
    epoch: string
    inclination: number
    eccentricity: number
    periodMinutes: number
    altitudeKm: number
  }>
}

export type LaunchPerYear = {
  year: number
  planned: number
  completed: number
  rate: number
}

export type StatsLaunchPerYear = {
  year: number
  planned: number
  completed: number
  rate: number
}

export type StatsLaunchCadence = {
  totalLaunches: number
  successfulLaunches: number
  failedLaunches: number
  successRate: number
  mostSuccessive: number
  currentSuccessive: number
  launchesPerYear: LaunchPerYear[]
  mostLaunchesInYear: LaunchPerYear
  launchGoal2026: { planned: number; completed: number; rate: number }
  /** Tentatives non listées dans le tableau annuel. */
  unlistedAttempts: number
  /** Succès non listés dans le tableau annuel. */
  unlistedSuccesses: number
  /** @deprecated Écart « tentatives totales vs succès listés » (alias). */
  unlistedLaunches: number
  // Alias canoniques DÉRIVÉS par normalizeStats() (voir statsContract.ts).
  // L'API brute ne les envoie pas : ne jamais les lire sur un payload brut.
  total: number
  successful: number
  consecutive: number
  thisYear: number
}

export type StatsBoosterFastestTurnaround = {
  duration: string
  booster?: string
  firstFlight: string
  secondFlight: string
}

export type Booster = {
  serialNumber: string
  type: string
  flights: number
  landed: number
  attempted: number
  landingRate: number
  status: 'active' | 'retired' | 'lost'
  lastFlight: string
}

export type StatsBooster = {
  totalLanded: number
  totalAttempts: number
  landingRate: number
  mostFlights: { booster: string; flights: number }
  reflown: number
  block5Landed: number
  block5Attempts: number
  block5Rate: number
  block5Reflown: number
  /** Réutilisation booster (B1088) — métrique distincte du pad. */
  fastestBoosterTurnaround: StatsBoosterFastestTurnaround
  /** Record global de turnaround de pad. */
  fastestPadTurnaround: StatsBoosterFastestTurnaround
  fastestPadTurnaroundCapeCanaveral: StatsBoosterFastestTurnaround
  fastestPadTurnaroundVandenberg: StatsBoosterFastestTurnaround
  fastestPadTurnaroundStarbase: StatsBoosterFastestTurnaround
  // Alias canoniques DÉRIVÉS par normalizeStats() (voir statsContract.ts).
  // `active`/`list` sont vides quand la source n'expose pas de fiche booster,
  // `total` = totalAttempts, `recordFlights/recordBooster` = mostFlights.
  list: Booster[]
  active: number
  total: number
  recordFlights: number
  recordBooster: string
}

export type StatsLandingSite = {
  site: string
  landings: number
  attempts?: number
  rate: number
}

export type StatsLandingSites = Array<StatsLandingSite>

export type StatsLandingSitesScope = {
  /** Sites dont les atterrissages ne comptent pas comme booster landings Falcon 9. */
  excludedFromBoosterTotals: string[]
  /** Tentatives de booster non attribuables à un site listé. */
  unattributedAttempts: number
}

export type StatsStarlink = {
  inOrbit: number
  starlinkLaunches: number
  totalLaunches: number
  starlinkRate: number
  heaviestLeoLift: { mass: string; mission: string }
  heaviestGtoLift: { mass: string; mission: string }
}

export type StatsDragon = {
  cargoMissions: number
  crewMissions: number
  testMissions: number
  /** Non fourni par spacexnow ; dérivé de la somme cargo + crew + test. */
  totalMissions?: number
  issCargoUp: string
  issCargoDown: string
  reflights: number
  crewInOrbit: number
  crewFlownTotal: number
}

export type StatsCapsule = {
  landed: number
  attempts: number
  rate: number
  reflown: number
}

export type StatsBusiness = {
  revenue2025: string
  valuation: string
  employees: string
  starlinkSubscribers: string
  starlinkRevenue: string
}

export type Stats = {
  fetchedAt: string
  stale: boolean
  source?: 'spacexnow' | 'api' | 'fallback'
  /** Source primaire et date des champs non publiés (provenance du payload). */
  sourceUrl?: string
  fallbackAsOf?: string
  launchCadence: StatsLaunchCadence
  boosters: StatsBooster
  starlink: StatsStarlink
  landingSites: StatsLandingSites
  landingSitesScope: StatsLandingSitesScope
  dragons: StatsDragon
  capsules: StatsCapsule
  business: StatsBusiness
  launchesPerYear?: Array<{ year: number; launches: number }>
  starlinkSubscribers?: number | null
  launchesThisYear?: number | null
  launchesThisYearGoal?: number | null
  totalLaunches?: number | null
  totalLaunchesSuccessRate?: number | null
  boosterReflights?: number | null
  boosterLandingSuccessRate?: number | null
  maxBoosterFlights?: number | null
  starlinkSatsInOrbit?: number | null
  falcon9Launches?: number | null
  falcon9SuccessRate?: number | null
  falconHeavyLaunches?: number | null
  starshipLaunches?: number | null
  starshipSuccessRate?: number | null
  fastestTurnaroundMinutes?: number | null
  fastestBoosterTurnaroundDays?: number | null
  busiestLaunchSiteName?: string | null
  busiestLaunchSiteLaunches?: number | null
  capsuleReflights?: number | null
  capsuleLandingSuccessRate?: number | null
  crewFlownTotal?: number | null
  marketSharePercentage?: number | null
  revenueEstimateUsd?: number | null
  employeesEstimate?: number | null
  falconHeavyTotalLaunches?: number | null
  falconHeavySuccessRate?: number | null
  dragonCargoMassUpKg?: number | null
  dragonCargoMassDownKg?: number | null
}

export type RocketSuccessRate = {
  rocket: string
  successfulLaunches: number
  failedLaunches: number
  partialLaunches: number
  /** Dénominateur du taux : succès + échecs + partiels (statuts 6/9 exclus). */
  terminalLaunches: number
  /** Pourcentage à 2 décimales ; null si aucun lancement terminal. */
  successRate: number | null
  inFlightLaunches: number
  payloadDeployedLaunches: number
}

export type SuccessRateByRocket = {
  windowYears: number
  windowStart: string
  windowEnd: string
  fetchedAt: string
  stale: boolean
  source: 'll2' | 'fallback'
  rockets: RocketSuccessRate[]
}

export type PayloadDistributionCategory = {
  label: string
  count: number
}

export type PayloadDistribution = {
  /** Payloads distincts agrégés — somme de chaque dimension ci-dessous. */
  fetchedCount: number
  /** Total annoncé par LL2 ; supérieur à fetchedCount si échantillon borné. */
  totalInLL2: number
  truncated: boolean
  /** Payloads avec orbite jointe via les vols LL2 (couverture partielle). */
  orbitKnownCount: number
  fetchedAt: string
  stale: boolean
  source: 'll2' | 'fallback'
  byOrbit: PayloadDistributionCategory[]
  byOperator: PayloadDistributionCategory[]
  byManufacturer: PayloadDistributionCategory[]
  byType: PayloadDistributionCategory[]
}

export type CacheStatus = {
  sources: Array<{
    key: string
    label: string
    fetchedAt: string | null
    refreshAfter: string | null
    sizeBytes: number
    fresh: boolean
    nextAttemptAt: string
    nextAttemptReason: string
  }>
  missionDetailsStored: number
}


export type StatsData = Stats
