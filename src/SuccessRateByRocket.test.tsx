import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SuccessRateByRocketPanel } from './SuccessRateByRocket'
import { LocaleProvider } from './i18n/LocaleProvider'
import { normalizeSuccessRateByRocket } from './api'

const PAYLOAD = {
  windowYears: 5,
  windowStart: '2021-12-06T00:00:00.000Z',
  windowEnd: '2026-12-06T00:00:00.000Z',
  fetchedAt: '2026-12-06T00:00:00.000Z',
  stale: false,
  source: 'll2',
  rockets: [
    {
      rocket: 'Falcon 9',
      successfulLaunches: 649,
      failedLaunches: 1,
      partialLaunches: 0,
      terminalLaunches: 650,
      successRate: 99.85,
      inFlightLaunches: 2,
      payloadDeployedLaunches: 1,
    },
    {
      rocket: 'Starship',
      successfulLaunches: 0,
      failedLaunches: 0,
      partialLaunches: 0,
      terminalLaunches: 0,
      successRate: null,
      inFlightLaunches: 1,
      payloadDeployedLaunches: 0,
    },
  ],
}

function stubFetch(impl: (url: string) => Promise<Response>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => impl(String(input)))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function okJson(body: unknown) {
  return async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
}

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <LocaleProvider initialLocale="fr">
        <SuccessRateByRocketPanel />
      </LocaleProvider>
    </QueryClientProvider>,
  )
}

describe('SuccessRateByRocketPanel', () => {
  beforeEach(() => {
    stubFetch(okJson(PAYLOAD))
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('affiche les fusées, leurs taux fr-FR et les compteurs hors taux', async () => {
    renderPanel()

    expect(await screen.findByText('Falcon 9')).toBeInTheDocument()
    expect(screen.getByText('99,85 %')).toBeInTheDocument()
    expect(screen.getByText(/649 réussis sur 650 terminés/)).toBeInTheDocument()
    expect(screen.getByText(/2 en vol, 1 déployé \(hors taux\)/)).toBeInTheDocument()
    // Taux absent (aucun terminé) : « — », jamais NaN ni 0,00 %.
    expect(screen.getByText('Starship')).toBeInTheDocument()
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/NaN|undefined|Infinity/)
    const track = screen.getByRole('img', {
      name: /Falcon 9 : 99,85\s% de succès \(649 sur 650/,
    })
    expect(track).toBeInTheDocument()
  })

  it('borne la largeur de barre au taux réel (0 % si taux absent)', async () => {
    renderPanel()
    await screen.findByText('Falcon 9')
    const fills = [...document.querySelectorAll('.success-rate__fill')] as HTMLElement[]
    expect(fills.map((f) => f.style.width)).toEqual(['99.85%', '0%'])
  })

  it('état vide explicite quand aucune fusée n’a de lancement terminé', async () => {
    stubFetch(okJson({ ...PAYLOAD, rockets: [] }))
    renderPanel()
    expect(
      await screen.findByText('Aucun lancement terminé sur les 5 dernières années.'),
    ).toBeInTheDocument()
    expect(document.querySelectorAll('.success-rate__row')).toHaveLength(0)
  })

  it('état d’erreur FR avec réessai fonctionnel', async () => {
    let calls = 0
    stubFetch(async () => {
      calls++
      // retry:1 côté hook : deux échecs avant l'état d'erreur définitif.
      if (calls <= 2) throw new Error('network down')
      return new Response(JSON.stringify(PAYLOAD), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })
    renderPanel()

    expect(
      await screen.findByText('Taux de succès par fusée indisponible pour le moment.', {}, { timeout: 4000 }),
    ).toBeInTheDocument()
    fireEvent.click(
      screen.getByRole('button', { name: 'Réessayer le taux de succès par fusée' }),
    )
    expect(await screen.findByText('Falcon 9')).toBeInTheDocument()
  })

  it('snapshot de secours : date affichée, jamais présenté comme live', async () => {
    stubFetch(okJson({ ...PAYLOAD, source: 'fallback', stale: true }))
    renderPanel()
    expect(
      await screen.findByText(/Instantané de secours du 06\/12\/2026/),
    ).toBeInTheDocument()
  })

  it('chargement : message explicite sans valeur inventée', async () => {
    let resolveFetch!: () => void
    const gate = new Promise<void>((r) => {
      resolveFetch = r
    })
    stubFetch(async () => {
      await gate
      return new Response(JSON.stringify(PAYLOAD), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })
    renderPanel()
    expect(
      screen.getByText('Chargement du taux de succès par fusée…'),
    ).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/NaN|0[,.]00\s*%/)
    resolveFetch()
    expect(await screen.findByText('Falcon 9')).toBeInTheDocument()
  })

  it('a ses règles CSS (barre, bouton tactile, focus visible)', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8')
    expect(css).toContain('.success-rate__fill')
    expect(css).toMatch(/\.success-rate__unavailable button \{[^}]*min-height: 44px/s)
    expect(css).toMatch(/\.success-rate__unavailable button:focus-visible/)
  })
})

describe('normalizeSuccessRateByRocket', () => {
  it('rejette les payloads hors contrat', () => {
    expect(() => normalizeSuccessRateByRocket(null)).toThrow()
    expect(() => normalizeSuccessRateByRocket({ rockets: 'nope' })).toThrow()
  })

  it('assainit les compteurs et les taux non finis', () => {
    const normalized = normalizeSuccessRateByRocket({
      windowYears: 5,
      rockets: [
        {
          rocket: ' Falcon 9 ',
          successfulLaunches: '12',
          failedLaunches: -3,
          partialLaunches: Number.NaN,
          terminalLaunches: 12.9,
          successRate: 'oops',
          inFlightLaunches: undefined,
          payloadDeployedLaunches: 2,
        },
        { rocket: '', successfulLaunches: 1 },
        'garbage',
      ],
    })
    expect(normalized.rockets).toEqual([
      {
        rocket: 'Falcon 9',
        successfulLaunches: 12,
        failedLaunches: 0,
        partialLaunches: 0,
        terminalLaunches: 12,
        successRate: null,
        inFlightLaunches: 0,
        payloadDeployedLaunches: 2,
      },
    ])
  })
})
