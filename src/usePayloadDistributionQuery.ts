import { useQuery } from '@tanstack/react-query';
import { payloadDistributionApi } from './api';

/**
 * Requête indépendante pour `/api/stats/payload-distribution`.
 * Le panneau ne bloque jamais `/api/stats` : son propre cycle
 * loading/erreur/vide est géré dans `PayloadDistributionPanel`.
 */
export function usePayloadDistributionQuery() {
  return useQuery({
    queryKey: ['payload-distribution'],
    queryFn: payloadDistributionApi.getPayloadDistribution,
    staleTime: 600_000,
    retry: 1,
  });
}
