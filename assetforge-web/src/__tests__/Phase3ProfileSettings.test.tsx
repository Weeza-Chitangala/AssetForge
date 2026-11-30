import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../App';

const mockGet = vi.fn();
const mockPost = vi.fn();
const mockPut = vi.fn();
const mockPatch = vi.fn();
const mockDelete = vi.fn();

vi.mock('../services/api', () => ({
  default: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    put: (...args: unknown[]) => mockPut(...args),
    patch: (...args: unknown[]) => mockPatch(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
  },
  downloadBlob: vi.fn(),
}));

const techUser = {
  id: 301,
  name: 'Thabo Phiri',
  email: 'thabo@alpha.test',
  employee_number: 'EMP-042',
  job_title: 'Field Support Technician',
  phone: '+260 97 111 2222',
  status: 'active',
  avatar_url: null,
  has_avatar: false,
  theme_preference: 'light' as const,
  tenant: { id: 'tenant-a', name: 'Alpha Enterprise' },
  organization: { id: 'org-1', name: 'Alpha Group' },
  company: { id: 'comp-1', name: 'Alpha Zambia' },
  department: { id: 'dept-1', name: 'End-User Computing' },
  team: { id: 'team-1', name: 'Lusaka Support' },
  roles: ['Technician'],
  permissions: ['dashboard.view', 'assets.view', 'repairs.view'],
};

const adminUser = {
  ...techUser,
  id: 302,
  name: 'Chanda Mulenga',
  email: 'chanda@alpha.test',
  employee_number: 'EMP-001',
  job_title: 'IT Administrator',
  roles: ['Administrator'],
  permissions: ['dashboard.view', 'assets.view', 'settings.manage'],
};

