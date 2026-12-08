import { useLocale } from './i18n/LocaleProvider';
import type { TKey } from './i18n/fr';
import { formatSnapshotDate } from './statsContract';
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
  const { t, formatNumber, formatPercent } = useLocale();
  const visible = categories.slice(0, MAX_ROWS_PER_DIMENSION);
  const hiddenCount = categories.length - visible.length;
  const max = visible.reduce((acc, c) => Math.max(acc, c.count), 0);
  return (
    <div className="payload-dist__dimension">
      <p className="payload-dist__dimension-title">{title}</p>
      {visible.length === 0 ? (
        <p className="payload-dist__empty-row">{t('payload.noData')}</p>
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
                    {t('payload.rowCount', {
                      count: formatNumber(category.count, 0),
                      share: formatPercent(pct, 1),
                    })}
                  </span>
                </div>
                <div
                  className="payload-dist__track"
                  role="img"
                  aria-label={t('payload.rowAria', {
                    count: category.count,
                    title,
                    label: category.label,
                    share: formatPercent(pct, 1),
                  })}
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
        <p className="payload-dist__more">{t('payload.moreCategories', { count: hiddenCount })}</p>
      )}
    </div>
  );
}

export function PayloadDistributionPanel() {
  const { t, locale, formatNumber } = useLocale();
  const query = usePayloadDistributionQuery();
  const data: PayloadDistribution | undefined = query.data;

  const dimensions: Array<{ titleKey: TKey; categories: PayloadDistributionCategory[] }> = data
    ? [
        { titleKey: 'payload.dimOrbit', categories: data.byOrbit },
        { titleKey: 'payload.dimOperator', categories: data.byOperator },
        { titleKey: 'payload.dimType', categories: data.byType },
        { titleKey: 'payload.dimManufacturer', categories: data.byManufacturer },
      ]
    : [];

  const fetchedLabel = (count: number) => t('payload.payloads', { count });

  return (
    <div className="stat-chart-panel payload-dist-panel" aria-busy={query.isPending ? 'true' : undefined}>
      <p className="panel-label">
        {t('payload.title')}
        {data && data.fetchedCount > 0 ? ` · ${fetchedLabel(data.fetchedCount)}` : ''}
      </p>

      {query.isPending ? (
        <>
          <p role="status">{t('payload.loading')}</p>
          <div className="payload-dist__skeleton" aria-hidden="true">
            {[0, 1, 2].map(i => (
              <div className="payload-dist__skeleton-row" key={i}><i /><i /></div>
            ))}
          </div>
        </>
      ) : query.isError || !data ? (
        <div className="payload-dist__unavailable">
          <p role="status">{t('payload.unavailable')}</p>
          <button
            type="button"
            aria-label={t('payload.retryAria')}
            onClick={() => query.refetch()}
          >
            {t('common.retry')}
          </button>
        </div>
      ) : data.fetchedCount === 0 ? (
        <p role="status">{t('payload.empty')}</p>
      ) : (
        <>
          <div className="payload-dist__grid">
            {dimensions.map(({ titleKey, categories }) => (
              <DimensionList key={titleKey} title={t(titleKey)} categories={categories} total={data.fetchedCount} />
            ))}
          </div>
          <p className="payload-dist__note">
            {data.truncated && data.totalInLL2 > data.fetchedCount
              ? t('payload.noteTruncated', {
                  count: data.fetchedCount,
                  fetched: fetchedLabel(data.fetchedCount),
                  total: formatNumber(data.totalInLL2, 0),
                })
              : t('payload.noteFull', {
                  count: data.fetchedCount,
                  fetched: fetchedLabel(data.fetchedCount),
                })}
            {t('payload.noteOrbitKnown', {
              count: data.orbitKnownCount,
              total: formatNumber(data.fetchedCount, 0),
            })}
            {' '}
            {data.source === 'fallback' &&
              `${t('payload.fallbackSnapshot', { date: formatSnapshotDate(data.fetchedAt, locale) })} `}
            {t('payload.noteDisclaimer')}
          </p>
        </>
      )}
    </div>
  );
}
