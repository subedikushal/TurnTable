import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Logger } from 'pino';
import { APP_LOGGER } from '../../../common/logging/logging.tokens';
import type { Environment } from '../../../config/environment';
import type { InvitationEmailDeliveryDto } from '../api/household.dto';

export interface SendInvitationEmailInput {
  toEmail: string;
  householdName: string;
  inviterName: string;
  inviteToken: string;
  expiresInHours: number;
}

interface ClerkErrorBody {
  errors?: Array<{ code?: string; message?: string; long_message?: string }>;
}

interface ClerkInvitationListItem {
  id: string;
  email_address?: string;
  status?: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

@Injectable()
export class InvitationEmailService {
  constructor(
    @Inject(ConfigService) private readonly config: ConfigService<Environment, true>,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {}

  resolveWebAppUrl(): string {
    const explicit = this.config.get('WEB_APP_URL', { infer: true });
    if (explicit) return explicit.replace(/\/$/, '');
    const cors = this.config.get('CORS_ORIGINS', { infer: true });
    if (cors) {
      const first = cors
        .split(',')
        .map((origin) => origin.trim())
        .find((origin) => origin.startsWith('http://') || origin.startsWith('https://'));
      if (first) return first.replace(/\/$/, '');
    }
    return 'http://localhost:3001';
  }

  async sendInvitationEmail(input: SendInvitationEmailInput): Promise<InvitationEmailDeliveryDto> {
    const inviteUrl = `${this.resolveWebAppUrl()}/invite/${encodeURIComponent(input.inviteToken)}`;
    const resendApiKey = this.config.get('RESEND_API_KEY', { infer: true });
    const emailFrom = this.config.get('EMAIL_FROM', { infer: true });

    if (resendApiKey && emailFrom) {
      return this.sendViaResend(resendApiKey, emailFrom, input, inviteUrl);
    }

    const clerkSecretKey = this.config.get('CLERK_SECRET_KEY', { infer: true });
    if (clerkSecretKey) {
      return this.sendViaClerk(clerkSecretKey, input, inviteUrl);
    }

    return {
      status: 'NOT_CONFIGURED',
      provider: null,
      detail: 'No outbound email provider is configured in this environment',
    };
  }

  private async sendViaResend(
    apiKey: string,
    from: string,
    input: SendInvitationEmailInput,
    inviteUrl: string,
  ): Promise<InvitationEmailDeliveryDto> {
    const safeHousehold = escapeHtml(input.householdName);
    const safeInviter = escapeHtml(input.inviterName);
    const safeUrl = escapeHtml(inviteUrl);
    const subject = `${input.inviterName} invited you to join ${input.householdName} on TurnTable`;
    const html = `
      <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#141413;">
        <h2 style="margin:0 0 8px;font-size:20px;">Join ${safeHousehold} on TurnTable</h2>
        <p style="margin:0 0 20px;font-size:14px;line-height:1.5;color:#57554F;">
          ${safeInviter} invited you to coordinate household turns and shared expenses in <strong>${safeHousehold}</strong>.
        </p>
        <p style="margin:0 0 20px;">
          <a href="${safeUrl}" style="display:inline-block;background:#176B4B;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 20px;border-radius:12px;">
            Accept invitation
          </a>
        </p>
        <p style="margin:0;font-size:12px;color:#78756E;">
          This single-use invite expires in ${input.expiresInHours} hours. If the button does not work, open: ${safeUrl}
        </p>
      </div>
    `;
    const text = `${input.inviterName} invited you to join ${input.householdName} on TurnTable.\n\nAccept your single-use invitation (expires in ${input.expiresInHours} hours):\n${inviteUrl}`;

    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [input.toEmail],
          subject,
          html,
          text,
        }),
      });
      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        this.logger.warn(
          { provider: 'resend', status: response.status, error_preview: errText.slice(0, 200) },
          'invitation email delivery failed',
        );
        return {
          status: 'FAILED',
          provider: 'resend',
          detail: 'Email provider rejected the invitation email',
        };
      }
      this.logger.info({ provider: 'resend' }, 'invitation email sent');
      return { status: 'SENT', provider: 'resend', detail: null };
    } catch (error) {
      this.logger.warn(
        { provider: 'resend', error: error instanceof Error ? error.message : 'unknown' },
        'invitation email delivery errored',
      );
      return {
        status: 'FAILED',
        provider: 'resend',
        detail: 'Unable to reach email provider',
      };
    }
  }

  private async sendViaClerk(
    clerkSecretKey: string,
    input: SendInvitationEmailInput,
    inviteUrl: string,
  ): Promise<InvitationEmailDeliveryDto> {
    const expiresInDays = Math.max(1, Math.min(30, Math.ceil(input.expiresInHours / 24)));
    const payload = {
      email_address: input.toEmail,
      redirect_url: inviteUrl,
      notify: true,
      ignore_existing: true,
      expires_in_days: expiresInDays,
      public_metadata: {
        turntable_household_name: input.householdName,
        turntable_invited_by: input.inviterName,
      },
    };

    const postInvite = () =>
      fetch('https://api.clerk.com/v1/invitations', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${clerkSecretKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

    try {
      let response = await postInvite();
      if (!response.ok && response.status === 400) {
        const body = (await response.json().catch(() => ({}))) as ClerkErrorBody;
        const isDuplicate = body.errors?.some((e) => e.code === 'duplicate_record');
        if (isDuplicate) {
          await this.revokePendingClerkInvitesForEmail(clerkSecretKey, input.toEmail);
          response = await postInvite();
        } else {
          const message =
            body.errors?.[0]?.long_message ??
            body.errors?.[0]?.message ??
            'Invitation email could not be queued';
          this.logger.warn(
            { provider: 'clerk', status: response.status, code: body.errors?.[0]?.code },
            'clerk invitation email failed',
          );
          return { status: 'FAILED', provider: 'clerk', detail: message };
        }
      }

      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ClerkErrorBody;
        const message =
          body.errors?.[0]?.long_message ??
          body.errors?.[0]?.message ??
          'Invitation email could not be sent';
        this.logger.warn(
          { provider: 'clerk', status: response.status, code: body.errors?.[0]?.code },
          'clerk invitation email failed',
        );
        return { status: 'FAILED', provider: 'clerk', detail: message };
      }

      this.logger.info({ provider: 'clerk' }, 'invitation email sent via Clerk');
      return { status: 'SENT', provider: 'clerk', detail: null };
    } catch (error) {
      this.logger.warn(
        { provider: 'clerk', error: error instanceof Error ? error.message : 'unknown' },
        'clerk invitation email errored',
      );
      return {
        status: 'FAILED',
        provider: 'clerk',
        detail: 'Unable to reach Clerk invitation service',
      };
    }
  }

  private async revokePendingClerkInvitesForEmail(
    clerkSecretKey: string,
    email: string,
  ): Promise<void> {
    try {
      const listRes = await fetch(
        `https://api.clerk.com/v1/invitations?status=pending&query=${encodeURIComponent(email)}&limit=10`,
        { headers: { authorization: `Bearer ${clerkSecretKey}` } },
      );
      if (!listRes.ok) return;
      const items = (await listRes.json()) as ClerkInvitationListItem[];
      if (!Array.isArray(items)) return;
      const target = email.toLowerCase();
      for (const item of items) {
        if (item.status === 'pending' && item.email_address?.toLowerCase() === target) {
          await fetch(
            `https://api.clerk.com/v1/invitations/${encodeURIComponent(item.id)}/revoke`,
            {
              method: 'POST',
              headers: { authorization: `Bearer ${clerkSecretKey}` },
            },
          );
        }
      }
    } catch {
      // Best-effort cleanup before retry
    }
  }
}
