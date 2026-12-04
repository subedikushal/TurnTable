import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { AuthProvider } from '@/components/auth-provider';
import { HouseholdProvider } from '@/components/household-context';
import { PwaProvider } from '@/components/pwa-provider';
import { ToastProvider } from '@/components/ui/toast';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'TurnTable — Shared Household',
    template: '%s · TurnTable',
  },
  description:
    'Minimalist shared-household coordination for recurring responsibilities, swaps, shared expenses, settlements, and explainable analytics.',
  applicationName: 'TurnTable',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'TurnTable',
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: '/icons/icon.svg', type: 'image/svg+xml' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F8F8F6' },
    { media: '(prefers-color-scheme: dark)', color: '#10100F' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const clerkKey = process.env['NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY'];
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="font-sans antialiased">
        <AuthProvider {...(clerkKey ? { clerkPublishableKey: clerkKey } : {})}>
          <PwaProvider>
            <ToastProvider>
              <HouseholdProvider>{children}</HouseholdProvider>
            </ToastProvider>
          </PwaProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
