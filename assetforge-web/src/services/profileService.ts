import api from './api';
import type {
  PasswordChangePayload,
  PasswordChangeResult,
  ProfileUpdatePayload,
  ThemeMode,
  User,
} from '../types';

export const AVATAR_ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const AVATAR_ALLOWED_EXTENSIONS_LABEL = 'JPG, JPEG, PNG, or WebP';
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_MIN_DIMENSION = 64;
export const AVATAR_MAX_DIMENSION = 4096;

interface AxiosLikeError {
  response?: {
    status?: number;
    data?: {
      message?: string;
      errors?: Record<string, string[]>;
    };
  };
}

export function extractApiError(
  err: unknown,
  fallback: string
): { message: string; fieldErrors: Record<string, string> } {
  const axiosErr = err as AxiosLikeError;
  const status = axiosErr?.response?.status;
  const data = axiosErr?.response?.data;
  const rawErrors = data?.errors || {};

  const fieldErrors: Record<string, string> = {};
  for (const [key, messages] of Object.entries(rawErrors)) {
    if (Array.isArray(messages) && messages[0]) {
      fieldErrors[key] = messages[0];
    }
  }

  if (!axiosErr?.response) {
    return {
      message: 'Unable to reach the AssetForge API server. Please check your connection and try again.',
      fieldErrors,
    };
  }

  if (status === 429) {
    return {
      message: data?.message || 'Too many requests. Please wait a moment before trying again.',
      fieldErrors,
    };
  }

  const firstFieldMessage = Object.values(fieldErrors)[0];
  return {
    message: firstFieldMessage || data?.message || fallback,
    fieldErrors,
  };
}

export function resolveAvatarUrl(avatarUrl?: string | null): string | null {
  if (!avatarUrl || typeof avatarUrl !== 'string') {
    return null;
  }

  if (/^https?:\/\//i.test(avatarUrl) || avatarUrl.startsWith('blob:')) {
    return avatarUrl;
  }

  const configuredBase = import.meta.env.VITE_API_BASE_URL as string | undefined;
  if (configuredBase && /^https?:\/\//i.test(configuredBase)) {
    try {
      const origin = new URL(configuredBase).origin;
      return `${origin}${avatarUrl.startsWith('/') ? avatarUrl : `/${avatarUrl}`}`;
    } catch {
      return avatarUrl;
    }
  }

  return avatarUrl;
}

export async function getProfile(): Promise<User> {
  const res = await api.get('/profile');
  return res.data.data;
}

export async function updateProfile(
  payload: ProfileUpdatePayload
): Promise<{ user: User; message: string }> {
  const res = await api.put('/profile', payload);
  return {
    user: res.data.data,
    message: res.data.message || 'Profile updated successfully.',
  };
}

export async function updatePassword(
  payload: PasswordChangePayload
): Promise<PasswordChangeResult> {
  const res = await api.put('/profile/password', payload);
  return {
    message:
      res.data.message ||
      'Password updated successfully. Please sign in again with your new password.',
    requires_relogin: Boolean(res.data?.data?.requires_relogin ?? true),
  };
}

export async function uploadAvatar(
  file: File,
  onProgress?: (percent: number) => void
): Promise<{ user: User; message: string }> {
  const formData = new FormData();
  formData.append('avatar', file);

  const res = await api.post('/profile/avatar', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    transformRequest: [
      (data, headers) => {
        if (headers && typeof headers.delete === 'function') {
          headers.delete('Content-Type');
        }
        return data;
      },
    ],
    onUploadProgress: (progressEvent) => {
      if (!onProgress || !progressEvent.total) return;
      const percent = Math.min(100, Math.round((progressEvent.loaded * 100) / progressEvent.total));
      onProgress(percent);
    },
  });

  return {
    user: res.data.data,
    message: res.data.message || 'Profile avatar updated successfully.',
  };
}

export async function deleteAvatar(): Promise<{ user: User; message: string }> {
  const res = await api.delete('/profile/avatar');
  return {
    user: res.data.data,
    message: res.data.message || 'Profile avatar removed successfully.',
  };
}

export async function updateThemePreference(
  theme_preference: ThemeMode
): Promise<{ user?: User; message?: string }> {
  const res = await api.patch('/profile/preferences', { theme_preference });
  return {
    user: res?.data?.data,
    message: res?.data?.message,
  };
}
