import { UnprocessableEntityException } from '@nestjs/common';

export interface CursorPayload {
  t: string;
  id: string;
}

export function encodeCursor(timestamp: Date, id: string): string {
  const payload: CursorPayload = { t: timestamp.toISOString(), id };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeCursor(raw: string | undefined): { timestamp: Date; id: string } | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(raw, 'base64url').toString('utf8'),
    ) as Partial<CursorPayload>;
    if (typeof parsed.t !== 'string' || typeof parsed.id !== 'string') {
      throw new Error('invalid cursor shape');
    }
    const timestamp = new Date(parsed.t);
    if (Number.isNaN(timestamp.getTime()) || !/^[0-9a-f-]{36}$/i.test(parsed.id)) {
      throw new Error('invalid cursor values');
    }
    return { timestamp, id: parsed.id };
  } catch {
    throw new UnprocessableEntityException({
      code: 'VALIDATION_ERROR',
      message: 'Cursor parameter is invalid',
      errors: [{ field: 'after', reason: 'invalid_cursor' }],
    });
  }
}

export function parsePageLimit(raw: string | undefined, defaultLimit = 50, maxLimit = 100): number {
  if (raw === undefined || raw === '') return defaultLimit;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maxLimit) {
    throw new UnprocessableEntityException({
      code: 'VALIDATION_ERROR',
      message: `limit must be an integer between 1 and ${maxLimit}`,
      errors: [{ field: 'limit', reason: 'invalid_limit' }],
    });
  }
  return parsed;
}
