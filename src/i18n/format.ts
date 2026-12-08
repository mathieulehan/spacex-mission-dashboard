import { en } from './en'
import { fr, type TKey } from './fr'

export type Locale = 'fr' | 'en'

export const LOCALE_STORAGE_KEY = 'spacex-locale'

const DICTS: Record<Locale, Record<string, string>> = { fr, en }

export function isLocale(value: unknown): value is Locale {
  return value === 'fr' || value === 'en'
}

/**
 * Détection D1 : choix manuel persisté > `navigator.languages` itératif
 * (première entrée fr* → FR, en* → EN) > fallback EN. La langue détectée
 * n'est jamais persistée ; une valeur stockée invalide est supprimée.
 * Dupliquée dans le script anti-flash de index.html (D2) — garder synchro.
 */
export function detectLocale(options?: {
  storage?: Pick<Storage, 'getItem' | 'removeItem'> | null
  languages?: readonly string[]
}): Locale {
  let storage: Pick<Storage, 'getItem' | 'removeItem'> | null | undefined =
    options?.storage
  if (storage === undefined) {
    try {
      storage = typeof localStorage === 'undefined' ? null : localStorage
    } catch {
      storage = null
    }
  }
  if (storage) {
    try {
      const stored = storage.getItem(LOCALE_STORAGE_KEY)
      if (isLocale(stored)) return stored
      if (stored !== null && stored !== undefined) storage.removeItem(LOCALE_STORAGE_KEY)
    } catch {
      // Stockage indisponible (navigation privée…) : on détecte sans persister.
    }
  }
  const languages =
    options?.languages ??
    (typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]))
  for (const language of languages) {
    const normalized = String(language).toLowerCase()
    if (normalized.startsWith('fr')) return 'fr'
    if (normalized.startsWith('en')) return 'en'
  }
  return 'en'
}

export function translate(
  locale: Locale,
  key: TKey | string,
  params?: Record<string, string | number>,
): string {
  const dict: Record<string, string> = DICTS[locale]
  let template: string | undefined
  if (params && typeof params.count === 'number') {
    const category = new Intl.PluralRules(locale).select(params.count)
    const suffix = category === 'one' ? '_one' : '_other'
    template = dict[`${key}${suffix}`] ?? dict[key]
  } else {
    template = dict[key]
  }
  if (template === undefined) {
    template = (en as Record<string, string>)[key] ?? key
    if (import.meta.env?.DEV) console.warn(`[i18n] missing key: ${key} (${locale})`)
  }
  return template.replace(/\{(\w+)\}/g, (_match, name: string) => {
    const value = params?.[name]
    if (value === undefined) return `{${name}}`
    if (name === 'count' && typeof value === 'number') return formatNumberFor(locale, value)
    return String(value)
  })
}

// ── Formatters Intl adossés à la locale (D6, cache par locale+options) ──────

const numberCache = new Map<string, Intl.NumberFormat>()
const dateCache = new Map<string, Intl.DateTimeFormat>()

function numberFormatter(locale: Locale, options: Intl.NumberFormatOptions) {
  const cacheKey = `${locale}|${JSON.stringify(options)}`
  let formatter = numberCache.get(cacheKey)
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, options)
    numberCache.set(cacheKey, formatter)
  }
  return formatter
}

function dateFormatter(locale: Locale, options: Intl.DateTimeFormatOptions) {
  const cacheKey = `${locale}|${JSON.stringify(options)}`
  let formatter = dateCache.get(cacheKey)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options)
    dateCache.set(cacheKey, formatter)
  }
  return formatter
}

export function formatNumberFor(locale: Locale, value: number, digits = 0): string {
  if (!Number.isFinite(value)) return '—'
  return numberFormatter(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)
}

/** `value` est un taux déjà exprimé en % (98,38) : Intl percent attend /100. */
export function formatPercentFor(locale: Locale, value: number, digits = 2): string {
  if (!Number.isFinite(value)) return '—'
  return numberFormatter(locale, {
    style: 'percent',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value / 100)
}

export function formatDateFor(
  locale: Locale,
  value: string,
  precision = 'Minute',
): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return translate(locale, 'common.dateUnavailable')
  const normalized = precision.toLowerCase()
  if (normalized === 'year') return String(date.getUTCFullYear())
  if (normalized === 'quarter') {
    return `Q${Math.floor(date.getUTCMonth() / 3) + 1} ${date.getUTCFullYear()}`
  }
  if (normalized === 'month') {
    return dateFormatter(locale, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date)
  }
  return dateFormatter(locale, {
    dateStyle: 'medium',
    ...(normalized !== 'day' && { timeStyle: 'short' }),
    timeZone: 'UTC',
  }).format(date)
}

/** Date courte type « 20 nov. 2026 » / « Nov 20, 2026 » (boosters, provenance). */
export function formatShortDateFor(locale: Locale, value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return dateFormatter(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)
}

/**
 * Date de snapshot (D6) : FR `26/11/2026`, EN `Nov 26, 2026`, en UTC.
 * Renvoie null si la date est invalide (l'UI compose le libellé « inconnue »).
 */
export function formatSnapshotDateFor(locale: Locale, value: string): string | null {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  const options: Intl.DateTimeFormatOptions =
    locale === 'fr'
      ? { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }
      : { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }
  return dateFormatter(locale, options).format(date)
}

function relativeParts(locale: Locale, value: number, unit: Intl.RelativeTimeFormatUnit) {
  return new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' }).format(
    value,
    unit,
  )
}

export function formatRelativeFor(locale: Locale, value: string, now = Date.now()): string {
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) return translate(locale, 'common.dateUnavailable')
  const difference = now - parsed
  const seconds = Math.round(difference / 1_000)
  if (Math.abs(seconds) < 60) return relativeParts(locale, -seconds, 'second')
  const minutes = Math.round(difference / 60_000)
  if (Math.abs(minutes) < 60) return relativeParts(locale, -minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 48) return relativeParts(locale, -hours, 'hour')
  return relativeParts(locale, -Math.round(hours / 24), 'day')
}

export function formatTimeUntilFor(
  locale: Locale,
  value: string,
  now = Date.now(),
): string {
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed) || parsed - now <= 0) return translate(locale, 'common.now')
  const seconds = Math.ceil((parsed - now) / 1_000)
  if (seconds < 60) return relativeParts(locale, seconds, 'second')
  const minutes = Math.ceil((parsed - now) / 60_000)
  if (minutes < 60) return relativeParts(locale, minutes, 'minute')
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return relativeParts(locale, hours, 'hour')
  return relativeParts(locale, Math.floor(hours / 24), 'day')
}

export function formatMoneyFor(locale: Locale, value: number | null): string {
  if (value === null || !Number.isFinite(value)) return translate(locale, 'common.notPublished')
  return numberFormatter(locale, {
    style: 'currency',
    currency: 'USD',
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value)
}
