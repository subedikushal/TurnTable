import { type NextRequest, NextResponse } from 'next/server';
import {
  ACCESS_TOKEN_COOKIE,
  getServerAuthConfig,
  LOCAL_DEMO_PERSONAS,
  signDevToken,
} from '@/lib/server-auth';

interface DevLoginBody {
  persona?: string;
  email?: string;
  display_name?: string;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const config = getServerAuthConfig();
  if (!config.devLoginEnabled) {
    return NextResponse.json(
      { code: 'FORBIDDEN', detail: 'Development login is disabled in this environment' },
      { status: 403 },
    );
  }

  let body: DevLoginBody = {};
  try {
    body = (await request.json()) as DevLoginBody;
  } catch {
    body = {};
  }

  const preset = LOCAL_DEMO_PERSONAS.find((p) => p.key === body.persona);
  const identity = preset
    ? { subject: preset.subject, email: preset.email, displayName: preset.displayName }
    : body.email && body.display_name
      ? {
          subject: `development|custom-${body.email.trim().toLowerCase()}`,
          email: body.email.trim().toLowerCase(),
          displayName: body.display_name.trim(),
        }
      : {
          subject: LOCAL_DEMO_PERSONAS[0].subject,
          email: LOCAL_DEMO_PERSONAS[0].email,
          displayName: LOCAL_DEMO_PERSONAS[0].displayName,
        };

  const token = await signDevToken(identity);
  const response = NextResponse.json({
    ok: true,
    user: { email: identity.email, display_name: identity.displayName },
  });
  response.cookies.set(ACCESS_TOKEN_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: !['local', 'test'].includes(config.appEnv),
    path: '/',
    maxAge: 12 * 3600,
  });
  return response;
}
