import assert from 'node:assert/strict';
import test from 'node:test';
import { COUNTRIES } from '../data/countries.ts';
import {
  buildChatReport,
  calcComboMultiplier,
  calcLiveHoldSec,
  calcTakeoverTarget,
  filterCountries,
  formatDuration,
  generatePlayerId,
  isValidCountryCode,
  rankCountries,
  sanitizeChatText,
  sanitizeName,
  shouldTakeover,
  type CountryStats,
} from './gameLogic.ts';

test('countries dataset covers all 199 countries with valid unique ISO-2 codes', () => {
  assert.equal(COUNTRIES.length, 199);
  const seen = new Set<string>();
  for (const c of COUNTRIES) {
    assert.equal(isValidCountryCode(c.id), true, `invalid code ${c.id}`);
    assert.equal(seen.has(c.id), false, `duplicate code ${c.id}`);
    seen.add(c.id);
    assert.ok(c.name.length >= 2);
    assert.ok(c.lon >= -180 && c.lon <= 180, `${c.id} lon out of range`);
    assert.ok(c.lat >= -90 && c.lat <= 90, `${c.id} lat out of range`);
  }
  assert.ok(seen.has('RU'));
  assert.ok(seen.has('PE'));
  assert.ok(seen.has('FJ'));
  assert.ok(seen.has('IS'));
  assert.ok(seen.has('NZ'));
});

test('calcTakeoverTarget enforces +10% threshold and minimum +1', () => {
  assert.equal(calcTakeoverTarget(0), 1);
  assert.equal(calcTakeoverTarget(1), 2);
  assert.equal(calcTakeoverTarget(10), 11);
  assert.equal(calcTakeoverTarget(100), 110);
  assert.equal(calcTakeoverTarget(101), 112);
});

test('shouldTakeover respects threshold and skips current leader', () => {
  assert.equal(shouldTakeover(109, 100, false), false);
  assert.equal(shouldTakeover(110, 100, false), true);
  assert.equal(shouldTakeover(500, 100, true), false);
});

test('calcComboMultiplier escalates cleanly and prioritizes turbo', () => {
  assert.equal(calcComboMultiplier(0, false), 1);
  assert.equal(calcComboMultiplier(7, false), 2);
  assert.equal(calcComboMultiplier(18, false), 3);
  assert.equal(calcComboMultiplier(0, true), 5);
});

test('rankCountries sorts by live holdSec then votes', () => {
  const stats = new Map<string, CountryStats>([
    ['DE', { countryId: 'DE', votes: 120, holdSec: 50 }],
    ['FR', { countryId: 'FR', votes: 200, holdSec: 10 }],
    ['JP', { countryId: 'JP', votes: 80, holdSec: 60 }],
  ]);
  const ranked = rankCountries(
    COUNTRIES,
    stats,
    {
      leaderId: 'FR',
      leaderVotes: 200,
      leaderSinceMs: 1000,
      prevLeaderId: 'DE',
      flightsCount: 3,
    },
    101_000, // FR has held for 100s -> total 110s
  );
  assert.equal(ranked[0].id, 'FR');
  assert.equal(ranked[0].holdSec, 110);
  assert.equal(ranked[1].id, 'JP');
  assert.equal(ranked[2].id, 'DE');
  assert.equal(calcLiveHoldSec(50, false, 1000, 101_000), 50);
});

test('filterCountries matches Russian names and ISO codes case-insensitively', () => {
  const ranked = rankCountries(COUNTRIES, new Map(), null, 0);
  assert.ok(filterCountries(ranked, 'перу').some((c) => c.id === 'PE'));
  assert.ok(filterCountries(ranked, 'fj').some((c) => c.id === 'FJ'));
  assert.ok(filterCountries(ranked, 'исландия').some((c) => c.id === 'IS'));
  assert.equal(filterCountries(ranked, 'несуществующаястрана').length, 0);
});

test('formatting, sanitization, playerId, and report generation work properly', () => {
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(65), '01:05');
  assert.equal(formatDuration(3661), '1:01:01');
  assert.equal(sanitizeName('  Артём   Санта  '), 'Артём Санта');
  assert.equal(sanitizeName('A'.repeat(40)).length, 24);
  assert.equal(sanitizeChatText('  Привет!  '), 'Привет!');
  assert.equal(sanitizeChatText('x'.repeat(300)).length, 240);
  const pid = generatePlayerId();
  assert.match(pid, /^[a-zA-Z0-9_-]{8,64}$/);

  const ranked = rankCountries(
    COUNTRIES,
    new Map([['DE', { countryId: 'DE', votes: 42, holdSec: 120 }]]),
    { leaderId: 'DE', leaderVotes: 42, leaderSinceMs: 0, prevLeaderId: '', flightsCount: 4 },
    0,
  );
  const report = buildChatReport({
    leader: ranked[0],
    currentReignSec: 120,
    top5: ranked.slice(0, 5),
    flightsCount: 4,
    playerName: 'Артём',
    playerCountry: ranked[0],
    playerTaps: 42,
  });
  assert.ok(report.includes('Германия'));
  assert.ok(report.includes('Артём'));
  assert.ok(report.includes('02:00'));
});