describe('AssetForge Phase 3 Stage B Profile & Settings Integration', () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = '';
    mockGet.mockReset();
    mockPost.mockReset();
    mockPut.mockReset();
    mockPatch.mockReset();
    mockDelete.mockReset();

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  });

  it('loads personal profile details, keeps protected fields read-only, updates permitted fields, and renders inline 422 errors', async () => {
    localStorage.setItem('assetforge_token', 'tech-token');
    mockGet.mockImplementation((url: string) => {
      if (url === '/auth/me' || url === '/profile') {
        return Promise.resolve({ data: { data: techUser } });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    window.history.pushState({}, '', '/profile');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Account & Profile Settings/i })).toBeInTheDocument();
      expect(screen.getByDisplayValue('Thabo Phiri')).toBeInTheDocument();
    });

    const emailInput = screen.getByDisplayValue('thabo@alpha.test') as HTMLInputElement;
    const empInput = screen.getByDisplayValue('EMP-042') as HTMLInputElement;
    expect(emailInput).toBeDisabled();
    expect(empInput).toBeDisabled();

    expect(screen.getByText('Alpha Group')).toBeInTheDocument();
    expect(screen.getByText('Alpha Zambia')).toBeInTheDocument();
    expect(screen.getByText('End-User Computing')).toBeInTheDocument();
    expect(screen.getByText('Lusaka Support')).toBeInTheDocument();

    // Test validation error display first
    fireEvent.change(screen.getByLabelText(/Phone Number/i), { target: { value: 'abc' } });
    mockPut.mockRejectedValueOnce({
      response: {
        status: 422,
        data: {
          message: 'Phone format is invalid.',
          errors: { phone: ['Phone number must be 7 to 30 characters.'] },
        },
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /Save Profile Changes/i }));

    await waitFor(() => {
      expect(screen.getAllByText(/Phone number must be 7 to 30 characters\./i).length).toBeGreaterThanOrEqual(1);
    });

    // Save valid personal updates
    const updatedUser = {
      ...techUser,
      name: 'Thabo M. Phiri',
      job_title: 'Lead Systems Engineer',
      phone: '+260 97 999 8888',
    };
    mockPut.mockResolvedValueOnce({
      data: {
        success: true,
        message: 'Profile updated successfully.',
        data: updatedUser,
      },
    });

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Thabo M. Phiri' } });
    fireEvent.change(screen.getByLabelText(/Job Title/i), { target: { value: 'Lead Systems Engineer' } });
    fireEvent.change(screen.getByLabelText(/Phone Number/i), { target: { value: '+260 97 999 8888' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Profile Changes/i }));

    await waitFor(() => {
      expect(mockPut).toHaveBeenLastCalledWith('/profile', {
        name: 'Thabo M. Phiri',
        job_title: 'Lead Systems Engineer',
        phone: '+260 97 999 8888',
      });
      expect(screen.getByText('Profile updated successfully.')).toBeInTheDocument();
      expect(screen.getAllByText('Thabo M. Phiri').length).toBeGreaterThanOrEqual(2);
    });
  });

  it('validates, previews, uploads, falls back on image error, and deletes profile avatar', async () => {
    localStorage.setItem('assetforge_token', 'tech-token');
    mockGet.mockImplementation((url: string) => {
      if (url === '/auth/me' || url === '/profile') {
        return Promise.resolve({ data: { data: techUser } });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    window.history.pushState({}, '', '/profile');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByLabelText(/Choose profile picture/i)).toBeInTheDocument();
    });

    const fileInput = screen.getByLabelText(/Choose profile picture/i) as HTMLInputElement;

    // Invalid file type rejected client-side without calling backend
    const invalidSvg = new File(['<svg></svg>'], 'avatar.svg', { type: 'image/svg+xml' });
    fireEvent.change(fileInput, { target: { files: [invalidSvg] } });
    expect(screen.getByRole('alert')).toHaveTextContent(/Unsupported file type/i);
    expect(mockPost).not.toHaveBeenCalled();

    // Oversized (> 2 MB) rejected client-side
    const hugePng = new File([new Uint8Array(2 * 1024 * 1024 + 100)], 'huge.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [hugePng] } });
    expect(screen.getByRole('alert')).toHaveTextContent(/exceeds the 2 MB maximum upload size/i);
    expect(mockPost).not.toHaveBeenCalled();

    // Valid upload preview and save
    const validJpg = new File(['fake-jpeg'], 'portrait.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [validJpg] } });

    expect(screen.getByText(/Selected preview:/i)).toBeInTheDocument();

    const userWithAvatar = {
      ...techUser,
      avatar_url: '/api/v1/profile/avatar/301?v=abc123&expires=9999999999&signature=sig',
      has_avatar: true,
    };
    mockPost.mockResolvedValueOnce({
      data: {
        success: true,
        message: 'Profile avatar updated successfully.',
        data: userWithAvatar,
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /Save Avatar/i }));

    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith(
        '/profile/avatar',
        expect.any(FormData),
        expect.objectContaining({
          headers: { 'Content-Type': 'multipart/form-data' },
        })
      );
      expect(screen.getByText('Profile avatar updated successfully.')).toBeInTheDocument();
    });

    const avatarImages = screen.getAllByAltText(/Thabo Phiri profile avatar/i);
    expect(avatarImages.length).toBeGreaterThanOrEqual(1);

    // Expired/broken signed URL falls back cleanly to initials
    fireEvent.error(avatarImages[0]);
    expect(screen.getAllByText('TP').length).toBeGreaterThanOrEqual(1);

    // Delete avatar via modal confirmation
    mockDelete.mockResolvedValueOnce({
      data: {
        success: true,
        message: 'Profile avatar removed successfully.',
        data: techUser,
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /Remove Photo/i }));
    expect(screen.getByRole('heading', { name: /Remove Profile Picture/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Confirm Removal/i }));

    await waitFor(() => {
      expect(mockDelete).toHaveBeenCalledWith('/profile/avatar');
      expect(screen.getByText('Profile avatar removed successfully.')).toBeInTheDocument();
    });
  });

  it('handles password visibility toggles, failure states, and re-authentication redirect after password change', async () => {
    localStorage.setItem('assetforge_token', 'tech-token');
    mockGet.mockImplementation((url: string) => {
      if (url === '/auth/me' || url === '/profile') {
        return Promise.resolve({ data: { data: techUser } });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    window.history.pushState({}, '', '/profile');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByLabelText(/Current Password/i, { selector: 'input' })).toBeInTheDocument();
    });

    const currentInput = screen.getByLabelText(/Current Password/i, { selector: 'input' }) as HTMLInputElement;
    expect(currentInput.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'Show current password' }));
    expect(currentInput.type).toBe('text');

    fireEvent.change(currentInput, { target: { value: 'WrongOld1!' } });
    fireEvent.change(screen.getByLabelText(/New Password/i, { selector: 'input[name="password"]' }), {
      target: { value: 'NewStrong1!' },
    });
    fireEvent.change(
      screen.getByLabelText(/Confirm New Password/i, { selector: 'input[name="password_confirmation"]' }),
      { target: { value: 'NewStrong1!' } }
    );

    mockPut.mockRejectedValueOnce({
      response: {
        status: 422,
        data: {
          message: 'The current password is incorrect.',
          errors: { current_password: ['The current password is incorrect.'] },
        },
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /Update Password/i }));

    await waitFor(() => {
      expect(screen.getAllByText('The current password is incorrect.').length).toBeGreaterThanOrEqual(1);
      expect(window.location.pathname).toBe('/profile');
      expect(localStorage.getItem('assetforge_token')).toBe('tech-token');
    });

    mockPut.mockResolvedValueOnce({
      data: {
        success: true,
        message: 'Password updated successfully. All active sessions have been signed out for security. Please sign in again.',
        data: { requires_relogin: true },
      },
    });

    fireEvent.change(currentInput, { target: { value: 'OldStrong1!' } });
    fireEvent.click(screen.getByRole('button', { name: /Update Password/i }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/login');
      expect(localStorage.getItem('assetforge_token')).toBeNull();
      expect(
        screen.getByText(/All active sessions have been signed out for security/i)
      ).toBeInTheDocument();
    });
  });

  it('persists theme preference from the Settings profile card and handles session expiry cleanly', async () => {
    localStorage.setItem('assetforge_token', 'admin-token');
    mockGet.mockImplementation((url: string) => {
      if (url === '/auth/me' || url === '/profile') {
        return Promise.resolve({ data: { data: adminUser } });
      }
      return Promise.resolve({ data: { data: [] } });
    });
    mockPatch.mockResolvedValueOnce({
      data: {
        success: true,
        message: 'Profile preferences updated successfully.',
        data: { ...adminUser, theme_preference: 'dark' },
      },
    });

    window.history.pushState({}, '', '/settings');
    render(<App />);

    // Administrator sees both My Profile and preserved System Settings tabs
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'My Profile' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Categories' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Suppliers' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: 'My Profile' }));

    await waitFor(() => {
      expect(screen.getByRole('radiogroup', { name: 'Account theme preference' })).toBeInTheDocument();
    });

    const darkRadio = screen
      .getByRole('radiogroup', { name: 'Account theme preference' })
      .querySelector('button:nth-child(2)') as HTMLButtonElement;
    fireEvent.click(darkRadio);

    await waitFor(() => {
      expect(mockPatch).toHaveBeenCalledWith('/profile/preferences', { theme_preference: 'dark' });
      expect(document.documentElement.classList.contains('dark')).toBe(true);
    });

    // Simulate 401 session expiry interceptor event
    localStorage.removeItem('assetforge_token');
    window.dispatchEvent(new Event('assetforge:unauthorized'));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/login');
    });
  });

  it('keeps reference-data tabs restricted for non-admin roles while allowing access to My Profile', async () => {
    localStorage.setItem('assetforge_token', 'tech-token');
    mockGet.mockImplementation((url: string) => {
      if (url === '/auth/me' || url === '/profile') {
        return Promise.resolve({ data: { data: techUser } });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    window.history.pushState({}, '', '/settings');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'My Profile' })).toBeInTheDocument();
      expect(screen.getByDisplayValue('Thabo Phiri')).toBeInTheDocument();
    });

    expect(screen.queryByRole('tab', { name: 'Categories' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Suppliers' })).not.toBeInTheDocument();
    expect(mockGet).not.toHaveBeenCalledWith('/categories');
    expect(mockGet).not.toHaveBeenCalledWith('/companies');
  });
});
