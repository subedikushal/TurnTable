import { NextResponse } from 'next/server';
import { ACCESS_TOKEN_COOKIE } from '@/lib/server-auth';

export async function POST(): Promise<NextResponse> {
  const response = NextResponse.json({ ok: true });
  response.cookies.delete(ACCESS_TOKEN_COOKIE);
  return response;
}
