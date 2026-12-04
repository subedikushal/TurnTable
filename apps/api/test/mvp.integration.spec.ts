import 'reflect-metadata';
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { SignJWT } from 'jose';
import { GenericContainer, type StartedTestContainer, Wait } from 'testcontainers';
import type { PrismaService } from '../src/infrastructure/database/prisma.service';

const execFileAsync = promisify(execFile);
const authSecret = 'turntable-development-secret-at-least-32-characters';

interface TestIdentity {
  token: string;
  subject: string;
  email: string;
  name: string;
}

async function applyMigrations(connectionString: string): Promise<void> {
  const repositoryRoot = resolve(process.cwd(), '../..');
  await execFileAsync(
    process.execPath,
    [
      resolve(repositoryRoot, 'node_modules/prisma/build/index.js'),
      'migrate',
      'deploy',
      '--config',
      'apps/api/prisma.config.ts',
    ],
    {
      cwd: repositoryRoot,
      env: { ...process.env, DATABASE_URL: connectionString },
      timeout: 60_000,
    },
  );
}

async function makeIdentity(label: string): Promise<TestIdentity> {
  const email = `${label.toLowerCase()}@turntable.local`;
  return {
    subject: `development|mvp-${label.toLowerCase()}`,
    email,
    name: `Roommate ${label}`,
    token: await new SignJWT({ email, name: `Roommate ${label}`, scope: 'openid profile email' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('turntable-development')
      .setAudience('turntable-api')
      .setSubject(`development|mvp-${label.toLowerCase()}`)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(authSecret)),
  };
}

function futureDateString(daysFromNow: number): string {
  const d = new Date(Date.now() + daysFromNow * 86_400_000);
  return d.toISOString().slice(0, 10);
}

describe('TurnTable full MVP vertical slices with real PostgreSQL and Redis', () => {
  let postgres: StartedPostgreSqlContainer;
  let redis: StartedTestContainer;
  let app: NestFastifyApplication;
  let prisma: PrismaService;

  let a: TestIdentity;
  let b: TestIdentity;
  let c: TestIdentity;
  let outsider: TestIdentity;
  let householdId: string;
  let memberAId: string;
  let memberBId: string;
  let memberCId: string;
  let dinnerTaskId: string;

  const req = (
    actor: TestIdentity,
    options: {
      method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
      url: string;
      key?: string;
      payload?: Record<string, unknown>;
    },
  ) =>
    app.inject({
      method: options.method,
      url: options.url,
      headers: {
        authorization: `Bearer ${actor.token}`,
        ...(options.key ? { 'idempotency-key': options.key } : {}),
      },
      ...(options.payload === undefined ? {} : { payload: options.payload }),
    });

  beforeAll(async () => {
    [postgres, redis] = await Promise.all([
      new PostgreSqlContainer('postgres:18-alpine')
        .withDatabase('turntable')
        .withUsername('turntable')
        .withPassword('turntable')
        .start(),
      new GenericContainer('redis:8-alpine')
        .withExposedPorts(6379)
        .withWaitStrategy(Wait.forLogMessage('Ready to accept connections'))
        .start(),
    ]);
    await applyMigrations(postgres.getConnectionUri());
    Object.assign(process.env, {
      APP_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_URL: postgres.getConnectionUri(),
      REDIS_URL: `redis://${redis.getHost()}:${redis.getMappedPort(6379)}`,
      AUTH_MODE: 'development',
      DEV_AUTH_SECRET: authSecret,
      INVITATION_TOKEN_SECRET: 'turntable-invitation-secret-at-least-32-characters',
      OIDC_AUDIENCE: 'turntable-api',
    });

    [a, b, c, outsider] = await Promise.all([
      makeIdentity('A'),
      makeIdentity('B'),
      makeIdentity('C'),
      makeIdentity('Outsider'),
    ]);

    const [{ createApiApplication }, { PrismaService: PrismaServiceToken }] = await Promise.all([
      import('../src/bootstrap.js'),
      import('../src/infrastructure/database/prisma.service.js'),
    ]);
    app = await createApiApplication({ logger: false });
    await app.getHttpAdapter().getInstance().ready();
    prisma = app.get(PrismaServiceToken);

    // Setup 3-person household
    const hh = await req(a, {
      method: 'POST',
      url: '/v1/households',
      key: 'mvp-hh-create',
      payload: { name: 'MVP Loft', timezone: 'America/New_York', currency: 'USD' },
    });
    expect(hh.statusCode).toBe(200);
    householdId = hh.json<{ id: string }>().id;

    const invB = await req(a, {
      method: 'POST',
      url: `/v1/households/${householdId}/invitations`,
      key: 'mvp-inv-b',
      payload: { invited_email: b.email },
    });
    const invC = await req(a, {
      method: 'POST',
      url: `/v1/households/${householdId}/invitations`,
      key: 'mvp-inv-c',
      payload: { invited_email: c.email },
    });
    const joinB = await req(b, {
      method: 'POST',
      url: `/v1/invitations/${invB.json<{ token: string }>().token}/accept`,
      key: 'mvp-acc-b',
    });
    const joinC = await req(c, {
      method: 'POST',
      url: `/v1/invitations/${invC.json<{ token: string }>().token}/accept`,
      key: 'mvp-acc-c',
    });
    expect(joinB.statusCode).toBe(200);
    expect(joinC.statusCode).toBe(200);

    const membersRes = await req(a, {
      method: 'GET',
      url: `/v1/households/${householdId}/members`,
    });
    const members = membersRes.json<Array<{ id: string; user: { email: string } }>>();
    memberAId = members.find((m) => m.user.email === a.email)!.id;
    memberBId = members.find((m) => m.user.email === b.email)!.id;
    memberCId = members.find((m) => m.user.email === c.email)!.id;
  }, 90_000);

  afterAll(async () => {
    await app?.close();
    await Promise.all([postgres?.stop(), redis?.stop()]);
  });

  it('updates display profile and avatar via PATCH /v1/me and updates notification preferences', async () => {
    const samplePng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const updatedMe = await req(a, {
      method: 'PATCH',
      url: '/v1/me',
      payload: { display_name: 'Maya Owner', avatar_url: samplePng },
    });
    expect(updatedMe.statusCode).toBe(200);
    expect(updatedMe.json().user.display_name).toBe('Maya Owner');
    expect(updatedMe.json().user.avatar_url).toBe(samplePng);

    // Rejects unsafe SVG or javascript avatar URLs
    const unsafeAvatar = await req(a, {
      method: 'PATCH',
      url: '/v1/me',
      payload: { avatar_url: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' },
    });
    expect(unsafeAvatar.statusCode).toBe(422);

    // Allows clearing avatar with null
    const clearedAvatar = await req(a, {
      method: 'PATCH',
      url: '/v1/me',
      payload: { avatar_url: null },
    });
    expect(clearedAvatar.statusCode).toBe(200);
    expect(clearedAvatar.json().user.avatar_url).toBeNull();

    const prefs = await req(a, {
      method: 'PATCH',
      url: `/v1/households/${householdId}/notification-preferences`,
      payload: { quiet_hours_start: '22:00', quiet_hours_end: '07:00', swap_events_enabled: true },
    });
    expect(prefs.statusCode).toBe(200);
    expect(prefs.json()).toMatchObject({
      quiet_hours_start: '22:00',
      quiet_hours_end: '07:00',
      swap_events_enabled: true,
    });
  });

  it('creates rotating task, handles away period regeneration, completion/reopen, and outsider scoping', async () => {
    const startLocal = futureDateString(2);
    const createdTask = await req(a, {
      method: 'POST',
      url: `/v1/households/${householdId}/tasks`,
      key: 'mvp-task-dinner',
      payload: {
        title: 'Cook dinner',
        recurrence_rule: 'FREQ=DAILY;COUNT=6',
        start_local_date: startLocal,
        timezone: 'America/New_York',
        due_mode: 'TIME',
        due_local_time: '19:00',
        assignment_strategy: 'ROUND_ROBIN',
        rotation_member_ids: [memberAId, memberBId, memberCId],
        reminder_offsets_minutes: [60, 15],
      },
    });
    expect(createdTask.statusCode).toBe(200);
    dinnerTaskId = createdTask.json<{ id: string }>().id;

    // Cross-household outsider cannot read task by UUID (AC-HH-002)
    const outsiderRead = await req(outsider, { method: 'GET', url: `/v1/tasks/${dinnerTaskId}` });
    expect([403, 404]).toContain(outsiderRead.statusCode);

    const occRes = await req(a, {
      method: 'GET',
      url: `/v1/households/${householdId}/task-occurrences?from=${startLocal}&to=${futureDateString(10)}&task_id=${dinnerTaskId}`,
    });
    expect(occRes.statusCode).toBe(200);
    const occs =
      occRes.json<Array<{ id: string; local_date: string; current_assignee_member_id: string }>>();
    expect(occs).toHaveLength(6);
    expect(occs.map((o) => o.current_assignee_member_id)).toEqual([
      memberAId,
      memberBId,
      memberCId,
      memberAId,
      memberBId,
      memberCId,
    ]);

    // B sets away period on day 2 -> untouched future occurrences regenerate skipping B
    const day2 = occs[1]!.local_date;
    const awayRes = await req(b, {
      method: 'POST',
      url: `/v1/households/${householdId}/away-periods`,
      key: 'mvp-away-b',
      payload: { start_date: day2, end_date: day2, reason: 'Out of town' },
    });
    expect(awayRes.statusCode).toBe(200);

    const afterAway = await req(a, {
      method: 'GET',
      url: `/v1/households/${householdId}/task-occurrences?from=${startLocal}&to=${futureDateString(10)}&task_id=${dinnerTaskId}`,
    });
    const regenOccs = afterAway.json<Array<{ id: string; current_assignee_member_id: string }>>();
    expect(regenOccs.map((o) => o.current_assignee_member_id).slice(0, 4)).toEqual([
      memberAId,
      memberCId,
      memberAId,
      memberBId,
    ]);

    // Complete & reopen occurrence 0
    const firstId = regenOccs[0]!.id;
    const completed = await req(a, {
      method: 'POST',
      url: `/v1/task-occurrences/${firstId}/complete`,
      key: 'mvp-complete-0',
    });
    expect(completed.statusCode).toBe(200);
    expect(completed.json()).toMatchObject({
      status: 'COMPLETED',
      completed_by_member_id: memberAId,
    });

    const reopened = await req(a, {
      method: 'POST',
      url: `/v1/task-occurrences/${firstId}/reopen`,
      key: 'mvp-reopen-0',
    });
    expect(reopened.statusCode).toBe(200);
    expect(reopened.json()).toMatchObject({ status: 'SCHEDULED', completed_by_member_id: null });
  });

  it('executes swap & cover with authorization, single pending guard, and concurrent accept safety', async () => {
    const startLocal = futureDateString(2);
    const occRes = await req(a, {
      method: 'GET',
      url: `/v1/households/${householdId}/task-occurrences?from=${startLocal}&to=${futureDateString(10)}&task_id=${dinnerTaskId}`,
    });
    const occs = occRes.json<
      Array<{
        id: string;
        current_assignee_member_id: string;
        nominal_assignee_member_id: string;
      }>
    >();
    const occA = occs.find((o) => o.current_assignee_member_id === memberAId)!;
    const occC = occs.find((o) => o.current_assignee_member_id === memberCId)!;

    const createdSwap = await req(a, {
      method: 'POST',
      url: `/v1/task-occurrences/${occA.id}/swap-requests`,
      key: 'mvp-swap-ac',
      payload: {
        type: 'SWAP',
        target_member_id: memberCId,
        target_occurrence_id: occC.id,
        message: 'Trade nights?',
      },
    });
    expect(createdSwap.statusCode).toBe(200);
    const swapId = createdSwap.json<{ id: string }>().id;

    // AC-SWP-006 duplicate pending on same source fails 409
    const dupSwap = await req(a, {
      method: 'POST',
      url: `/v1/task-occurrences/${occA.id}/swap-requests`,
      key: 'mvp-swap-ac-dup',
      payload: { type: 'COVER', target_member_id: memberBId },
    });
    expect(dupSwap.statusCode).toBe(409);

    // AC-SWP-003 non-target B cannot accept A->C swap
    const wrongAccept = await req(b, {
      method: 'POST',
      url: `/v1/swap-requests/${swapId}/accept`,
      key: 'mvp-swap-wrong-b',
    });
    expect(wrongAccept.statusCode).toBe(403);

    // AC-SWP-004 concurrent accept by C with distinct keys -> exactly one 200, one 409
    const [acc1, acc2] = await Promise.all([
      req(c, { method: 'POST', url: `/v1/swap-requests/${swapId}/accept`, key: 'mvp-swap-acc-1' }),
      req(c, { method: 'POST', url: `/v1/swap-requests/${swapId}/accept`, key: 'mvp-swap-acc-2' }),
    ]);
    expect([acc1.statusCode, acc2.statusCode].sort()).toEqual([200, 409]);

    // Verify nominal assignees unchanged while current assignees swapped
    const updatedOccs = await prisma.taskOccurrence.findMany({
      where: { id: { in: [occA.id, occC.id] } },
    });
    const newA = updatedOccs.find((o) => o.id === occA.id)!;
    const newC = updatedOccs.find((o) => o.id === occC.id)!;
    expect(newA.nominalAssigneeMemberId).toBe(memberAId);
    expect(newA.currentAssigneeMemberId).toBe(memberCId);
    expect(newC.nominalAssigneeMemberId).toBe(memberCId);
    expect(newC.currentAssigneeMemberId).toBe(memberAId);
    expect(newA.isUserModified).toBe(true);
  });

  it('creates expenses across split modes, settles partially/fully, rejects overpayment, and reconciles analytics', async () => {
    // AC-EXP-002 exact split mismatch rejected
    const badSplit = await req(a, {
      method: 'POST',
      url: `/v1/households/${householdId}/expenses`,
      key: 'mvp-exp-bad',
      payload: {
        description: 'Bad split',
        amount_minor: 9000,
        currency: 'USD',
        payer_member_id: memberAId,
        category: 'GROCERIES',
        occurred_at: new Date().toISOString(),
        split: {
          mode: 'EXACT',
          allocations: [
            { member_id: memberAId, amount_minor: 4500 },
            { member_id: memberBId, amount_minor: 4499 },
          ],
        },
      },
    });
    expect(badSplit.statusCode).toBe(422);
    expect(badSplit.json().code).toBe('SPLIT_TOTAL_MISMATCH');

    // A pays $90.00 groceries split equally among A, B, C -> A: +$60, B: -$30, C: -$30
    const groceries = await req(a, {
      method: 'POST',
      url: `/v1/households/${householdId}/expenses`,
      key: 'mvp-exp-90',
      payload: {
        description: 'Costco groceries',
        amount_minor: 9000,
        currency: 'USD',
        payer_member_id: memberAId,
        category: 'GROCERIES',
        occurred_at: new Date().toISOString(),
        split: { mode: 'EQUAL', member_ids: [memberAId, memberBId, memberCId] },
      },
    });
    expect(groceries.statusCode).toBe(200);

    // Create & void a $50 expense -> must be excluded from balances and analytics (AC-EXP-008 & AC-AN-001)
    const voidTarget = await req(b, {
      method: 'POST',
      url: `/v1/households/${householdId}/expenses`,
      key: 'mvp-exp-void-target',
      payload: {
        description: 'Voided utility',
        amount_minor: 5000,
        currency: 'USD',
        payer_member_id: memberBId,
        category: 'UTILITIES',
        occurred_at: new Date().toISOString(),
        split: { mode: 'EQUAL', member_ids: [memberAId, memberBId] },
      },
    });
    expect(voidTarget.statusCode).toBe(200);
    const voided = await req(b, {
      method: 'DELETE',
      url: `/v1/expenses/${voidTarget.json<{ id: string }>().id}`,
      key: 'mvp-exp-do-void',
    });
    expect(voided.statusCode).toBe(200);
    expect(voided.json().status).toBe('VOIDED');

    // Balances & suggestions
    const bal = await req(a, { method: 'GET', url: `/v1/households/${householdId}/balances` });
    expect(bal.statusCode).toBe(200);
    expect(bal.json().my_net_minor).toBe(6000);

    // AC-SET-003 settlement exceeding suggestion ($35 > $30) fails 422 SETTLEMENT_EXCEEDS_SUGGESTION
    const overSettle = await req(b, {
      method: 'POST',
      url: `/v1/households/${householdId}/settlements`,
      key: 'mvp-settle-over',
      payload: {
        payer_member_id: memberBId,
        receiver_member_id: memberAId,
        amount_minor: 3500,
        currency: 'USD',
        settled_at: new Date().toISOString(),
      },
    });
    expect(overSettle.statusCode).toBe(422);
    expect(overSettle.json().code).toBe('SETTLEMENT_EXCEEDS_SUGGESTION');

    // AC-SET-002 partial settlement $20 succeeds, leaving $10 remaining suggestion
    const partial = await req(b, {
      method: 'POST',
      url: `/v1/households/${householdId}/settlements`,
      key: 'mvp-settle-partial',
      payload: {
        payer_member_id: memberBId,
        receiver_member_id: memberAId,
        amount_minor: 2000,
        currency: 'USD',
        settled_at: new Date().toISOString(),
      },
    });
    expect(partial.statusCode).toBe(200);

    const suggAfter = await req(a, {
      method: 'GET',
      url: `/v1/households/${householdId}/settlement-suggestions`,
    });
    const bToA = suggAfter
      .json<{ suggestions: Array<{ payer_member_id: string; amount_minor: number }> }>()
      .suggestions.find((s) => s.payer_member_id === memberBId);
    expect(bToA?.amount_minor).toBe(1000);

    // Analytics reconciliation (AC-AN-001, AC-AN-002, AC-AN-004)
    const overview = await req(a, {
      method: 'GET',
      url: `/v1/households/${householdId}/analytics/overview`,
    });
    expect(overview.statusCode).toBe(200);
    const ov = overview.json<{
      kpis: { household_spend_minor: number };
      expense_categories: Array<{ amount_minor: number }>;
      member_financials: Array<{ allocated_minor: number }>;
      balance_score: { status: string };
    }>();
    expect(ov.kpis.household_spend_minor).toBe(9000);
    expect(ov.expense_categories.reduce((acc, cItem) => acc + cItem.amount_minor, 0)).toBe(9000);
    expect(ov.member_financials.reduce((acc, mItem) => acc + mItem.allocated_minor, 0)).toBe(9000);
    expect(ov.balance_score.status).toBe('insufficient_data');

    // Activity feed returns immutable events
    const activity = await req(a, { method: 'GET', url: `/v1/households/${householdId}/activity` });
    expect(activity.statusCode).toBe(200);
    expect(activity.json().items.length).toBeGreaterThanOrEqual(5);
  });
});
