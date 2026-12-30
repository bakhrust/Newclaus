import assert from 'node:assert/strict';
import test from 'node:test';
import { COUNTRIES } from '../data/countries.ts';
import {
  buildChatReport,
  buildCountryInviteUrl,
  buildTwitterShareUrl,
  calcComboMultiplier,
  calcLiveHoldSec,
  calcTakeoverTarget,
  calcTapPower,
  COMEBACK_COOLDOWN_MS,
  evaluateAchievements,
  filterCountries,
  formatDuration,
  formatTakeoverAnnouncement,
  generatePlayerId,
  isComebackEligible,
  isValidCountryCode,
  rankCountries,
  sanitizeChatText,
  sanitizeName,
  shouldTakeover,
  X_PROFILE_URL,
  type CountryStats,
} from './gameLogic.ts';

test('X profile URL targets @BakhRustamov', () => {
  assert.equal(X_PROFILE_URL, 'https://x.com/BakhRustamov');
});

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
  assert.ok(seen.has('US'));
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
    101_000,
  );
  assert.equal(ranked[0].id, 'FR');
  assert.equal(ranked[0].holdSec, 110);
  assert.equal(ranked[1].id, 'JP');
  assert.equal(ranked[2].id, 'DE');
  assert.equal(calcLiveHoldSec(50, false, 1000, 101_000), 50);
});

test('filterCountries matches English names and ISO codes case-insensitively', () => {
  const ranked = rankCountries(COUNTRIES, new Map(), null, 0);
  assert.ok(filterCountries(ranked, 'peru').some((c) => c.id === 'PE'));
  assert.ok(filterCountries(ranked, 'fj').some((c) => c.id === 'FJ'));
  assert.ok(filterCountries(ranked, 'iceland').some((c) => c.id === 'IS'));
  assert.equal(filterCountries(ranked, 'nonexistentcountry').length, 0);
});

test('formatting, sanitization, playerId, report, and twitter share URL generation work properly', () => {
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(65), '01:05');
  assert.equal(formatDuration(3661), '1:01:01');
  assert.equal(sanitizeName('  Alex   Santa  '), 'Alex Santa');
  assert.equal(sanitizeName('A'.repeat(40)).length, 24);
  assert.equal(sanitizeChatText('  Hello!  '), 'Hello!');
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
    playerName: 'Alex',
    playerCountry: ranked[0],
    playerTaps: 42,
  });
  assert.ok(report.includes('Germany'));
  assert.ok(report.includes('Alex'));
  assert.ok(report.includes('02:00'));

  const tweetUrl = buildTwitterShareUrl({
    leader: ranked[0],
    currentReignSec: 120,
    pageUrl: 'https://xclaus.example.com',
  });
  assert.ok(tweetUrl.startsWith('https://x.com/intent/tweet?'));
  assert.ok(tweetUrl.includes('Germany'));
  assert.ok(tweetUrl.includes('xclaus.example.com'));

  const emptyLeaderUrl = buildTwitterShareUrl({
    leader: null,
    currentReignSec: 0,
    pageUrl: 'https://xclaus.example.com',
  });
  assert.ok(emptyLeaderUrl.includes('199+countries'));
  assert.ok(report.includes('xClaus'));
});

test('achievements evaluate accurately from player stats', () => {
  assert.deepEqual(
    evaluateAchievements({
      totalTaps: 10,
      stealsCount: 0,
      turbosCount: 0,
      countriesTappedCount: 1,
      giftsClaimed: 0,
    }),
    [],
  );
  assert.deepEqual(
    evaluateAchievements({
      totalTaps: 120,
      stealsCount: 1,
      turbosCount: 2,
      countriesTappedCount: 3,
      giftsClaimed: 1,
    }),
    ['first_steal', 'taps_100', 'turbo_master', 'world_traveler', 'gift_hunter'],
  );
});

test('comeback boost, tap power, takeover message, and invite URLs work', () => {
  const now = 2_000_000_000;
  assert.equal(isComebackEligible({ isLeader: true, lastHeldAtMs: 0, nowMs: now }), false);
  assert.equal(isComebackEligible({ isLeader: false, lastHeldAtMs: 0, nowMs: now }), true);
  assert.equal(
    isComebackEligible({ isLeader: false, lastHeldAtMs: now - 10_000, nowMs: now }),
    false,
  );
  assert.equal(
    isComebackEligible({
      isLeader: false,
      lastHeldAtMs: now - COMEBACK_COOLDOWN_MS - 1,
      nowMs: now,
    }),
    true,
  );
  assert.equal(calcTapPower(0, false, true), 2);
  assert.equal(calcTapPower(8, false, true), 4);
  assert.equal(calcTapPower(0, true, true), 5);
  assert.equal(buildCountryInviteUrl('https://xclaus.com/', 'AM'), 'https://xclaus.com/?country=AM&v=4');
  assert.equal(buildCountryInviteUrl('https://xclaus.com', 'invalid'), 'https://xclaus.com/?v=4');
  const msg = formatTakeoverAnnouncement(COUNTRIES.find((c) => c.id === 'AM')!);
  assert.ok(msg.includes('Armenia'));
  assert.ok(msg.startsWith('🎉'));
});
