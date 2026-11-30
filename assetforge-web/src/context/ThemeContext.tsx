import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { ThemeMode } from '../types';
import { extractApiError, updateThemePreference } from '../services/profileService';
import { useAuth } from './useAuth';
import { ThemeContext } from './useTheme';

function isValidThemeMode(value: unknown): value is ThemeMode {
  return value === 'light' || value === 'dark' || value === 'system';
}

function getUserThemeStorageKey(userId: number): string {
  return `assetforge_theme_user_${userId}`;
}

function readStoredUserTheme(userId: number): ThemeMode | null {
  try {
    const raw = localStorage.getItem(getUserThemeStorageKey(userId));
    return isValidThemeMode(raw) ? raw : null;
  } catch {
    return null;
  }
}

function writeStoredUserTheme(userId: number, mode: ThemeMode): void {
  try {
    localStorage.setItem(getUserThemeStorageKey(userId), mode);
  } catch {
    // Ignore storage quota/availability failures cleanly
  }
}

function removeStoredUserTheme(userId: number): void {
  try {
    localStorage.removeItem(getUserThemeStorageKey(userId));
  } catch {
    // Ignore storage removal errors cleanly
  }
}

function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAuthenticated, updateUser } = useAuth();
  const [overridesByUser, setOverridesByUser] = useState<Record<number, ThemeMode>>({});
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(getSystemPrefersDark);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const requestSeqRef = useRef<number>(0);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleMediaChange = (event: MediaQueryListEvent) => {
      setSystemPrefersDark(event.matches);
    };

    mediaQuery.addEventListener('change', handleMediaChange);
    return () => mediaQuery.removeEventListener('change', handleMediaChange);
  }, []);

  const activeUserId = isAuthenticated && user ? user.id : null;
  const backendPreference = isValidThemeMode(user?.theme_preference) ? user.theme_preference : null;

  // Authoritative server preference takes precedence over stale browser cache once authenticated.
  const theme: ThemeMode =
    activeUserId === null
      ? 'light'
      : overridesByUser[activeUserId] ??
        backendPreference ??
        readStoredUserTheme(activeUserId) ??
        'light';

  const resolvedTheme: 'light' | 'dark' =
    activeUserId === null
      ? 'light'
      : theme === 'system'
        ? systemPrefersDark
          ? 'dark'
          : 'light'
        : theme;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', resolvedTheme === 'dark');
    root.style.colorScheme = resolvedTheme;
  }, [resolvedTheme]);

  useEffect(() => {
    if (activeUserId !== null && backendPreference) {
      writeStoredUserTheme(activeUserId, backendPreference);
    }
  }, [activeUserId, backendPreference]);

  const setTheme = useCallback(
    (mode: ThemeMode) => {
      if (activeUserId === null) {
        return;
      }

      const previousOverride = overridesByUser[activeUserId];
      const previousStored = readStoredUserTheme(activeUserId);

      writeStoredUserTheme(activeUserId, mode);
      setOverridesByUser((prev) => ({
        ...prev,
        [activeUserId]: mode,
      }));
      setSyncError(null);
      setSyncing(true);

      const seq = ++requestSeqRef.current;

      Promise.resolve(updateThemePreference(mode))
        .then((res) => {
          if (seq !== requestSeqRef.current) return;
          if (res?.user) {
            updateUser(res.user);
            setOverridesByUser((prev) => {
              const next = { ...prev };
              delete next[activeUserId];
              return next;
            });
          } else if (user) {
            updateUser({ ...user, theme_preference: mode });
          }
          setSyncing(false);
        })
        .catch((err: unknown) => {
          if (seq !== requestSeqRef.current) return;

          if (previousStored) {
            writeStoredUserTheme(activeUserId, previousStored);
          } else {
            removeStoredUserTheme(activeUserId);
          }

          setOverridesByUser((prev) => {
            const next = { ...prev };
            if (previousOverride) {
              next[activeUserId] = previousOverride;
            } else {
              delete next[activeUserId];
            }
            return next;
          });

          const parsed = extractApiError(err, 'Unable to save theme preference.');
          setSyncError(parsed.message);
          setSyncing(false);
        });
    },
    [activeUserId, overridesByUser, updateUser, user]
  );

  const toggleTheme = useCallback(() => {
    if (activeUserId === null) {
      return;
    }
    const nextMode: ThemeMode = resolvedTheme === 'dark' ? 'light' : 'dark';
    setTheme(nextMode);
  }, [activeUserId, resolvedTheme, setTheme]);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        resolvedTheme,
        setTheme,
        toggleTheme,
        syncing,
        syncError,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};
