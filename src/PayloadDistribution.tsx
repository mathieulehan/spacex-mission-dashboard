import { formatSnapshotDate } from './statsContract';
import { formatStatNumber } from './utils';
import { usePayloadDistributionQuery } from './usePayloadDistributionQuery';
import type { PayloadDistribution, PayloadDistributionCategory } from './types';

/**
 * Panneau « Répartition des payloads » du bloc Performance existant.
 * Requête indépendante de `/api/stats` : son chargement ou son échec ne
 * bloque jamais les compteurs principaux. Barres HTML (même patron que le
 * taux de succès), aucun SVG ajouté.
 *
 * Le panneau affiche au plus les 5 premières catégories de chaque
 * dimension ; les parts sont calculées sur `fetchedCount` (échantillon
 * borné côté serveur), jamais sur le total catalogue LL2.
 */

const MAX_ROWS_PER_DIMENSION = 5;

function share(count: number, total: number): number {
  if (total <= 0 || count <= 0) return 0;
  return Math.min(100, (count / total) * 100);
}

function DimensionList({
  title,
  categories,
  total,
}: {
  title: string;
  categories: PayloadDistributionCategory[];
  total: number;
}) {
  const visible = categories.slice(0, MAX_ROWS_PER_DIMENSION);
  const hiddenCount = categories.length - visible.length;
  const max = visible.reduce((acc, c) => Math.max(acc, c.count), 0);
  return (
    <div className="payload-dist__dimension">
      <p className="payload-dist__dimension-title">{title}</p>
      {visible.length === 0 ? (
        <p className="payload-dist__empty-row">Aucune donnée.</p>
      ) : (
        <ul className="payload-dist__list">
          {visible.map(category => {
            const pct = share(category.count, total);
            const barWidth = max > 0 ? (category.count / max) * 100 : 0;
            return (
              <li className="payload-dist__row" key={category.label}>
                <div className="payload-dist__head">
                  <span className="payload-dist__name">{category.label}</span>
                  <span className="payload-dist__count">
                    {`${formatStatNumber(category.count, 0)} (${formatStatNumber(pct, 1)} %)`}
                  </span>
                </div>
                <div
                  className="payload-dist__track"
                  role="img"
                  aria-label={`${title} ${category.label} : ${formatStatNumber(category.count, 0)} payloads, soit ${formatStatNumber(pct, 1)} % des payloads affichés`}
                >
                  <div
                    className="payload-dist__fill"
                    style={{ width: `${barWidth}%` }}
                    aria-hidden="true"
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {hiddenCount > 0 && (
        <p className="payload-dist__more">
          + {formatStatNumber(hiddenCount, 0)} autre{hiddenCount > 1 ? 's' : ''} catégorie{hiddenCount > 1 ? 's' : ''}
        </p>
      )}
    </div>
  );
}

export function PayloadDistributionPanel() {
  const query = usePayloadDistributionQuery();
  const data: PayloadDistribution | undefined = query.data;

  return (
    <div className="stat-chart-panel payload-dist-panel" aria-busy={query.isPending ? 'true' : undefined}>
      <p className="panel-label">
        Répartition des payloads
        {data && data.fetchedCount > 0
          ? ` · ${formatStatNumber(data.fetchedCount, 0)} payloads`
          : ''}
      </p>

      {query.isPending ? (
        <>
          <p role="status">Chargement de la répartition des payloads…</p>
          <div className="payload-dist__skeleton" aria-hidden="true">
            {[0, 1, 2].map(i => (
              <div className="payload-dist__skeleton-row" key={i}><i /><i /></div>
            ))}
          </div>
        </>
      ) : query.isError || !data ? (
        <div className="payload-dist__unavailable">
          <p role="status">Répartition des payloads indisponible pour le moment.</p>
          <button
            type="button"
            aria-label="Réessayer la répartition des payloads"
            onClick={() => query.refetch()}
          >
            Réessayer
          </button>
        </div>
      ) : data.fetchedCount === 0 ? (
        <p role="status">Aucun payload retourné pour le moment.</p>
      ) : (
        <>
          <div className="payload-dist__grid">
            <DimensionList title="Orbite" categories={data.byOrbit} total={data.fetchedCount} />
            <DimensionList title="Opérateur" categories={data.byOperator} total={data.fetchedCount} />
            <DimensionList title="Type" categories={data.byType} total={data.fetchedCount} />
            <DimensionList title="Fabricant" categories={data.byManufacturer} total={data.fetchedCount} />
          </div>
          <p className="payload-dist__note">
            {data.truncated && data.totalInLL2 > data.fetchedCount
              ? `${formatStatNumber(data.fetchedCount, 0)} payloads les plus récents sur ${formatStatNumber(data.totalInLL2, 0)} référencés par LL2. `
              : `${formatStatNumber(data.fetchedCount, 0)} payloads référencés par LL2. `}
            Orbite connue pour {formatStatNumber(data.orbitKnownCount, 0)} payload
            {data.orbitKnownCount > 1 ? 's' : ''} sur {formatStatNumber(data.fetchedCount, 0)} (via les vols
            LL2, couverture partielle) ; le reste est en « Inconnu ».
            {data.source === 'fallback' &&
              ` Instantané de secours du ${formatSnapshotDate(data.fetchedAt)}.`}{' '}
            LL2 n’est pas un recensement exhaustif type SATCAT : ne pas lire ces
            comptes comme des totaux orbitaux.
          </p>
        </>
      )}
    </div>
  );
}
