import { NextResponse } from 'next/server';
import { clearAccessTokenCookie, getServerAuthConfig } from '@/lib/server-auth';

export async function POST(): Promise<NextResponse> {
  const response = NextResponse.json({ ok: true });
  clearAccessTokenCookie(response, getServerAuthConfig());
  return response;
}
