import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PayloadDistributionPanel } from './PayloadDistribution'
import { LocaleProvider } from './i18n/LocaleProvider'
import { normalizePayloadDistribution } from './api'

const PAYLOAD = {
  fetchedCount: 10,
  totalInLL2: 10,
  truncated: false,
  orbitKnownCount: 4,
  fetchedAt: '2026-12-06T00:00:00.000Z',
  stale: false,
  source: 'll2',
  byOrbit: [
    { label: 'LEO', count: 6 },
    { label: 'Inconnu', count: 4 },
  ],
  byOperator: [
    { label: 'SpaceX', count: 9 },
    { label: 'NASA', count: 1 },
  ],
  byManufacturer: [{ label: 'SpaceX', count: 10 }],
  byType: [
    { label: 'Communications Satellite', count: 8 },
    { label: 'Space Telescope', count: 2 },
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
        <PayloadDistributionPanel />
      </LocaleProvider>
    </QueryClientProvider>,
  )
}

describe('PayloadDistributionPanel', () => {
  beforeEach(() => {
    stubFetch(okJson(PAYLOAD))
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('affiche les 4 dimensions, comptes et parts fr-FR', async () => {
    renderPanel()

    expect((await screen.findAllByText('SpaceX')).length).toBeGreaterThan(0)
    expect(screen.getByText('Orbite')).toBeInTheDocument()
    expect(screen.getByText('Opérateur')).toBeInTheDocument()
    expect(screen.getByText('Fabricant')).toBeInTheDocument()
    expect(screen.getByText('Type')).toBeInTheDocument()
    expect(screen.getByText(/Orbite connue pour 4 payloads sur 10/)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/NaN|undefined|Infinity/)
    const track = screen.getByRole('img', {
      name: /Opérateur SpaceX : 9 payloads, soit 90,0\s%/,
    })
    expect(track).toBeInTheDocument()
  })

  it('borne la largeur de barre au maximum de la dimension', async () => {
    renderPanel()
    await screen.findAllByText('SpaceX')
    const fills = [...document.querySelectorAll('.payload-dist__fill')] as HTMLElement[]
    // Orbite : LEO 6 (max) = 100 %, Inconnu 4 = 66,66… %
    expect(fills.slice(0, 2).map((f) => f.style.width)).toEqual(['100%', '66.66666666666666%'])
  })

  it('note explicite quand l’échantillon est tronqué', async () => {
    stubFetch(okJson({ ...PAYLOAD, fetchedCount: 500, totalInLL2: 1234, truncated: true, orbitKnownCount: 12 }))
    renderPanel()
    expect(
      await screen.findByText(/500 payloads les plus récents sur 1 234 référencés par LL2/),
    ).toBeInTheDocument()
  })

  it('état vide explicite quand aucun payload n’est retourné', async () => {
    stubFetch(okJson({ ...PAYLOAD, fetchedCount: 0, totalInLL2: 0, byOrbit: [], byOperator: [], byManufacturer: [], byType: [] }))
    renderPanel()
    expect(
      await screen.findByText('Aucun payload retourné pour le moment.'),
    ).toBeInTheDocument()
    expect(document.querySelectorAll('.payload-dist__row')).toHaveLength(0)
  })

  it('état d’erreur FR avec réessai fonctionnel', async () => {
    let calls = 0
    stubFetch(async () => {
      calls++
      // retry:1 côté hook : deux échecs avant l’état d’erreur définitif.
      if (calls <= 2) throw new Error('network down')
      return new Response(JSON.stringify(PAYLOAD), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })
    renderPanel()

    expect(
      await screen.findByText('Répartition des payloads indisponible pour le moment.', {}, { timeout: 4000 }),
    ).toBeInTheDocument()
    fireEvent.click(
      screen.getByRole('button', { name: 'Réessayer la répartition des payloads' }),
    )
    expect((await screen.findAllByText('SpaceX')).length).toBeGreaterThan(0)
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
      screen.getByText('Chargement de la répartition des payloads…'),
    ).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/NaN/)
    resolveFetch()
    expect((await screen.findAllByText('SpaceX')).length).toBeGreaterThan(0)
  })

  it('a ses règles CSS (barre, bouton tactile, focus visible)', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8')
    expect(css).toContain('.payload-dist__fill')
    expect(css).toMatch(/\.payload-dist__unavailable button \{[^}]*min-height: 44px/s)
    expect(css).toMatch(/\.payload-dist__unavailable button:focus-visible/)
  })
})

describe('normalizePayloadDistribution', () => {
  it('rejette les payloads hors contrat', () => {
    expect(() => normalizePayloadDistribution(null)).toThrow()
    expect(() => normalizePayloadDistribution('nope')).toThrow()
  })

  it('assainit compteurs, doublons et lignes invalides', () => {
    const normalized = normalizePayloadDistribution({
      fetchedCount: '12',
      totalInLL2: -5,
      truncated: true,
      orbitKnownCount: Number.NaN,
      fetchedAt: 42,
      source: 'fallback',
      byOperator: [
        { label: ' SpaceX ', count: 9.9 },
        { label: 'SpaceX', count: 1 },
        { label: '', count: 3 },
        { label: 'NASA', count: 0 },
        { label: 'ESA', count: '2' },
        'garbage',
      ],
      byOrbit: 'nope',
    })
    expect(normalized.fetchedCount).toBe(12)
    expect(normalized.totalInLL2).toBe(0)
    expect(normalized.orbitKnownCount).toBe(0)
    expect(normalized.fetchedAt).toBe('')
    expect(normalized.source).toBe('fallback')
    expect(normalized.byOperator).toEqual([
      { label: 'SpaceX', count: 10 },
      { label: 'ESA', count: 2 },
    ])
    expect(normalized.byOrbit).toEqual([])
  })
})
