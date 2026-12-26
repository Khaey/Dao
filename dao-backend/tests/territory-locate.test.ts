import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { locateDelegation, placeLabel, searchPlaces, type Outlines, type Place } from '../src/territory/locate.js';

const root = join(process.cwd(), '..');
const outlines = JSON.parse(readFileSync(join(root, 'dao-frontend/public/geo/delegations-tn.json'), 'utf8')) as Outlines;
const territories = readFileSync(join(root, 'ops/prod/data/territories.sql'), 'utf8');
const nameOf = (code: string | null) => code && new RegExp(`'INS-${code}','((?:[^']|'')*)'`).exec(territories)?.[1];

test('chaque contour porte un code du référentiel INS, et aucun ne manque', () => {
  const codes = [...new Set([...territories.matchAll(/'INS-(\d{4})'/g)].map(match => match[1]))].sort();
  assert.equal(Object.keys(outlines).length, 264);
  assert.deepEqual(Object.keys(outlines).sort(), codes);
});

test('une position connue donne sa délégation, l’étranger ne donne rien', () => {
  const found = ([lat, lon]: [number, number]) => locateDelegation(outlines, lat, lon);
  assert.match(String(nameOf(found([33.8881, 10.0975]))), /Gab[eè]s/i);
  assert.match(String(nameOf(found([36.8529, 10.3233]))), /Carthage/i);
  assert.equal(found([35.8256, 10.608])?.slice(0, 2), '31');
  assert.equal(found([48.8566, 2.3522]), null);
  assert.equal(found([32.8872, 13.1913]), null);
});

const places: Place[] = [
  { governorateId: 'g', governorate: 'Sousse', aliases: ['سوسة'] },
  { governorateId: 'g', governorate: 'Sousse', delegationId: 'd', delegation: 'Hammam Sousse' },
  { governorateId: 'g', governorate: 'Sousse', delegationId: 'd', delegation: 'Hammam Sousse', localityId: 'l', locality: 'Sahloul' },
  { governorateId: 'b', governorate: 'Béja' },
];
test('la recherche accepte accents absents, arabe et début de mot', () => {
  assert.deepEqual(searchPlaces(places, 'beja').map(placeLabel), ['Béja']);
  assert.deepEqual(searchPlaces(places, 'سوسه').map(placeLabel), ['Sousse']);
  assert.deepEqual(searchPlaces(places, 'sousse').map(placeLabel), ['Sousse', 'Hammam Sousse, Sousse']);
  assert.deepEqual(searchPlaces(places, 'sahl').map(placeLabel), ['Sahloul, Hammam Sousse, Sousse']);
  assert.deepEqual(searchPlaces(places, 's'), []);
});
