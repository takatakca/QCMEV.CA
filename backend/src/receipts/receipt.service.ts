import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CertificateType, DocumentKind } from '@prisma/client';
import { civilTime } from '../common/time';
import { PrismaService } from '../prisma/prisma.service';
import { Establishment, establishmentOf } from './establishment';
import { receiptPdf } from './receipt-pdf';
import { renderReceipt, RenderedReceipt } from './receipt-renderer';
import type { TransCore } from '../mev-web/mev-web.types';
import { detailLines, ItemDetails } from '../transactions/item-details';

const DOCUMENT_NAME: Record<DocumentKind, string> = { RECEIPT: 'Facture', CREDIT_NOTE: 'Note de crédit', ADDITION: 'Addition', ESTIMATE: 'Estimation', QUOTE: 'Soumission' };

export interface ReceiptObject extends RenderedReceipt {
  qcmevTransactionId: string;
  noTrans: string;
  datTrans: string;
  utc: string;
  deviceId: string;
  mevStatus: string;
  mevProcessedAt: string | null;
  mevTransactionNumber: string | null;
  issuedAt: string;
}

/**
 * « Facture corrigée » / « Note de crédit corrigée » (PROVEN, « Utilisation de références »): a new closing receipt that
 * references an earlier closing receipt (the credited one it replaces), or a credit note that references a credit note.
 * A credit note of a receipt, a reproduction or a duplicate is not a correction.
 */
export function correctionOf(tx: { transactionType: string; printMode: string; documentKind: string; related?: { transactionType: string; documentKind: string } | null }): 'RECEIPT' | 'CREDIT_NOTE' | null {
  const r = tx.related;
  if (!r || tx.transactionType !== 'RFER' || tx.printMode !== 'FAC' || r.transactionType !== 'RFER') return null;
  if (tx.documentKind === 'CREDIT_NOTE') return r.documentKind === 'CREDIT_NOTE' ? 'CREDIT_NOTE' : null;
  return r.documentKind === 'CREDIT_NOTE' ? null : 'RECEIPT';
}

@Injectable()
export class ReceiptService {
  constructor(private readonly prisma: PrismaService) {}

  /** The electronic document of a transaction issued with one (ELE, PEL). */
  async pdf(transactionId: string, operatorId: string): Promise<{ pdf: Buffer; fileName: string }> {
    const tx = await this.prisma.transaction.findFirst({ where: { id: transactionId, operatorId }, select: { documentKind: true, operator: { select: { name: true } }, establishment: true } });
    const r = await this.build(transactionId, operatorId);
    if (!r.electronic || !tx) throw new ConflictException({ statusCode: 409, error: 'not_electronic', message: 'This document was not issued electronically: an electronic copy is a reproduction' });
    const kind = DOCUMENT_NAME[tx.documentKind];
    const day = `${r.datTrans.slice(0, 4)}-${r.datTrans.slice(4, 6)}-${r.datTrans.slice(6, 8)}`;
    const author = (tx.establishment as unknown as Establishment | null)?.name ?? tx.operator.name;
    return {
      pdf: receiptPdf({ lines: r.electronic.lines, qrContent: r.qr.content, title: `${kind} ${r.noTrans} du ${day} · ${author}`, author, datTrans: r.datTrans, utc: r.utc }),
      fileName: `${kind.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ /g, '-').toLowerCase()}-${r.noTrans}-${day}.pdf`,
    };
  }

  async build(transactionId: string, operatorId?: string): Promise<ReceiptObject> {
    const tx = await this.prisma.transaction.findFirst({
      where: { id: transactionId, ...(operatorId ? { operatorId } : {}) },
      include: { items: { orderBy: { sortOrder: 'asc' } }, operator: true, device: true, related: true },
    });
    if (!tx) throw new NotFoundException('Transaction not found');
    const cert = await this.prisma.certificate.findFirst({
      where: { deviceId: tx.deviceId, type: CertificateType.SEV, createdAt: { lte: tx.createdAt } },
      orderBy: { createdAt: 'desc' },
    });
    const certificateInvalid = !cert || (!!cert.validUntil && cert.validUntil.getTime() < tx.createdAt.getTime()) || (!!cert.revokedAt && cert.revokedAt.getTime() < tx.createdAt.getTime());
    const rendered = await renderReceipt({
      merchant: { ...((tx.establishment as unknown as Establishment | null) ?? establishmentOf(tx.operator, tx.device)), noTPS: tx.operator.noTPS, noTVQ: tx.operator.noTVQ },
      documentKind: tx.documentKind,
      typTrans: tx.transactionType,
      modImpr: tx.printMode,
      formImpr: tx.printFormat,
      modTrans: tx.transactionMode,
      typServ: tx.serviceType,
      modPai: tx.paymentMode,
      noTrans: tx.noTrans,
      datTrans: tx.datTrans,
      utc: tx.utcOffset,
      deviceId: tx.device.mevDeviceId ?? tx.device.serialNumber,
      externalRef: tx.externalRef,
      lines: tx.items.map((i) => ({ description: i.description, quantity: i.quantity, unitPriceCents: i.unitPriceCents, totalCents: i.totalCents, tax: i.tax, isModifier: i.isModifier, alcohol: i.alcohol, kind: i.kind, inPackage: i.inPackage, details: detailLines(i as unknown as ItemDetails, i.quantity), underContract: !!i.contract })),
      subtotalCents: tx.subtotalCents,
      tpsCents: tx.tpsCents,
      tvqCents: tx.tvqCents,
      totalCents: tx.totalCents,
      adjustCents: tx.adjustCents,
      amountDueCents: tx.amountDueCents,
      tipCents: tx.tipCents,
      reference: tx.related ? { noTrans: tx.related.noTrans, datTrans: tx.related.datTrans } : null,
      otherReferences: ((tx.requestJson as unknown as TransCore).refs ?? []).slice(1),
      corrects: correctionOf(tx),
      cancels: tx.printMode === 'ANN' ? tx.related?.documentKind : null,
      creditedTo: tx.creditedTo,
      givenOn: civilTime(tx.sentAt ?? new Date()).civilDate,
      replaces: tx.replaces,
      mevStatus: tx.mevStatus,
      mevProcessedAt: tx.mevProcessedAt,
      mevTransactionNumber: tx.mevTransactionNumber,
      certificateInvalid,
      qrContent: tx.qrContent ?? '',
    });
    return {
      qcmevTransactionId: tx.id,
      noTrans: tx.noTrans,
      datTrans: tx.datTrans,
      utc: tx.utcOffset,
      deviceId: tx.device.mevDeviceId ?? '',
      mevStatus: tx.mevStatus,
      mevProcessedAt: tx.mevProcessedAt,
      mevTransactionNumber: tx.mevTransactionNumber,
      issuedAt: tx.invoicedAt.toISOString(),
      ...rendered,
    };
  }
}
