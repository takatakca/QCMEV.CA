/**
 * One request, one transaction, even when the answer is lost on the way back. The caller gives each request a key of its
 * own (header `Idempotency-Key`) and keeps it until it is answered: sent again, the request gets the transaction it already
 * issued (TransactionsService.once). Without the header, every request issues a transaction.
 */
import { BadRequestException, createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { canonicalJson, sha256Hex } from '../common/canonical-json';

export interface SameRequest {
  key: string;
  /** What was asked: SHA-256 of the route and the body. */
  hash: string;
}

export const RequestKey = createParamDecorator((_: unknown, ctx: ExecutionContext): SameRequest | undefined => {
  const req = ctx.switchToHttp().getRequest<Request>();
  const key = req.header('Idempotency-Key');
  if (key === undefined) return undefined;
  if (!/^[\w-]{16,64}$/.test(key)) throw new BadRequestException('Idempotency-Key must be 16 to 64 letters, digits, "-" or "_"');
  return { key, hash: sha256Hex(canonicalJson([req.path, req.body ?? null])) };
});
