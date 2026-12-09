import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  LOCALE_STORAGE_KEY,
  detectLocale,
  formatNumberFor,
  formatPercentFor,
  formatRelativeFor,
  formatSnapshotDateFor,
  formatTimeUntilFor,
} from './format'
import { LanguageToggle, LocaleProvider } from './LocaleProvider'
import { useLocale } from './localeContext'

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  }
}

function Probe() {
  const { locale, t, setLocale } = useLocale()
  return (
    <div>
      <span>{locale}</span>
      <span>{t('nav.events')}</span>
      <span>{t('common.flights', { count: 1 })}</span>
      <span>{t('common.flights', { count: 3 })}</span>
      <button type="button" onClick={() => setLocale(locale === 'fr' ? 'en' : 'fr')}>
        basculer
      </button>
    </div>
  )
}

describe('detectLocale (D1)', () => {
  it('préfère le choix manuel persisté', () => {
    expect(
      detectLocale({ storage: fakeStorage({ [LOCALE_STORAGE_KEY]: 'fr' }), languages: ['en-US'] }),
    ).toBe('fr')
  })

  it('parcourt navigator.languages jusqu’à la première entrée fr/en', () => {
    expect(detectLocale({ storage: fakeStorage(), languages: ['de-DE', 'fr-FR'] })).toBe('fr')
    expect(detectLocale({ storage: fakeStorage(), languages: ['de-DE', 'en-US'] })).toBe('en')
    expect(detectLocale({ storage: fakeStorage(), languages: ['fr-CA'] })).toBe('fr')
  })

  it('retombe sur EN pour toute autre langue ou liste vide', () => {
    expect(detectLocale({ storage: fakeStorage(), languages: ['de-DE'] })).toBe('en')
    expect(detectLocale({ storage: fakeStorage(), languages: [] })).toBe('en')
  })

  it('ignore et supprime une valeur stockée invalide, sans jamais persister la détection', () => {
    const storage = fakeStorage({ [LOCALE_STORAGE_KEY]: 'es' })
    expect(detectLocale({ storage, languages: ['fr-FR'] })).toBe('fr')
    expect(storage.map.has(LOCALE_STORAGE_KEY)).toBe(false)

    const clean = fakeStorage()
    expect(detectLocale({ storage: clean, languages: ['fr-FR'] })).toBe('fr')
    expect(clean.map.has(LOCALE_STORAGE_KEY)).toBe(false)
  })
})

describe('formatters Intl FR vs EN (D6)', () => {
  it('pourcentages : 98,38 % vs 98.38%', () => {
    const compact = (s: string) => s.replace(/\s+/g, ' ')
    expect(compact(formatPercentFor('fr', 98.38))).toBe('98,38 %')
    expect(formatPercentFor('en', 98.38)).toBe('98.38%')
    expect(compact(formatPercentFor('fr', 98.38, 0))).toBe('98 %')
  })

  it('nombres localisés', () => {
    expect(formatNumberFor('en', 1234567)).toBe('1,234,567')
    expect(formatNumberFor('fr', 1234567).replace(/\s+/g, ' ')).toBe('1 234 567')
    expect(formatNumberFor('fr', NaN)).toBe('—')
  })

  it('dates de snapshot : 26/11/2026 vs Nov 26, 2026', () => {
    expect(formatSnapshotDateFor('fr', '2026-11-26T12:00:00Z')).toBe('26/11/2026')
    expect(formatSnapshotDateFor('en', '2026-11-26T12:00:00Z')).toBe('Nov 26, 2026')
    expect(formatSnapshotDateFor('fr', 'pas-une-date')).toBeNull()
  })

  it('relatif et futur via RelativeTimeFormat', () => {
    const now = Date.parse('2026-12-08T12:00:00Z')
    // La sortie exacte (ponctuation d’abréviation) dépend de l’ICU : on
    // vérifie le contenu localisé, pas le glyphe près.
    expect(formatRelativeFor('en', '2026-12-08T11:55:00Z', now)).toContain('5 min')
    expect(formatRelativeFor('en', '2026-12-08T11:55:00Z', now)).toContain('ago')
    expect(formatRelativeFor('fr', '2026-12-08T11:55:00Z', now)).toContain('il y a')
    expect(formatRelativeFor('fr', '2026-12-08T11:55:00Z', now).replace(/\s+/g, ' ')).toBe(
      'il y a 5 min',
    )
    expect(formatTimeUntilFor('en', '2026-12-08T12:05:00Z', now)).toContain('5 min')
    expect(formatTimeUntilFor('en', '2026-12-08T12:05:00Z', now)).toContain('in ')
    expect(formatTimeUntilFor('fr', '2026-12-08T12:05:00Z', now).replace(/\s+/g, ' ')).toContain(
      '5 min',
    )
    expect(formatTimeUntilFor('fr', '2026-12-08T12:05:00Z', now)).toContain('dans')
    expect(formatTimeUntilFor('fr', '2026-12-08T11:00:00Z', now)).toBe('maintenant')
  })
})

describe('LocaleProvider + LanguageToggle (D3/D4)', () => {
  beforeEach(() => {
    // jsdom de ce projet n’expose pas toujours localStorage : stub explicite.
    vi.stubGlobal('localStorage', fakeStorage())
    delete document.documentElement.dataset.locale
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('bascule FR↔EN sans rechargement, persiste le choix et synchronise le document', async () => {
    const user = userEvent.setup()
    localStorage.setItem(LOCALE_STORAGE_KEY, 'fr')
    render(
      <LocaleProvider>
        <Probe />
        <LanguageToggle />
      </LocaleProvider>,
    )

    // Choix manuel FR lu au démarrage, pluriels FR (0/1 → singulier géré par PluralRules).
    expect(screen.getByText('Événements')).toBeInTheDocument()
    expect(screen.getByText('1 vol')).toBeInTheDocument()
    expect(screen.getByText('3 vols')).toBeInTheDocument()
    expect(document.documentElement.lang).toBe('fr')
    expect(document.title).toContain('Données des missions')

    const enButton = screen.getByRole('button', { name: 'EN' })
    await user.click(enButton)

    expect(screen.getByText('Events')).toBeInTheDocument()
    expect(screen.getByText('1 flight')).toBeInTheDocument()
    expect(screen.getByText('3 flights')).toBeInTheDocument()
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en')
    expect(document.documentElement.lang).toBe('en')
    expect(document.documentElement.dataset.locale).toBe('en')
    expect(document.title).toBe('SpaceX Mission Data')
    expect(enButton).toHaveAttribute('aria-pressed', 'true')
    expect(enButton).toHaveFocus()
  })

  it('relit data-locale posé par le script anti-flash (D2)', () => {
    document.documentElement.dataset.locale = 'fr'
    render(
      <LocaleProvider>
        <Probe />
      </LocaleProvider>,
    )
    expect(screen.getByText('Événements')).toBeInTheDocument()
  })

  it('initialLocale épingle la locale des tests (D8)', () => {
    render(
      <LocaleProvider initialLocale="en">
        <Probe />
      </LocaleProvider>,
    )
    expect(screen.getByText('Events')).toBeInTheDocument()
  })
})
