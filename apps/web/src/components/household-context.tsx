'use client';

import { usePathname, useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  apiFetch,
  ApiProblemError,
  type BalancesResponseDto,
  type HouseholdListItemDto,
  type MemberDto,
  type MeResponseDto,
  type SwapRequestListResponseDto,
} from '@/lib/api';

interface HouseholdContextValue {
  loading: boolean;
  error: string | null;
  me: MeResponseDto | null;
  households: HouseholdListItemDto[];
  activeHousehold: HouseholdListItemDto | null;
  activeHouseholdId: string | null;
  members: MemberDto[];
  myMemberId: string | null;
  isOwner: boolean;
  balances: BalancesResponseDto | null;
  pendingInboxCount: number;
  memberNameById: (memberId: string | null | undefined) => string;
  memberAvatarById: (memberId: string | null | undefined) => string | null;
  selectHousehold: (householdId: string) => void;
  refreshAll: () => Promise<void>;
  refreshHouseholdData: () => Promise<void>;
}

const HouseholdContext = createContext<HouseholdContextValue | null>(null);
const ACTIVE_HH_KEY = 'turntable:active-household-id';
export const PENDING_INVITE_KEY = 'turntable:pending-invite-path';
const PUBLIC_PATHS = ['/login', '/signup', '/onboarding'];

export function HouseholdProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState<MeResponseDto | null>(null);
  const [households, setHouseholds] = useState<HouseholdListItemDto[]>([]);
  const [activeHouseholdId, setActiveHouseholdId] = useState<string | null>(null);
  const [members, setMembers] = useState<MemberDto[]>([]);
  const [balances, setBalances] = useState<BalancesResponseDto | null>(null);
  const [pendingInboxCount, setPendingInboxCount] = useState(0);

  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  const loadHouseholdDetails = useCallback(async (householdId: string) => {
    try {
      const [membersRes, balancesRes, swapsRes] = await Promise.all([
        apiFetch<MemberDto[]>(`/households/${householdId}/members`),
        apiFetch<BalancesResponseDto>(`/households/${householdId}/balances`),
        apiFetch<SwapRequestListResponseDto>(
          `/households/${householdId}/swap-requests?scope=inbox&status=PENDING&limit=50`,
        ),
      ]);
      setMembers(membersRes);
      setBalances(balancesRes);
      setPendingInboxCount(swapsRes.items.length);
    } catch {
      // Ignore aborted requests during navigation/reload
    }
  }, []);

  const refreshAll = useCallback(async () => {
    setError(null);
    const currentPath = pathnameRef.current;
    const isPublic =
      PUBLIC_PATHS.some((p) => currentPath.startsWith(p)) || currentPath.startsWith('/invite/');
    try {
      const [meRes, hhRes] = await Promise.all([
        apiFetch<MeResponseDto>('/me'),
        apiFetch<HouseholdListItemDto[]>('/households'),
      ]);
      setMe(meRes);
      setHouseholds(hhRes);

      if (hhRes.length === 0) {
        setActiveHouseholdId(null);
        setMembers([]);
        setBalances(null);
        setPendingInboxCount(0);
        if (!currentPath.startsWith('/onboarding') && !currentPath.startsWith('/invite/')) {
          let pendingInvite: string | null = null;
          try {
            pendingInvite = sessionStorage.getItem(PENDING_INVITE_KEY);
          } catch {
            pendingInvite = null;
          }
          if (pendingInvite && pendingInvite.startsWith('/invite/')) {
            router.replace(pendingInvite);
          } else {
            router.replace('/onboarding');
          }
        }
        return;
      }

      let preferredId: string | null = null;
      try {
        preferredId = localStorage.getItem(ACTIVE_HH_KEY);
      } catch {
        preferredId = null;
      }
      const chosen =
        hhRes.find((item) => item.household.id === preferredId)?.household.id ??
        hhRes[0]!.household.id;
      setActiveHouseholdId(chosen);
      await loadHouseholdDetails(chosen);
    } catch (err) {
      if (err instanceof ApiProblemError && err.status === 401) {
        setMe(null);
        setHouseholds([]);
        setActiveHouseholdId(null);
        if (!isPublic) {
          router.replace(`/login?next=${encodeURIComponent(currentPath || '/')}`);
        }
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to load household data');
    } finally {
      setLoading(false);
    }
  }, [loadHouseholdDetails, router]);

  const isAuthRoute = pathname.startsWith('/login') || pathname.startsWith('/signup');
  useEffect(() => {
    if (isAuthRoute) {
      setLoading(false);
      return;
    }
    void refreshAll();
  }, [isAuthRoute, refreshAll]);

  const selectHousehold = useCallback(
    (householdId: string) => {
      setActiveHouseholdId(householdId);
      setMembers([]);
      setBalances(null);
      setPendingInboxCount(0);
      try {
        localStorage.setItem(ACTIVE_HH_KEY, householdId);
      } catch {
        // ignore
      }
      void loadHouseholdDetails(householdId);
    },
    [loadHouseholdDetails],
  );

  const refreshHouseholdData = useCallback(async () => {
    if (!activeHouseholdId) return;
    await loadHouseholdDetails(activeHouseholdId);
  }, [activeHouseholdId, loadHouseholdDetails]);

  const activeHousehold = useMemo(
    () => households.find((h) => h.household.id === activeHouseholdId) ?? null,
    [households, activeHouseholdId],
  );

  const myMemberId = activeHousehold?.membership.id ?? null;
  const isOwner = activeHousehold?.membership.role === 'OWNER';

  const memberDirectory = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) map.set(m.id, m.user.display_name);
    for (const b of balances?.member_nets ?? []) {
      if (!map.has(b.member_id)) map.set(b.member_id, b.display_name);
    }
    return map;
  }, [members, balances]);

  const memberAvatarDirectory = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const m of members) map.set(m.id, m.user.avatar_url ?? null);
    if (myMemberId && me) map.set(myMemberId, me.user.avatar_url ?? null);
    return map;
  }, [members, myMemberId, me]);

  const memberNameById = useCallback(
    (memberId: string | null | undefined): string => {
      if (!memberId) return 'Unassigned';
      return memberDirectory.get(memberId) ?? 'Former member';
    },
    [memberDirectory],
  );

  const memberAvatarById = useCallback(
    (memberId: string | null | undefined): string | null => {
      if (!memberId) return null;
      return memberAvatarDirectory.get(memberId) ?? null;
    },
    [memberAvatarDirectory],
  );

  const value = useMemo<HouseholdContextValue>(
    () => ({
      loading,
      error,
      me,
      households,
      activeHousehold,
      activeHouseholdId,
      members,
      myMemberId,
      isOwner,
      balances,
      pendingInboxCount,
      memberNameById,
      memberAvatarById,
      selectHousehold,
      refreshAll,
      refreshHouseholdData,
    }),
    [
      loading,
      error,
      me,
      households,
      activeHousehold,
      activeHouseholdId,
      members,
      myMemberId,
      isOwner,
      balances,
      pendingInboxCount,
      memberNameById,
      memberAvatarById,
      selectHousehold,
      refreshAll,
      refreshHouseholdData,
    ],
  );

  return <HouseholdContext.Provider value={value}>{children}</HouseholdContext.Provider>;
}

export function useHousehold(): HouseholdContextValue {
  const ctx = useContext(HouseholdContext);
  if (!ctx) throw new Error('useHousehold must be used within HouseholdProvider');
  return ctx;
}
