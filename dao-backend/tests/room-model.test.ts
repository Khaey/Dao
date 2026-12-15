import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRoomNames, ROOM_MODEL_MAX_ROOMS } from '../src/work-import/room-model.js';

test('room model: one name per line or ";", trimmed, blank lines ignored', () => {
  assert.deepEqual(parseRoomNames('  Salle de bain 2 \n\nSalle de bain 3;Cuisine  2', ['Salle de bain 1']).names, ['Salle de bain 2', 'Salle de bain 3', 'Cuisine 2']);
});

test('room model: names that already exist (accents/case ignored) or repeat are refused with a message', () => {
  const r = parseRoomNames('cuisine\nChambre\nchambre\nX', ['Cuisine']);
  assert.deepEqual(r.names, ['Chambre']); assert.equal(r.errors.length, 3);
  assert.match(r.errors[0], /existe déjà/);
});

test('room model: more than the maximum is flagged and truncated', () => {
  const text = Array.from({ length: ROOM_MODEL_MAX_ROOMS + 2 }, (_, i) => `Pièce ${i + 1}`).join('\n');
  const r = parseRoomNames(text, []);
  assert.equal(r.names.length, ROOM_MODEL_MAX_ROOMS); assert.match(r.errors[0], /maximum/);
});
