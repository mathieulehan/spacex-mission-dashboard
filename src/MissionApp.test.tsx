import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FALLBACK_STATS, missionApi, statsApi } from './api'
import { LocaleProvider } from './i18n/LocaleProvider'
import MissionApp from './MissionApp'
import type { Events } from './types'
import {
  cacheStatusFixture,
  eventsFixture,
  launchDetailFixture,
  launchesFixture,
  starlinkFixture,
} from './test/fixtures'

vi.mock('./api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>()
  return {
    ...actual,
    missionApi: {
      launches: vi.fn(),
      launch: vi.fn(),
      events: vi.fn(),
      starlink: vi.fn(),
      cacheStatus: vi.fn(),
    },
    statsApi: { getStats: vi.fn() },
  }
})

function renderApp(locale: 'en' | 'fr' = 'en') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  // Locale épinglée (D8) : EN par défaut pour les assertions historiques.
  return render(
    <QueryClientProvider client={client}>
      <LocaleProvider initialLocale={locale}>
        <MissionApp />
      </LocaleProvider>
    </QueryClientProvider>,
  )
}

describe('MissionApp', () => {
  beforeEach(() => {
    vi.mocked(missionApi.launches).mockResolvedValue(launchesFixture)
    vi.mocked(missionApi.launch).mockResolvedValue(launchDetailFixture)
    vi.mocked(missionApi.events).mockResolvedValue(eventsFixture)
    vi.mocked(missionApi.starlink).mockResolvedValue(starlinkFixture)
    vi.mocked(missionApi.cacheStatus).mockResolvedValue(cacheStatusFixture)
    vi.mocked(statsApi.getStats).mockResolvedValue(FALLBACK_STATS)
  })

  afterEach(cleanup)

  it('renders LL2 missions and Space-Track orbital data', async () => {
    renderApp()

    expect(
      await screen.findByRole('heading', {
        name: 'Roman Space Telescope',
        level: 1,
      }),
    ).toBeInTheDocument()
    expect(
      await screen.findByRole('heading', { name: 'Starship Booster Static Fire' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Watch/ })).toBeVisible()
    expect(screen.getByRole('link', { name: /Details/ })).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'Add Roman Space Telescope to calendar' }),
    ).toHaveAttribute('download', 'roman-space-telescope.ics')
    expect(await screen.findByText('8,100')).toBeInTheDocument()
    expect(screen.getByText('STARLINK-1008')).toBeInTheDocument()
    expect(
      await screen.findByRole('img', { name: /Interactive 3D Earth with 2 calculated/ }, { timeout: 3_000 }),
    ).toBeInTheDocument()
    expect(screen.getByText('Drag to rotate')).toBeInTheDocument()
    expect(screen.getByText(/approximate, not live/)).toBeInTheDocument()
    expect(
      await screen.findByRole('heading', { name: 'Data cache status' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Space-Track Starlink')).toBeInTheDocument()
    expect(screen.getByText('LL2 rate-limit window')).toBeInTheDocument()
  })

  it('renders the boosters section with the global landing rate', async () => {
    // La source spacexnow ne publie pas de fiche par booster : le roster est
    // fourni localement par le test, dérivé du record du snapshot canonique.
    const record = FALLBACK_STATS.boosters;
    vi.mocked(statsApi.getStats).mockResolvedValue({
      ...FALLBACK_STATS,
      boosters: {
        ...record,
        list: [{
          serialNumber: record.recordBooster,
          type: 'Falcon 9 Block 5',
          flights: record.recordFlights,
          landed: record.recordFlights,
          attempted: record.recordFlights,
          landingRate: 100,
          status: 'active',
          lastFlight: FALLBACK_STATS.fetchedAt.slice(0, 10),
        }],
      },
    });
    renderApp()

    expect(
      await screen.findByRole('heading', { name: 'Boosters' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Overall landing rate')).toBeInTheDocument()
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.getByText('B1067')).toBeInTheDocument()
  })

  it('isolates a Space-Track outage from launch data', async () => {
    vi.mocked(missionApi.starlink).mockRejectedValue(
      new Error('Space-Track rate limit active'),
    )
    renderApp()

    // D6 : message générique localisé, jamais le message technique brut.
    expect(
      await screen.findByText('The data could not be retrieved. Please try again.', undefined, {
        timeout: 3_000,
      }),
    ).toBeInTheDocument()
    expect(screen.queryByText('Space-Track rate limit active')).not.toBeInTheDocument()
    expect(
      await screen.findByRole('heading', {
        name: 'Roman Space Telescope',
        level: 1,
      }),
    ).toBeInTheDocument()
  })

  it('labels limited stale orbital data without presenting it as complete', async () => {
    vi.mocked(missionApi.starlink).mockResolvedValue({
      ...starlinkFixture,
      stale: true,
      sampled: true,
      count: 6,
    })

    renderApp()

    expect(
      await screen.findByText('Limited bootstrap sample'),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Metrics below describe only this sample/),
    ).toBeInTheDocument()
  })

  it('filters missions and events with accessible controls', async () => {
    const user = userEvent.setup()
    renderApp()

    const missionSearch = await screen.findByRole('searchbox', {
      name: 'Search missions',
    })
    expect(screen.getByRole('heading', { name: 'Starlink Group 15-23' })).toBeInTheDocument()
    await user.type(missionSearch, 'Roman')
    expect(screen.queryByRole('heading', { name: 'Starlink Group 15-23' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('heading', { name: 'Roman Space Telescope' })).toHaveLength(2)

    const eventSearch = screen.getByRole('searchbox', { name: 'Search events' })
    await user.type(eventSearch, 'crew')
    expect(screen.getByText('No events match these filters.')).toBeInTheDocument()
  })

  it('opens rich mission details inside the app', async () => {
    const user = userEvent.setup()
    renderApp()

    await user.click(await screen.findByRole('button', { name: /Mission details/ }))

    const dialog = await screen.findByRole('dialog', { name: 'Roman Space Telescope' })
    expect(dialog).toBeInTheDocument()
    expect(within(dialog).getByText('B1072')).toBeInTheDocument()
    expect(screen.getByText('Official webcast')).toBeInTheDocument()
    expect(screen.getByText('Liftoff')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Close mission details' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps known mission data visible when detail enrichment fails', async () => {
    const user = userEvent.setup()
    vi.mocked(missionApi.launch).mockRejectedValue(new Error('LL2 rate limited'))
    renderApp()

    await user.click(await screen.findByRole('button', { name: /Mission details/ }))

    expect(
      await screen.findByText('Extended details are temporarily unavailable', undefined, {
        timeout: 3_000,
      }),
    ).toBeInTheDocument()
    expect(screen.getAllByText('60% favorable')).toHaveLength(2)
    // D6 : le message technique brut n’est jamais affiché à l’écran.
    expect(screen.queryByText('LL2 rate limited')).not.toBeInTheDocument()
    expect(screen.getByText('Launch Complex 39A')).toBeInTheDocument()
  })

  it('renders the mobile bottom navigation alongside the desktop nav', () => {
    renderApp()

    const mobileNav = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(mobileNav).toBeInTheDocument()
    expect(mobileNav).toBeVisible()
    expect(within(mobileNav).getAllByRole('link')).toHaveLength(4)
  })

  it('hides the events section and its nav entries on a fresh empty response', async () => {
    vi.mocked(missionApi.events).mockResolvedValue({
      total: 0,
      stale: false,
      sampled: false,
      results: [],
    })
    renderApp()

    // Attendre que l'app soit résolue (événements inclus) avant d'asserter l'absence.
    expect(await screen.findByText('8,100')).toBeInTheDocument()

    expect(document.querySelector('section#events')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Upcoming events' })).not.toBeInTheDocument()
    expect(screen.queryByText(/no upcoming events in the latest response/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Events' })).not.toBeInTheDocument()
    const mobileNav = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(within(mobileNav).queryByRole('link', { name: 'Events' })).not.toBeInTheDocument()
    expect(within(mobileNav).getAllByRole('link')).toHaveLength(3)
    // Les autres sections restent rendues (le trou « 02 » est accepté).
    expect(screen.getByRole('heading', { name: 'Mission manifest' })).toBeInTheDocument()
  })

  const staleEmptyCases: Array<{ label: string; payload: Events; notice: string }> = [
    {
      label: 'stale',
      payload: { total: 0, stale: true, sampled: false, results: [] },
      notice: 'Using the last successful LL2 event response stored on disk.',
    },
    {
      label: 'sampled',
      payload: { total: 0, stale: true, sampled: true, results: [] },
      notice: 'Using the bundled LL2 event snapshot until a live request succeeds.',
    },
  ]
  it.each(staleEmptyCases)('keeps a distinct, retryable state on a $label empty response', async ({ payload, notice }) => {
    const user = userEvent.setup()
    vi.mocked(missionApi.events).mockResolvedValue(payload)
    renderApp()

    expect(await screen.findByRole('heading', { name: 'Upcoming events' })).toBeInTheDocument()
    expect(await screen.findByText(notice)).toBeInTheDocument()
    expect(
      screen.getByText(
        'Stale data: no upcoming events in the latest response received.',
      ),
    ).toBeInTheDocument()
    // La section et ses entrées de nav restent visibles : jamais d'ancre morte.
    expect(screen.getAllByRole('link', { name: 'Events' }).length).toBeGreaterThan(0)
    const mobileNav = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(within(mobileNav).getByRole('link', { name: 'Events' })).toBeInTheDocument()

    const callsBefore = vi.mocked(missionApi.events).mock.calls.length
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() =>
      expect(vi.mocked(missionApi.events).mock.calls.length).toBeGreaterThan(callsBefore),
    )
  })

  it('keeps the events skeleton and nav entries while loading', async () => {
    vi.mocked(missionApi.events).mockImplementation(() => new Promise(() => {}))
    renderApp()

    expect(await screen.findByRole('heading', { name: 'Upcoming events' })).toBeInTheDocument()
    expect(screen.getAllByLabelText('Loading data').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: 'Events' }).length).toBeGreaterThan(0)
    const mobileNav = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(within(mobileNav).getAllByRole('link')).toHaveLength(4)
  })

  it('keeps the events error state and nav entries on failure', async () => {
    vi.mocked(missionApi.events).mockRejectedValue(new Error('LL2 events unavailable'))
    renderApp()

    // D6 : erreur technique brute jamais affichée, message générique localisé.
    expect(
      await screen.findByText('The data could not be retrieved. Please try again.', undefined, { timeout: 3_000 }),
    ).toBeInTheDocument()
    expect(screen.queryByText('LL2 events unavailable')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Upcoming events' })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Events' }).length).toBeGreaterThan(0)
    const mobileNav = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(within(mobileNav).getByRole('link', { name: 'Events' })).toBeInTheDocument()
  })

  it('labels the section as the LL2 events calendar, not SpaceX launches', async () => {
    renderApp()

    expect(
      await screen.findByText(/Launch Library 2 events involving SpaceX/),
    ).toBeInTheDocument()
    expect(
      screen.queryByText('Static fires, mission milestones, and other SpaceX activity.'),
    ).not.toBeInTheDocument()
  })

  it('bascule FR → EN via le toggle du header sans rechargement ni perte du dialog', async () => {
    const user = userEvent.setup()
    renderApp('fr')

    expect(
      await screen.findByText('Prochaine mission SpaceX'),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Performance SpaceX' })).toBeInTheDocument()
    const mobileNavFr = screen.getByRole('navigation', { name: 'Navigation principale' })
    expect(within(mobileNavFr).getByRole('link', { name: 'Événements' })).toBeInTheDocument()

    // Dialog ouvert conservé pendant la bascule (D8).
    await user.click(await screen.findByRole('button', { name: /Détails de la mission/ }))
    expect(await screen.findByRole('dialog', { name: 'Roman Space Telescope' })).toBeInTheDocument()

    const enButton = screen.getByRole('button', { name: 'EN' })
    await user.click(enButton)

    expect(screen.getByRole('dialog', { name: 'Roman Space Telescope' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'SpaceX Performance' })).toBeInTheDocument()
    expect(document.documentElement.lang).toBe('en')
    expect(document.title).toBe('SpaceX Mission Data')
    expect(enButton).toHaveFocus()
  })
})
