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
import { SettlementsService } from '../application/settlements.service';
import {
  BalancesResponseDto,
  CreateSettlementRequestDto,
  SettlementDto,
  SettlementListResponseDto,
  SettlementSuggestionsResponseDto,
} from './settlements.dto';

const IDEMPOTENCY_HEADER = {
  name: 'Idempotency-Key',
  required: true,
  schema: { type: 'string', minLength: 8, maxLength: 200 },
} as const;

const UUID_PIPE = new ParseUUIDPipe({ errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY });

@ApiTags('Settlements')
@ApiBearerAuth('oidcBearer')
@ApiUnauthorizedResponse({ type: ProblemDetailsDto })
@Controller('v1/households/:householdId')
export class HouseholdSettlementsController {
  constructor(
    @Inject(SettlementsService) private readonly settlements: SettlementsService,
    @Inject(CurrentUserService) private readonly currentUsers: CurrentUserService,
  ) {}

  @Get('balances')
  @ApiOperation({
    operationId: 'getBalances',
    summary: 'Get current household member net balances',
  })
  @ApiParam({ name: 'householdId', type: String, format: 'uuid' })
  @ApiOkResponse({ type: BalancesResponseDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  async getBalances(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('householdId', UUID_PIPE) householdId: string,
  ): Promise<BalancesResponseDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.settlements.getBalances(current.user.id, householdId);
  }

  @Get('settlement-suggestions')
  @ApiOperation({
    operationId: 'getSettlementSuggestions',
    summary: 'Get deterministic settlement transfer suggestions',
  })
  @ApiParam({ name: 'householdId', type: String, format: 'uuid' })
  @ApiOkResponse({ type: SettlementSuggestionsResponseDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  async getSettlementSuggestions(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('householdId', UUID_PIPE) householdId: string,
  ): Promise<SettlementSuggestionsResponseDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.settlements.getSettlementSuggestions(current.user.id, householdId);
  }

  @Get('settlements')
  @ApiOperation({ operationId: 'listSettlements', summary: 'List household settlement history' })
  @ApiParam({ name: 'householdId', type: String, format: 'uuid' })
  @ApiQuery({ name: 'after', required: false, type: String })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'from', required: false, type: String })
  @ApiQuery({ name: 'to', required: false, type: String })
  @ApiOkResponse({ type: SettlementListResponseDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  async listSettlements(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('householdId', UUID_PIPE) householdId: string,
    @Query('after') after?: string,
    @Query('limit') limit?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<SettlementListResponseDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.settlements.listSettlements(current.user.id, householdId, {
      ...(after !== undefined ? { after } : {}),
      ...(limit !== undefined ? { limit } : {}),
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
    });
  }

  @Post('settlements')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'createSettlement', summary: 'Record a partial or full settlement' })
  @ApiParam({ name: 'householdId', type: String, format: 'uuid' })
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiBody({ type: CreateSettlementRequestDto })
  @ApiOkResponse({ type: SettlementDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  @ApiConflictResponse({ type: ProblemDetailsDto })
  @ApiUnprocessableEntityResponse({ type: ProblemDetailsDto })
  async createSettlement(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('householdId', UUID_PIPE) householdId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: CreateSettlementRequestDto,
  ): Promise<SettlementDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.settlements.createSettlement(
      current.user.id,
      householdId,
      idempotencyKey ?? '',
      body,
    );
  }
}

@ApiTags('Settlements')
@ApiBearerAuth('oidcBearer')
@ApiUnauthorizedResponse({ type: ProblemDetailsDto })
@Controller('v1/settlements')
export class SettlementsController {
  constructor(
    @Inject(SettlementsService) private readonly settlements: SettlementsService,
    @Inject(CurrentUserService) private readonly currentUsers: CurrentUserService,
  ) {}

  @Post(':settlementId/void')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'voidSettlement', summary: 'Void an active settlement' })
  @ApiParam({ name: 'settlementId', type: String, format: 'uuid' })
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiOkResponse({ type: SettlementDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  @ApiNotFoundResponse({ type: ProblemDetailsDto })
  async voidSettlement(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('settlementId', UUID_PIPE) settlementId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<SettlementDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.settlements.voidSettlement(current.user.id, settlementId, idempotencyKey ?? '');
  }
}
