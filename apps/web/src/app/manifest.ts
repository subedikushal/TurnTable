import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'TurnTable — Shared Household',
    short_name: 'TurnTable',
    description:
      'Calm shared-household coordination for recurring responsibilities, swaps, expenses, settlements, and explainable insights.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    orientation: 'portrait-primary',
    background_color: '#F8F8F6',
    theme_color: '#F8F8F6',
    categories: ['lifestyle', 'productivity', 'finance'],
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: '/icons/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
      },
    ],
    shortcuts: [
      {
        name: 'Today',
        short_name: 'Today',
        description: 'View today’s responsibilities and net balance',
        url: '/',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'Add Expense',
        short_name: 'Expense',
        description: 'Log a shared household expense',
        url: '/expenses?new=1',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'Tasks & Swaps',
        short_name: 'Tasks',
        description: 'Upcoming household rotations and swap requests',
        url: '/tasks',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'Settle Up',
        short_name: 'Settle',
        description: 'Review balances and record settlements',
        url: '/expenses?tab=balances',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
      },
    ],
  };
}
