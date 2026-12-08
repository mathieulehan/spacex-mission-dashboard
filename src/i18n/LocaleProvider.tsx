import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { LOCALE_STORAGE_KEY, detectLocale, isLocale, translate, type Locale } from './format'
import { LocaleContext, buildValue, useLocale } from './localeContext'

export type { Locale } from './format'
export { LOCALE_STORAGE_KEY } from './format'

/**
 * Provider i18n (D1/D2/D4). Au premier rendu, la valeur posée par le script
 * anti-flash de index.html (`data-locale`) fait foi si elle est valide —
 * jamais de re-détection divergente. `initialLocale` sert aux tests (D8 :
 * locale épinglée, jamais dépendante de navigator jsdom).
 */
export function LocaleProvider({
  children,
  initialLocale,
}: {
  children: ReactNode
  initialLocale?: Locale
}) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    if (initialLocale) return initialLocale
    if (typeof document !== 'undefined') {
      const fromHead = document.documentElement.dataset.locale
      if (isLocale(fromHead)) return fromHead
    }
    return detectLocale()
  })

  // Synchronisation document : html lang, data-locale, titre et meta
  // description suivent chaque bascule dans le même commit (D4).
  useEffect(() => {
    const root = document.documentElement
    root.lang = locale
    root.dataset.locale = locale
    document.title = translate(locale, 'meta.title')
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]')
    if (description) description.content = translate(locale, 'meta.description')
  }, [locale])

  const setLocale = useCallback((next: Locale) => {
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next)
    } catch {
      // Stockage indisponible : la bascule reste effective le temps de la session.
    }
    setLocaleState(next)
  }, [])

  const value = useMemo(() => buildValue(locale, setLocale), [locale, setLocale])

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
}

/**
 * Toggle segmenté FR|EN du header (D3) : groupe accessible, `aria-pressed`
 * sur la langue active, cibles ≥44px (CSS), bascule sans rechargement,
 * le focus reste sur le bouton actionné (aucun démontage du composant).
 */
export function LanguageToggle() {
  const { locale, setLocale, t } = useLocale()
  return (
    <div className="language-toggle" role="group" aria-label={t('language.label')}>
      <button
        type="button"
        className="language-toggle__button"
        aria-pressed={locale === 'fr'}
        onClick={() => setLocale('fr')}
      >
        FR
      </button>
      <button
        type="button"
        className="language-toggle__button"
        aria-pressed={locale === 'en'}
        onClick={() => setLocale('en')}
      >
        EN
      </button>
    </div>
  )
}
