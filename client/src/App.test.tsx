import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { navGroups, rolesForRoute } from './components/layout/navConfig';

describe('App routes', () => {
  beforeAll(() => {
    // ScrollToTop calls it on every navigation; jsdom does not implement it.
    window.scrollTo = () => {};
  });
  afterEach(cleanup);

  // App builds every dashboard route up front and rolesForRoute() throws for a
  // path without a role list, so a missing navConfig entry would blank the
  // whole app. Rendering any URL catches it.
  it('builds the route table and shows the 404 page for an unknown URL', async () => {
    render(
      <MemoryRouter initialEntries={['/no-such-page']}>
        <App />
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.title).toBe('Page Not Found | BharatSales AI'));
  });

  it('renders the free beat planner with a worked example', async () => {
    const { findByText } = render(
      <MemoryRouter initialEntries={['/tools/beat-planner']}>
        <App />
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.title).toBe('Beat Planning Calculator | BharatSales AI'));
    expect(await findByText('Beats needed')).toBeTruthy();
    expect(await findByText('Share on WhatsApp')).toBeTruthy();
  });

  it('renders a guide page', async () => {
    const { findByRole } = render(
      <MemoryRouter initialEntries={['/guides/beat-planning']}>
        <App />
      </MemoryRouter>,
    );
    expect(await findByRole('heading', { level: 1, name: 'How to plan sales beats for your field team' })).toBeTruthy();
  });

  it('every sidebar link has a role list', () => {
    for (const item of navGroups.flatMap((g) => g.items)) {
      expect(rolesForRoute(item.href).length, item.href).toBeGreaterThan(0);
    }
  });
});
