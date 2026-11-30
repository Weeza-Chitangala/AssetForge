import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../App';

const mockGet = vi.fn();
const mockPost = vi.fn();
const mockPatch = vi.fn();

vi.mock('../services/api', () => ({
  default: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    put: vi.fn(),
    patch: (...args: unknown[]) => mockPatch(...args),
    delete: vi.fn(),
  },
  downloadBlob: vi.fn(),
}));

const dashboardPayload = {
  kpis: {
    total_assets: 12,
    total_valuation: '24000.00',
    assets_in_repair: 1,
    total_repair_spend: '350.00',
    active_warranties: 10,
    expiring_warranties: 1,
    expired_warranties: 1,
  },
  breakdowns: {
    by_status: [{ id: 's1', name: 'Available', color: '#10b981', count: 8 }],
    by_category: [{ id: 'c1', name: 'Laptops', code: 'LAP', count: 12 }],
  },
  activity: {
    recent_repairs: [],
    recent_movements: [],
  },
};

const userOne = {
  id: 101,
  name: 'Alice Admin',
  email: 'alice@alpha.test',
  status: 'active',
  tenant: { id: 't1', name: 'Alpha Corp' },
  organization: { id: null, name: null },
  company: { id: null, name: null },
  department: { id: null, name: null },
  team: { id: null, name: null },
  roles: ['Administrator'],
  permissions: ['dashboard.view', 'assets.view', 'audit.view'],
};

const userTwo = {
  id: 202,
  name: 'Bob Tech',
  email: 'bob@alpha.test',
  status: 'active',
  tenant: { id: 't1', name: 'Alpha Corp' },
  organization: { id: null, name: null },
  company: { id: null, name: null },
  department: { id: null, name: null },
  team: { id: null, name: null },
  roles: ['Technician'],
  permissions: ['dashboard.view', 'assets.view'],
};

function stubMatchMedia(prefersDark: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: query === '(prefers-color-scheme: dark)' ? prefersDark : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

describe('AssetForge Per-User Theme System', () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = '';
    stubMatchMedia(false);
    mockGet.mockReset();
    mockPost.mockReset();
    mockPatch.mockReset();
    mockPatch.mockResolvedValue({ data: { success: true } });
    window.history.pushState({}, '', '/dashboard');
  });

  it('defaults to light mode, toggles to dark mode cleanly, and persists across refresh for the user', async () => {
    localStorage.setItem('assetforge_token', 'token-user-1');
    mockGet.mockImplementation((url: string) => {
      if (url === '/auth/me') {
        return Promise.resolve({ data: { data: userOne } });
      }
      if (url === '/dashboard/summary') {
        return Promise.resolve({ data: { data: dashboardPayload } });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Executive ITAM Dashboard')).toBeInTheDocument();
    });

    expect(document.documentElement.classList.contains('dark')).toBe(false);
    const toDarkBtn = screen.getByRole('button', { name: 'Switch to dark theme' });
    expect(toDarkBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(toDarkBtn);

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem('assetforge_theme_user_101')).toBe('dark');
    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    // Simulate full browser reload with persisted token and per-user theme cache
    cleanup();
    document.documentElement.classList.remove('dark');
    window.history.pushState({}, '', '/dashboard');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Executive ITAM Dashboard')).toBeInTheDocument();
      expect(document.documentElement.classList.contains('dark')).toBe(true);
    });
  });

  it('isolates theme preferences per user across logout and multi-user login', async () => {
    localStorage.setItem('assetforge_token', 'token-user-1');
    mockGet.mockImplementation((url: string) => {
      if (url === '/auth/me') {
        return Promise.resolve({ data: { data: userOne } });
      }
      if (url === '/dashboard/summary') {
        return Promise.resolve({ data: { data: dashboardPayload } });
      }
      return Promise.resolve({ data: { data: [] } });
    });
    mockPost.mockResolvedValue({ data: { success: true } });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeInTheDocument();
    });

    // User 101 activates dark theme
    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem('assetforge_theme_user_101')).toBe('dark');

    // User 101 logs out -> unauthenticated view resets DOM dark class cleanly
    fireEvent.click(screen.getByRole('button', { name: /Logout/i }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/login');
      expect(document.documentElement.classList.contains('dark')).toBe(false);
      expect(screen.getByPlaceholderText('admin@assetforge.com')).toBeInTheDocument();
    });

    // User 202 logs in on the same browser -> receives Light Mode, never User 101's Dark Mode
    mockPost.mockResolvedValueOnce({
      data: {
        data: {
          token: 'token-user-2',
          user: userTwo,
        },
      },
    });
    fireEvent.change(screen.getByPlaceholderText('admin@assetforge.com'), {
      target: { value: 'bob@alpha.test' },
    });
    fireEvent.change(screen.getByPlaceholderText('••••••••'), {
      target: { value: 'Password123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Sign In to Workspace/i }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/dashboard');
      expect(screen.getByText('Bob Tech')).toBeInTheDocument();
    });

    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(localStorage.getItem('assetforge_theme_user_202')).toBeNull();
    expect(localStorage.getItem('assetforge_theme_user_101')).toBe('dark');
  });

  it('supports System theme mode following OS prefers-color-scheme', async () => {
    stubMatchMedia(true);
    localStorage.setItem('assetforge_token', 'token-user-2');
    mockGet.mockImplementation((url: string) => {
      if (url === '/auth/me') {
        return Promise.resolve({ data: { data: userTwo } });
      }
      if (url === '/dashboard/summary') {
        return Promise.resolve({ data: { data: dashboardPayload } });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Executive ITAM Dashboard')).toBeInTheDocument();
    });

    expect(document.documentElement.classList.contains('dark')).toBe(false);

    const systemRadio = screen.getByRole('radio', { name: /System/i });
    fireEvent.click(systemRadio);

    expect(localStorage.getItem('assetforge_theme_user_202')).toBe('system');
    expect(systemRadio).toHaveAttribute('aria-checked', 'true');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(mockPatch).toHaveBeenCalledWith('/profile/preferences', { theme_preference: 'system' });
  });

  it('prioritises server theme_preference over stale localStorage and reverts if API sync fails', async () => {
    localStorage.setItem('assetforge_token', 'token-user-1');
    localStorage.setItem('assetforge_theme_user_101', 'light');
    mockGet.mockImplementation((url: string) => {
      if (url === '/auth/me') {
        return Promise.resolve({ data: { data: { ...userOne, theme_preference: 'dark' } } });
      }
      if (url === '/dashboard/summary') {
        return Promise.resolve({ data: { data: dashboardPayload } });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Executive ITAM Dashboard')).toBeInTheDocument();
      expect(document.documentElement.classList.contains('dark')).toBe(true);
    });
    expect(localStorage.getItem('assetforge_theme_user_101')).toBe('dark');

    // Simulate backend failure when toggling back to light -> reverts to dark cleanly
    mockPatch.mockRejectedValueOnce({
      response: { status: 500, data: { message: 'Unable to save preference.' } },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Switch to light theme' }));

    await waitFor(() => {
      expect(document.documentElement.classList.contains('dark')).toBe(true);
      expect(localStorage.getItem('assetforge_theme_user_101')).toBe('dark');
    });
  });
});
