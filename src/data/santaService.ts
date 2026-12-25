import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase.ts';
import {
  isValidCountryCode,
  MAX_CHAT_MESSAGES,
  sanitizeChatText,
  sanitizeName,
  shouldTakeover,
  type CountryStats,
  type SantaState,
} from '../utils/gameLogic.ts';

export interface PlayerProfile {
  playerId: string;
  name: string;
  countryId: string;
  totalTaps: number;
  bestCombo: number;
}

export interface ChatMessage {
  id: string;
  playerId: string;
  authorName: string;
  countryId: string;
  text: string;
  createdAtMs: number;
}

export interface FlushResult {
  tookOver: boolean;
  leaderId: string;
  votes: number;
  totalTaps: number;
  bestCombo: number;
}

function toMs(ts: Timestamp | null | undefined, fallback = Date.now()): number {
  if (ts && typeof ts.toMillis === 'function') {
    return ts.toMillis();
  }
  return fallback;
}

function clampNonNegInt(n: number, maxVal = 1_000_000_000): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(maxVal, Math.floor(n)));
}

export async function loadPlayerProfile(playerId: string): Promise<PlayerProfile | null> {
  const path = `players/${playerId}`;
  try {
    const snap = await getDoc(doc(db, 'players', playerId));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      playerId: String(d.playerId ?? playerId),
      name: sanitizeName(String(d.name ?? '')),
      countryId: isValidCountryCode(String(d.countryId ?? '')) ? String(d.countryId) : 'DE',
      totalTaps: clampNonNegInt(Number(d.totalTaps ?? 0)),
      bestCombo: clampNonNegInt(Number(d.bestCombo ?? 0), 100_000),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function upsertPlayerProfile(profile: PlayerProfile): Promise<PlayerProfile> {
  const path = `players/${profile.playerId}`;
  const cleanName = sanitizeName(profile.name) || 'Санта-фанат';
  const cleanCountry = isValidCountryCode(profile.countryId) ? profile.countryId : 'DE';
  const safeTaps = clampNonNegInt(profile.totalTaps);
  const safeCombo = clampNonNegInt(profile.bestCombo, 100_000);

  try {
    return await runTransaction(db, async (tx) => {
      const ref = doc(db, 'players', profile.playerId);
      const snap = await tx.get(ref);
      if (!snap.exists()) {
        tx.set(ref, {
          playerId: profile.playerId,
          name: cleanName,
          countryId: cleanCountry,
          totalTaps: safeTaps,
          bestCombo: safeCombo,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return {
          playerId: profile.playerId,
          name: cleanName,
          countryId: cleanCountry,
          totalTaps: safeTaps,
          bestCombo: safeCombo,
        };
      }
      const existing = snap.data();
      const nextTaps = Math.max(clampNonNegInt(Number(existing.totalTaps ?? 0)), safeTaps);
      const nextCombo = Math.max(
        clampNonNegInt(Number(existing.bestCombo ?? 0), 100_000),
        safeCombo,
      );
      tx.update(ref, {
        name: cleanName,
        countryId: cleanCountry,
        totalTaps: nextTaps,
        bestCombo: nextCombo,
        updatedAt: serverTimestamp(),
      });
      return {
        playerId: profile.playerId,
        name: cleanName,
        countryId: cleanCountry,
        totalTaps: nextTaps,
        bestCombo: nextCombo,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeSantaState(
  onChange: (state: SantaState | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'meta/santa';
  return onSnapshot(
    doc(db, 'meta', 'santa'),
    (snap) => {
      if (!snap.exists()) {
        onChange(null);
        return;
      }
      const d = snap.data();
      const leaderId = String(d.leaderId ?? '');
      if (!isValidCountryCode(leaderId)) {
        onChange(null);
        return;
      }
      onChange({
        leaderId,
        leaderVotes: clampNonNegInt(Number(d.leaderVotes ?? 0)),
        leaderSinceMs: toMs(d.leaderSince as Timestamp | undefined),
        prevLeaderId: String(d.prevLeaderId ?? ''),
        flightsCount: clampNonNegInt(Number(d.flightsCount ?? 0), 100_000_000),
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export function subscribeCountries(
  onChange: (stats: Map<string, CountryStats>) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'countries';
  const q = query(
    collection(db, path),
    where('votes', '>=', 0),
    orderBy('votes', 'desc'),
    limit(250),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const next = new Map<string, CountryStats>();
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        const cid = String(d.countryId ?? docSnap.id);
        if (!isValidCountryCode(cid)) return;
        next.set(cid, {
          countryId: cid,
          votes: clampNonNegInt(Number(d.votes ?? 0)),
          holdSec: clampNonNegInt(Number(d.holdSec ?? 0)),
        });
      });
      onChange(next);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export async function flushVotesBatch(params: {
  countryId: string;
  playerId: string;
  playerName: string;
  deltaVotes: number;
  bestCombo: number;
}): Promise<FlushResult> {
  const { countryId, playerId, playerName, deltaVotes, bestCombo } = params;
  const safeDelta = clampNonNegInt(deltaVotes, 50_000);
  if (!isValidCountryCode(countryId) || safeDelta <= 0) {
    return {
      tookOver: false,
      leaderId: countryId,
      votes: 0,
      totalTaps: 0,
      bestCombo: clampNonNegInt(bestCombo, 100_000),
    };
  }

  const cleanName = sanitizeName(playerName) || 'Санта-фанат';
  const safeCombo = clampNonNegInt(bestCombo, 100_000);

  try {
    return await runTransaction(db, async (tx) => {
      const metaRef = doc(db, 'meta', 'santa');
      const targetRef = doc(db, 'countries', countryId);
      const playerRef = doc(db, 'players', playerId);

      // 1. All reads before writes
      const [metaSnap, targetSnap, playerSnap] = await Promise.all([
        tx.get(metaRef),
        tx.get(targetRef),
        tx.get(playerRef),
      ]);

      const metaExists = metaSnap.exists();
      const metaData = metaExists ? metaSnap.data() : null;
      const curLeaderId = metaData ? String(metaData.leaderId ?? '') : '';
      const curLeaderVotes = metaData ? clampNonNegInt(Number(metaData.leaderVotes ?? 0)) : 0;
      const curLeaderSinceMs = metaData ? toMs(metaData.leaderSince as Timestamp | undefined) : 0;
      const curFlights = metaData ? clampNonNegInt(Number(metaData.flightsCount ?? 0), 100_000_000) : 0;

      const prevTargetVotes = targetSnap.exists()
        ? clampNonNegInt(Number(targetSnap.data().votes ?? 0))
        : 0;
      const prevTargetHold = targetSnap.exists()
        ? clampNonNegInt(Number(targetSnap.data().holdSec ?? 0))
        : 0;

      const newVotes = clampNonNegInt(prevTargetVotes + safeDelta);
      const isAlreadyLeader = metaExists && curLeaderId === countryId;
      const tookOver = !metaExists || shouldTakeover(newVotes, curLeaderVotes, isAlreadyLeader);

      let prevLeaderSnap = null;
      let prevLeaderRef = null;
      if (tookOver && metaExists && isValidCountryCode(curLeaderId) && curLeaderId !== countryId) {
        prevLeaderRef = doc(db, 'countries', curLeaderId);
        prevLeaderSnap = await tx.get(prevLeaderRef);
      }

      // 2. All writes
      if (targetSnap.exists()) {
        tx.update(targetRef, {
          votes: newVotes,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(targetRef, {
          countryId,
          votes: newVotes,
          holdSec: prevTargetHold,
          updatedAt: serverTimestamp(),
        });
      }

      if (tookOver) {
        if (prevLeaderRef && prevLeaderSnap) {
          const elapsedSec =
            curLeaderSinceMs > 0
              ? clampNonNegInt(Math.floor((Date.now() - curLeaderSinceMs) / 1000))
              : 0;
          if (prevLeaderSnap.exists()) {
            const banked = clampNonNegInt(Number(prevLeaderSnap.data().holdSec ?? 0));
            tx.update(prevLeaderRef, {
              holdSec: clampNonNegInt(banked + elapsedSec),
              updatedAt: serverTimestamp(),
            });
          } else {
            tx.set(prevLeaderRef, {
              countryId: curLeaderId,
              votes: curLeaderVotes,
              holdSec: elapsedSec,
              updatedAt: serverTimestamp(),
            });
          }
        }

        const nextMeta = {
          leaderId: countryId,
          leaderVotes: newVotes,
          leaderSince: serverTimestamp(),
          prevLeaderId: metaExists && isValidCountryCode(curLeaderId) ? curLeaderId : '',
          flightsCount: clampNonNegInt(curFlights + 1, 100_000_000),
          updatedAt: serverTimestamp(),
        };

        if (metaExists) {
          tx.update(metaRef, nextMeta);
        } else {
          tx.set(metaRef, nextMeta);
        }
      } else if (isAlreadyLeader) {
        tx.update(metaRef, {
          leaderVotes: Math.max(curLeaderVotes, newVotes),
          updatedAt: serverTimestamp(),
        });
      }

      let nextTotalTaps = safeDelta;
      let nextBestCombo = safeCombo;
      if (playerSnap.exists()) {
        const pd = playerSnap.data();
        nextTotalTaps = clampNonNegInt(Number(pd.totalTaps ?? 0) + safeDelta);
        nextBestCombo = Math.max(
          clampNonNegInt(Number(pd.bestCombo ?? 0), 100_000),
          safeCombo,
        );
        tx.update(playerRef, {
          name: cleanName,
          countryId,
          totalTaps: nextTotalTaps,
          bestCombo: nextBestCombo,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(playerRef, {
          playerId,
          name: cleanName,
          countryId,
          totalTaps: nextTotalTaps,
          bestCombo: nextBestCombo,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      return {
        tookOver,
        leaderId: tookOver ? countryId : curLeaderId || countryId,
        votes: newVotes,
        totalTaps: nextTotalTaps,
        bestCombo: nextBestCombo,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `countries/${countryId}`);
  }
}

export function subscribeCountryChat(
  countryId: string,
  onMessages: (messages: ChatMessage[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  if (!isValidCountryCode(countryId)) {
    onMessages([]);
    return () => {};
  }
  const path = `countryChats/${countryId}/messages`;
  const q = query(
    collection(db, 'countryChats', countryId, 'messages'),
    orderBy('createdAt', 'desc'),
    limit(MAX_CHAT_MESSAGES),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const msgs: ChatMessage[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        msgs.push({
          id: docSnap.id,
          playerId: String(d.playerId ?? ''),
          authorName: String(d.authorName ?? 'Игрок'),
          countryId: String(d.countryId ?? countryId),
          text: String(d.text ?? ''),
          createdAtMs: toMs(d.createdAt as Timestamp | undefined),
        });
      });
      // Oldest at top, newest at bottom
      msgs.reverse();
      onMessages(msgs);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export async function sendCountryChatMessage(params: {
  countryId: string;
  playerId: string;
  authorName: string;
  text: string;
}): Promise<void> {
  const { countryId, playerId, authorName } = params;
  const cleanText = sanitizeChatText(params.text);
  const cleanAuthor = sanitizeName(authorName) || 'Санта-фанат';
  if (!isValidCountryCode(countryId) || !cleanText) return;

  const path = `countryChats/${countryId}/messages`;
  try {
    await addDoc(collection(db, 'countryChats', countryId, 'messages'), {
      playerId,
      authorName: cleanAuthor,
      countryId,
      text: cleanText,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  // Physically prune oldest messages beyond MAX_CHAT_MESSAGES (100) per country
  try {
    const pruneQuery = query(
      collection(db, 'countryChats', countryId, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(150),
    );
    const snap = await getDocs(pruneQuery);
    if (snap.docs.length > MAX_CHAT_MESSAGES) {
      const toDelete = snap.docs.slice(MAX_CHAT_MESSAGES);
      const batch = writeBatch(db);
      for (const oldDoc of toDelete) {
        batch.delete(oldDoc.ref);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
