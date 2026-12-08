import { useState, useMemo, type KeyboardEvent } from 'react';
import { useLocale } from './i18n/LocaleProvider';
import { useStatsQuery } from './useStatsQuery';
import { SectionHeading } from './components';
import { Badge } from './components';
import { Loading } from './components';
import { ErrorState } from './components';
import type { Booster } from './types';

// ── Sorting helpers ────────────────────────────────────────────────────────────

type SortKey = 'serialNumber' | 'flights' | 'landed';
type SortDir = 'asc' | 'desc';

/** 10 lignes par page : le roster complet (87 boosters) reste parcourable. */
const PAGE_SIZE = 10;

function sortBoosters(boosters: Booster[], key: SortKey, dir: SortDir): Booster[] {
  const sorted = [...boosters];
  sorted.sort((a, b) => {
    let cmp = 0;
    if (key === 'serialNumber') {
      cmp = a.serialNumber.localeCompare(b.serialNumber);
    } else if (key === 'flights') {
      cmp = a.flights - b.flights;
    } else {
      // "Atterrissages" se trie par nombre de réussites, pas par taux.
      cmp = a.landed - b.landed;
    }
    return dir === 'desc' ? -cmp : cmp;
  });
  return sorted;
}

function ariaSort(active: boolean, dir: SortDir): 'none' | 'ascending' | 'descending' {
  if (!active) return 'none';
  return dir === 'asc' ? 'ascending' : 'descending';
}

function onSortKeyDown(toggle: () => void) {
  return (event: KeyboardEvent<HTMLTableCellElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      toggle();
    }
  };
}

// ── Global landing rate hero ───────────────────────────────────────────────────

function GlobalLandingRate({ rate, total, landed }: { rate: number; total: number; landed: number }) {
  const { t, formatPercent } = useLocale();
  return (
    <div className="boosters-global-rate">
      <div className="boosters-global-rate__number">
        <span className="boosters-global-rate__value">{formatPercent(rate, 1)}</span>
        <span className="boosters-global-rate__label">{t('boosters.globalRateLabel')}</span>
      </div>
      <div className="boosters-global-rate__details">
        <span>{t('boosters.landings', { count: landed })}</span>
        <span>/</span>
        <span>{t('boosters.attemptsShort', { count: total })}</span>
      </div>
    </div>
  );
}

// ── Boosters table ─────────────────────────────────────────────────────────────

