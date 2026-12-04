import { ApiProperty } from '@nestjs/swagger';

export class ActivityActorDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String })
  display_name!: string;

  @ApiProperty({ type: String, nullable: true })
  avatar_url!: string | null;
}

export class ActivityEventDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  household_id!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  actor_member_id!: string | null;

  @ApiProperty({ type: () => ActivityActorDto, nullable: true })
  actor!: ActivityActorDto | null;

  @ApiProperty({ type: String })
  event_type!: string;

  @ApiProperty({ type: String })
  entity_type!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  entity_id!: string | null;

  @ApiProperty({ type: Object })
  metadata!: Record<string, unknown>;

  @ApiProperty({ type: String, format: 'date-time' })
  created_at!: string;
}

export class ActivityPageMetaDto {
  @ApiProperty({ type: String, nullable: true })
  next_cursor!: string | null;
}

export class ActivityListResponseDto {
  @ApiProperty({ type: () => [ActivityEventDto] })
  items!: ActivityEventDto[];

  @ApiProperty({ type: () => ActivityPageMetaDto })
  page!: ActivityPageMetaDto;
}
