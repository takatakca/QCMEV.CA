/** Preview in integer cents, with the same line and tax rounding as the backend. */
export function taxesOf(lines: Array<{ cents: number; tax: string }>) {
  let [subtotalCents, tpsBase, tvqBase] = [0, 0, 0];
  for (const { cents, tax } of lines) {
    subtotalCents += cents;
    if (tax === 'FP' || tax === 'F') tpsBase += cents;
    if (tax === 'FP' || tax === 'P') tvqBase += cents;
  }
  const tpsCents = Math.floor((tpsBase * 5 + 50) / 100);
  const tvqCents = Math.floor((tvqBase * 9975 + 50000) / 100000);
  return { subtotalCents, tpsCents, tvqCents, totalCents: subtotalCents + tpsCents + tvqCents };
}

export function salePreview(items: Array<{ quantity: number; unitPrice: number; taxCode: string }>, tip = 0) {
  const lines: Array<{ cents: number; tax: string }> = [];
  for (const item of items) {
    const unitCents = Math.round(Number(item.unitPrice) * 100);
    const thousandths = Math.round(Number(item.quantity) * 1000);
    if (!Number.isSafeInteger(unitCents) || !Number.isSafeInteger(thousandths) || unitCents < 0 || thousandths < 0) continue;
    lines.push({ cents: Math.floor((unitCents * thousandths + 500) / 1000), tax: item.taxCode });
  }
  const sale = taxesOf(lines);
  return { ...sale, totalCents: sale.totalCents + (Number.isFinite(tip) ? Math.round(tip * 100) : 0) };
}
