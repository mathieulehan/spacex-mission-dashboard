import { formatSnapshotDate } from './statsContract';
import { formatStatNumber } from './utils';
import { useSuccessRateByRocketQuery } from './useSuccessRateQuery';
import type { RocketSuccessRate } from './types';

/**
 * Panneau « Taux de succès par fusée » du bloc Performance existant.
 * Requête indépendante de `/api/stats` : son chargement ou son échec ne
 * bloque jamais les compteurs principaux. Aucun SVG ici (barres HTML) —
 * les graphiques SVG du bloc restent ceux des lancements/sites.
 */

function excludedNote(rocket: RocketSuccessRate): string {
  const parts: string[] = [];
  if (rocket.inFlightLaunches > 0) {
    parts.push(`${formatStatNumber(rocket.inFlightLaunches, 0)} en vol`);
  }
  if (rocket.payloadDeployedLaunches > 0) {
    parts.push(`${formatStatNumber(rocket.payloadDeployedLaunches, 0)} déployé${rocket.payloadDeployedLaunches > 1 ? 's' : ''}`);
  }
  return parts.length > 0 ? ` · + ${parts.join(', ')} (hors taux)` : '';
}

function RocketRow({ rocket }: { rocket: RocketSuccessRate }) {
  const rate = rocket.successRate;
  const rateLabel = rate === null ? '—' : `${formatStatNumber(rate, 2)} %`;
  const barLabel =
    rate === null
      ? `${rocket.rocket} : aucun lancement terminé sur la période`
      : `${rocket.rocket} : ${formatStatNumber(rate, 2)} % de succès (${formatStatNumber(rocket.successfulLaunches, 0)} sur ${formatStatNumber(rocket.terminalLaunches, 0)} lancements terminés)`;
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
        {`${formatStatNumber(rocket.successfulLaunches, 0)} réussis sur ${formatStatNumber(rocket.terminalLaunches, 0)} terminés`}
        {excludedNote(rocket)}
      </span>
    </li>
  );
}

export function SuccessRateByRocketPanel() {
  const query = useSuccessRateByRocketQuery();
  const data = query.data;

  return (
    <div className="stat-chart-panel success-rate-panel" aria-busy={query.isPending ? 'true' : undefined}>
      <p className="panel-label">
        Taux de succès par fusée · {data ? `${data.windowYears} dernières années` : '5 dernières années'}
      </p>

      {query.isPending ? (
        <>
          <p role="status">Chargement du taux de succès par fusée…</p>
          <div className="success-rate__skeleton" aria-hidden="true">
            {[0, 1, 2].map(i => (
              <div className="success-rate__skeleton-row" key={i}><i /><i /></div>
            ))}
          </div>
        </>
      ) : query.isError || !data ? (
        <div className="success-rate__unavailable">
          <p role="status">Taux de succès par fusée indisponible pour le moment.</p>
          <button
            type="button"
            aria-label="Réessayer le taux de succès par fusée"
            onClick={() => query.refetch()}
          >
            Réessayer
          </button>
        </div>
      ) : data.rockets.length === 0 ? (
        <p role="status">
          Aucun lancement terminé sur les {data.windowYears} dernières années.
        </p>
      ) : (
        <>
          <ul className="success-rate__list">
            {data.rockets.map(rocket => (
              <RocketRow key={rocket.rocket} rocket={rocket} />
            ))}
          </ul>
          <p className="success-rate__note">
            Taux calculé sur les lancements terminés (succès, échecs, partiels) ;
            les lancements en vol ou déployés sont comptés à part, hors taux.
            {data.source === 'fallback' &&
              ` Instantané de secours du ${formatSnapshotDate(data.fetchedAt)}.`}
          </p>
        </>
      )}
    </div>
  );
}
