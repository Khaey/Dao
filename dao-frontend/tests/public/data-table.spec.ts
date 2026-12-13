import { expect, test } from '@playwright/test';
import { filterAndSort, type DataColumn } from '../../components/ui/data-table';

// #619 F1 — tableau de gestion commun : filtre et tri de 10 000 lignes en moins de 100 ms, sans navigateur.
type Row = { id: string; label: string; amount: number | null; lot: string };
const rows: Row[] = Array.from({ length: 10_000 }, (_, i) => ({ id: String(i), label: `Ouvrage ${i % 97} Évier ${i}`, amount: i % 13 === 0 ? null : (i * 7919) % 100_000, lot: `Lot ${i % 25}` }));
const columns: DataColumn<Row>[] = [
  { id: 'label', header: 'Ouvrage', cell: r => r.label, sortValue: r => r.label },
  { id: 'amount', header: 'Montant', cell: r => r.amount, sortValue: r => r.amount, align: 'right' },
];

test('filtre sans accents ni casse et tri numérique, valeurs vides en dernier', () => {
  const out = filterAndSort(rows, columns, { query: 'evier 12', searchText: r => r.label, sort: { columnId: 'amount', direction: 'asc' } });
  expect(out.length).toBeGreaterThan(0);
  expect(out.every(r => r.label.includes('Évier 12'))).toBe(true);
  const amounts = out.map(r => r.amount);
  const firstNull = amounts.indexOf(null);
  const numbers = (firstNull === -1 ? amounts : amounts.slice(0, firstNull)) as number[];
  expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
  if (firstNull !== -1) expect(amounts.slice(firstNull).every(a => a === null)).toBe(true);
  expect(rows[0].label).toBe('Ouvrage 0 Évier 0'); // la source n'est jamais modifiée
});

test('10 000 lignes filtrées et triées en moins de 100 ms', () => {
  filterAndSort(rows, columns, { sort: { columnId: 'label', direction: 'asc' } }); // échauffement
  const started = performance.now();
  const sorted = filterAndSort(rows, columns, { query: 'ouvrage', searchText: r => r.label, sort: { columnId: 'label', direction: 'desc' } });
  const elapsed = performance.now() - started;
  expect(sorted).toHaveLength(10_000);
  console.log(`filtre + tri de 10 000 lignes : ${elapsed.toFixed(1)} ms`);
  expect(elapsed).toBeLessThan(100);
});
