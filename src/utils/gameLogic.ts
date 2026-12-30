import type { CountryDef } from '../data/countries.ts';

export const TAKEOVER_RATIO = 1.1; // +10% Santa takeover threshold
export const MAX_CHAT_MESSAGES = 100;
export const MAX_NAME_LENGTH = 24;
export const MAX_CHAT_TEXT_LENGTH = 240;
export const TURBO_CHARGE_TARGET = 100;
export const TURBO_DURATION_MS = 6000;
export const COMBO_RESET_MS = 1400;
export const X_PROFILE_URL = 'https://x.com/BakhRustamov';
export const GOLDEN_GIFT_BONUS_VOTES = 25;
export const GOLDEN_GIFT_TURBO_CHARGE = 45;
export const COMEBACK_TAPS_GRANT = 20;
export const COMEBACK_COOLDOWN_MS = 30 * 60 * 1000;

export type AchievementId =
  | 'first_steal'
  | 'taps_100'
  | 'turbo_master'
  | 'world_traveler'
  | 'gift_hunter';

export interface AchievementDef {
  id: AchievementId;
  title: string;
  desc: string;
  icon: string;
}

export const ACHIEVEMENTS: ReadonlyArray<AchievementDef> = [
  { id: 'first_steal', title: 'First Steal', desc: 'Steal Santa for any country', icon: '🛷' },
  { id: 'taps_100', title: '100 Taps', desc: 'Reach 100 total taps', icon: '✨' },
  { id: 'turbo_master', title: 'Turbo Master', desc: 'Activate TURBO ×5', icon: '🔥' },
  { id: 'world_traveler', title: 'World Traveler', desc: 'Tap for 3+ countries', icon: '🌍' },
  { id: 'gift_hunter', title: 'Gift Hunter', desc: 'Catch a Golden Gift', icon: '🎁' },
];

export interface AchievementStats {
  totalTaps: number;
  stealsCount: number;
  turbosCount: number;
  countriesTappedCount: number;
  giftsClaimed: number;
}

export function evaluateAchievements(stats: AchievementStats): AchievementId[] {
  const unlocked: AchievementId[] = [];
  if (stats.stealsCount >= 1) unlocked.push('first_steal');
  if (stats.totalTaps >= 100) unlocked.push('taps_100');
  if (stats.turbosCount >= 1) unlocked.push('turbo_master');
  if (stats.countriesTappedCount >= 3) unlocked.push('world_traveler');
  if (stats.giftsClaimed >= 1) unlocked.push('gift_hunter');
  return unlocked;
}

export function isComebackEligible(params: {
  isLeader: boolean;
  lastHeldAtMs: number;
  nowMs: number;
}): boolean {
  if (params.isLeader) return false;
  if (params.lastHeldAtMs <= 0) return true;
  return params.nowMs - params.lastHeldAtMs >= COMEBACK_COOLDOWN_MS;
}

export function calcTapPower(
  combo: number,
  isTurbo: boolean,
  hasComeback: boolean,
): number {
  const base = calcComboMultiplier(combo, isTurbo);
  return hasComeback && !isTurbo ? base * 2 : base;
}

export function formatTakeoverAnnouncement(country: CountryDef): string {
  return `🎉 Santa just arrived in ${country.flag} ${country.name}! Keep tapping to defend the sleigh!`;
}

export function buildCountryInviteUrl(baseUrl: string, countryId: string): string {
  const safeBase = baseUrl.replace(/\/+$/, '');
  if (!isValidCountryCode(countryId)) return `${safeBase}/?v=4`;
  return `${safeBase}/?country=${countryId}&v=4`;
}

export interface CountryStats {
  countryId: string;
  votes: number;
  holdSec: number;
}

export interface SantaState {
  leaderId: string;
  leaderVotes: number;
  leaderSinceMs: number;
  prevLeaderId: string;
  flightsCount: number;
}

export interface RankedCountry extends CountryDef {
  votes: number;
  holdSec: number;
  isLeader: boolean;
}

export function calcTakeoverTarget(leaderVotes: number): number {
  if (leaderVotes <= 0) return 1;
  return Math.max(leaderVotes + 1, Math.ceil((leaderVotes * 11) / 10));
}

export function calcComboMultiplier(combo: number, isTurbo: boolean): number {
  if (isTurbo) return 5;
  if (combo >= 18) return 3;
  if (combo >= 7) return 2;
  return 1;
}

