import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';

export class UserDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, example: 'Alex Rivera' })
  display_name!: string;

  @ApiPropertyOptional({ type: String, format: 'email', nullable: true })
  email!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  avatar_url?: string | null;
}

export class MembershipSummaryDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  household_id!: string;

  @ApiProperty({ type: String, enum: ['OWNER', 'MEMBER'] })
  role!: 'OWNER' | 'MEMBER';

  @ApiProperty({ type: String, enum: ['ACTIVE', 'LEFT', 'REMOVED'] })
  status!: 'ACTIVE' | 'LEFT' | 'REMOVED';
}

export class MeResponseDto {
  @ApiProperty({ type: () => UserDto })
  user!: UserDto;

  @ApiProperty({ type: () => [MembershipSummaryDto] })
  memberships!: MembershipSummaryDto[];
}

export class UpdateMeRequestDto {
  @ApiPropertyOptional({ type: String, minLength: 1, maxLength: 120, example: 'Maya Lin' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  @Matches(/\S/, { message: 'display_name must contain a non-whitespace character' })
  display_name?: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'HTTPS image URL or compressed PNG/JPEG/WebP data URI (<= 180 KB), or null to clear',
  })
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsString()
  @MaxLength(260_000)
  avatar_url?: string | null;
}
