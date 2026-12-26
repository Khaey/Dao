import { expect, test } from '@playwright/test';
import { INSTALLMENT_LABEL_MAX, suggestInstallments } from '../../lib/installment-suggestion';

test('chaque mois : un départ le 31 garde une échéance dans chaque mois', () => {
  const rows = suggestInstallments({ paymentMode: 'monthly', startDate: '2027-01-31', durationDays: 120, totalMillimes: 14_000_001 });
  expect(rows.map(row => row.due_date)).toEqual(['2027-02-28', '2027-03-31', '2027-04-30', '2027-05-30']);
  expect(rows.reduce((sum, row) => sum + row.amount_millimes, 0)).toBe(14_000_001);
});

test('par sous-lot : un long titre reste dans la limite acceptée par la base', () => {
  const [row] = suggestInstallments({ paymentMode: 'sub_lot', startDate: '2027-01-04', durationDays: 10, totalMillimes: 1000, subLots: [{ node_key: 'a', title: 'x'.repeat(200) }] as never });
  expect(row.label.length).toBeLessThanOrEqual(INSTALLMENT_LABEL_MAX);
});
