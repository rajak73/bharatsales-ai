import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { CurrentUserContext } from '../../contexts/CurrentUserContext';
import { ROLES, type CurrentUser } from '../../lib/auth';
import { RequireRole } from './RequireRole';

function renderAt(user: CurrentUser, roles: string[], redirectTo?: string) {
  render(
    <CurrentUserContext.Provider value={user}>
      <MemoryRouter initialEntries={['/dashboard/secret']}>
        <Routes>
          <Route path="/dashboard" element={<p>dashboard home</p>} />
          <Route path="/elsewhere" element={<p>elsewhere</p>} />
          <Route
            path="/dashboard/secret"
            element={
              <RequireRole roles={roles} redirectTo={redirectTo}>
                <p>secret page</p>
              </RequireRole>
            }
          />
        </Routes>
      </MemoryRouter>
    </CurrentUserContext.Provider>,
  );
}

const user = (role: string, platformAdmin = false): CurrentUser => ({ name: 'U', email: '', role, platformAdmin });

describe('RequireRole', () => {
  afterEach(cleanup);

  it('renders the page for an allowed role', () => {
    renderAt(user(ROLES.SALES_MANAGER), [ROLES.SALES_MANAGER]);
    expect(screen.getByText('secret page')).toBeTruthy();
  });

  it('redirects other roles to the dashboard home', () => {
    renderAt(user(ROLES.SALES_REP), [ROLES.SALES_MANAGER]);
    expect(screen.queryByText('secret page')).toBeNull();
    expect(screen.getByText('dashboard home')).toBeTruthy();
  });

  it('honours a custom redirect', () => {
    renderAt(user(ROLES.DISTRIBUTOR), [ROLES.ORG_ADMIN], '/elsewhere');
    expect(screen.getByText('elsewhere')).toBeTruthy();
  });

  it('lets a platformAdmin into a Super Admin page', () => {
    renderAt(user(ROLES.ORG_ADMIN, true), [ROLES.SUPER_ADMIN]);
    expect(screen.getByText('secret page')).toBeTruthy();
  });
});
