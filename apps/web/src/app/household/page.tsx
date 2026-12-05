'use client';

import {
  Activity,
  Bell,
  Check,
  Copy,
  Crown,
  Download,
  LogOut,
  Mail,
  Monitor,
  Moon,
  Plus,
  Settings,
  Share,
  Smartphone,
  Sun,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState, type FormEvent } from 'react';
import { AppShell } from '@/components/app-shell';
import { useAuthActions } from '@/components/auth-provider';
import { useHousehold } from '@/components/household-context';
import { usePwa } from '@/components/pwa-provider';
import { MemberAvatar } from '@/components/ui/avatar';
import { Sheet } from '@/components/ui/sheet';
import { CardSkeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import {
  apiFetch,
  ApiProblemError,
  type ActivityEventDto,
  type ActivityListResponseDto,
  type HouseholdDto,
  type InvitationDto,
  type MemberDto,
  type NotificationPreferencesDto,
} from '@/lib/api';
import { formatActivitySummary, formatTimestamp } from '@/lib/format';

type HouseholdTab = 'members' | 'settings' | 'notifications' | 'activity';

const TIMEZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Tokyo',
  'Australia/Sydney',
  'UTC',
];

function HouseholdContent() {
  const searchParams = useSearchParams();
  const {
    me,
    households,
    activeHousehold,
    activeHouseholdId,
    members,
    myMemberId,
    isOwner,
    memberAvatarById,
    selectHousehold,
    refreshAll,
    refreshHouseholdData,
  } = useHousehold();
  const { signOutAll } = useAuthActions();
  const { isStandalone, isIos, canPromptInstall, triggerInstall, theme, setTheme } = usePwa();
  const { toast } = useToast();

  const initialTab = (searchParams.get('tab') as HouseholdTab | null) ?? 'members';
  const [tab, setTab] = useState<HouseholdTab>(
    ['members', 'settings', 'notifications', 'activity'].includes(initialTab)
      ? initialTab
      : 'members',
  );

  // Settings form
  const [hhName, setHhName] = useState('');
  const [hhTz, setHhTz] = useState('America/New_York');
  const [displayName, setDisplayName] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  // Invite sheet
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteHours, setInviteHours] = useState('48');
  const [createdInvite, setCreatedInvite] = useState<InvitationDto | null>(null);
  const [copied, setCopied] = useState(false);

  // Member actions
  const [busyId, setBusyId] = useState<string | null>(null);

  // Notification prefs
  const [prefs, setPrefs] = useState<NotificationPreferencesDto | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Activity feed
  const [activity, setActivity] = useState<ActivityEventDto[]>([]);
  const [activityCursor, setActivityCursor] = useState<string | null>(null);
  const [loadingActivity, setLoadingActivity] = useState(false);

  useEffect(() => {
    if (activeHousehold) {
      setHhName(activeHousehold.household.name);
      setHhTz(activeHousehold.household.timezone);
    }
    if (me) {
      setDisplayName(me.user.display_name);
    }
  }, [activeHousehold, me]);

  const loadPrefs = useCallback(async () => {
    if (!activeHouseholdId) return;
    try {
      const res = await apiFetch<NotificationPreferencesDto>(
        `/households/${activeHouseholdId}/notification-preferences`,
      );
      setPrefs(res);
    } catch {
      // Ignore navigation-aborted requests
    }
  }, [activeHouseholdId]);

  const loadActivity = useCallback(
    async (cursor?: string | null) => {
      if (!activeHouseholdId) return;
      setLoadingActivity(true);
      try {
        const qs = cursor ? `?limit=25&after=${encodeURIComponent(cursor)}` : '?limit=25';
        const res = await apiFetch<ActivityListResponseDto>(
          `/households/${activeHouseholdId}/activity${qs}`,
        );
        setActivity((prev) => (cursor ? [...prev, ...res.items] : res.items));
        setActivityCursor(res.page.next_cursor);
      } catch {
        // Ignore navigation-aborted requests
      } finally {
        setLoadingActivity(false);
      }
    },
    [activeHouseholdId],
  );

  useEffect(() => {
    if (!activeHouseholdId) return;
    if (tab === 'notifications') void loadPrefs();
    if (tab === 'activity') void loadActivity(null);
  }, [activeHouseholdId, tab, loadPrefs, loadActivity]);

  const createInvitation = async (event: FormEvent) => {
    event.preventDefault();
    if (!activeHouseholdId) return;
    setBusyId('invite');
    try {
      const inv = await apiFetch<InvitationDto>(`/households/${activeHouseholdId}/invitations`, {
        method: 'POST',
        idempotent: true,
        body: {
          ...(inviteEmail.trim() ? { invited_email: inviteEmail.trim() } : {}),
          expires_in_hours: Number(inviteHours) || 48,
        },
      });
      setCreatedInvite(inv);
      setCopied(false);
      if (inv.email_delivery?.status === 'SENT' && inv.invited_email) {
        toast(`Invitation email sent to ${inv.invited_email}`);
      } else {
        toast('Single-use invite link created');
      }
    } catch (err) {
      toast(err instanceof ApiProblemError ? err.message : 'Unable to create invite', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const inviteUrl =
    createdInvite && typeof window !== 'undefined'
      ? `${window.location.origin}/invite/${createdInvite.token}`
      : '';

  const copyInvite = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      toast('Invite link copied to clipboard');
    } catch {
      toast('Copy the invite link manually', 'info');
    }
  };

  const transferOwnership = async (target: MemberDto) => {
    if (!activeHouseholdId) return;
    if (!window.confirm(`Transfer household ownership to ${target.user.display_name}?`)) return;
    setBusyId(target.id);
    try {
      await apiFetch(`/households/${activeHouseholdId}/ownership-transfer`, {
        method: 'POST',
        idempotent: true,
        body: { target_member_id: target.id },
      });
      toast(`Ownership transferred to ${target.user.display_name}`);
      await refreshAll();
    } catch (err) {
      toast(err instanceof ApiProblemError ? err.message : 'Transfer failed', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const removeMember = async (target: MemberDto) => {
    if (!activeHouseholdId) return;
    if (
      !window.confirm(
        `Remove ${target.user.display_name} from the household? Past expenses and history will remain intact.`,
      )
    ) {
      return;
    }
    setBusyId(target.id);
    try {
      await apiFetch(`/households/${activeHouseholdId}/members/${target.id}`, {
        method: 'DELETE',
        idempotent: true,
      });
      toast(`Removed ${target.user.display_name}`);
      await refreshHouseholdData();
    } catch (err) {
      toast(err instanceof ApiProblemError ? err.message : 'Removal failed', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const saveHouseholdSettings = async (event: FormEvent) => {
    event.preventDefault();
    if (!activeHousehold || !activeHouseholdId) return;
    setSavingSettings(true);
    try {
      await apiFetch<HouseholdDto>(`/households/${activeHouseholdId}`, {
        method: 'PATCH',
        body: {
          expected_version: activeHousehold.household.version,
          name: hhName.trim(),
          timezone: hhTz,
        },
      });
      toast('Household settings updated');
      await refreshAll();
    } catch (err) {
      toast(err instanceof ApiProblemError ? err.message : 'Unable to save settings', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    setSavingSettings(true);
    try {
      await apiFetch('/me', {
        method: 'PATCH',
        body: { display_name: displayName.trim() },
      });
      toast('Display name updated');
      await refreshAll();
    } catch (err) {
      toast(err instanceof ApiProblemError ? err.message : 'Unable to update profile', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const updatePrefs = async (patch: Partial<NotificationPreferencesDto>) => {
    if (!activeHouseholdId || !prefs) return;
    setSavingPrefs(true);
    try {
      const updated = await apiFetch<NotificationPreferencesDto>(
        `/households/${activeHouseholdId}/notification-preferences`,
        {
          method: 'PATCH',
          body: patch,
        },
      );
      setPrefs(updated);
      toast('Notification preferences saved');
    } catch (err) {
      toast(err instanceof ApiProblemError ? err.message : 'Unable to update preferences', 'error');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleLogout = async () => {
    await signOutAll();
  };

  const tz = activeHousehold?.household.timezone ?? 'America/New_York';

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-[-0.03em]">
              {activeHousehold?.household.name ?? 'Household'}
            </h1>
            <p className="text-xs text-[var(--ink-muted)]">
              Members, settings, notifications, audit trail, and app installation
            </p>
          </div>
          <div className="flex items-center gap-2">
            {isOwner && (
              <button
                type="button"
                onClick={() => {
                  setCreatedInvite(null);
                  setInviteEmail('');
                  setInviteOpen(true);
                }}
                className="tt-btn-primary min-h-10 px-4 text-xs"
              >
                <UserPlus className="h-3.5 w-3.5" /> Invite
              </button>
            )}
            <Link href="/onboarding" className="tt-btn-secondary min-h-10 px-3.5 text-xs">
              <Plus className="h-3.5 w-3.5" /> New / Join
            </Link>
          </div>
        </div>

        {/* Section Tabs */}
        <div className="grid grid-cols-4 gap-1 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1">
          {(
            [
              { id: 'members', label: 'Members', icon: Users },
              { id: 'settings', label: 'Settings', icon: Settings },
              { id: 'notifications', label: 'Alerts', icon: Bell },
              { id: 'activity', label: 'Activity', icon: Activity },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-medium transition ${
                  active
                    ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                    : 'text-[var(--ink-secondary)]'
                }`}
              >
                <Icon className="hidden h-3.5 w-3.5 shrink-0 sm:inline" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {tab === 'members' && (
          <div className="space-y-5">
            <section className="tt-card divide-y divide-[var(--border-hairline)] overflow-hidden">
              {members.map((member) => {
                const isMe = member.id === myMemberId;
                return (
                  <div
                    key={member.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <MemberAvatar
                        name={member.user.display_name}
                        seed={member.id}
                        avatarUrl={member.user.avatar_url}
                        size="md"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-[var(--ink-primary)]">
                            {member.user.display_name}
                          </span>
                          {isMe && (
                            <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)]">
                              You
                            </span>
                          )}
                          {member.role === 'OWNER' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-ink)]">
                              <Crown className="h-2.5 w-2.5" /> Owner
                            </span>
                          )}
                        </div>
                        <p className="truncate text-xs text-[var(--ink-muted)]">
                          {member.user.email ?? 'Active roommate'}
                        </p>
                      </div>
                    </div>

                    {isOwner && !isMe && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === member.id}
                          onClick={() => void transferOwnership(member)}
                          className="tt-btn-secondary min-h-9 px-3 text-xs"
                        >
                          <Crown className="h-3.5 w-3.5" /> Make owner
                        </button>
                        <button
                          type="button"
                          disabled={busyId === member.id}
                          onClick={() => void removeMember(member)}
                          aria-label={`Remove ${member.user.display_name}`}
                          className="tt-btn-danger min-h-9 px-3 text-xs"
                        >
                          <UserMinus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </section>

            {/* Switch Household (when user belongs to multiple) */}
            {households.length > 1 && (
              <section className="tt-card space-y-3 p-5">
                <h2 className="text-sm font-semibold">Your households</h2>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {households.map((h) => {
                    const active = h.household.id === activeHouseholdId;
                    return (
                      <button
                        key={h.household.id}
                        type="button"
                        onClick={() => selectHousehold(h.household.id)}
                        className={`flex items-center justify-between rounded-xl border p-3.5 text-left transition ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)]'
                        }`}
                      >
                        <div>
                          <p className="text-sm font-semibold">{h.household.name}</p>
                          <p className="text-xs text-[var(--ink-muted)]">
                            {h.household.currency} · {h.household.timezone}
                          </p>
                        </div>
                        <span className="text-[11px] font-semibold uppercase text-[var(--accent-ink)]">
                          {active ? 'Active' : h.membership.role}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}

        {tab === 'settings' && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Household Settings */}
            <section className="tt-card space-y-4 p-5">
              <div>
                <h2 className="text-sm font-semibold">Household settings</h2>
                <p className="text-xs text-[var(--ink-muted)]">
                  {isOwner
                    ? `Owner-managed · version ${activeHousehold?.household.version ?? 1}`
                    : 'Only the household owner can edit settings'}
                </p>
              </div>
              <form onSubmit={saveHouseholdSettings} className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                    Household name
                  </label>
                  <input
                    disabled={!isOwner}
                    required
                    maxLength={120}
                    value={hhName}
                    onChange={(e) => setHhName(e.target.value)}
                    className="tt-input disabled:opacity-60"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                      Time zone
                    </label>
                    <select
                      disabled={!isOwner}
                      value={hhTz}
                      onChange={(e) => setHhTz(e.target.value)}
                      className="tt-input disabled:opacity-60"
                    >
                      {TIMEZONES.map((z) => (
                        <option key={z} value={z}>
                          {z}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                      Currency
                    </label>
                    <input
                      disabled
                      value={activeHousehold?.household.currency ?? 'USD'}
                      className="tt-input opacity-60"
                    />
                  </div>
                </div>
                {isOwner && (
                  <button type="submit" disabled={savingSettings} className="tt-btn-primary w-full">
                    {savingSettings ? 'Saving…' : 'Save household settings'}
                  </button>
                )}
              </form>
            </section>

            {/* Profile + Appearance + Installable PWA + Account */}
            <div className="space-y-5">
              <section className="tt-card space-y-4 p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">Your profile</h2>
                  <Link
                    href="/profile"
                    className="text-xs font-semibold text-[var(--accent-ink)] hover:underline"
                  >
                    Avatar &amp; account →
                  </Link>
                </div>
                <form onSubmit={saveProfile} className="flex gap-2">
                  <input
                    required
                    maxLength={120}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="tt-input flex-1"
                  />
                  <button type="submit" disabled={savingSettings} className="tt-btn-secondary">
                    Save
                  </button>
                </form>

                {/* Theme Switcher */}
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
              </section>

              {/* Installable Mobile Web App Card */}
              <section className="tt-card space-y-3 p-5">
                <div className="flex items-center gap-2.5">
                  <Smartphone className="h-4 w-4 text-[var(--accent)]" />
                  <h2 className="text-sm font-semibold">Install mobile web app</h2>
                </div>
                {isStandalone ? (
                  <p className="text-xs text-[var(--accent-ink)]">
                    TurnTable is running as an installed standalone app on this device.
                  </p>
                ) : canPromptInstall ? (
                  <div className="space-y-3">
                    <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                      Install TurnTable directly to your home screen for full-screen mobile
                      navigation and instant launch.
                    </p>
                    <button
                      type="button"
                      onClick={() => void triggerInstall()}
                      className="tt-btn-primary w-full"
                    >
                      <Download className="h-4 w-4" /> Install TurnTable
                    </button>
                  </div>
                ) : isIos ? (
                  <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                    In Safari, tap the <Share className="inline h-3.5 w-3.5" /> Share button and
                    choose <strong>Add to Home Screen</strong> to install TurnTable as a full-screen
                    mobile app.
                  </p>
                ) : (
                  <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                    Use your browser’s address bar install icon or menu (“Install app” / “Add to
                    Home screen”) to install TurnTable on mobile or desktop.
                  </p>
                )}
              </section>

              <button
                type="button"
                onClick={() => void handleLogout()}
                className="tt-btn-danger w-full"
              >
                <LogOut className="h-4 w-4" /> Sign out / switch account
              </button>
            </div>
          </div>
        )}

        {tab === 'notifications' && (
          <section className="tt-card space-y-5 p-5">
            <div>
              <h2 className="text-sm font-semibold">Notification preferences</h2>
              <p className="text-xs text-[var(--ink-muted)]">
                Per-household alert toggles and quiet hours ({tz})
              </p>
            </div>
            {!prefs ? (
              <CardSkeleton lines={3} />
            ) : (
              <div className="space-y-4">
                {(
                  [
                    {
                      key: 'push_enabled',
                      title: 'Push notifications',
                      desc: 'Master toggle for this household',
                    },
                    {
                      key: 'task_reminders_enabled',
                      title: 'Task reminders',
                      desc: 'Notify before upcoming turns are due',
                    },
                    {
                      key: 'swap_events_enabled',
                      title: 'Swap & cover updates',
                      desc: 'Requests, acceptances, and declines',
                    },
                    {
                      key: 'expense_events_enabled',
                      title: 'Shared expense updates',
                      desc: 'When you are included in a new or edited expense',
                    },
                    {
                      key: 'settlement_events_enabled',
                      title: 'Settlement updates',
                      desc: 'When a transfer involving you is recorded or voided',
                    },
                  ] as const
                ).map((item) => {
                  const enabled = prefs[item.key];
                  return (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-3.5 last:border-b-0 last:pb-0"
                    >
                      <div>
                        <p className="text-sm font-medium text-[var(--ink-primary)]">
                          {item.title}
                        </p>
                        <p className="text-xs text-[var(--ink-muted)]">{item.desc}</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        disabled={savingPrefs}
                        onClick={() => void updatePrefs({ [item.key]: !enabled })}
                        className={`relative h-7 w-12 shrink-0 rounded-full transition ${
                          enabled ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
                        }`}
                      >
                        <span
                          className={`block h-5 w-5 translate-x-1 rounded-full bg-white shadow-xs transition ${
                            enabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}

                <div className="grid grid-cols-2 gap-3 border-t border-[var(--border-hairline)] pt-4">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                      Quiet hours start
                    </label>
                    <input
                      type="time"
                      value={prefs.quiet_hours_start ?? ''}
                      onChange={(e) =>
                        void updatePrefs({
                          quiet_hours_start: e.target.value || null,
                          quiet_hours_end: e.target.value
                            ? (prefs.quiet_hours_end ?? '07:30')
                            : null,
                        })
                      }
                      className="tt-input"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                      Quiet hours end
                    </label>
                    <input
                      type="time"
                      value={prefs.quiet_hours_end ?? ''}
                      onChange={(e) =>
                        void updatePrefs({
                          quiet_hours_end: e.target.value || null,
                          quiet_hours_start: e.target.value
                            ? (prefs.quiet_hours_start ?? '22:00')
                            : null,
                        })
                      }
                      className="tt-input"
                    />
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {tab === 'activity' && (
          <section className="tt-card space-y-4 p-5">
            <div>
              <h2 className="text-sm font-semibold">Household activity feed</h2>
              <p className="text-xs text-[var(--ink-muted)]">
                Immutable audit history for memberships, rotations, swaps, expenses, and settlements
              </p>
            </div>
            {activity.length === 0 && loadingActivity ? (
              <CardSkeleton lines={4} />
            ) : activity.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
                No activity recorded.
              </p>
            ) : (
              <>
                <ul className="divide-y divide-[var(--border-hairline)]">
                  {activity.map((ev) => {
                    const actorName = ev.actor?.display_name ?? 'System';
                    return (
                      <li key={ev.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                        <MemberAvatar
                          name={actorName}
                          seed={ev.actor_member_id ?? 'system'}
                          avatarUrl={ev.actor?.avatar_url ?? memberAvatarById(ev.actor_member_id)}
                          size="xs"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs leading-snug text-[var(--ink-primary)]">
                            <span className="font-semibold">{actorName}</span>{' '}
                            <span className="text-[var(--ink-secondary)]">
                              {formatActivitySummary(ev.event_type, ev.metadata)}
                            </span>
                          </p>
                          <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                            {formatTimestamp(ev.created_at, tz)}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {activityCursor && (
                  <button
                    type="button"
                    disabled={loadingActivity}
                    onClick={() => void loadActivity(activityCursor)}
                    className="tt-btn-secondary w-full text-xs"
                  >
                    {loadingActivity ? 'Loading…' : 'Load older activity'}
                  </button>
                )}
              </>
            )}
          </section>
        )}
      </div>

      {/* Invite Roommate Sheet */}
      <Sheet
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite a roommate"
        subtitle="Send an email invitation directly or generate a single-use shareable link"
      >
        {createdInvite ? (
          <div className="space-y-4">
            {createdInvite.email_delivery?.status === 'SENT' && createdInvite.invited_email && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--accent)]/25 bg-[var(--accent-soft)] p-3.5 text-xs text-[var(--accent-ink)]">
                <Mail className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">
                    Invitation email sent to {createdInvite.invited_email}
                  </p>
                  <p className="mt-0.5 opacity-90">
                    They can accept straight from their inbox, or use the backup link below.
                  </p>
                </div>
              </div>
            )}

            {createdInvite.invited_email &&
              createdInvite.email_delivery?.status &&
              createdInvite.email_delivery.status !== 'SENT' &&
              createdInvite.email_delivery.status !== 'SKIPPED' && (
                <div className="rounded-2xl bg-[var(--warn-soft)] p-3.5 text-xs text-[var(--warn-ink)]">
                  <p className="font-semibold">Automatic email delivery wasn’t available</p>
                  <p className="mt-0.5">
                    {createdInvite.email_delivery.detail ??
                      'Share the single-use invite link below directly with your roommate.'}
                  </p>
                </div>
              )}

            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
              <p className="text-xs font-medium text-[var(--ink-secondary)]">
                {createdInvite.invited_email
                  ? `Single-use invite link for ${createdInvite.invited_email}`
                  : 'Shareable single-use invite link'}
              </p>
              <p className="mt-1.5 break-all font-mono text-xs text-[var(--ink-primary)]">
                {inviteUrl}
              </p>
              <p className="mt-2 text-[11px] text-[var(--ink-muted)]">
                Expires {formatTimestamp(createdInvite.expires_at, tz)}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => void copyInvite()}
                className="tt-btn-primary w-full"
              >
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Copied!' : 'Copy invite link'}
              </button>
              {createdInvite.invited_email && createdInvite.email_delivery?.status !== 'SENT' && (
                <a
                  href={`mailto:${encodeURIComponent(createdInvite.invited_email)}?subject=${encodeURIComponent(
                    `Join ${activeHousehold?.household.name ?? 'our household'} on TurnTable`,
                  )}&body=${encodeURIComponent(
                    `You've been invited to join ${activeHousehold?.household.name ?? 'our household'} on TurnTable.\n\nOpen this single-use link to join:\n${inviteUrl}`,
                  )}`}
                  className="tt-btn-secondary w-full"
                >
                  <Mail className="h-4 w-4" /> Open in email app
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setCreatedInvite(null);
                  setInviteEmail('');
                  setCopied(false);
                }}
                className="tt-btn-secondary w-full text-xs"
              >
                Invite another roommate
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={createInvitation} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                Roommate’s email (optional — sends invite email)
              </label>
              <input
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="roommate@example.com"
                className="tt-input"
              />
              <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                Enter an email to send an invitation email directly, or leave blank for a link-only
                invite.
              </p>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                Expires after
              </label>
              <select
                value={inviteHours}
                onChange={(e) => setInviteHours(e.target.value)}
                className="tt-input"
              >
                <option value="24">24 hours</option>
                <option value="48">48 hours</option>
                <option value="168">7 days</option>
              </select>
            </div>
            <button type="submit" disabled={busyId === 'invite'} className="tt-btn-primary w-full">
              {busyId === 'invite'
                ? inviteEmail.trim()
                  ? 'Sending invite…'
                  : 'Generating…'
                : inviteEmail.trim()
                  ? 'Send email invite'
                  : 'Generate invite link'}
            </button>
          </form>
        )}
      </Sheet>
    </AppShell>
  );
}

export default function HouseholdPage() {
  return (
    <Suspense fallback={null}>
      <HouseholdContent />
    </Suspense>
  );
}
