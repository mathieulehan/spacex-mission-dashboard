import { useQuery } from '@tanstack/react-query'
import { missionApi } from './api'
import type { Events } from './types'

/**
 * TTL court (60 s) aligné sur le TTL serveur des réponses vides
 * (`LL2_EMPTY_CACHE_TTL_MS`) : un événement fraîchement créé chez LL2 ne doit
 * pas rester invisible/masqué pendant le TTL plein de 10 min.
 */
export const EVENTS_STALE_TIME_MS = 60_000

const queryDefaults = { retry: 1, refetchOnWindowFocus: false }

/** Une seule query ['events'] partagée section + nav desktop/mobile (dédup React Query). */
export function useEventsQuery() {
  return useQuery({
    queryKey: ['events'],
    queryFn: missionApi.events,
    staleTime: EVENTS_STALE_TIME_MS,
    ...queryDefaults,
  })
}

/**
 * Vide frais avéré : réponse réussie, aucun résultat, ni stale ni sampled.
 * C'est la seule condition où la section (et ses entrées de nav) est masquée ;
 * tout vide périmé/snapshot reste visible et actionnable.
 */
export function isFreshEmptyEvents(data: Events | undefined): boolean {
  return data !== undefined && data.results.length === 0 && !data.stale && !data.sampled
}
