import { useLocale } from './i18n/LocaleProvider';
import { formatSnapshotDate } from './statsContract';
import { useSuccessRateByRocketQuery } from './useSuccessRateQuery';
import type { RocketSuccessRate } from './types';

/**
 * Panneau « Taux de succès par fusée » du bloc Performance existant.
 * Requête indépendante de `/api/stats` : son chargement ou son échec ne
 * bloque jamais les compteurs principaux. Aucun SVG ici (barres HTML) — les
 * graphiques SVG du bloc restent ceux des lancements/sites.
 */

function RocketRow({ rocket }: { rocket: RocketSuccessRate }) {
  const { t, formatNumber, formatPercent } = useLocale();
  const rate = rocket.successRate;
  const rateLabel = rate === null ? '—' : formatPercent(rate, 2);
  const barLabel =
    rate === null
      ? t('successRate.noneCompletedAria', { rocket: rocket.rocket })
      : t('successRate.barAria', {
          count: rocket.terminalLaunches,
          rocket: rocket.rocket,
          rate: formatPercent(rate, 2),
          successful: formatNumber(rocket.successfulLaunches, 0),
          terminal: formatNumber(rocket.terminalLaunches, 0),
        });

  const excludedParts: string[] = [];
  if (rocket.inFlightLaunches > 0) {
    excludedParts.push(t('successRate.inFlight', { count: rocket.inFlightLaunches }));
  }
  if (rocket.payloadDeployedLaunches > 0) {
    excludedParts.push(t('successRate.deployed', { count: rocket.payloadDeployedLaunches }));
  }
  const excludedNote =
    excludedParts.length > 0
      ? ` · + ${excludedParts.join(', ')} ${t('successRate.excluded')}`
      : '';

  return (
    <li className="success-rate__row">
      <div className="success-rate__head">
        <span className="success-rate__name">{rocket.rocket}</span>
        <span className="success-rate__rate" style={{ color: 'var(--green)' }}>{rateLabel}</span>
      </div>
      <div className="success-rate__track" role="img" aria-label={barLabel}>
        <div
          className="success-rate__fill"
          style={{ width: `${rate ?? 0}%` }}
          aria-hidden="true"
        />
      </div>
      <span className="success-rate__sub">
        {t('successRate.sub', {
          successful: formatNumber(rocket.successfulLaunches, 0),
          terminal: formatNumber(rocket.terminalLaunches, 0),
        })}
        {excludedNote}
      </span>
    </li>
  );
}

export function SuccessRateByRocketPanel() {
  const { t, locale, formatNumber } = useLocale();
  const query = useSuccessRateByRocketQuery();
  const data = query.data;

  return (
    <div className="stat-chart-panel success-rate-panel" aria-busy={query.isPending ? 'true' : undefined}>
      <p className="panel-label">
        {t('successRate.title')} ·{' '}
        {t('successRate.window', {
          years: formatNumber(data ? data.windowYears : 5, 0),
        })}
      </p>

      {query.isPending ? (
        <>
          <p role="status">{t('successRate.loading')}</p>
          <div className="success-rate__skeleton" aria-hidden="true">
            {[0, 1, 2].map(i => (
              <div className="success-rate__skeleton-row" key={i}><i /><i /></div>
            ))}
          </div>
        </>
      ) : query.isError || !data ? (
        <div className="success-rate__unavailable">
          <p role="status">{t('successRate.unavailable')}</p>
          <button
            type="button"
            aria-label={t('successRate.retryAria')}
            onClick={() => query.refetch()}
          >
            {t('common.retry')}
          </button>
        </div>
      ) : data.rockets.length === 0 ? (
        <p role="status">
          {t('successRate.empty', { years: formatNumber(data.windowYears, 0) })}
        </p>
      ) : (
        <>
          <ul className="success-rate__list">
            {data.rockets.map(rocket => (
              <RocketRow key={rocket.rocket} rocket={rocket} />
            ))}
          </ul>
          <p className="success-rate__note">
            {t('successRate.note')}
            {data.source === 'fallback' &&
              ` ${t('successRate.fallbackSnapshot', { date: formatSnapshotDate(data.fetchedAt, locale) })}`}
          </p>
        </>
      )}
    </div>
  );
}
