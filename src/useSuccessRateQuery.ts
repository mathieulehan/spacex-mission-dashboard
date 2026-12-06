import { useQuery } from '@tanstack/react-query';
import { successRateApi } from './api';

/**
 * Requête indépendante pour `/api/stats/success-rate-by-rocket`.
 * Le panneau ne bloque jamais `/api/stats` : son propre cycle
 * loading/erreur/vide est géré dans `SuccessRateByRocketPanel`.
 */
export function useSuccessRateByRocketQuery() {
  return useQuery({
    queryKey: ['success-rate-by-rocket'],
    queryFn: successRateApi.getSuccessRateByRocket,
    staleTime: 600_000,
    retry: 1,
  });
}