function BoostersTable({ boosters }: { boosters: Booster[] }) {
  const { t, formatShortDate } = useLocale();
  const [sortKey, setSortKey] = useState<SortKey>('flights');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [page, setPage] = useState(1);

  const sorted = useMemo(() => sortBoosters(boosters, sortKey, sortDir), [boosters, sortKey, sortDir]);
  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  // Un refetch peut réduire l'effectif : on borne l'index sans état asynchrone.
  const currentPage = Math.min(page, totalPages);
  const pageBoosters = sorted.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
    // Un nouveau tri reprend toujours au début du classement.
    setPage(1);
  }

  function headerClass(key: SortKey) {
    return sortKey === key ? headerClassFromDir(sortDir) : '';
  }

  function headerClassFromDir(dir: SortDir) {
    return dir === 'asc' ? 'th--asc' : 'th--desc';
  }

  function sortableHeader(key: SortKey, label: string) {
    return (
      <th
        scope="col"
        className={`th-sortable ${headerClass(key)}`}
        aria-sort={ariaSort(sortKey === key, sortDir)}
        tabIndex={0}
        onClick={() => toggleSort(key)}
        onKeyDown={onSortKeyDown(() => toggleSort(key))}
      >
        <span className="th-content">
          {label}
          <span className="th-sort-arrow">{sortKey === key ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
        </span>
      </th>
    );
  }

  return (
    <div className="boosters-table-wrap">
      <table className="boosters-table">
        <thead>
          <tr>
            {sortableHeader('serialNumber', t('boosters.colBooster'))}
            {sortableHeader('flights', t('boosters.colFlights'))}
            {sortableHeader('landed', t('boosters.colLandings'))}
            <th scope="col">{t('boosters.colStatus')}</th>
            <th scope="col">{t('boosters.colLastFlight')}</th>
          </tr>
        </thead>
        <tbody>
          {pageBoosters.map((b) => (
            <tr key={b.serialNumber}>
              <td className="td-serial" data-label={t('boosters.colBooster')}>
                <span className="booster-identity">
                  <span className="booster-serial">{b.serialNumber}</span>
                  <span className="booster-type">{b.type}</span>
                </span>
              </td>
              <td data-label={t('boosters.colFlights')}>{b.flights}</td>
              <td data-label={t('boosters.colLandings')}>
                <span className="landing-stats">
                  {b.landed}<span className="landing-divider">/</span>{b.attempted}
                </span>
              </td>
              <td data-label={t('boosters.colStatus')}>
                <Badge tone={b.status === 'active' ? 'go' : 'warning'}>
                  {b.status === 'active' ? t('boosters.statusActive') : b.status === 'retired' ? t('boosters.statusRetired') : t('boosters.statusLost')}
                </Badge>
              </td>
              <td className="td-last-flight" data-label={t('boosters.colLastFlight')}>
                {b.lastFlight ? formatShortDate(b.lastFlight) : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="boosters-pagination">
        <button
          type="button"
          className="boosters-page-button"
          aria-label={t('boosters.prevPageAria')}
          onClick={() => setPage((p) => Math.max(1, p - 1))}
          disabled={currentPage === 1}
        >
          {t('boosters.prev')}
        </button>
        <span className="boosters-page-indicator" aria-live="polite">
          {t('boosters.page', { current: currentPage, total: totalPages })}
        </span>
        <button
          type="button"
          className="boosters-page-button"
          aria-label={t('boosters.nextPageAria')}
          onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          disabled={currentPage === totalPages}
        >
          {t('boosters.next')}
        </button>
      </div>
    </div>
  );
}

// ── Boosters Section ───────────────────────────────────────────────────────────

export function BoostersSection() {
  const { t } = useLocale();
  const { data, isLoading, error, refetch } = useStatsQuery();

  const stats = data;
  const boosters = stats?.boosters?.list ?? []  // StatsBooster.list existe;

  // Tant que le snapshot partagé n'est pas disponible, aucune section ne doit
  // afficher « aucune donnée » : ce serait un faux négatif pendant le chargement.
  if (isLoading || (!stats && !error)) return <Loading />;
  if (error && !stats) return <ErrorState message={t('boosters.errorMessage')} retry={refetch} />;
  if (!boosters.length) return <div className="empty">{t('boosters.emptyDetail')}</div>;

  const globalRate = stats?.boosters?.landingRate ?? 0;
  // `total` est normalisé depuis `totalAttempts` ; lire la source explicite évite
  // toute ambiguïté avec un ancien champ « total construits » jamais fourni.
  const totalAttempts = stats?.boosters?.totalAttempts ?? 0;
  const activeCount = stats?.boosters?.active ?? 0;
  const recordFlights = stats?.boosters?.recordFlights ?? 0;
  const recordBooster = stats?.boosters?.recordBooster ?? '';

  return (
    <section className="section" id="boosters">
      <SectionHeading
        index="05"
        eyebrow={t('boosters.eyebrow')}
        title={t('boosters.title')}
        description={[
          t('boosters.tracked', { count: boosters.length }),
          t('boosters.active', { count: activeCount }),
          t('boosters.attempts', { count: totalAttempts }),
        ].join(' · ')}
      />

      {/* Global landing rate */}
      <div className="boosters-hero-row">
        <GlobalLandingRate rate={globalRate} total={totalAttempts} landed={boosters.reduce((s: number, b: { landed: number }) => s + b.landed, 0)} />
        {recordFlights > 0 && (
          <div className="boosters-record">
            <span className="boosters-record__label">{t('boosters.recordLabel')}</span>
            <span className="boosters-record__value">{t('common.flights', { count: recordFlights })}</span>
            <span className="boosters-record__sub">{t('boosters.boosterSerial', { serial: recordBooster })}</span>
          </div>
        )}
      </div>

      {/* Table */}
      <BoostersTable boosters={boosters} />
    </section>
  );
}
