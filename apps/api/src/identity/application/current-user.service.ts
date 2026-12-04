import { Inject, Injectable, UnprocessableEntityException } from '@nestjs/common';
import type { AuthPrincipal } from '../domain/auth-principal';
import type { MeResponseDto, UpdateMeRequestDto } from '../api/me.dto';
import { UserRepository } from '../infra/user.repository';

const SAFE_DATA_IMAGE_REGEX = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

function validateAvatarUrl(avatarUrl: string | null): string | null {
  if (avatarUrl === null) return null;
  const trimmed = avatarUrl.trim();
  if (!trimmed) return null;

  if (SAFE_DATA_IMAGE_REGEX.test(trimmed)) {
    if (trimmed.length > 260_000) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'Avatar image exceeds maximum allowed size',
        errors: [{ field: 'avatar_url', reason: 'avatar_too_large' }],
      });
    }
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' && trimmed.length <= 2048) {
      return trimmed;
    }
  } catch {
    // fall through to validation error
  }

  throw new UnprocessableEntityException({
    code: 'VALIDATION_ERROR',
    message: 'avatar_url must be an https:// URL or a PNG/JPEG/WebP data image',
    errors: [{ field: 'avatar_url', reason: 'invalid_avatar_url' }],
  });
}

@Injectable()
export class CurrentUserService {
  constructor(@Inject(UserRepository) private readonly users: UserRepository) {}

  getCurrentUser(principal: AuthPrincipal): Promise<MeResponseDto> {
    return this.users.resolve(principal);
  }

  updateProfile(principal: AuthPrincipal, body: UpdateMeRequestDto): Promise<MeResponseDto> {
    if (body.display_name === undefined && body.avatar_url === undefined) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'Provide at least one profile field to update',
        errors: [{ field: 'body', reason: 'no_mutable_fields' }],
      });
    }

    const sanitizedAvatar =
      body.avatar_url !== undefined ? validateAvatarUrl(body.avatar_url) : undefined;

    return this.users.updateProfile(principal, {
      ...(body.display_name !== undefined ? { displayName: body.display_name.trim() } : {}),
      ...(sanitizedAvatar !== undefined ? { avatarUrl: sanitizedAvatar } : {}),
    });
  }
}
