/**
 * Lancement fictif « test Line » injecté dans le flux « prochains lancements ».
 *
 * Sert de maquette/visuel : la fiche doit rester complète (hero, grille,
 * panneau de détail) sans dépendre de Launch Library 2. La date est recalculée
 * à chaque requête pour que le lancement reste le prochain à échéance.
 */

export const TEST_LAUNCH_ID = '3f1c2a5e-8b7d-4e2f-9a6c-1d2e3f4a5b6c'

const IN_6_HOURS = 6 * 60 * 60 * 1_000
const MIN_LEAD_MS = 60_000

/** Fenêtre T-0 du lancement fictif, alignée sur le vrai prochain lancement
 * (une heure avant) pour qu'il reste cohérent en tête de fil. */
let windowStart: string | null = null

export function setTestLaunchWindow(earliestNet: string | undefined): void {
  if (!earliestNet) {
    windowStart = null
    return
  }
  const earliest = Date.parse(earliestNet)
  if (!Number.isFinite(earliest)) {
    windowStart = null
    return
  }
  windowStart = new Date(
    Math.max(earliest - 60 * 60 * 1_000, Date.now() + MIN_LEAD_MS),
  ).toISOString()
}

export type SyntheticLaunch = {
  id: string
  sourceUrl: string
  name: string
  status: { id: number; name: string; abbrev: string; description: string }
  lastUpdated: string
  net: string
  windowStart: string
  windowEnd: string
  precision: { id: number; name: string; abbrev: string; description: string }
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

export function testLaunch(): SyntheticLaunch {
  const net =
    windowStart ?? new Date(Date.now() + IN_6_HOURS).toISOString()
  return {
    id: TEST_LAUNCH_ID,
    sourceUrl: `https://ll.thespacedevs.com/2.3.0/launches/${TEST_LAUNCH_ID}/`,
    name: 'Falcon 9 Block 5 | test Line',
    status: {
      id: 1,
      name: 'Go for Launch',
      abbrev: 'Go',
      description: 'Current T-0 confirmed by official or reliable sources.',
    },
    lastUpdated: new Date().toISOString(),
    net,
    windowStart: net,
    windowEnd: net,
    precision: {
      id: 1,
      name: 'Minute',
      abbrev: 'MIN',
      description: 'The T-0 is accurate to the minute.',
    },
    probability: 90,
    weatherConcerns: null,
    holdReason: null,
    failReason: null,
    provider: 'SpaceX',
    rocket: 'Falcon 9 Block 5',
    rocketFamily: 'Falcon',
    missionName: 'test Line',
    missionDescription: 'Lancement de test fictif — données simulées.',
    missionType: 'Test',
    orbit: 'Low Earth Orbit',
    orbitAbbrev: 'LEO',
    pad: 'Launch Complex 39A',
    location: 'Kennedy Space Center, FL, USA',
    latitude: 28.6084,
    longitude: -80.6039,
    webcastLive: true,
    imageUrl: null,
  }
}

export type SyntheticLaunchDetail = SyntheticLaunch & {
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
  padDetails: { description: string | null; mapUrl: string | null; wikiUrl: string | null } | null
  links: Array<{ title: string; description: string | null; url: string; source: string; type: string }>
  videos: Array<{ title: string; description: string | null; url: string; source: string; type: string; startsAt: string | null }>
  timeline: Array<{ label: string; description: string; relativeTime: string }>
  updates: Array<{ comment: string; url: string | null; createdAt: string }>
}

export function testLaunchDetail(): SyntheticLaunchDetail {
  return {
    ...testLaunch(),
    flightClubUrl: null,
    rocketDetails: {
      description: 'Fusée Falcon 9 (donnée fictive).',
      reusable: true,
      lengthMeters: 70,
      diameterMeters: 3.7,
      launchCostUsd: null,
      leoCapacityKg: 22800,
      gtoCapacityKg: 8300,
      launches: null,
      successes: null,
      infoUrl: null,
      wikiUrl: null,
    },
    stages: [],
    padDetails: null,
    links: [],
    videos: [],
    timeline: [],
    updates: [],
  }
}