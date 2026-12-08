import {
  formatDateFor,
  formatNumberFor,
  formatRelativeFor,
  formatTimeUntilFor,
  type Locale,
} from './i18n/format'

/**
 * Helpers de formatage (D6) : aucune locale figée. La locale par défaut
 * (`en`) ne sert qu’aux appels purs/tests ; les composants passent la
 * locale du contexte i18n.
 */
export function formatDate(value: string, precision = 'Minute', locale: Locale = 'en') {
  return formatDateFor(locale, value, precision)
}

export function countdown(value: string, now = Date.now()) {
  const difference = Date.parse(value) - now
  if (!Number.isFinite(difference) || difference <= 0) return null
  const seconds = Math.floor(difference / 1_000)
  return {
    days: Math.floor(seconds / 86_400),
    hours: Math.floor((seconds % 86_400) / 3_600),
    minutes: Math.floor((seconds % 3_600) / 60),
    seconds: seconds % 60,
  }
}

export function formatNumber(value: number, digits = 0, locale: Locale = 'en') {
  return formatNumberFor(locale, value, digits)
}

/**
 * Nombre pour les panneaux statistiques dans la locale active ; jamais de
 * NaN / Infinity — une valeur non finie rend « — ».
 */
export function formatStatNumber(value: number, decimals: number, locale: Locale = 'en'): string {
  return formatNumberFor(locale, value, decimals)
}

export function relativeTime(value: string, locale: Locale = 'en') {
  return formatRelativeFor(locale, value)
}

export function timeUntil(value: string, now = Date.now(), locale: Locale = 'en') {
  return formatTimeUntilFor(locale, value, now)
}
