import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvitationEmailService } from './invitation-email.service';

function makeConfig(values: Record<string, string | undefined>) {
  return {
    get: (key: string) => values[key],
  };
}

function makeLogger() {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  };
}

describe('InvitationEmailService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns NOT_CONFIGURED cleanly when no email provider keys are set', async () => {
    const service = new InvitationEmailService(makeConfig({}) as never, makeLogger() as never);
    const result = await service.sendInvitationEmail({
      toEmail: 'roommate@example.com',
      householdName: 'Maple St. Loft',
      inviterName: 'Maya Lin',
      inviteToken: 'tok_12345678901234567890123456789012',
      expiresInHours: 48,
    });
    expect(result.status).toBe('NOT_CONFIGURED');
    expect(result.provider).toBeNull();
  });

  it('sends invitation emails via Clerk when CLERK_SECRET_KEY is configured', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'inv_123', status: 'pending' }), { status: 200 }),
      );
    const service = new InvitationEmailService(
      makeConfig({
        CLERK_SECRET_KEY: 'sk_test_fake',
        CORS_ORIGINS: 'https://turntable-web.vercel.app',
      }) as never,
      makeLogger() as never,
    );

    const result = await service.sendInvitationEmail({
      toEmail: 'alex@example.com',
      householdName: 'Maple St. Loft',
      inviterName: 'Maya Lin',
      inviteToken: 'tok_abc123',
      expiresInHours: 48,
    });

    expect(result).toEqual({ status: 'SENT', provider: 'clerk', detail: null });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.clerk.com/v1/invitations');
    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<
      string,
      unknown
    >;
    expect(body['email_address']).toBe('alex@example.com');
    expect(body['redirect_url']).toBe('https://turntable-web.vercel.app/invite/tok_abc123');
    expect(body['notify']).toBe(true);
    expect(body['ignore_existing']).toBe(true);
  });

  it('revokes duplicate pending Clerk invite and retries cleanly', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ errors: [{ code: 'duplicate_record' }] }), { status: 400 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([{ id: 'inv_old', email_address: 'alex@example.com', status: 'pending' }]),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'inv_old' }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'inv_new', status: 'pending' }), { status: 200 }),
      );

    const service = new InvitationEmailService(
      makeConfig({
        CLERK_SECRET_KEY: 'sk_test_fake',
        WEB_APP_URL: 'https://turntable-web.vercel.app',
      }) as never,
      makeLogger() as never,
    );

    const result = await service.sendInvitationEmail({
      toEmail: 'alex@example.com',
      householdName: 'Maple St. Loft',
      inviterName: 'Maya Lin',
      inviteToken: 'tok_retry',
      expiresInHours: 24,
    });

    expect(result).toEqual({ status: 'SENT', provider: 'clerk', detail: null });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('prefers Resend when RESEND_API_KEY and EMAIL_FROM are configured', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 're_123' }), { status: 200 }));

    const service = new InvitationEmailService(
      makeConfig({
        RESEND_API_KEY: 're_test_key',
        EMAIL_FROM: 'TurnTable <invites@turntable.app>',
        WEB_APP_URL: 'https://turntable-web.vercel.app',
      }) as never,
      makeLogger() as never,
    );

    const result = await service.sendInvitationEmail({
      toEmail: 'alex@example.com',
      householdName: 'Maple St. Loft',
      inviterName: 'Maya Lin',
      inviteToken: 'tok_resend',
      expiresInHours: 72,
    });

    expect(result).toEqual({ status: 'SENT', provider: 'resend', detail: null });
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://api.resend.com/emails');
  });
});
