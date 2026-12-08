/**
 * Dictionnaire FR — source des clés (spécification i18n t_b30db8bc, D5).
 * `en.ts` est typé `Record<keyof typeof fr, string>` : une clé manquante
 * en anglais casse le typecheck. Interpolation simple `{name}` ; pluriels
 * via clés `_one`/`_other` sélectionnées par Intl.PluralRules (D5/D6).
 */
export const fr = {
  // ── Meta / navigation / footer ──────────────────────────────────────────
  'meta.title': 'SpaceX Mission Data — Données des missions',
  'meta.description':
    'Suivez les prochaines missions SpaceX et explorez les éléments orbitaux Starlink.',
  'nav.manifest': 'Manifest',
  'nav.events': 'Événements',
  'nav.starlink': 'Starlink',
  'nav.stats': 'Stats',
  'nav.dataStatus': 'État des données',
  'nav.mainNavigation': 'Navigation principale',
  'footer.communityData': 'DONNÉES COMMUNAUTAIRES',
  'footer.legal':
    'Données de lancement par The Space Devs. Éléments orbitaux par Space-Track.org. Non affilié à SpaceX.',
  'footer.backToTop': 'Retour en haut ↑',
  'language.label': 'Choisir la langue',

  // ── Commun ──────────────────────────────────────────────────────────────
  'common.retry': 'Réessayer',
  'common.loadingData': 'Chargement des données',
  'common.dataLinkUnavailable': 'Liaison de données indisponible',
  'common.errorGeneric': 'Les données n’ont pas pu être récupérées. Veuillez réessayer.',
  'common.now': 'maintenant',
  'common.dateUnavailable': 'Date indisponible',
  'common.pending': 'En attente',
  'common.notPublished': 'Non publié',
  'common.na': '—',
  'common.yes': 'Oui',
  'common.no': 'Non',
  'common.unknown': 'Inconnu',
  'common.shown_one': '{count} affichée',
  'common.shown_other': '{count} affichées',
  'common.flights_one': '{count} vol',
  'common.flights_other': '{count} vols',
  'common.flightsWord_one': 'vol',
  'common.flightsWord_other': 'vols',
  'countdown.days': 'jours',
  'countdown.hours': 'heures',
  'countdown.minutes': 'minutes',
  'countdown.seconds': 'secondes',
  'countdown.reached': 'Fenêtre de lancement atteinte',
  'countdown.aria': 'Compte à rebours avant le lancement',

  // ── Hero / cartes mission ───────────────────────────────────────────────
  'hero.nextMission': 'Prochaine mission SpaceX',
  'hero.webcastLive': 'Webcast en direct',
  'hero.trajectoryPending': 'Trajectoire en attente',
  'hero.target': 'Cible',
  'hero.launchSite': 'Site de lancement',
  'hero.weather': 'Météo',
  'hero.percentFavorable': '{percent} favorable',
  'hero.missionDetails': 'Détails de la mission',
  'hero.updated': 'Mis à jour {time}',
  'hero.orbitTbd': 'Orbite indéterminée',
  'hero.site': 'Site',
  'manifest.viewMission': 'Voir la mission',

  // ── Manifest ────────────────────────────────────────────────────────────
  'manifest.emptyUpcoming': 'Aucune mission SpaceX à venir n’est répertoriée.',
  'manifest.eyebrow': 'Launch Library 2',
  'manifest.title': 'Manifest des missions',
  'manifest.descSnapshot':
    'Affichage de {count} missions de l’instantané enregistré pendant l’indisponibilité des données en direct.',
  'manifest.descLive_one':
    '{count} lancement SpaceX à venir suivi par The Space Devs.',
  'manifest.descLive_other':
    '{count} lancements SpaceX à venir suivis par The Space Devs.',
  'manifest.snapshotNotice':
    'Utilisation de l’instantané LL2 intégré jusqu’à la réussite d’une requête en direct.',
  'manifest.staleNotice':
    'Utilisation de la dernière réponse LL2 réussie stockée sur disque pendant la reprise du service amont.',
  'manifest.filtersAria': 'Filtres des missions',
  'manifest.searchLabel': 'Rechercher des missions',
  'manifest.searchPlaceholder': 'Mission, site, orbite, statut...',
  'manifest.rocketLabel': 'Fusée',
  'manifest.allRockets': 'Toutes les fusées',
  'manifest.noMatch': 'Aucune mission ne correspond à ces filtres.',

  // ── Détail mission / calendrier ─────────────────────────────────────────
  'detail.savedData': 'Données enregistrées',
  'detail.precision': 'Précision {precision}',
  'detail.orbitPending': 'Orbite en attente',
  'detail.launchTarget': 'Cible de lancement',
  'detail.window': 'Fenêtre',
  'detail.pad': 'Pas de tir',
  'detail.weather': 'Météo',
  'detail.launchVehicle': 'Lanceur',
  'detail.vehicleNotPublished': 'Les détails du véhicule ne sont pas publiés.',
  'detail.reusable': 'Réutilisable',
  'detail.height': 'Hauteur',
  'detail.leoCapacity': 'Capacité LEO',
  'detail.launchCost': 'Coût de lancement',
  'detail.assignedStages': 'Étages assignés',
  'detail.flightProven': 'Vol éprouvé',
  'detail.newUnknown': 'Nouveau / inconnu',
  'detail.noRecoveryDetails': 'Aucun détail de récupération publié.',
  'detail.stagesPending': 'Les affectations d’étages sont en attente.',
  'detail.flightNumber': 'Vol {number}',
  'detail.flightTimeline': 'Chronologie du vol',
  'detail.watchRead': 'Regarder et lire',
  'detail.noMediaLinks': 'Aucun lien média n’est encore publié.',
  'detail.latestUpdates': 'Dernières mises à jour',
  'detail.flightClub': 'Trajectoire Flight Club',
  'detail.launchSiteMap': 'Carte du site de lancement',
  'detail.rawLl2': 'Enregistrement LL2 brut',
  'detail.closeAria': 'Fermer les détails de la mission',
  'detail.enrichmentErrorTitle': 'Les détails étendus sont momentanément indisponibles',
  'detail.retryEnrichment': 'Réessayer les détails étendus',
  'calendar.addToCalendar': 'Ajouter au calendrier',
  'calendar.addAria': 'Ajouter {name} au calendrier',
  'calendar.status': 'Statut : {status}',
  'calendar.toOrbit': '{rocket} vers {orbit}',

  // ── Événements ──────────────────────────────────────────────────────────
  'events.eyebrow': 'Opérations',
  'events.title': 'Événements à venir',
  'events.description':
    'Événements Launch Library 2 impliquant SpaceX — tirs statiques, jalons et événements d’agences. Les lancements à venir sont dans le manifest des missions ci-dessus.',
  'events.snapshotNotice':
    'Utilisation de l’instantané d’événements LL2 intégré jusqu’à la réussite d’une requête en direct.',
  'events.staleNotice':
    'Utilisation de la dernière réponse d’événements LL2 réussie stockée sur disque.',
  'events.filtersAria': 'Filtres des événements',
  'events.searchLabel': 'Rechercher des événements',
  'events.searchPlaceholder': 'Événement, type, lieu...',
  'events.typeLabel': 'Type d’événement',
  'events.allTypes': 'Tous les types d’événements',
  'events.noDetails': 'Les détails n’ont pas été publiés.',
  'events.locationPending': 'Lieu en attente',
  'events.watch': 'Regarder',
  'events.watchUnavailable': 'Regarder indisponible',
  'events.details': 'Détails',
  'events.noMatch': 'Aucun événement ne correspond à ces filtres.',
  'events.staleEmpty':
    'Données pas à jour : aucun événement à venir dans la dernière réponse reçue.',

  // ── Starlink ────────────────────────────────────────────────────────────
  'starlink.eyebrow': 'Space-Track GP',
  'starlink.title': 'Éléments orbitaux Starlink',
  'starlink.description':
    'Où sont les satellites Starlink en ce moment, et comment ils se déplacent — calculé à partir des données de perturbations générales de Space-Track, pas de télémétrie en direct.',
  'starlink.lastUpdated': 'Dernière mise à jour',
  'starlink.fetchedAgo': 'Récupérés {time}',
  'starlink.badgeSampled': 'Échantillon bootstrap limité',
  'starlink.badgeCached': 'Jeu de données en cache',
  'starlink.badgeCurrent': 'Jeu de données actuel',
  'starlink.sampleNotice':
    'Affichage d’un instantané Space-Track de {count} enregistrements pendant le refroidissement du premier téléchargement complet. Les métriques ci-dessous ne décrivent que cet échantillon.',
  'starlink.trackedObjects': 'Objets suivis',
  'starlink.trackedObjectsTitle':
    'Nombre d’objets spatiaux Starlink suivis dans la base de données.',
  'starlink.meanAltitude': 'Altitude moyenne',
  'starlink.meanAltitudeTitle':
    'Altitude moyenne de la cohorte. Attention : mélange satellites en montée en orbite (bas) et opérationnels (550 km).',
  'starlink.meanInclination': 'Inclinaison moyenne',
  'starlink.meanInclinationTitle':
    'Inclinaison moyenne. Les Starlink opèrent principalement à 53° (coquille principale) et 97,6° (polaire).',
  'starlink.meanPeriod': 'Période moyenne',
  'starlink.meanPeriodTitle':
    'Durée moyenne d’un tour complet autour de la Terre. À 550 km, c’est environ 95 minutes.',
  'starlink.positionLabel': 'Où ils sont en ce moment',
  'starlink.positionText':
    'Positions estimées à partir des derniers éléments orbitaux Space-Track. Calculée le {date} — ce sont des approximations, pas des positions en direct.',
  'starlink.positionTooltip':
    'Points verts = positions calculées des satellites Starlink. Ces positions sont des estimations basées sur les éléments orbitaux publiés — ce n’est pas un suivi en temps réel. Le modèle utilisé est un képlérien simplifié (pas SGP4), l’erreur est de l’ordre de plusieurs km.',
  'starlink.globePreparing': 'Préparation de la Terre en 3D…',
  'starlink.globeDrag': 'Glisser pour pivoter',
  'starlink.globeError':
    'Le rendu 3D est indisponible dans ce navigateur. Les métriques orbitales restent disponibles ci-dessous.',
  'starlink.globeAria':
    'Terre 3D interactive avec {count} positions Starlink calculées',
  'starlink.orbitPlotLabel': 'Où sont les satellites — chaque point est un engin spatial',
  'starlink.orbitPlotHelp':
    'Chaque point représente un satellite Starlink. Sa position sur le graphique indique son inclinaison orbitale (axe vertical, en degrés) et sa direction dans l’espace (RAAN, axe horizontal, en degrés). Plus le point est sombre, plus son anomalie orbitale est élevée — c’est-à-dire sa position sur son orbite à cet instant.',
  'starlink.axisRaan': 'Ascension droite du nœud ascendant →',
  'starlink.axisRaanTitle':
    'Ascension droite du nœud ascendant (RAAN) : la direction dans l’espace où l’orbite croise l’équateur en allant vers le nord. Mesurée de 0 à 360°.',
  'starlink.axisInclination': 'Inclinaison',
  'starlink.axisInclinationTitle':
    'Angle entre le plan de l’orbite et l’équateur terrestre. 0° = orbite équatoriale, 90° = orbite polaire.',
  'starlink.legend53': 'Coquilles à 53° (Starlink)',
  'starlink.legendPolar': 'Coquilles à 97,6° (polaires)',
  'starlink.legendOther': 'Autres inclinaisons',
  'starlink.legendDarker': 'Plus sombre = orbite plus excentrée sur sa trajectoire',
  'starlink.pointTitle':
    '{name} — Satellite à {altitude} km d’altitude. Son orbite est inclinée de {inclination}° par rapport à l’équateur (quasi polaire). RAAN = direction de l’orbite dans l’espace. Anomalie = où il se trouve sur son orbite à cet instant.',
  'starlink.freshestLabel': 'Éléments les plus récents',
  'starlink.freshestNote':
    'L’altitude raconte l’histoire : sous 400 km, les satellites montent encore vers leur emplacement opérationnel ; autour de 550 km, ils sont en service.',
  'starlink.statusRaising': 'EN MONTÉE',
  'starlink.statusOperational': 'OPÉRATIONNEL',
  'starlink.statusOther': 'AUTRE',
  'starlink.altitudeRaisingTooltip':
    'Altitude orbitale : {altitude} km. En route vers sa position opérationnelle (raising orbit) — ces satellites viennent d’être lancés et montent lentement vers leur orbite finale.',
  'starlink.altitudeOperationalTooltip':
    'Altitude orbitale : {altitude} km. À cette altitude, le satellite orbite à environ 95 minutes par tour autour de la Terre.',
  'starlink.inclinationMainTooltip':
    'Inclinaison : {inclination}°. Coquille principale Starlink — couvre les latitudes moyennes.',
  'starlink.inclinationPolarTooltip':
    'Inclinaison : {inclination}°. Coquille polaire (direct-to-cell) — orbite presque perpendiculaire à l’équateur, couvre aussi les pôles.',
  'starlink.inclinationGenericTooltip':
    'Inclinaison : {inclination}°. Angle entre le plan de l’orbite et l’équateur terrestre.',
  'starlink.statusRaisingTooltip':
    'EN MONTÉE : le satellite est en cours de montée vers son orbite opérationnelle (généralement 550 km).',
  'starlink.statusOperationalTooltip':
    'OPÉRATIONNEL : le satellite est en orbite opérationnelle et fonctionne normalement.',
  'starlink.statusOtherTooltip':
    'Autre : statut non classé dans les catégories standards.',
  'starlink.inclinationShort': '{value}° inc.',

  // ── Performance / statistiques ──────────────────────────────────────────
  'stats.eyebrow': 'Statistiques dynamiques',
  'stats.title': 'Performance SpaceX',
  'stats.loading': 'Chargement des statistiques…',
  'stats.errorTitle': 'Impossible de charger les statistiques',
  'stats.errorBody':
    'Les données n’ont pas pu être récupérées. Réessayez ou consultez le dernier instantané connu du {date}.',
  'stats.viewSnapshot': 'Voir le dernier instantané connu',
  'stats.fallbackTitle': 'Instantané de secours du {date}',
  'stats.fallbackTimeout':
    'Le chargement des données en direct a dépassé le délai imparti.',
  'stats.fallbackUnavailable':
    'Les données en direct sont momentanément indisponibles.',
  'stats.sourceFallback': 'Instantané de secours du {date}.',
  'stats.sourceApi': 'Données mises à jour depuis l’API The Space Devs le {date}.',
  'stats.sourceSpacexnow': 'Données spacexnow du {date}.',
  'stats.sourceGeneric': 'Données mises à jour le {date}.',
  'stats.unknownDate': 'date inconnue',
  'stats.liveUnavailable': 'Données en direct indisponibles.',
  'stats.totalLaunches': 'Lancements totaux',
  'stats.totalSublabel': 'Depuis 2006 — tous véhicules',
  'stats.successRate': 'Taux de réussite',
  'stats.missionsOf_one': '{successful} sur {total} mission',
  'stats.missionsOf_other': '{successful} sur {total} missions',
  'stats.consecutive': 'Réussites consécutives',
  'stats.consecutiveSublabel': 'Record actuel',
  'stats.thisYear': 'Lancements cette année',
  'stats.goal': '{completed} / {planned} ({rate})',
  'stats.goalYear': 'sur {year}',
  'stats.launchesAxis': 'Lancements',
  'stats.byYearTitle': 'Lancements par année',
  'stats.byYearAria': 'Lancements par année de {from} à {to}',
  'stats.byYearLongTitle_one':
    'Lancements par année — {count} année, de {from} à {to}',
  'stats.byYearLongTitle_other':
    'Lancements par année — {count} années, de {from} à {to}',
  'stats.byYearDesc': 'Lancements par année : {items}.',
  'stats.barTooltip_one': '{year} : {count} lancement',
  'stats.barTooltip_other': '{year} : {count} lancements',
  'stats.byYearEmpty': 'Aucun lancement par année disponible',
  'stats.sitesTitle': "Sites d'atterrissage · atterrissages réussis",
  'stats.sitesAria_one': "Sites d'atterrissage · {count} site",
  'stats.sitesAria_other': "Sites d'atterrissage · {count} sites",
  'stats.sitesLongTitle_one':
    "Sites d'atterrissage — {count} site, atterrissages réussis",
  'stats.sitesLongTitle_other':
    "Sites d'atterrissage — {count} sites, atterrissages réussis",
  'stats.sitesDesc': 'Atterrissages réussis par site : {items}.',
  'stats.siteItem': '{site} : {landings} ({rate})',
  'stats.siteTooltip_one': '{site} : {landings} atterrissage ({rate})',
  'stats.siteTooltip_other': '{site} : {landings} atterrissages ({rate})',
  'stats.sitesEmpty': "Aucun site d'atterrissage disponible",
  'stats.boostersLanded': 'Atterrissages réussis',
  'stats.attempts_one': '/ {count} tentative',
  'stats.attempts_other': '/ {count} tentatives',
  'stats.landingRate': "Taux d'atterrissage",
  'stats.recordFlights': 'Record de vol',

  // ── Taux de succès par fusée ────────────────────────────────────────────
  'successRate.title': 'Taux de succès par fusée',
  'successRate.window': '{years} dernières années',
  'successRate.loading': 'Chargement du taux de succès par fusée…',
  'successRate.unavailable': 'Taux de succès par fusée indisponible pour le moment.',
  'successRate.retryAria': 'Réessayer le taux de succès par fusée',
  'successRate.empty': 'Aucun lancement terminé sur les {years} dernières années.',
  'successRate.noneCompletedAria':
    '{rocket} : aucun lancement terminé sur la période',
  'successRate.barAria_one':
    '{rocket} : {rate} de succès ({successful} sur {terminal} lancement terminé)',
  'successRate.barAria_other':
    '{rocket} : {rate} de succès ({successful} sur {terminal} lancements terminés)',
  'successRate.sub': '{successful} réussis sur {terminal} terminés',
  'successRate.inFlight': '{count} en vol',
  'successRate.deployed_one': '{count} déployé',
  'successRate.deployed_other': '{count} déployés',
  'successRate.excluded': '(hors taux)',
  'successRate.note':
    'Taux calculé sur les lancements terminés (succès, échecs, partiels) ; les lancements en vol ou déployés sont comptés à part, hors taux.',
  'successRate.fallbackSnapshot': 'Instantané de secours du {date}.',

  // ── Répartition des payloads ────────────────────────────────────────────
  'payload.title': 'Répartition des payloads',
  'payload.payloads_one': '{count} payload',
  'payload.payloads_other': '{count} payloads',
  'payload.loading': 'Chargement de la répartition des payloads…',
  'payload.unavailable': 'Répartition des payloads indisponible pour le moment.',
  'payload.retryAria': 'Réessayer la répartition des payloads',
  'payload.empty': 'Aucun payload retourné pour le moment.',
  'payload.dimOrbit': 'Orbite',
  'payload.dimOperator': 'Opérateur',
  'payload.dimType': 'Type',
  'payload.dimManufacturer': 'Fabricant',
  'payload.noData': 'Aucune donnée.',
  'payload.rowCount': '{count} ({share})',
  'payload.rowAria_one':
    '{title} {label} : {count} payload, soit {share} des payloads affichés',
  'payload.rowAria_other':
    '{title} {label} : {count} payloads, soit {share} des payloads affichés',
  'payload.moreCategories_one': '+ {count} autre catégorie',
  'payload.moreCategories_other': '+ {count} autres catégories',
  'payload.noteTruncated_one':
    '{fetched} le plus récent sur {total} référencé par LL2. ',
  'payload.noteTruncated_other':
    '{fetched} les plus récents sur {total} référencés par LL2. ',
  'payload.noteFull_one': '{fetched} référencé par LL2. ',
  'payload.noteFull_other': '{fetched} référencés par LL2. ',
  'payload.noteOrbitKnown_one':
    'Orbite connue pour {count} payload sur {total} (via les vols LL2, couverture partielle) ; le reste est en « Inconnu ».',
  'payload.noteOrbitKnown_other':
    'Orbite connue pour {count} payloads sur {total} (via les vols LL2, couverture partielle) ; le reste est en « Inconnu ».',
  'payload.fallbackSnapshot': 'Instantané de secours du {date}.',
  'payload.noteDisclaimer':
    'LL2 n’est pas un recensement exhaustif type SATCAT : ne pas lire ces comptes comme des totaux orbitaux.',

  // ── Boosters ────────────────────────────────────────────────────────────
  'boosters.eyebrow': 'Fusées réutilisables',
  'boosters.title': 'Boosters',
  'boosters.tracked_one': '{count} booster tracké',
  'boosters.tracked_other': '{count} boosters trackés',
  'boosters.active_one': '{count} actif',
  'boosters.active_other': '{count} actifs',
  'boosters.attempts_one': "{count} essai d'atterrissage",
  'boosters.attempts_other': "{count} essais d'atterrissage",
  'boosters.globalRateLabel': "Taux d'atterrissage global",
  'boosters.landings_one': '{count} atterrissage',
  'boosters.landings_other': '{count} atterrissages',
  'boosters.attemptsShort_one': '{count} essai',
  'boosters.attemptsShort_other': '{count} essais',
  'boosters.recordLabel': 'Record de vol',
  'boosters.boosterSerial': 'Booster {serial}',
  'boosters.colBooster': 'Boosters',
  'boosters.colFlights': 'Vol',
  'boosters.colLandings': 'Atterrissages',
  'boosters.colStatus': 'Statut',
  'boosters.colLastFlight': 'Dernier vol',
  'boosters.statusActive': 'Actif',
  'boosters.statusRetired': 'Retiré',
  'boosters.statusLost': 'Perdu',
  'boosters.prevPageAria': 'Page précédente',
  'boosters.nextPageAria': 'Page suivante',
  'boosters.prev': '← Précédent',
  'boosters.next': 'Suivant →',
  'boosters.page': 'Page {current} / {total}',
  'boosters.emptyDetail':
    'Le détail par booster n’est pas fourni par la source actuelle ; les agrégats sont dans la section Performance SpaceX.',
  'boosters.errorMessage': 'Impossible de charger les données des boosters.',

  // ── État des données / cache ────────────────────────────────────────────
  'dataStatus.eyebrow': 'Persistance locale',
  'dataStatus.title': 'État du cache de données',
  'dataStatus.description':
    'Métadonnées opérationnelles sûres pour le cache SQLite sur disque. Le contenu des payloads en cache reste côté serveur.',
  'dataStatus.fresh': 'Frais',
  'dataStatus.refreshDue': 'Actualisation due',
  'dataStatus.empty': 'Vide',
  'dataStatus.stored': 'Stocké',
  'dataStatus.awaitingFirst': 'En attente de la première réponse réussie',
  'dataStatus.payload': 'Payload',
  'dataStatus.noRow': 'Aucune ligne',
  'dataStatus.bytes': '{count} octets',
  'dataStatus.nextRefresh': 'Prochaine tentative d’actualisation',
  'dataStatus.richStored': 'Détails riches de missions stockés :',
  'dataStatus.source.ll2Launches': 'Lancements LL2',
  'dataStatus.source.ll2Events': 'Événements LL2',
  'dataStatus.source.spacetrackStarlink': 'Space-Track Starlink',
  'dataStatus.source.ll2SuccessRate': 'Taux de succès LL2 par fusée',
  'dataStatus.source.ll2PayloadDistribution': 'Répartition des payloads LL2',
} as const

export type Dictionary = typeof fr
export type DictionaryKey = keyof Dictionary
/** Clé de base d’un pluriel (`common.flights` pour `_one`/`_other`). */
export type PluralBaseKey = {
  [K in DictionaryKey]: K extends `${infer Base}_one` | `${infer Base}_other`
    ? Base
    : never
}[DictionaryKey]
export type TKey = DictionaryKey | PluralBaseKey
