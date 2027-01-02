/**
 * « Bon de cuisine »: what to make, for which table, without a price. An order taken at a table is recorded and sent to Revenu
 * Québec, and nobody told the kitchen. The slip says only what the kitchen does not have yet, and what it must not make any more
 * (kitchen-state.ts). It is no invoice: nothing is signed nor sent, and it is not for the customer.
 *   POST /api/transactions/:id/kitchen   the next slip, and it is noted; `again`: the last one, when nothing came out of the printer
 * What there is to tell is on the page of the sale: `kitchen` in GET /api/transactions/:id.
 */
import { Body, ConflictException, Controller, HttpCode, Injectable, Param, Post, UseGuards } from '@nestjs/common';
import { DocumentKind, Prisma, PrintMode, TransactionMode } from '@prisma/client';
import { AuthUser, CurrentUser, JwtAuthGuard, Roles, RolesGuard, STAFF } from '../auth/auth';
import { PrismaService } from '../prisma/prisma.service';
import { PrintedDto } from './dto/transaction.dto';
import { dishesOf, Kitchen, Slip, toTell } from './kitchen-state';
import { TransactionsService, TxWithItems } from './transactions.service';

/** A sale at the counter is cooked at once. */
const COUNTER_MS = 12 * 3_600_000;

@Injectable()
export class KitchenService {
  constructor(private readonly prisma: PrismaService, private readonly txs: TransactionsService) {}

  /** Something to cook: an addition that is still open, or a sale at the counter. Not a copy, a credit note or the receipt of an addition, nor what Food Hub sends, which has its own kitchen. */
  private async isOrder(tx: TxWithItems): Promise<boolean> {
    if (tx.printMode !== PrintMode.FAC || tx.settledAt) return false;
    const open = tx.documentKind === DocumentKind.ADDITION ? tx.awaitsClosing || tx.transactionMode === TransactionMode.FOR
      : tx.documentKind === DocumentKind.RECEIPT && !tx.relatedTransactionId && Date.now() - tx.createdAt.getTime() < COUNTER_MS;
    return open && !(await this.txs.isFromFoodHub(tx));
  }

  async stateOf(tx: TxWithItems) {
    if (!(await this.isOrder(tx))) return null;
    const kitchen = tx.kitchen as unknown as Kitchen | null;
    return { ...toTell(kitchen, this.txs.linesOf(tx)), last: kitchen?.last?.at ?? null };
  }

  /** Under the lock of its register, as everything that is decided about a bill: two screens never give the same dish twice, and a new version has all that was given. */
  async give(user: AuthUser, id: string, again: boolean) {
    const { deviceId } = await this.txs.loadOwned(user.operatorId, id);
    const slip = await this.prisma.$transaction(async (db) => {
      await db.$queryRaw`SELECT id FROM "Device" WHERE id = ${deviceId} FOR UPDATE`;
      const tx = await db.transaction.findUniqueOrThrow({ where: { id }, include: { items: { orderBy: { sortOrder: 'asc' } } } });
      const had = tx.kitchen as unknown as Kitchen | null;
      if (!(await this.isOrder(tx))) throw new ConflictException({ statusCode: 409, error: 'no_kitchen', message: 'Nothing of this document is for the kitchen' });
      if (again && had?.last) return had.last;
      const lines = this.txs.linesOf(tx);
      const tell = toTell(had, lines);
      if (!tell.add.length && !tell.cancel.length) throw new ConflictException({ statusCode: 409, error: 'kitchen_has_it', message: 'The kitchen already has all of it' });
      const last: Slip = { at: new Date().toISOString(), by: user.sub, more: !!had, ...tell };
      await db.transaction.update({ where: { id }, data: { kitchen: { has: dishesOf(lines), last } as unknown as Prisma.InputJsonValue } });
      return last;
    });
    const by = await this.prisma.sEVUser.findUnique({ where: { id: slip.by }, select: { firstName: true, username: true, erasedAt: true } });
    return { ...slip, by: by && !by.erasedAt ? by.firstName || by.username : null };
  }
}

@Controller('transactions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...STAFF)
export class KitchenController {
  constructor(private readonly kitchen: KitchenService) {}

  @Post(':id/kitchen')
  @HttpCode(200)
  give(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: PrintedDto) {
    return this.kitchen.give(u, id, b?.again === true);
  }
}
