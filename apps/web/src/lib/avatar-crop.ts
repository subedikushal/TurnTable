'use client';

export interface PresetAvatarOption {
  id: string;
  label: string;
  bg: string;
  accent: string;
  ring: string;
  pattern: 'orbital' | 'arc' | 'horizon' | 'prism' | 'rings' | 'duo';
}

export const PRESET_AVATARS: PresetAvatarOption[] = [
  {
    id: 'forest',
    label: 'Forest',
    bg: '#14261E',
    accent: '#34B582',
    ring: '#E8F5EE',
    pattern: 'orbital',
  },
  {
    id: 'terracotta',
    label: 'Terracotta',
    bg: '#3B1E15',
    accent: '#E87654',
    ring: '#FBECE6',
    pattern: 'arc',
  },
  {
    id: 'indigo',
    label: 'Slate',
    bg: '#1A2040',
    accent: '#7C92F5',
    ring: '#EDF0FC',
    pattern: 'rings',
  },
  {
    id: 'sage',
    label: 'Sage',
    bg: '#E7F3EC',
    accent: '#176B4B',
    ring: '#84BFA5',
    pattern: 'horizon',
  },
  {
    id: 'sand',
    label: 'Sand',
    bg: '#F4EFE4',
    accent: '#B36B2C',
    ring: '#D7C7A9',
    pattern: 'duo',
  },
  {
    id: 'charcoal',
    label: 'Ink',
    bg: '#181816',
    accent: '#F5F4F0',
    ring: '#62605A',
    pattern: 'prism',
  },
];

/**
 * Center-crops and compresses any image file on-device to a crisp 256x256 avatar data URI.
 */
export async function cropImageFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a PNG, JPEG, or WebP image file.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image is too large (max 10 MB before compression).');
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image.'));
      el.src = bitmapUrl;
    });

    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is unavailable in this browser.');

    const srcSide = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = Math.floor((img.naturalWidth - srcSide) / 2);
    const sy = Math.floor((img.naturalHeight - srcSide) / 2);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, srcSide, srcSide, 0, 0, size, size);

    const webp = canvas.toDataURL('image/webp', 0.86);
    if (webp.startsWith('data:image/webp;base64,') && webp.length < 220_000) {
      return webp;
    }
    return canvas.toDataURL('image/jpeg', 0.84);
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

/**
 * Renders one of the minimalist geometric presets into a 256x256 PNG data URI.
 */
export function renderPresetAvatarPng(preset: PresetAvatarOption): string {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable');

  ctx.fillStyle = preset.bg;
  ctx.fillRect(0, 0, size, size);

  if (preset.pattern === 'orbital') {
    ctx.strokeStyle = preset.ring;
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(128, 128, 72, 0.3, Math.PI * 1.65);
    ctx.stroke();
    ctx.fillStyle = preset.accent;
    ctx.beginPath();
    ctx.arc(128, 128, 28, 0, Math.PI * 2);
    ctx.fill();
  } else if (preset.pattern === 'arc') {
    ctx.fillStyle = preset.accent;
    ctx.beginPath();
    ctx.arc(128, 168, 86, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = preset.ring;
    ctx.beginPath();
    ctx.arc(128, 92, 26, 0, Math.PI * 2);
    ctx.fill();
  } else if (preset.pattern === 'rings') {
    ctx.strokeStyle = preset.ring;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(128, 128, 80, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = preset.accent;
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(128, 128, 44, 0, Math.PI * 2);
    ctx.stroke();
  } else if (preset.pattern === 'horizon') {
    ctx.fillStyle = preset.ring;
    ctx.fillRect(0, 140, 256, 116);
    ctx.fillStyle = preset.accent;
    ctx.beginPath();
    ctx.arc(128, 140, 52, Math.PI, 0);
    ctx.fill();
  } else if (preset.pattern === 'duo') {
    ctx.fillStyle = preset.ring;
    ctx.beginPath();
    ctx.arc(98, 128, 56, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = preset.accent;
    ctx.beginPath();
    ctx.arc(158, 128, 56, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.strokeStyle = preset.ring;
    ctx.lineWidth = 10;
    ctx.strokeRect(56, 56, 144, 144);
    ctx.fillStyle = preset.accent;
    ctx.beginPath();
    ctx.moveTo(128, 72);
    ctx.lineTo(182, 178);
    ctx.lineTo(74, 178);
    ctx.closePath();
    ctx.fill();
  }

  return canvas.toDataURL('image/png');
}
