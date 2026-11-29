import React, { useCallback, useEffect, useState } from 'react';
import type { ThemeMode } from '../types';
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

function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAuthenticated } = useAuth();
  const [overridesByUser, setOverridesByUser] = useState<Record<number, ThemeMode>>({});
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(getSystemPrefersDark);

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

  const theme: ThemeMode =
    activeUserId === null
      ? 'light'
      : overridesByUser[activeUserId] ??
        readStoredUserTheme(activeUserId) ??
        backendPreference ??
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
    if (activeUserId !== null && backendPreference && !readStoredUserTheme(activeUserId)) {
      writeStoredUserTheme(activeUserId, backendPreference);
    }
  }, [activeUserId, backendPreference]);

  const setTheme = useCallback(
    (mode: ThemeMode) => {
      if (activeUserId === null) {
        return;
      }
      writeStoredUserTheme(activeUserId, mode);
      setOverridesByUser((prev) => ({
        ...prev,
        [activeUserId]: mode,
      }));
    },
    [activeUserId]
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
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};
