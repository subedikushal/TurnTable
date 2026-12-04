'use client';

import {
  Camera,
  Check,
  Download,
  Home,
  LogOut,
  Monitor,
  Moon,
  Share,
  Shield,
  Smartphone,
  Sun,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { AppShell } from '@/components/app-shell';
import { useAuthActions } from '@/components/auth-provider';
import { useHousehold } from '@/components/household-context';
import { usePwa } from '@/components/pwa-provider';
import { MemberAvatar } from '@/components/ui/avatar';
import { CardSkeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { apiFetch, ApiProblemError, type MeResponseDto } from '@/lib/api';
import {
  cropImageFileToDataUrl,
  PRESET_AVATARS,
  renderPresetAvatarPng,
  type PresetAvatarOption,
} from '@/lib/avatar-crop';

export default function ProfilePage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { me, households, activeHouseholdId, selectHousehold, refreshAll } = useHousehold();
  const { clerkEnabled, signOutAll, openSecuritySettings } = useAuthActions();
  const { isStandalone, isIos, canPromptInstall, triggerInstall, theme, setTheme } = usePwa();
  const { toast } = useToast();

  const [displayName, setDisplayName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [savingAvatar, setSavingAvatar] = useState(false);

  useEffect(() => {
    if (me) {
      setDisplayName(me.user.display_name);
      setAvatarUrl(me.user.avatar_url ?? null);
    }
  }, [me]);

  const persistAvatar = async (nextUrl: string | null, successMessage: string) => {
    setSavingAvatar(true);
    try {
      const updated = await apiFetch<MeResponseDto>('/me', {
        method: 'PATCH',
        body: { avatar_url: nextUrl },
      });
      setAvatarUrl(updated.user.avatar_url ?? null);
      await refreshAll();
      toast(successMessage);
    } catch (err) {
      toast(err instanceof ApiProblemError ? err.message : 'Unable to update avatar', 'error');
    } finally {
      setSavingAvatar(false);
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setSavingAvatar(true);
    try {
      const croppedDataUrl = await cropImageFileToDataUrl(file);
      await persistAvatar(croppedDataUrl, 'Profile photo updated');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not process image', 'error');
      setSavingAvatar(false);
    }
  };

  const handleSelectPreset = async (preset: PresetAvatarOption) => {
    try {
      const dataUrl = renderPresetAvatarPng(preset);
      await persistAvatar(dataUrl, `Applied ${preset.label} avatar`);
    } catch {
      toast('Could not apply preset avatar', 'error');
    }
  };

  const handleSaveName = async (event: FormEvent) => {
    event.preventDefault();
    if (!displayName.trim()) return;
    setSavingName(true);
    try {
      await apiFetch<MeResponseDto>('/me', {
        method: 'PATCH',
        body: { display_name: displayName.trim() },
      });
      await refreshAll();
      toast('Display name updated');
    } catch (err) {
      toast(err instanceof ApiProblemError ? err.message : 'Unable to save display name', 'error');
    } finally {
      setSavingName(false);
    }
  };

  const handleSwitchHousehold = (id: string) => {
    selectHousehold(id);
    toast('Switched active household');
    router.push('/');
  };

  return (
    <AppShell>
      {!me ? (
        <div className="space-y-4">
          <CardSkeleton lines={3} />
          <CardSkeleton lines={2} />
        </div>
      ) : (
        <div className="space-y-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-[-0.03em]">Profile</h1>
            <p className="text-xs text-[var(--ink-muted)]">
              Manage your avatar, display name, connected sign-in, and device preferences
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Avatar Studio Card */}
            <section className="tt-card space-y-5 p-6">
              <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
                <div className="relative">
                  <MemberAvatar
                    name={me.user.display_name}
                    seed={me.user.id}
                    avatarUrl={avatarUrl}
                    size="xl"
                  />
                  <button
                    type="button"
                    disabled={savingAvatar}
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Upload new profile photo"
                    className="absolute -bottom-1 -right-1 flex h-9 w-9 items-center justify-center rounded-full border-2 border-[var(--bg-surface)] bg-[var(--accent)] text-white shadow-sm transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
                  >
                    <Camera className="h-4 w-4" />
                  </button>
                </div>

                <div className="min-w-0 flex-1 text-center sm:text-left">
                  <h2 className="truncate text-lg font-semibold tracking-[-0.02em]">
                    {me.user.display_name}
                  </h2>
                  <p className="truncate text-xs text-[var(--ink-muted)]">
                    {me.user.email ?? 'Signed-in TurnTable member'}
                  </p>
                  <div className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start">
                    <button
                      type="button"
                      disabled={savingAvatar}
                      onClick={() => fileInputRef.current?.click()}
                      className="tt-btn-primary min-h-9 px-3.5 text-xs"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      {savingAvatar ? 'Saving…' : 'Upload photo'}
                    </button>
                    {avatarUrl && (
                      <button
                        type="button"
                        disabled={savingAvatar}
                        onClick={() => void persistAvatar(null, 'Reverted to initials')}
                        className="tt-btn-secondary min-h-9 px-3 text-xs"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
                aria-label="Choose profile photo file"
              />

              {/* Minimalist Preset Avatars */}
              <div className="border-t border-[var(--border-hairline)] pt-4">
                <p className="mb-2.5 text-xs font-medium text-[var(--ink-secondary)]">
                  Or choose a minimalist studio mark
                </p>
                <div className="grid grid-cols-6 gap-2">
                  {PRESET_AVATARS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={savingAvatar}
                      onClick={() => void handleSelectPreset(preset)}
                      aria-label={`Apply ${preset.label} preset avatar`}
                      title={preset.label}
                      className="group flex flex-col items-center gap-1 rounded-xl p-1.5 transition hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                    >
                      <span
                        className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-hairline)] shadow-xs transition group-hover:scale-105"
                        style={{ backgroundColor: preset.bg }}
                      >
                        <span
                          className="h-4 w-4 rounded-full"
                          style={{ backgroundColor: preset.accent }}
                        />
                      </span>
                      <span className="text-[10px] text-[var(--ink-muted)]">{preset.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Account & Display Name Card */}
            <section className="tt-card space-y-5 p-6">
              <div>
                <h2 className="text-sm font-semibold">Account details</h2>
                <p className="text-xs text-[var(--ink-muted)]">
                  How your roommates see you across rotations, swaps, and splits
                </p>
              </div>

              <form onSubmit={handleSaveName} className="space-y-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                    Display name
                  </label>
                  <input
                    required
                    maxLength={120}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="tt-input"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                    Email address
                  </label>
                  <input
                    disabled
                    value={me.user.email ?? 'Managed by sign-in provider'}
                    className="tt-input opacity-65"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingName || !displayName.trim()}
                  className="tt-btn-primary w-full"
                >
                  <Check className="h-4 w-4" />
                  {savingName ? 'Saving…' : 'Save profile'}
                </button>
              </form>

              {clerkEnabled && (
                <div className="border-t border-[var(--border-hairline)] pt-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <Shield className="h-4 w-4 text-[var(--accent)]" />
                      <div>
                        <p className="text-xs font-semibold text-[var(--ink-primary)]">
                          Google &amp; Email security
                        </p>
                        <p className="text-[11px] text-[var(--ink-muted)]">
                          Manage connected Google account, email, and password
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={openSecuritySettings}
                      className="tt-btn-secondary min-h-9 px-3 text-xs"
                    >
                      Manage
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Households + Device Preferences Row */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Your Households */}
            <section className="tt-card space-y-3 p-6">
              <div className="flex items-center gap-2">
                <Home className="h-4 w-4 text-[var(--ink-muted)]" />
                <h2 className="text-sm font-semibold">Your households</h2>
              </div>
              {households.length === 0 ? (
                <p className="text-xs text-[var(--ink-muted)]">No active household memberships.</p>
              ) : (
                <div className="space-y-2">
                  {households.map((item) => {
                    const active = item.household.id === activeHouseholdId;
                    return (
                      <button
                        key={item.household.id}
                        type="button"
                        onClick={() => handleSwitchHousehold(item.household.id)}
                        className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-3 text-left transition ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div>
                          <p className="text-sm font-semibold">{item.household.name}</p>
                          <p className="text-xs text-[var(--ink-muted)]">
                            {item.household.currency} · {item.household.timezone}
                          </p>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase text-[var(--accent-ink)]">
                          <UserCheck className="h-3 w-3" />
                          {active ? 'Active' : item.membership.role}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Appearance, PWA Install & Sign Out */}
            <section className="tt-card space-y-5 p-6">
              <div>
                <p className="mb-2 text-xs font-medium text-[var(--ink-secondary)]">Appearance</p>
                <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[var(--bg-subtle)] p-1">
                  {(
                    [
                      { id: 'system', label: 'System', icon: Monitor },
                      { id: 'light', label: 'Light', icon: Sun },
                      { id: 'dark', label: 'Dark', icon: Moon },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTheme(opt.id)}
                        className={`flex min-h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-medium ${
                          theme === opt.id
                            ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                            : 'text-[var(--ink-secondary)]'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" /> {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2 border-t border-[var(--border-hairline)] pt-4">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Smartphone className="h-4 w-4 text-[var(--accent)]" />
                  <span>Install mobile web app</span>
                </div>
                {isStandalone ? (
                  <p className="text-xs text-[var(--accent-ink)]">
                    Running as an installed standalone app on this device.
                  </p>
                ) : canPromptInstall ? (
                  <button
                    type="button"
                    onClick={() => void triggerInstall()}
                    className="tt-btn-secondary w-full text-xs"
                  >
                    <Download className="h-3.5 w-3.5" /> Install TurnTable
                  </button>
                ) : isIos ? (
                  <p className="text-xs text-[var(--ink-secondary)]">
                    In Safari, tap <Share className="inline h-3.5 w-3.5" /> Share →{' '}
                    <strong>Add to Home Screen</strong>.
                  </p>
                ) : (
                  <p className="text-xs text-[var(--ink-secondary)]">
                    Use your browser’s “Install app” / “Add to Home screen” menu option.
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => void signOutAll()}
                className="tt-btn-danger w-full"
              >
                <LogOut className="h-4 w-4" /> Sign out
              </button>
            </section>
          </div>
        </div>
      )}
    </AppShell>
  );
}
