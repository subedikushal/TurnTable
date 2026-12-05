import { type NextRequest, NextResponse } from 'next/server';
import {
  clearAccessTokenCookie,
  getEffectiveAccessToken,
  getServerAuthConfig,
} from '@/lib/server-auth';

async function proxyRequest(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<NextResponse> {
  const config = getServerAuthConfig();
  const { token, provider, staleCookiePresent } = await getEffectiveAccessToken();
  if (!token) {
    const res = NextResponse.json(
      {
        type: 'https://api.turntable.example/problems/auth-required',
        title: 'Authentication required',
        status: 401,
        code: 'AUTH_REQUIRED',
        detail: 'Please sign in to continue',
        trace_id: 'web-bff',
      },
      { status: 401, headers: { 'content-type': 'application/problem+json' } },
    );
    if (staleCookiePresent) {
      clearAccessTokenCookie(res, config);
    }
    return res;
  }

  const { path } = await context.params;
  const upstreamUrl = new URL(`/v1/${path.map(encodeURIComponent).join('/')}`, config.apiBaseUrl);
  upstreamUrl.search = request.nextUrl.search;

  const headers = new Headers();
  headers.set('authorization', `Bearer ${token}`);
  const contentType = request.headers.get('content-type');
  if (contentType) headers.set('content-type', contentType);
  const idempotencyKey = request.headers.get('idempotency-key');
  if (idempotencyKey) headers.set('idempotency-key', idempotencyKey);
  const requestId = request.headers.get('x-request-id');
  if (requestId) headers.set('x-request-id', requestId);

  const hasBody = !['GET', 'HEAD'].includes(request.method);
  const bodyText = hasBody ? await request.text() : undefined;

  try {
    const upstream = await fetch(upstreamUrl, {
      method: request.method,
      headers,
      ...(bodyText ? { body: bodyText } : {}),
      cache: 'no-store',
    });

    const responseText = await upstream.text();
    const responseHeaders = new Headers();
    const upstreamType = upstream.headers.get('content-type');
    if (upstreamType) responseHeaders.set('content-type', upstreamType);
    const upstreamReqId = upstream.headers.get('x-request-id');
    if (upstreamReqId) responseHeaders.set('x-request-id', upstreamReqId);

    const response = new NextResponse(responseText, {
      status: upstream.status,
      headers: responseHeaders,
    });
    if (staleCookiePresent || (upstream.status === 401 && provider === 'cookie')) {
      clearAccessTokenCookie(response, config);
    }
    return response;
  } catch {
    return NextResponse.json(
      {
        type: 'https://api.turntable.example/problems/dependency-unavailable',
        title: 'API unavailable',
        status: 503,
        code: 'DEPENDENCY_UNAVAILABLE',
        detail: 'Unable to reach the TurnTable API server',
        trace_id: 'web-bff',
      },
      { status: 503, headers: { 'content-type': 'application/problem+json' } },
    );
  }
}

export const GET = proxyRequest;
export const POST = proxyRequest;
export const PATCH = proxyRequest;
export const PUT = proxyRequest;
export const DELETE = proxyRequest;
