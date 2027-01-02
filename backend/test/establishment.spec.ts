/** The establishment at the top of an invoice: whose, and how it is written (Revenu Québec, « Exemple de facture »). */
import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { EstablishmentDto } from '../src/receipts/establishment.dto';
import { establishmentOf, isComplete } from '../src/receipts/establishment';
import { establishmentLines, RECEIPT_WIDTH } from '../src/receipts/receipt-renderer';

const business = { name: 'Chez Ada', address: '1 rue Exemple', city: 'Montréal', postalCode: 'H2X 1Y4' };
const device = { tradeName: null, address: null, city: null, postalCode: null, foodTruck: false };

describe('whose name and address', () => {
  it('those of the business, unless the device has its own', () => {
    expect(establishmentOf(business, device)).toEqual(business);
    const own = { address: '2 rue Autre', city: 'Laval', postalCode: 'H7A 1A1' };
    expect(establishmentOf(business, { ...device, ...own })).toEqual({ name: 'Chez Ada', ...own });
    expect(establishmentOf(business, { ...device, ...own, tradeName: 'Ada à Laval' })).toEqual({ name: 'Ada à Laval', ...own });
  });

  it('a food truck has a name and no address', () => {
    const truck = establishmentOf(business, { ...device, foodTruck: true, tradeName: 'Le camion d’Ada' });
    expect(truck).toEqual({ name: 'Le camion d’Ada', address: null, city: null, postalCode: null });
    expect(establishmentLines(truck)).toEqual(['Le camion d’Ada']);
  });

  it('complete: the street, the city and the postal code', () => {
    expect(isComplete(business)).toBe(true);
    for (const k of ['address', 'city', 'postalCode'] as const) expect([k, isComplete({ ...business, [k]: null })]).toEqual([k, false]);
  });
});

describe('how it is written', () => {
  it('the name, the street, then the city, the province and the postal code', () => {
    expect(establishmentLines(business)).toEqual(['Chez Ada', '1 rue Exemple', 'Montréal (Québec) H2X 1Y4']);
    expect(establishmentLines({ name: 'Chez Ada', city: 'Montréal' })).toEqual(['Chez Ada', 'Montréal (Québec)']);
    expect(establishmentLines({ name: 'Chez Ada' })).toEqual(['Chez Ada']);
  });

  it('a long city pushes the postal code to the next line, whole', () => {
    const lines = establishmentLines({ ...business, city: "Notre-Dame-de-l'Île-Perrot-Ouest" });
    expect(lines.slice(2)).toEqual(["Notre-Dame-de-l'Île-Perrot-Ouest (Québec)", 'H2X 1Y4']);
    expect(lines.every((l) => l.length <= RECEIPT_WIDTH)).toBe(true);
  });
});

describe('what is typed for a device', () => {
  const typed = (body: object) => {
    const dto = plainToInstance(EstablishmentDto, body);
    return { dto, problems: validateSync(dto).map((e) => e.property) };
  };

  it('spaces and the postal code are tidied; an emptied name is no name', () => {
    expect(typed({ place: 'OWN', name: '  ', address: ' 2  rue Autre ', city: 'Laval ', postalCode: ' h7a1a1' })).toMatchObject({ problems: [], dto: { name: null, address: '2 rue Autre', city: 'Laval', postalCode: 'H7A 1A1' } });
  });

  it('an address of its own is complete, or refused; the others need none', () => {
    expect(typed({ place: 'OWN' }).problems.sort()).toEqual(['address', 'city', 'postalCode']);
    expect(typed({ place: 'OWN', address: ' ', city: 'Laval', postalCode: '90210' }).problems).toEqual(['address', 'postalCode']);
    for (const place of ['BUSINESS', 'TRUCK']) expect(typed({ place }).problems).toEqual([]);
    expect(typed({ place: 'AILLEURS' }).problems).toEqual(['place']);
  });
});
