/**
 * GET /api/operators/first-steps: how far a new restaurant has come, for the dashboard of its managers
 * (frontend/src/components/FirstSteps.tsx). Read from what is there, never stored; its first real transaction ends it. The devices
 * and their certificates are in mev-status.ts already.
 */
import { Controller, Get, Injectable, UseGuards } from '@nestjs/common';
import { TransactionMode } from '@prisma/client';
import { AuthUser, CurrentUser, JwtAuthGuard, MANAGERS, Roles, RolesGuard } from '../auth/auth';
import { PrismaService } from '../prisma/prisma.service';
import { isComplete } from '../receipts/establishment';

export interface FirstSteps {
  /** A real transaction, or a closed account: nothing to show any more. */
  done: boolean;
  /** Every invoice will say where the restaurant is. */
  address: boolean;
  menu: boolean;
  /** Someone else than the person who signed up. */
  team: boolean;
  /** An invoice without value, in training mode. */
  training: boolean;
}

@Injectable()
export class FirstStepsService {
  constructor(private readonly prisma: PrismaService) {}

  async read(operatorId: string): Promise<FirstSteps> {
    const made = (transactionMode: TransactionMode) => this.prisma.transaction.findFirst({ where: { operatorId, transactionMode }, select: { id: true } });
    const [operator, devices, item, people, real, training] = await Promise.all([
      this.prisma.operator.findUniqueOrThrow({ where: { id: operatorId }, select: { address: true, city: true, postalCode: true, closedAt: true } }),
      this.prisma.device.findMany({ where: { operatorId, isActive: true }, select: { foodTruck: true, address: true } }),
      this.prisma.menuItem.findFirst({ where: { operatorId }, select: { id: true } }),
      this.prisma.sEVUser.count({ where: { operatorId, isActive: true, passwordHash: { not: null } } }),
      made(TransactionMode.OPE),
      made(TransactionMode.FOR),
    ]);
    return {
      done: !!real || !!operator.closedAt,
      address: isComplete(operator) || (devices.length > 0 && devices.every((d) => d.foodTruck || !!d.address)),
      menu: !!item,
      team: people > 1,
      training: !!training,
    };
  }
}

@Controller('operators/first-steps')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...MANAGERS)
export class FirstStepsController {
  constructor(private readonly steps: FirstStepsService) {}

  @Get()
  read(@CurrentUser() u: AuthUser): Promise<FirstSteps> {
    return this.steps.read(u.operatorId);
  }
}
