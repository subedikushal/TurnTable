'use client';

import { useState } from 'react';

const AVATAR_PALETTE = [
  { bg: '#E7F3EC', fg: '#155C40' },
  { bg: '#EAEFF9', fg: '#2F4394' },
  { bg: '#FAEDE8', fg: '#A33E21' },
  { bg: '#F4F1E4', fg: '#785A14' },
  { bg: '#ECEBF5', fg: '#4D3F8F' },
  { bg: '#E7F3F2', fg: '#135D58' },
];

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

export function MemberAvatar({
  name,
  seed,
  avatarUrl,
  size = 'md',
}: {
  name: string;
  seed?: string;
  avatarUrl?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const palette = AVATAR_PALETTE[hashString(seed ?? name) % AVATAR_PALETTE.length]!;
  const sizeClass =
    size === 'xs'
      ? 'h-6 w-6 text-[10px]'
      : size === 'sm'
        ? 'h-7 w-7 text-[11px]'
        : size === 'lg'
          ? 'h-11 w-11 text-sm'
          : size === 'xl'
            ? 'h-20 w-20 text-xl'
            : 'h-9 w-9 text-xs';

  if (avatarUrl && !imgFailed) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        onError={() => setImgFailed(true)}
        className={`inline-block shrink-0 rounded-full border border-[var(--border-hairline)] object-cover ${sizeClass}`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      style={{ backgroundColor: palette.bg, color: palette.fg }}
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold tracking-tight ${sizeClass}`}
    >
      {getInitials(name)}
    </span>
  );
}

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="64" height="64" rx="16" fill="#14201B" />
      <circle cx="32" cy="32" r="20" stroke="#547266" strokeWidth="4.5" />
      <path
        d="M51.1 37.9A20 20 0 0 1 25.1 50.8"
        stroke="#34B582"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <path
        d="M17.2 45.4A20 20 0 0 1 19.6 16.3"
        stroke="#F7F6F2"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <path
        d="M27.8 12.4A20 20 0 0 1 51.6 28.2"
        stroke="#F7F6F2"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <circle cx="32" cy="32" r="11" stroke="#547266" strokeWidth="1.2" />
      <circle cx="32" cy="32" r="5" fill="#34B582" />
    </svg>
  );
}
