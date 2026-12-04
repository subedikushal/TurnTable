import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ProblemDetailsDto } from '../../../common/problem/problem.dto';
import { CurrentPrincipal } from '../../../identity/api/current-principal.decorator';
import { CurrentUserService } from '../../../identity/application/current-user.service';
import type { AuthPrincipal } from '../../../identity/domain/auth-principal';
import { SwapsService } from '../application/swaps.service';
import { CreateSwapRequestDto, SwapRequestDto, SwapRequestListResponseDto } from './swaps.dto';

const IDEMPOTENCY_HEADER = {
  name: 'Idempotency-Key',
  required: true,
  schema: { type: 'string', minLength: 8, maxLength: 200 },
} as const;

const UUID_PIPE = new ParseUUIDPipe({ errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY });

@ApiTags('Swaps')
@ApiBearerAuth('oidcBearer')
@ApiUnauthorizedResponse({ type: ProblemDetailsDto })
@Controller('v1/task-occurrences')
export class OccurrenceSwapsController {
  constructor(
    @Inject(SwapsService) private readonly swaps: SwapsService,
    @Inject(CurrentUserService) private readonly currentUsers: CurrentUserService,
  ) {}

  @Post(':occurrenceId/swap-requests')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'createSwapRequest', summary: 'Create a swap or cover request' })
  @ApiParam({ name: 'occurrenceId', type: String, format: 'uuid' })
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiBody({ type: CreateSwapRequestDto })
  @ApiOkResponse({ type: SwapRequestDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  @ApiNotFoundResponse({ type: ProblemDetailsDto })
  @ApiConflictResponse({ type: ProblemDetailsDto })
  @ApiUnprocessableEntityResponse({ type: ProblemDetailsDto })
  async createSwapRequest(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('occurrenceId', UUID_PIPE) occurrenceId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: CreateSwapRequestDto,
  ): Promise<SwapRequestDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.swaps.createSwapRequest(current.user.id, occurrenceId, idempotencyKey ?? '', body);
  }
}

@ApiTags('Swaps')
@ApiBearerAuth('oidcBearer')
@ApiUnauthorizedResponse({ type: ProblemDetailsDto })
@Controller('v1/households/:householdId/swap-requests')
export class HouseholdSwapsController {
  constructor(
    @Inject(SwapsService) private readonly swaps: SwapsService,
    @Inject(CurrentUserService) private readonly currentUsers: CurrentUserService,
  ) {}

  @Get()
  @ApiOperation({
    operationId: 'listSwapRequests',
    summary: 'List household swap and cover requests',
  })
  @ApiParam({ name: 'householdId', type: String, format: 'uuid' })
  @ApiQuery({ name: 'scope', required: false, enum: ['inbox', 'outbox', 'all'] })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['PENDING', 'ACCEPTED', 'DECLINED', 'CANCELED', 'EXPIRED'],
  })
  @ApiQuery({ name: 'after', required: false, type: String })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiOkResponse({ type: SwapRequestListResponseDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  async listSwapRequests(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('householdId', UUID_PIPE) householdId: string,
    @Query('scope') scope?: string,
    @Query('status') status?: string,
    @Query('after') after?: string,
    @Query('limit') limit?: string,
  ): Promise<SwapRequestListResponseDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.swaps.listSwapRequests(current.user.id, householdId, {
      ...(scope !== undefined ? { scope } : {}),
      ...(status !== undefined ? { status } : {}),
      ...(after !== undefined ? { after } : {}),
      ...(limit !== undefined ? { limit } : {}),
    });
  }
}

@ApiTags('Swaps')
@ApiBearerAuth('oidcBearer')
@ApiUnauthorizedResponse({ type: ProblemDetailsDto })
@Controller('v1/swap-requests')
export class SwapDecisionsController {
  constructor(
    @Inject(SwapsService) private readonly swaps: SwapsService,
    @Inject(CurrentUserService) private readonly currentUsers: CurrentUserService,
  ) {}

  @Post(':swapRequestId/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'acceptSwapRequest', summary: 'Accept a pending swap or cover' })
  @ApiParam({ name: 'swapRequestId', type: String, format: 'uuid' })
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiOkResponse({ type: SwapRequestDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  @ApiNotFoundResponse({ type: ProblemDetailsDto })
  @ApiConflictResponse({ type: ProblemDetailsDto })
  async acceptSwapRequest(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('swapRequestId', UUID_PIPE) swapRequestId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<SwapRequestDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.swaps.acceptSwapRequest(current.user.id, swapRequestId, idempotencyKey ?? '');
  }

  @Post(':swapRequestId/decline')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'declineSwapRequest', summary: 'Decline a pending swap or cover' })
  @ApiParam({ name: 'swapRequestId', type: String, format: 'uuid' })
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiOkResponse({ type: SwapRequestDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  @ApiNotFoundResponse({ type: ProblemDetailsDto })
  @ApiConflictResponse({ type: ProblemDetailsDto })
  async declineSwapRequest(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('swapRequestId', UUID_PIPE) swapRequestId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<SwapRequestDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.swaps.declineSwapRequest(current.user.id, swapRequestId, idempotencyKey ?? '');
  }

  @Post(':swapRequestId/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'cancelSwapRequest', summary: 'Cancel your pending swap or cover' })
  @ApiParam({ name: 'swapRequestId', type: String, format: 'uuid' })
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiOkResponse({ type: SwapRequestDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  @ApiNotFoundResponse({ type: ProblemDetailsDto })
  @ApiConflictResponse({ type: ProblemDetailsDto })
  async cancelSwapRequest(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('swapRequestId', UUID_PIPE) swapRequestId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<SwapRequestDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.swaps.cancelSwapRequest(current.user.id, swapRequestId, idempotencyKey ?? '');
  }
}
