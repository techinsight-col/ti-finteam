import { InjectionToken } from '@angular/core';
import { getRuntimeConfig } from '../remote-config';
import type { AuthConfig } from './auth-session';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface AuthBrowser {
  readonly href: string;
  readonly origin: string;
  replaceUrl(url: string): void;
  navigate(url: string): void;
}

export class SafeBrowserStorage implements KeyValueStorage {
  getItem(key: string): string | null {
    try {
      return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  setItem(key: string, value: string): void {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(key, value);
      }
    } catch {
      // El almacenamiento local puede estar bloqueado o lleno; la sesión sigue en memoria.
    }
  }

  removeItem(key: string): void {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(key);
      }
    } catch {
      // Nada que hacer si el almacenamiento no está disponible.
    }
  }
}

export const AUTH_CONFIG = new InjectionToken<AuthConfig>('AUTH_CONFIG', {
  providedIn: 'root',
  factory: () => {
    const config = getRuntimeConfig();
    return {
      supabaseUrl: config.supabaseUrl,
      supabaseAnonKey: config.supabaseAnonKey,
    };
  },
});

export const AUTH_STORAGE = new InjectionToken<KeyValueStorage>('AUTH_STORAGE', {
  providedIn: 'root',
  factory: () => new SafeBrowserStorage(),
});

export const AUTH_BROWSER = new InjectionToken<AuthBrowser>('AUTH_BROWSER', {
  providedIn: 'root',
  factory: () => ({
    get href(): string {
      return typeof window === 'undefined' ? '' : window.location.href;
    },
    get origin(): string {
      return typeof window === 'undefined' ? '' : window.location.origin;
    },
    replaceUrl(url: string): void {
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, document.title, url);
      }
    },
    navigate(url: string): void {
      if (typeof window !== 'undefined') {
        window.location.assign(url);
      }
    },
  }),
});

export const AUTH_FETCH = new InjectionToken<typeof fetch>('AUTH_FETCH', {
  providedIn: 'root',
  factory: () => (input, init) => globalThis.fetch(input, init),
});
