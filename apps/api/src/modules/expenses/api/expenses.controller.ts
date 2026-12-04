import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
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
import { ExpensesService } from '../application/expenses.service';
import {
  CreateExpenseRequestDto,
  EXPENSE_CATEGORIES,
  ExpenseDto,
  ExpenseListResponseDto,
  UpdateExpenseRequestDto,
} from './expenses.dto';

const IDEMPOTENCY_HEADER = {
  name: 'Idempotency-Key',
  required: true,
  schema: { type: 'string', minLength: 8, maxLength: 200 },
} as const;

const UUID_PIPE = new ParseUUIDPipe({ errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY });

@ApiTags('Expenses')
@ApiBearerAuth('oidcBearer')
@ApiUnauthorizedResponse({ type: ProblemDetailsDto })
@Controller('v1/households/:householdId/expenses')
export class HouseholdExpensesController {
  constructor(
    @Inject(ExpensesService) private readonly expenses: ExpensesService,
    @Inject(CurrentUserService) private readonly currentUsers: CurrentUserService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'createExpense', summary: 'Create a shared household expense' })
  @ApiParam({ name: 'householdId', type: String, format: 'uuid' })
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiBody({ type: CreateExpenseRequestDto })
  @ApiOkResponse({ type: ExpenseDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  @ApiConflictResponse({ type: ProblemDetailsDto })
  @ApiUnprocessableEntityResponse({ type: ProblemDetailsDto })
  async createExpense(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('householdId', UUID_PIPE) householdId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: CreateExpenseRequestDto,
  ): Promise<ExpenseDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.expenses.createExpense(current.user.id, householdId, idempotencyKey ?? '', body);
  }

  @Get()
  @ApiOperation({ operationId: 'listExpenses', summary: 'List household expenses' })
  @ApiParam({ name: 'householdId', type: String, format: 'uuid' })
  @ApiQuery({ name: 'after', required: false, type: String })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'from', required: false, type: String })
  @ApiQuery({ name: 'to', required: false, type: String })
  @ApiQuery({ name: 'category', required: false, enum: EXPENSE_CATEGORIES })
  @ApiQuery({ name: 'payer_member_id', required: false, type: String })
  @ApiQuery({ name: 'status', required: false, enum: ['ACTIVE', 'VOIDED', 'ALL'] })
  @ApiOkResponse({ type: ExpenseListResponseDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  async listExpenses(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('householdId', UUID_PIPE) householdId: string,
    @Query('after') after?: string,
    @Query('limit') limit?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('category') category?: string,
    @Query('payer_member_id') payerMemberId?: string,
    @Query('status') status?: string,
  ): Promise<ExpenseListResponseDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.expenses.listExpenses(current.user.id, householdId, {
      ...(after !== undefined ? { after } : {}),
      ...(limit !== undefined ? { limit } : {}),
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
      ...(category !== undefined ? { category } : {}),
      ...(payerMemberId !== undefined ? { payer_member_id: payerMemberId } : {}),
      ...(status !== undefined ? { status } : {}),
    });
  }
}

@ApiTags('Expenses')
@ApiBearerAuth('oidcBearer')
@ApiUnauthorizedResponse({ type: ProblemDetailsDto })
@Controller('v1/expenses')
export class ExpensesController {
  constructor(
    @Inject(ExpensesService) private readonly expenses: ExpensesService,
    @Inject(CurrentUserService) private readonly currentUsers: CurrentUserService,
  ) {}

  @Get(':expenseId')
  @ApiOperation({ operationId: 'getExpense', summary: 'Get expense detail' })
  @ApiParam({ name: 'expenseId', type: String, format: 'uuid' })
  @ApiOkResponse({ type: ExpenseDto })
  @ApiNotFoundResponse({ type: ProblemDetailsDto })
  async getExpense(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('expenseId', UUID_PIPE) expenseId: string,
  ): Promise<ExpenseDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.expenses.getExpense(current.user.id, expenseId);
  }

  @Patch(':expenseId')
  @ApiOperation({ operationId: 'updateExpense', summary: 'Edit an active expense' })
  @ApiParam({ name: 'expenseId', type: String, format: 'uuid' })
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiBody({ type: UpdateExpenseRequestDto })
  @ApiOkResponse({ type: ExpenseDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  @ApiNotFoundResponse({ type: ProblemDetailsDto })
  @ApiConflictResponse({ type: ProblemDetailsDto })
  @ApiUnprocessableEntityResponse({ type: ProblemDetailsDto })
  async updateExpense(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('expenseId', UUID_PIPE) expenseId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: UpdateExpenseRequestDto,
  ): Promise<ExpenseDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.expenses.updateExpense(current.user.id, expenseId, idempotencyKey ?? '', body);
  }

  @Delete(':expenseId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'voidExpense',
    summary: 'Void an expense while keeping audit history',
  })
  @ApiParam({ name: 'expenseId', type: String, format: 'uuid' })
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiOkResponse({ type: ExpenseDto })
  @ApiForbiddenResponse({ type: ProblemDetailsDto })
  @ApiNotFoundResponse({ type: ProblemDetailsDto })
  async voidExpense(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('expenseId', UUID_PIPE) expenseId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<ExpenseDto> {
    const current = await this.currentUsers.getCurrentUser(principal);
    return this.expenses.voidExpense(current.user.id, expenseId, idempotencyKey ?? '');
  }
}
