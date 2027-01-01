/** What the API shows of a staff account: never the password hash nor the session version. */
import { Prisma } from '@prisma/client';

export const STAFF_SELECT = {
  id: true, username: true, firstName: true, lastName: true, role: true, mevUserName: true, mevRegisteredAt: true, isActive: true, externalId: true, lastLoginAt: true,
  mustChangePassword: true, deactivatedAt: true, mevRemovalPendingAt: true, closedAt: true, erasedAt: true,
} satisfies Prisma.SEVUserSelect;

export type StaffRow = Prisma.SEVUserGetPayload<{ select: typeof STAFF_SELECT }>;

/** active → inactive (cut, reversible) → closed (left: the retention period runs) → erased (definitive). */
export type StaffState = 'active' | 'inactive' | 'closed' | 'erased';

export function staffState(u: Pick<StaffRow, 'isActive' | 'closedAt' | 'erasedAt'>): StaffState {
  if (u.erasedAt) return 'erased';
  if (u.closedAt) return 'closed';
  return u.isActive ? 'active' : 'inactive';
}

export function staffView(u: StaffRow) {
  return { ...u, state: staffState(u) };
}
