import { expect, test } from '@playwright/test';
import { formatMillimes, formatTndUnits, paymentAmount } from '../../lib/money';
import { formatTnd } from '../../lib/contracts';

// #612 — format unique des montants, sans navigateur : millimes affichés seulement s'il y en a.
const nbsp = (text: string) => text.replace(/ /g, ' ');

test('formatMillimes : entiers sans millimes, millimes conservés quand ils existent', () => {
  expect(formatMillimes(38_000)).toBe(nbsp('38 TND'));
  expect(formatMillimes(3_230_000)).toBe(nbsp('3 230 TND'));
  expect(formatMillimes(175_000_000_000)).toBe(nbsp('175 000 000 TND'));
  expect(formatMillimes(1_250_500)).toBe(nbsp('1 250,5 TND'));
  expect(formatMillimes(100_001)).toBe(nbsp('100,001 TND'));
  expect(formatMillimes(0)).toBe(nbsp('0 TND'));
  expect(formatMillimes(-12_000)).toMatch(/^-\s?12 TND$/);
  expect(formatMillimes(null)).toBe('');
  expect(formatMillimes(undefined)).toBe('');
  expect(formatMillimes('abc')).toBe('');
});

test('formatTndUnits et formatTnd (contrats) suivent le même format', () => {
  expect(formatTndUnits(3230)).toBe(nbsp('3 230 TND'));
  expect(formatTndUnits('38.5')).toBe(nbsp('38,5 TND'));
  expect(formatTndUnits('')).toBe('');
  expect(formatTnd(3_230_000)).toBe(nbsp('3 230 TND'));
  expect(formatTnd(null)).toBe(nbsp('0 TND'));
});

test('Budget #812 : zéro explicite, solde et montant absent restent distincts', () => {
  for (const value of [0, '0']) expect(paymentAmount(value)).toBe(nbsp('0 TND'));
  expect(paymentAmount('25000000')).toBe(nbsp('25 000 TND'));
  for (const value of [null, undefined, '', ' ', 'abc', 0.1, NaN, Infinity, '9007199254740992']) {
    expect(paymentAmount(value)).toBe('Indisponible');
  }
});