export function calcLiveHoldSec(
  bankedHoldSec: number,
  isLeader: boolean,
  leaderSinceMs: number,
  nowMs: number,
): number {
  const base = Math.max(0, Math.floor(bankedHoldSec));
  if (!isLeader || leaderSinceMs <= 0) return base;
  const elapsed = Math.max(0, Math.floor((nowMs - leaderSinceMs) / 1000));
  return base + elapsed;
}

export function calcCurrentReignSec(leaderSinceMs: number, nowMs: number): number {
  if (leaderSinceMs <= 0) return 0;
  return Math.max(0, Math.floor((nowMs - leaderSinceMs) / 1000));
}

export function rankCountries(
  allCountries: ReadonlyArray<CountryDef>,
  statsMap: ReadonlyMap<string, CountryStats>,
  santa: SantaState | null,
  nowMs: number,
): RankedCountry[] {
  const list = allCountries.map((c) => {
    const st = statsMap.get(c.id);
    const isLeader = santa !== null && santa.leaderId === c.id;
    const votes = st?.votes ?? 0;
    const holdSec = calcLiveHoldSec(st?.holdSec ?? 0, isLeader, santa?.leaderSinceMs ?? 0, nowMs);
    return { ...c, votes, holdSec, isLeader };
  });

  list.sort((a, b) => {
    if (b.holdSec !== a.holdSec) return b.holdSec - a.holdSec;
    if (b.votes !== a.votes) return b.votes - a.votes;
    if (a.isLeader !== b.isLeader) return a.isLeader ? -1 : 1;
    return a.name.localeCompare(b.name, 'en');
  });

  return list;
}

export function filterCountries(
  ranked: ReadonlyArray<RankedCountry>,
  rawQuery: string,
): RankedCountry[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [...ranked];
  return ranked.filter(
    (c) => c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q),
  );
}

export function formatDuration(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatCount(num: number): string {
  return Math.max(0, Math.floor(num)).toLocaleString('en-US');
}

export function sanitizeName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
}

export function sanitizeChatText(raw: string): string {
  return raw.replace(/\r\n/g, '\n').trim().slice(0, MAX_CHAT_TEXT_LENGTH);
}

export function generatePlayerId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `p_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  const part1 = Math.random().toString(36).slice(2, 12);
  const part2 = Date.now().toString(36);
  return `p_${part2}_${part1}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

export function isValidCountryCode(code: string): boolean {
  return /^[A-Z]{2}$/.test(code);
}

export function shouldTakeover(
  challengerVotes: number,
  leaderVotes: number,
  isAlreadyLeader: boolean,
): boolean {
  if (isAlreadyLeader) return false;
  return challengerVotes >= calcTakeoverTarget(leaderVotes);
}

export function buildChatReport(params: {
  leader: RankedCountry | null;
  currentReignSec: number;
  top5: ReadonlyArray<RankedCountry>;
  flightsCount: number;
  playerName: string;
  playerCountry: CountryDef;
  playerTaps: number;
}): string {
  const { leader, currentReignSec, top5, flightsCount, playerName, playerCountry, playerTaps } =
    params;

  const leaderLine = leader
    ? `🎅 Santa is currently in: ${leader.flag} ${leader.name} (${formatDuration(currentReignSec)} held, ${formatCount(leader.votes)} votes)`
    : '🎅 Santa is waiting for the first leader!';

  const topLines = top5
    .slice(0, 5)
    .map(
      (c, i) =>
        `${i + 1}. ${c.flag} ${c.name} — ${formatDuration(c.holdSec)} · ${formatCount(c.votes)} votes`,
    )
    .join('\n');

  return [
    '🎄 xClaus — Live Report',
    leaderLine,
    `✈️ Flights: ${formatCount(flightsCount)}`,
    '',
    '🏆 Top 5 countries by hold time:',
    topLines || 'No activity yet',
    '',
    `🙋 ${playerName} (${playerCountry.flag} ${playerCountry.name}): ${formatCount(playerTaps)} taps`,
  ].join('\n');
}

export function buildTwitterShareUrl(params: {
  leader: RankedCountry | null;
  currentReignSec: number;
  pageUrl: string;
}): string {
  const { leader, currentReignSec, pageUrl } = params;
  const text = leader
    ? `🎅 Santa is visiting ${leader.flag} ${leader.name} (${formatDuration(currentReignSec)} held)! Join the New Year map battle & steal the sleigh on xClaus 🎄✨`
    : '🎄 New Year map battle across all 199 countries — summon Santa with the +10% rule on xClaus! 🎅✨';

  const search = new URLSearchParams({
    text,
    url: pageUrl,
  });
  return `https://x.com/intent/tweet?${search.toString()}`;
}

