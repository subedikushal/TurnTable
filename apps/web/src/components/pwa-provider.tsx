'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type ThemeChoice = 'system' | 'light' | 'dark';

interface PwaContextValue {
  isOnline: boolean;
  isStandalone: boolean;
  isIos: boolean;
  canPromptInstall: boolean;
  installDismissed: boolean;
  dismissInstallBanner: () => void;
  triggerInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  theme: ThemeChoice;
  setTheme: (theme: ThemeChoice) => void;
}

const PwaContext = createContext<PwaContextValue | null>(null);

const INSTALL_DISMISSED_KEY = 'turntable:pwa-install-dismissed';
const THEME_KEY = 'turntable:theme';

export function PwaProvider({ children }: { children: ReactNode }) {
  const [isOnline, setIsOnline] = useState(true);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installDismissed, setInstallDismissed] = useState(true);
  const [theme, setThemeState] = useState<ThemeChoice>('system');

  useEffect(() => {
    setIsOnline(navigator.onLine);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const nav = navigator as Navigator & { standalone?: boolean };
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
    setIsStandalone(standalone);

    const ua = navigator.userAgent.toLowerCase();
    const iosDevice = /iphone|ipad|ipod/.test(ua) && !('MSStream' in window);
    setIsIos(iosDevice);

    try {
      setInstallDismissed(localStorage.getItem(INSTALL_DISMISSED_KEY) === '1');
      const savedTheme = localStorage.getItem(THEME_KEY) as ThemeChoice | null;
      if (savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'system') {
        setThemeState(savedTheme);
        applyThemeAttribute(savedTheme);
      }
    } catch {
      // ignore storage errors
    }

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setIsStandalone(true);
      setDeferredPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);

    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
    } else if ('serviceWorker' in navigator) {
      // Also register in local dev so installable PWA criteria work cleanly on localhost
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
    }

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const setTheme = useCallback((next: ThemeChoice) => {
    setThemeState(next);
    applyThemeAttribute(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const dismissInstallBanner = useCallback(() => {
    setInstallDismissed(true);
    try {
      localStorage.setItem(INSTALL_DISMISSED_KEY, '1');
    } catch {
      // ignore
    }
  }, []);

  const triggerInstall = useCallback(async (): Promise<
    'accepted' | 'dismissed' | 'unavailable'
  > => {
    if (!deferredPrompt) return 'unavailable';
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
      setIsStandalone(true);
    }
    return outcome;
  }, [deferredPrompt]);

  const value = useMemo<PwaContextValue>(
    () => ({
      isOnline,
      isStandalone,
      isIos,
      canPromptInstall: deferredPrompt !== null,
      installDismissed,
      dismissInstallBanner,
      triggerInstall,
      theme,
      setTheme,
    }),
    [
      isOnline,
      isStandalone,
      isIos,
      deferredPrompt,
      installDismissed,
      dismissInstallBanner,
      triggerInstall,
      theme,
      setTheme,
    ],
  );

  return <PwaContext.Provider value={value}>{children}</PwaContext.Provider>;
}

function applyThemeAttribute(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === 'system') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', choice);
  }
}

export function usePwa(): PwaContextValue {
  const ctx = useContext(PwaContext);
  if (!ctx) throw new Error('usePwa must be used inside PwaProvider');
  return ctx;
}
