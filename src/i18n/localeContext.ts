import { createContext, useContext } from 'react'
import type { TKey } from './fr'
import {
  formatDateFor,
  formatMoneyFor,
  formatNumberFor,
  formatPercentFor,
  formatRelativeFor,
  formatShortDateFor,
  formatTimeUntilFor,
  translate,
  type Locale,
} from './format'

export interface LocaleContextValue {
  locale: Locale
  setLocale: (locale: Locale) => void
  t: (key: TKey, params?: Record<string, string | number>) => string
  formatNumber: (value: number, digits?: number) => string
  formatPercent: (value: number, digits?: number) => string
  formatDate: (value: string, precision?: string) => string
  formatShortDate: (value: string) => string
  formatRelative: (value: string) => string
  formatTimeUntil: (value: string, now?: number) => string
  formatMoney: (value: number | null) => string
}

export function buildValue(
  locale: Locale,
  setLocale: (next: Locale) => void,
): LocaleContextValue {
  return {
    locale,
    setLocale,
    t: (key, params) => translate(locale, key, params),
    formatNumber: (value, digits) => formatNumberFor(locale, value, digits),
    formatPercent: (value, digits) => formatPercentFor(locale, value, digits),
    formatDate: (value, precision) => formatDateFor(locale, value, precision),
    formatShortDate: (value) => formatShortDateFor(locale, value),
    formatRelative: (value) => formatRelativeFor(locale, value),
    formatTimeUntil: (value, now) => formatTimeUntilFor(locale, value, now),
    formatMoney: (value) => formatMoneyFor(locale, value),
  }
}

// Défaut EN hors provider (tests unitaires de composants isolés) : jamais
// de crash, jamais de dépendance implicite à navigator dans ce contexte.
const defaultValue = buildValue('en', () => {})

export const LocaleContext = createContext<LocaleContextValue>(defaultValue)

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext)
}
