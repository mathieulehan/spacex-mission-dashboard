import { useEffect, useState, type ReactNode } from 'react'
import { useLocale } from './i18n/LocaleProvider'
import { countdown } from './utils'

export function Badge({
  tone = 'neutral',
  children,
  className,
  title,
}: {
  tone?: 'live' | 'go' | 'warning' | 'risk' | 'neutral'
  children: ReactNode
  className?: string
  title?: string
}) {
  return <span className={`badge badge--${tone}${className ? ` ${className}` : ''}`} title={title}>{children}</span>
}
export function ExternalLink({
  href,
  children,
}: {
  href: string
  children: ReactNode
}) {
  return (
    <a className="external-link" href={href} target="_blank" rel="noreferrer">
      {children} <span aria-hidden="true">↗</span>
    </a>
  )
}

export function SectionHeading({
  index,
  eyebrow,
  title,
  description,
}: {
  index: string
  eyebrow: string
  title: string
  description: string
}) {
  return (
    <div className="section-heading">
      <span className="section-index">{index}</span>
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </div>
  )
}

export function Loading({ count = 3 }: { count?: number }) {
  const { t } = useLocale()
  return (
    <div className="loading-grid" aria-label={t('common.loadingData')} aria-busy="true">
      {Array.from({ length: count }, (_, index) => (
        <div className="loading-card" key={index}>
          <i />
          <i />
          <i />
        </div>
      ))}
    </div>
  )
}

export function ErrorState({
  message,
  retry,
}: {
  /** Message déjà localisé par l’appelant — jamais `error.message` brut (D6). */
  message: string
  retry: () => void
}) {
  const { t } = useLocale()
  return (
    <div className="error-state" role="alert">
      <span aria-hidden="true">!</span>
      <div>
        <strong>{t('common.dataLinkUnavailable')}</strong>
        <p>{message}</p>
      </div>
      <button type="button" onClick={retry}>
        {t('common.retry')}
      </button>
    </div>
  )
}

export function Countdown({ target }: { target: string }) {
  const { t } = useLocale()
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000)
    return () => window.clearInterval(timer)
  }, [])
  const value = countdown(target, now)
  if (!value) return <p className="elapsed">{t('countdown.reached')}</p>

  const units = [
    { key: 'countdown.days', amount: value.days },
    { key: 'countdown.hours', amount: value.hours },
    { key: 'countdown.minutes', amount: value.minutes },
    { key: 'countdown.seconds', amount: value.seconds },
  ] as const
  return (
    <div className="countdown" aria-label={t('countdown.aria')}>
      {units.map(({ key, amount }) => (
        <div key={key}>
          <strong>{String(amount).padStart(2, '0')}</strong>
          <span>{t(key)}</span>
        </div>
      ))}
    </div>
  )
}
