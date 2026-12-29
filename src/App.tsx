import {
  Check,
  Clock,
  Copy,
  Flame,
  Gift,
  Globe2,
  MessageCircle,
  Sparkles,
  Trophy,
  UserPen,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type FormEvent,
  type ReactNode,
} from 'react';
import { CountryChat } from './components/CountryChat.tsx';
import { CountryPicker } from './components/CountryPicker.tsx';
import { LandingScreen } from './components/LandingScreen.tsx';
import { WorldMapCanvas, type ActiveGift } from './components/WorldMapCanvas.tsx';
import { COUNTRIES, COUNTRY_MAP, DEFAULT_COUNTRY_ID, getCountryById } from './data/countries.ts';
import {
  flushVotesBatch,
  loadPlayerProfile,
  sendCountryChatMessage,
  subscribeCountries,
  subscribeCountryChat,
  subscribeSantaState,
  upsertPlayerProfile,
  type ChatMessage,
} from './data/santaService.ts';
import { ensureAnonymousAuth } from './firebase.ts';
import { sound } from './utils/audio.ts';
import {
  ACHIEVEMENTS,
  buildChatReport,
  buildCountryInviteUrl,
  buildTwitterShareUrl,
  calcCurrentReignSec,
  calcTakeoverTarget,
  calcTapPower,
  COMBO_RESET_MS,
  COMEBACK_TAPS_GRANT,
  evaluateAchievements,
  formatCount,
  formatDuration,
  formatTakeoverAnnouncement,
  GOLDEN_GIFT_BONUS_VOTES,
  GOLDEN_GIFT_TURBO_CHARGE,
  isComebackEligible,
  isValidCountryCode,
  MAX_NAME_LENGTH,
  rankCountries,
  sanitizeName,
  shouldTakeover,
  TURBO_CHARGE_TARGET,
  TURBO_DURATION_MS,
  X_PROFILE_URL,
  type AchievementId,
  type CountryStats,
  type SantaState,
} from './utils/gameLogic.ts';

const LS_PLAYER_NAME = 'global_santa_player_name_v2';
const LS_COUNTRY_ID = 'global_santa_country_id_v2';
const LS_SOUND_ON = 'global_santa_sound_v2';
const LS_ACHIEVEMENTS = 'xclaus_achievements_v1';
const LS_COMEBACK = 'xclaus_comeback_v1';

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore quota/private mode errors
  }
}

function getInitialCountryId(): string {
  if (typeof window !== 'undefined') {
    try {
      const fromUrl = new URLSearchParams(window.location.search).get('country')?.toUpperCase();
      if (fromUrl && isValidCountryCode(fromUrl) && COUNTRY_MAP.has(fromUrl)) {
        writeStorage(LS_COUNTRY_ID, fromUrl);
        return fromUrl;
      }
    } catch {
      // ignore invalid URL
    }
  }
  const saved = readStorage(LS_COUNTRY_ID);
  if (saved && isValidCountryCode(saved) && COUNTRY_MAP.has(saved)) return saved;
  if (typeof navigator !== 'undefined' && navigator.language) {
    const region = navigator.language.split('-')[1]?.toUpperCase();
    if (region && COUNTRY_MAP.has(region)) return region;
  }
  return DEFAULT_COUNTRY_ID;
}

interface StoredProgress {
  stealsCount: number;
  turbosCount: number;
  countriesTapped: string[];
  giftsClaimed: number;
  unlocked: AchievementId[];
}

function loadStoredProgress(): StoredProgress {
  try {
    const raw = readStorage(LS_ACHIEVEMENTS);
    if (!raw) {
      return { stealsCount: 0, turbosCount: 0, countriesTapped: [], giftsClaimed: 0, unlocked: [] };
    }
    const parsed = JSON.parse(raw) as Partial<StoredProgress>;
    return {
      stealsCount: Number(parsed.stealsCount) || 0,
      turbosCount: Number(parsed.turbosCount) || 0,
      countriesTapped: Array.isArray(parsed.countriesTapped)
        ? parsed.countriesTapped.filter((c): c is string => typeof c === 'string')
        : [],
      giftsClaimed: Number(parsed.giftsClaimed) || 0,
      unlocked: Array.isArray(parsed.unlocked)
        ? (parsed.unlocked.filter((u): u is AchievementId => typeof u === 'string'))
        : [],
    };
  } catch {
    return { stealsCount: 0, turbosCount: 0, countriesTapped: [], giftsClaimed: 0, unlocked: [] };
  }
}

function loadLastHeldMap(): Record<string, number> {
  try {
    const raw = readStorage(LS_COMEBACK);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, number>;
  } catch {
    return {};
  }
}

class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('UI ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="map-backdrop flex min-h-screen flex-col items-center justify-center p-6 text-center text-[#fffaf0]">
          <div className="cartoon-card max-w-sm rounded-3xl p-6">
            <h1 className="font-display text-2xl font-bold">Something went wrong</h1>
            <p className="mt-2 text-sm font-semibold text-[#a6c1db]">
              Reload the page — your profile and progress are safely saved in the database.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="santa-tap-btn mt-5 rounded-2xl px-6 py-2.5 text-base font-bold text-white"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

interface FloatPop {
  id: number;
  text: string;
  xPct: number;
  isTurbo: boolean;
}

function isAutostartRequested(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('autostart') === '1';
  } catch {
    return false;
  }
}

function GlobalSantaApp() {
  const [playerId, setPlayerId] = useState<string>('');
  const [authReady, setAuthReady] = useState(false);

  const [entered, setEntered] = useState(() => isAutostartRequested());
  const [entering, setEntering] = useState(false);
  const [enterError, setEnterError] = useState<string | null>(null);
  const [playerName, setPlayerName] = useState<string>(
    () => readStorage(LS_PLAYER_NAME) ?? (isAutostartRequested() ? 'Santa Fan' : ''),
  );
  const [selectedCountryId, setSelectedCountryId] = useState<string>(() => getInitialCountryId());
  const [savedTaps, setSavedTaps] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => readStorage(LS_SOUND_ON) !== '0');

  // Realtime Firestore state
  const [santaState, setSantaState] = useState<SantaState | null>(null);
  const [serverStats, setServerStats] = useState<Map<string, CountryStats>>(() => new Map());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [dbError, setDbError] = useState<string | null>(null);

  // Optimistic pending taps per country
  const [pendingByCountry, setPendingByCountry] = useState<Record<string, number>>({});
  const pendingRef = useRef<Record<string, number>>({});
  const flushTimerRef = useRef<number | null>(null);
  const flushingRef = useRef(false);
  const bestComboRef = useRef(0);
  const playerNameRef = useRef(playerName);
  playerNameRef.current = playerName;

  // Combo & Turbo
  const [combo, setCombo] = useState(0);
  const comboTimerRef = useRef<number | null>(null);
  const [turboCharge, setTurboCharge] = useState(0);
  const [turboUntilMs, setTurboUntilMs] = useState(0);
  const isTurbo = turboUntilMs > nowMs;
  const turboLeftSec = isTurbo ? Math.max(0, (turboUntilMs - nowMs) / 1000) : 0;

  // Flight animation trigger
  const [flightEvent, setFlightEvent] = useState<{
    fromId: string;
    toId: string;
    nonce: number;
  } | null>(null);
  const flightNonceRef = useRef(0);
  const lastLeaderRef = useRef<string | null>(null);

  // UI tabs, sheets, chat, feedback
  const [drawerOpen, setDrawerOpen] = useState<'countries' | 'chat' | null>(null);
  const drawerOpenRef = useRef(drawerOpen);
  drawerOpenRef.current = drawerOpen;
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const lastSeenMsgIdRef = useRef<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [pops, setPops] = useState<FloatPop[]>([]);
  const popSeqRef = useRef(0);
  const [nameModalOpen, setNameModalOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState('');

  // Enhanced UX & Mechanics state
  const [tapPulseNonce, setTapPulseNonce] = useState(0);
  const [votePopKey, setVotePopKey] = useState(0);
  const [stealBanner, setStealBanner] = useState<{ text: string; key: number } | null>(null);
  const stealBannerTimerRef = useRef<number | null>(null);
  const [activeGift, setActiveGift] = useState<ActiveGift | null>(null);
  const giftSeqRef = useRef(0);
  const [progress, setProgress] = useState<StoredProgress>(() => loadStoredProgress());
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const [lastHeldMap, setLastHeldMap] = useState<Record<string, number>>(() => loadLastHeldMap());
  const [comebackLeft, setComebackLeft] = useState<number>(0);
  const comebackLeftRef = useRef(0);
  comebackLeftRef.current = comebackLeft;

  useEffect(() => {
    sound.enabled = soundEnabled;
    writeStorage(LS_SOUND_ON, soundEnabled ? '1' : '0');
  }, [soundEnabled]);

  useEffect(() => {
    document.body.dataset.state = entered ? 'playing' : 'title';
  }, [entered]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  const recordProgress = useCallback(
    (patch: Partial<Pick<StoredProgress, 'stealsCount' | 'turbosCount' | 'giftsClaimed'>>, extra?: { tappedCountry?: string; totalTaps?: number }) => {
      const prev = progressRef.current;
      const countriesSet = new Set(prev.countriesTapped);
      if (extra?.tappedCountry) countriesSet.add(extra.tappedCountry);
      const next: StoredProgress = {
        stealsCount: prev.stealsCount + (patch.stealsCount ?? 0),
        turbosCount: prev.turbosCount + (patch.turbosCount ?? 0),
        giftsClaimed: prev.giftsClaimed + (patch.giftsClaimed ?? 0),
        countriesTapped: Array.from(countriesSet),
        unlocked: prev.unlocked,
      };
      const evalIds = evaluateAchievements({
        totalTaps: extra?.totalTaps ?? savedTaps,
        stealsCount: next.stealsCount,
        turbosCount: next.turbosCount,
        countriesTappedCount: next.countriesTapped.length,
        giftsClaimed: next.giftsClaimed,
      });
      const newlyUnlocked = evalIds.filter((id) => !prev.unlocked.includes(id));
      if (newlyUnlocked.length > 0) {
        next.unlocked = Array.from(new Set([...prev.unlocked, ...newlyUnlocked]));
        const firstDef = ACHIEVEMENTS.find((a) => a.id === newlyUnlocked[0]);
        if (firstDef) {
          sound.badge();
          showToast(`Badge unlocked: ${firstDef.icon} ${firstDef.title}!`);
        }
      }
      progressRef.current = next;
      setProgress(next);
      writeStorage(LS_ACHIEVEMENTS, JSON.stringify(next));
    },
    [savedTaps, showToast],
  );

  // Sign in invisibly with Firebase Anonymous Auth (no registration UI)
  useEffect(() => {
    let active = true;
    ensureAnonymousAuth()
      .then((user) => {
        if (!active) return;
        setPlayerId(user.uid);
        setAuthReady(true);
      })
      .catch(() => {
        if (!active) return;
        setEnterError('Could not connect Firebase anonymous sign-in. Please refresh the page.');
      });
    return () => {
      active = false;
    };
  }, []);

  // Load saved profile from Firestore on boot only for returning players
  useEffect(() => {
    if (!authReady || !playerId || !readStorage(LS_PLAYER_NAME)) return;
    let active = true;
    loadPlayerProfile(playerId)
      .then((profile) => {
        if (!active || !profile) return;
        setPlayerName(profile.name);
        setSelectedCountryId(profile.countryId);
        setSavedTaps(profile.totalTaps);
        setBestCombo(profile.bestCombo);
        bestComboRef.current = profile.bestCombo;
        writeStorage(LS_PLAYER_NAME, profile.name);
        writeStorage(LS_COUNTRY_ID, profile.countryId);
      })
      .catch(() => {
        // non-fatal on initial load; user can still enter
      });
    return () => {
      active = false;
    };
  }, [authReady, playerId]);

  // 1-second visual clock for live hold timer & turbo countdown
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), isTurbo ? 120 : 1000);
    return () => window.clearInterval(id);
  }, [isTurbo]);

  // Subscribe to global Santa state & country rankings once player enters the game
  useEffect(() => {
    if (!entered || !authReady) return;
    const unsubMeta = subscribeSantaState(
      (nextMeta) => {
        setDbError(null);
        setSantaState(nextMeta);
        if (nextMeta?.leaderId) {
          if (lastLeaderRef.current && lastLeaderRef.current !== nextMeta.leaderId) {
            const prevCountry = getCountryById(lastLeaderRef.current);
            flightNonceRef.current += 1;
            setFlightEvent({
              fromId: lastLeaderRef.current,
              toId: nextMeta.leaderId,
              nonce: flightNonceRef.current,
            });
            sound.takeover();
            const winner = getCountryById(nextMeta.leaderId);
            const bannerMsg = `${winner.flag} ${winner.name} stole Santa from ${prevCountry.flag} ${prevCountry.name}!`;
            setStealBanner({ text: bannerMsg, key: flightNonceRef.current });
            if (stealBannerTimerRef.current) window.clearTimeout(stealBannerTimerRef.current);
            stealBannerTimerRef.current = window.setTimeout(() => setStealBanner(null), 4600);
            setLastHeldMap((prev) => {
              const updated = { ...prev, [nextMeta.leaderId]: Date.now() };
              writeStorage(LS_COMEBACK, JSON.stringify(updated));
              return updated;
            });
          }
          lastLeaderRef.current = nextMeta.leaderId;
        }
      },
      () => {
        setDbError('Lost connection to the game server. Try refreshing the page.');
      },
    );

    const unsubCountries = subscribeCountries(
      (nextMap) => {
        setDbError(null);
        setServerStats(nextMap);
      },
      () => {
        setDbError('Failed to load country leaderboard.');
      },
    );

    return () => {
      unsubMeta();
      unsubCountries();
    };
  }, [entered, authReady, showToast]);

  // Spawn Golden Gift periodically across the map
  useEffect(() => {
    if (!entered) return;
    let spawnTimer = 0;
    let expireTimer = 0;
    const spawnGift = () => {
      const randomCountry = COUNTRIES[Math.floor(Math.random() * COUNTRIES.length)];
      const id = ++giftSeqRef.current;
      const expiresAt = Date.now() + 18_000;
      setActiveGift({ id, countryId: randomCountry.id, expiresAt });
      expireTimer = window.setTimeout(() => {
        setActiveGift((cur) => (cur?.id === id ? null : cur));
      }, 18_000);
      spawnTimer = window.setTimeout(spawnGift, 42_000);
    };
    spawnTimer = window.setTimeout(spawnGift, 18_000);
    return () => {
      window.clearTimeout(spawnTimer);
      window.clearTimeout(expireTimer);
    };
  }, [entered]);

  // Subscribe to live chat of the currently selected country
  useEffect(() => {
    if (!entered || !authReady) return;
    setChatLoading(true);
    setChatError(null);
    lastSeenMsgIdRef.current = null;
    setUnreadChatCount(0);
    const unsub = subscribeCountryChat(
      selectedCountryId,
      (msgs) => {
        setChatMessages(msgs);
        setChatLoading(false);
        const latest = msgs[msgs.length - 1];
        if (!latest) return;
        if (lastSeenMsgIdRef.current === null) {
          lastSeenMsgIdRef.current = latest.id;
          return;
        }
        if (latest.id !== lastSeenMsgIdRef.current) {
          lastSeenMsgIdRef.current = latest.id;
          if (drawerOpenRef.current !== 'chat') {
            setUnreadChatCount((c) => Math.min(9, c + 1));
          }
        }
      },
      () => {
        setChatLoading(false);
        setChatError('Failed to load country chat.');
      },
    );
    return unsub;
  }, [entered, authReady, selectedCountryId]);

  useEffect(() => {
    if (drawerOpen === 'chat') setUnreadChatCount(0);
  }, [drawerOpen]);

  // Refresh comeback boost grant when switching to an eligible non-leader country
  useEffect(() => {
    const isLeader = santaState?.leaderId === selectedCountryId;
    const eligible = isComebackEligible({
      isLeader,
      lastHeldAtMs: lastHeldMap[selectedCountryId] ?? 0,
      nowMs: Date.now(),
    });
    if (eligible) {
      setComebackLeft(COMEBACK_TAPS_GRANT);
    } else {
      setComebackLeft(0);
    }
  }, [selectedCountryId, santaState?.leaderId, lastHeldMap]);

  // Merge server stats with optimistic pending taps
  const mergedStats = useMemo(() => {
    const merged = new Map<string, CountryStats>(serverStats);
    for (const [cid, delta] of Object.entries(pendingByCountry)) {
      if (delta <= 0) continue;
      const prev = merged.get(cid);
      merged.set(cid, {
        countryId: cid,
        votes: (prev?.votes ?? 0) + delta,
        holdSec: prev?.holdSec ?? 0,
      });
    }
    return merged;
  }, [serverStats, pendingByCountry]);

  const rankedCountries = useMemo(
    () => rankCountries(COUNTRIES, mergedStats, santaState, nowMs),
    [mergedStats, santaState, nowMs],
  );

  const top5 = useMemo(() => rankedCountries.slice(0, 5), [rankedCountries]);
  const leaderCountry = useMemo(
    () =>
      santaState?.leaderId
        ? rankedCountries.find((c) => c.id === santaState.leaderId) ?? null
        : null,
    [rankedCountries, santaState],
  );
  const selectedCountry = useMemo(
    () => rankedCountries.find((c) => c.id === selectedCountryId) ?? rankedCountries[0],
    [rankedCountries, selectedCountryId],
  );

  const currentReignSec = useMemo(
    () => (santaState ? calcCurrentReignSec(santaState.leaderSinceMs, nowMs) : 0),
    [santaState, nowMs],
  );

  const pendingTotal = useMemo(
    () => Object.values(pendingByCountry).reduce((acc, v) => acc + v, 0),
    [pendingByCountry],
  );

  const effectiveLeaderVotes = santaState ? leaderCountry?.votes ?? santaState.leaderVotes : 0;
  const takeoverTarget = calcTakeoverTarget(effectiveLeaderVotes);
  const isSelectedLeader = santaState?.leaderId === selectedCountry.id;
  const progressPct = isSelectedLeader
    ? 100
    : Math.min(100, Math.round((selectedCountry.votes / Math.max(1, takeoverTarget)) * 100));

  const flushPending = useCallback(async () => {
    if (flushingRef.current) return;
    const entries = Object.entries(pendingRef.current).filter(([, delta]) => delta > 0);
    if (entries.length === 0) return;

    flushingRef.current = true;
    const snapshot = entries.map(([cid, delta]) => [cid, delta] as const);
    for (const [cid, delta] of snapshot) {
      pendingRef.current[cid] = Math.max(0, (pendingRef.current[cid] ?? 0) - delta);
    }
    setPendingByCountry({ ...pendingRef.current });

    try {
      for (const [cid, delta] of snapshot) {
        const res = await flushVotesBatch({
          countryId: cid,
          playerId,
          playerName: playerNameRef.current || 'Santa Fan',
          deltaVotes: delta,
          bestCombo: bestComboRef.current,
        });
        if (res.totalTaps > 0) {
          setSavedTaps((prev) => Math.max(prev, res.totalTaps));
        }
        if (res.bestCombo > 0) {
          setBestCombo((prev) => Math.max(prev, res.bestCombo));
          bestComboRef.current = Math.max(bestComboRef.current, res.bestCombo);
        }
        if (res.tookOver) {
          recordProgress({ stealsCount: 1 }, { totalTaps: res.totalTaps });
          const winner = getCountryById(cid);
          void sendCountryChatMessage({
            countryId: cid,
            playerId,
            authorName: 'Santa Sleigh',
            text: formatTakeoverAnnouncement(winner),
          }).catch(() => {
            // non-blocking celebratory chat notice
          });
        }
      }
    } catch {
      for (const [cid, delta] of snapshot) {
        pendingRef.current[cid] = (pendingRef.current[cid] ?? 0) + delta;
      }
      setPendingByCountry({ ...pendingRef.current });
      showToast('Sync failed — retrying automatically.');
    } finally {
      flushingRef.current = false;
      const stillPending = Object.values(pendingRef.current).some((v) => v > 0);
      if (stillPending && !flushTimerRef.current) {
        flushTimerRef.current = window.setTimeout(() => {
          flushTimerRef.current = null;
          void flushPending();
        }, 1200);
      }
    }
  }, [playerId, showToast, recordProgress]);

  const scheduleFlush = useCallback(
    (immediate = false) => {
      if (flushTimerRef.current) {
        window.clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
      if (immediate) {
        void flushPending();
        return;
      }
      flushTimerRef.current = window.setTimeout(() => {
        flushTimerRef.current = null;
        void flushPending();
      }, 1200);
    },
    [flushPending],
  );

  // Flush pending taps when tab hides or closes
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        void flushPending();
      }
    };
    const onBeforeUnload = () => {
      void flushPending();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [flushPending]);

  const handleSelectCountry = useCallback(
    (countryId: string) => {
      if (!isValidCountryCode(countryId)) return;
      if (countryId !== selectedCountryId) {
        void flushPending();
        setSelectedCountryId(countryId);
        writeStorage(LS_COUNTRY_ID, countryId);
      }
    },
    [selectedCountryId, flushPending],
  );

  const handleEnterGame = async (name: string, countryId: string) => {
    setEntering(true);
    setEnterError(null);
    try {
      const user = await ensureAnonymousAuth();
      const uid = user.uid;
      setPlayerId(uid);
      setAuthReady(true);
      const saved = await upsertPlayerProfile({
        playerId: uid,
        name,
        countryId,
        totalTaps: savedTaps + pendingTotal,
        bestCombo: bestComboRef.current,
      });
      setPlayerName(saved.name);
      playerNameRef.current = saved.name;
      setSelectedCountryId(saved.countryId);
      setSavedTaps(saved.totalTaps);
      setBestCombo(saved.bestCombo);
      bestComboRef.current = saved.bestCombo;
      writeStorage(LS_PLAYER_NAME, saved.name);
      writeStorage(LS_COUNTRY_ID, saved.countryId);
      setEntered(true);
      sound.turbo();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const friendly = msg.includes('Missing or insufficient permissions')
        ? 'Database rejected access. Check Firestore security rules in Firebase Console.'
        : 'Could not save your profile. Please try again.';
      setEnterError(friendly);
    } finally {
      setEntering(false);
    }
  };

  const handleTap = useCallback(() => {
    const now = Date.now();
    const currentlyTurbo = turboUntilMs > now;
    const hasComeback = !currentlyTurbo && comebackLeftRef.current > 0;
    const nextCombo = combo + 1;
    const mult = calcTapPower(nextCombo, currentlyTurbo, hasComeback);

    if (hasComeback) {
      setComebackLeft((prev) => {
        const next = Math.max(0, prev - 1);
        if (next === 0) {
          setLastHeldMap((mapPrev) => {
            const updated = { ...mapPrev, [selectedCountryId]: Date.now() };
            writeStorage(LS_COMEBACK, JSON.stringify(updated));
            return updated;
          });
        }
        return next;
      });
    }

    setCombo(nextCombo);
    setTapPulseNonce((n) => n + 1);
    setVotePopKey((k) => k + 1);
    if (nextCombo > bestComboRef.current) {
      bestComboRef.current = nextCombo;
      setBestCombo(nextCombo);
    }

    if (comboTimerRef.current) window.clearTimeout(comboTimerRef.current);
    comboTimerRef.current = window.setTimeout(() => setCombo(0), COMBO_RESET_MS);

    let triggeredTurbo = false;
    if (!currentlyTurbo) {
      setTurboCharge((prev) => {
        const next = prev + 6;
        if (next >= TURBO_CHARGE_TARGET) {
          triggeredTurbo = true;
          setTurboUntilMs(now + TURBO_DURATION_MS);
          sound.turbo();
          showToast('TURBO ×5 for 6 seconds!');
          recordProgress({ turbosCount: 1 });
          return 0;
        }
        return next;
      });
    }

    sound.tap(nextCombo, currentlyTurbo || triggeredTurbo);

    const popId = ++popSeqRef.current;
    setPops((prev) => [
      ...prev.slice(-8),
      {
        id: popId,
        text: `+${mult}`,
        xPct: 24 + Math.random() * 52,
        isTurbo: currentlyTurbo || triggeredTurbo || hasComeback,
      },
    ]);
    window.setTimeout(() => {
      setPops((prev) => prev.filter((p) => p.id !== popId));
    }, 660);

    const cid = selectedCountryId;
    pendingRef.current[cid] = (pendingRef.current[cid] ?? 0) + mult;
    setPendingByCountry({ ...pendingRef.current });

    const totalNow = savedTaps + Object.values(pendingRef.current).reduce((a, b) => a + b, 0);
    recordProgress({}, { tappedCountry: cid, totalTaps: totalNow });

    const curServerVotes = serverStats.get(cid)?.votes ?? 0;
    const projectedVotes = curServerVotes + pendingRef.current[cid];
    const wouldTakeover =
      !santaState ||
      shouldTakeover(projectedVotes, santaState.leaderVotes, santaState.leaderId === cid);

    scheduleFlush(wouldTakeover);
  }, [combo, scheduleFlush, selectedCountryId, santaState, serverStats, showToast, turboUntilMs, savedTaps, recordProgress]);

  const handleClaimGift = useCallback(
    (giftId: number) => {
      setActiveGift((cur) => (cur?.id === giftId ? null : cur));
      const cid = selectedCountryId;
      const now = Date.now();
      pendingRef.current[cid] = (pendingRef.current[cid] ?? 0) + GOLDEN_GIFT_BONUS_VOTES;
      setPendingByCountry({ ...pendingRef.current });
      setTapPulseNonce((n) => n + 1);
      setVotePopKey((k) => k + 1);
      sound.gift();

      if (turboUntilMs <= now) {
        setTurboCharge((prev) => {
          const next = prev + GOLDEN_GIFT_TURBO_CHARGE;
          if (next >= TURBO_CHARGE_TARGET) {
            setTurboUntilMs(now + TURBO_DURATION_MS);
            sound.turbo();
            recordProgress({ turbosCount: 1 });
            return 0;
          }
          return next;
        });
      }

      const totalNow = savedTaps + Object.values(pendingRef.current).reduce((a, b) => a + b, 0);
      recordProgress({ giftsClaimed: 1 }, { tappedCountry: cid, totalTaps: totalNow });
      showToast(`🎁 Golden Gift! +${GOLDEN_GIFT_BONUS_VOTES} votes & Turbo charge!`);
      scheduleFlush(true);
    },
    [selectedCountryId, turboUntilMs, savedTaps, recordProgress, showToast, scheduleFlush],
  );

  // Keyboard shortcut: Spacebar taps (unless typing in input)
  useEffect(() => {
    if (!entered || nameModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
      e.preventDefault();
      handleTap();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [entered, nameModalOpen, handleTap]);

  const handleCopyReport = async () => {
    const report = buildChatReport({
      leader: leaderCountry,
      currentReignSec,
      top5,
      flightsCount: santaState?.flightsCount ?? 0,
      playerName: playerName || 'Santa Fan',
      playerCountry: selectedCountry,
      playerTaps: savedTaps + pendingTotal,
    });
    try {
      await navigator.clipboard.writeText(report);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = report;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    showToast('Report copied for chat!');
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleSendChat = async (text: string) => {
    await sendCountryChatMessage({
      countryId: selectedCountryId,
      playerId,
      authorName: playerName || 'Santa Fan',
      text,
    });
    sound.chatPop();
  };

  const handleRenameSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeName(nameDraft);
    if (!cleaned) return;
    try {
      const updated = await upsertPlayerProfile({
        playerId,
        name: cleaned,
        countryId: selectedCountryId,
        totalTaps: savedTaps + pendingTotal,
        bestCombo: bestComboRef.current,
      });
      setPlayerName(updated.name);
      playerNameRef.current = updated.name;
      writeStorage(LS_PLAYER_NAME, updated.name);
      setNameModalOpen(false);
      showToast(`Name updated: ${updated.name}`);
    } catch {
      showToast('Could not update name.');
    }
  };

  if (!entered) {
    return (
      <LandingScreen
        rankedCountries={rankedCountries}
        leader={leaderCountry}
        currentReignSec={currentReignSec}
        initialName={playerName}
        initialCountryId={selectedCountryId}
        savedTaps={savedTaps + pendingTotal}
        entering={entering}
        enterError={enterError}
        onEnter={handleEnterGame}
      />
    );
  }

  const hasComeback = !isTurbo && comebackLeft > 0;
  const activeMultiplier = calcTapPower(combo, isTurbo, hasComeback);
  const sharePageUrl = buildCountryInviteUrl(
    typeof window !== 'undefined' ? window.location.origin : 'https://xclaus.com',
    selectedCountry.id,
  );
  const shareIntentUrl = buildTwitterShareUrl({
    leader: leaderCountry,
    currentReignSec,
    pageUrl: sharePageUrl,
  });

  return (
    <div className="map-backdrop flex h-dvh flex-col overflow-hidden text-[#fffaf0]">
      {/* Header */}
      <header className="border-b-2 border-[#ffe192]/20 bg-[#0b1d33]/95 px-3 py-2 sm:px-5">
        <div className="flex items-center justify-between gap-2 sm:gap-3">
          {/* Brand + Active Leader */}
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setEntered(false)}
              className="flex shrink-0 items-center gap-2 text-left transition hover:opacity-90"
              title="Back to home"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-xl border-2 border-[#ffe192]/50 bg-gradient-to-b from-[#ff5f49] to-[#d42a2a] text-sm shadow-md sm:h-9 sm:w-9 sm:rounded-2xl sm:text-base">
                🎅
              </span>
              <span className="font-display text-base font-bold tracking-tight sm:text-xl">
                <span className="text-[#fffaf0]">x</span>
                <span className="text-[#ffca45]">Claus</span>
              </span>
            </button>

            <div className="h-6 w-0.5 shrink-0 rounded-full bg-white/15" />

            <div className="flex min-w-0 items-center gap-2">
              <div className="min-w-0 leading-tight">
                <div className="font-display flex items-center gap-1 text-xs font-bold text-[#ffe88d] sm:gap-1.5 sm:text-base">
                  {leaderCountry ? (
                    <>
                      <span>{leaderCountry.flag}</span>
                      <span className="max-w-[88px] truncate sm:max-w-[200px]">
                        {leaderCountry.name}
                      </span>
                    </>
                  ) : (
                    <span className="truncate">Waiting</span>
                  )}
                </div>
                <div className="hidden text-[11px] font-semibold text-[#9eb9d4] sm:block">
                  {leaderCountry ? 'Holding Santa · +10% shield' : 'Be the first country!'}
                </div>
              </div>
              <div className="font-display shrink-0 rounded-xl border-2 border-[#ffca45]/55 bg-[#ffca45]/15 px-2 py-0.5 text-xs font-bold text-[#ffe88d] tabular-nums sm:px-2.5 sm:py-1 sm:text-sm">
                {formatDuration(currentReignSec)}
              </div>
            </div>
          </div>

          {/* Right Controls: Profile + Audio + Black X Button */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => {
                setNameDraft(playerName);
                setNameModalOpen(true);
              }}
              aria-label={`Edit player name (${playerName || 'Player'})`}
              className="inline-flex items-center gap-1.5 rounded-xl border-2 border-white/15 bg-[#122b47] px-2.5 py-1.5 text-xs font-bold text-[#fffaf0] transition hover:border-[#ffca45]/50 hover:bg-[#18385c] sm:gap-2 sm:px-3"
            >
              <UserPen className="h-3.5 w-3.5 shrink-0 text-[#2ec492]" />
              <span className="max-w-[60px] truncate sm:max-w-[110px]">
                {playerName || 'Player'}
              </span>
              <span className="hidden text-[#a6c1db] tabular-nums sm:inline">
                · {formatCount(savedTaps + pendingTotal)}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              aria-label={soundEnabled ? 'Mute sound' : 'Unmute sound'}
              className="flex h-8 w-8 items-center justify-center rounded-xl border-2 border-white/15 bg-[#122b47] text-[#fffaf0] transition hover:border-[#ffca45]/50 hover:bg-[#18385c] sm:h-9 sm:w-9"
            >
              {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            <a
              href={X_PROFILE_URL}
              target="_blank"
              rel="noopener noreferrer"
              title="@BakhRustamov"
              aria-label="X (@BakhRustamov)"
              className="flex h-8 items-center justify-center rounded-xl border-2 border-white/20 border-b-[3px] border-b-black bg-gradient-to-b from-[#23272f] to-[#08090c] px-2.5 text-white shadow transition hover:brightness-110 active:translate-y-[1px] sm:h-9 sm:px-3"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current sm:h-4 sm:w-4" aria-hidden="true">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
              </svg>
            </a>
          </div>
        </div>
      </header>

      {dbError && (
        <div className="border-b-2 border-[#ef4444]/40 bg-[#ef4444]/15 px-4 py-1.5 text-center text-xs font-bold text-[#ffd2d2]">
          {dbError}
        </div>
      )}

      {/* Top 5 Leaders Bar (full width, clean edge-to-edge sub-strip) */}
      <section
        aria-label="Top 5 countries"
        className="flex items-center gap-2 border-b border-white/10 bg-[#081829]/85 px-3 py-1.5 sm:px-5"
      >
        <span className="font-display inline-flex shrink-0 items-center gap-1 text-xs font-bold text-[#ffe88d]">
          <Trophy className="h-3.5 w-3.5 text-[#ffca45]" />
          <span className="hidden sm:inline">Top 5:</span>
        </span>
        <div className="thin-scroll flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
          {top5.map((c, idx) => (
            <button
              key={c.id}
              type="button"
              onClick={() => handleSelectCountry(c.id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-xl border-2 px-2.5 py-1 text-xs font-bold transition tabular-nums ${
                c.id === selectedCountryId
                  ? 'border-[#2ec492] bg-[#2ec492]/20 text-[#e7fbf5]'
                  : c.isLeader
                    ? 'border-[#ffca45]/75 bg-[#ffca45]/16 text-[#ffe88d]'
                    : 'border-white/12 bg-[#0b1f36]/80 text-[#d2e4f5] hover:border-white/25 hover:bg-white/10'
              }`}
              title={`${c.name} — ${formatDuration(c.holdSec)} · ${formatCount(c.votes)} votes`}
            >
              <span className="font-display text-[#ffca45]">{idx + 1}.</span>
              <span className="text-sm leading-none">{c.flag}</span>
              <span className="max-w-[92px] truncate">{c.name}</span>
              <span className="font-display inline-flex items-center gap-0.5 text-[#a6c1db]">
                <Clock className="h-3 w-3 opacity-80" />
                {formatDuration(c.holdSec)}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Main Content: Giant Full-Width Borderless Map + Bottom Cartoon Control Dock */}
      <main className="flex min-h-0 flex-1 flex-col">
        {/* Edge-to-Edge Full-Width World Map (NO side borders or card frames) */}
        <section className="relative flex min-h-0 w-full flex-1 flex-col overflow-hidden">
          <div className="pointer-events-none absolute top-2.5 left-3 z-10 flex items-center gap-1.5 rounded-xl border-2 border-[#ffe192]/25 bg-[#081829]/88 px-2.5 py-1 text-[11px] font-bold text-[#d2e4f5] sm:top-3 sm:left-4 sm:px-3 sm:text-xs">
            <Globe2 className="h-3.5 w-3.5 text-[#2ec492]" />
            <span>199 countries · click a dot</span>
          </div>
          {stealBanner && (
            <div
              key={stealBanner.key}
              className="animate-banner-in font-display pointer-events-none absolute top-11 left-1/2 z-20 max-w-[92vw] truncate rounded-2xl border-2 border-[#ffca45]/75 bg-[#0b1f36]/96 px-4 py-1.5 text-xs font-bold text-[#ffe88d] shadow-2xl sm:top-3 sm:text-sm"
            >
              {stealBanner.text}
            </div>
          )}
          {activeGift && (
            <div className="font-display pointer-events-none absolute bottom-3 left-3 z-10 inline-flex items-center gap-1.5 rounded-xl border-2 border-[#ffca45]/65 bg-[#081829]/92 px-2.5 py-1 text-[11px] font-bold text-[#ffe88d] shadow-lg sm:text-xs">
              <Gift className="h-3.5 w-3.5 text-[#ffca45]" />
              <span>Tap the Golden Gift! +{GOLDEN_GIFT_BONUS_VOTES}</span>
            </div>
          )}
          {santaState && (
            <div className="font-display pointer-events-none absolute top-2.5 right-3 z-10 rounded-xl border-2 border-[#ffca45]/35 bg-[#081829]/88 px-2.5 py-1 text-[11px] font-bold text-[#ffe88d] tabular-nums sm:top-3 sm:right-4 sm:px-3 sm:text-xs">
              Flights: {formatCount(santaState.flightsCount)}
            </div>
          )}
          <div className="min-h-0 flex-1">
            <WorldMapCanvas
              rankedCountries={rankedCountries}
              leaderId={santaState?.leaderId ?? null}
              selectedId={selectedCountryId}
              flightEvent={flightEvent}
              tapPulseNonce={tapPulseNonce}
              isTurbo={isTurbo}
              gift={activeGift}
              onSelectCountry={handleSelectCountry}
              onTapSelected={handleTap}
              onClaimGift={(id) => handleClaimGift(id)}
            />
          </div>
        </section>

        {/* Bottom Cartoon Control Dock */}
        <section className="shrink-0 border-t-2 border-[#ffe192]/25 bg-[#0b1d33]/96 px-3 py-2.5 sm:px-5 sm:py-3">
          <div className="mx-auto flex max-w-[1600px] flex-col gap-2 sm:gap-3 lg:flex-row lg:items-center lg:justify-between lg:gap-5">
            {/* Selected Country + Takeover & Combo Bars */}
            <div className="min-w-0 flex-1 lg:max-w-[440px]">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="text-2xl leading-none">{selectedCountry.flag}</span>
                  <div className="min-w-0">
                    <h2 className="font-display truncate text-lg font-bold text-[#fffaf0]">
                      {selectedCountry.name}
                    </h2>
                  </div>
                </div>
                <div className="flex shrink-0 items-baseline gap-2 tabular-nums">
                  <span
                    key={votePopKey}
                    className={`font-display inline-block text-lg font-bold text-[#ffca45] ${
                      votePopKey > 0 ? 'animate-vote-pop' : ''
                    }`}
                  >
                    {formatCount(selectedCountry.votes)}
                  </span>
                  <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#9eb9d4]">
                    <Clock className="h-3 w-3 opacity-80" />
                    hold {formatDuration(selectedCountry.holdSec)}
                  </span>
                </div>
              </div>

              {/* +10% Steal Progress */}
              <div className="mt-1.5">
                <div className="mb-1 flex items-center justify-between text-[11px] font-bold">
                  <span className={isSelectedLeader ? 'text-[#ffe88d]' : 'text-[#b8d0e8]'}>
                    {isSelectedLeader
                      ? 'Leader · +10% shield active'
                      : `To steal Santa (+10%): ${formatCount(Math.max(0, takeoverTarget - selectedCountry.votes))}`}
                  </span>
                  <span className="text-[#88a8c7] tabular-nums">
                    {isSelectedLeader ? 'Santa is here!' : `need ${formatCount(takeoverTarget)}`}
                  </span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full border border-white/15 bg-[#071423]">
                  <div
                    className={`candy-stripe h-full rounded-full transition-all duration-150 ${
                      isSelectedLeader
                        ? 'bg-gradient-to-r from-[#ffca45] to-[#ffe88d]'
                        : 'bg-gradient-to-r from-[#2ec492] to-[#ffca45]'
                    }`}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>

              {/* Combo / Turbo / Comeback meter */}
              <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] font-bold">
                <span className="inline-flex items-center gap-1.5">
                  {isTurbo ? (
                    <span className="font-display inline-flex items-center gap-1 text-[#ffe88d]">
                      <Flame className="h-3.5 w-3.5 text-[#ffca45]" />
                      TURBO ×5 · {turboLeftSec.toFixed(1)}s
                    </span>
                  ) : (
                    <span className="text-[#b8d0e8] tabular-nums">
                      <Sparkles className="mr-1 inline h-3.5 w-3.5 text-[#2ec492]" />
                      Combo: {combo} (×{activeMultiplier})
                    </span>
                  )}
                  {hasComeback && (
                    <span className="rounded-lg bg-[#2ec492]/20 px-1.5 py-0.5 text-[10px] font-extrabold text-[#7ce0c2] tabular-nums">
                      Comeback ×2 · {comebackLeft}
                    </span>
                  )}
                </span>
                {!isTurbo && (
                  <span className="text-[#88a8c7] tabular-nums">
                    Charge {Math.min(100, turboCharge)}%
                  </span>
                )}
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full border border-white/10 bg-[#071423]">
                <div
                  className={`h-full rounded-full transition-all duration-100 ${
                    isTurbo
                      ? 'bg-gradient-to-r from-[#ef4444] via-[#ffca45] to-[#ffe88d]'
                      : 'bg-gradient-to-r from-[#2ec492] to-[#63ebb8]'
                  }`}
                  style={{
                    width: `${isTurbo ? Math.min(100, (turboLeftSec / (TURBO_DURATION_MS / 1000)) * 100) : Math.min(100, turboCharge)}%`,
                  }}
                />
              </div>
            </div>

            {/* Center Primary Tap CTA */}
            <div className="relative shrink-0 lg:w-[270px]">
              {pops.map((p) => (
                <span
                  key={p.id}
                  className={`font-display animate-float-pop pointer-events-none absolute -top-3 z-20 font-bold drop-shadow ${
                    p.isTurbo ? 'text-2xl text-[#ffe88d]' : 'text-xl text-white'
                  }`}
                  style={{ left: `${p.xPct}%` }}
                >
                  {p.text}
                </span>
              ))}
              <button
                type="button"
                onClick={handleTap}
                className={`santa-tap-btn flex w-full items-center justify-center gap-2.5 rounded-2xl px-6 py-3.5 text-lg font-bold text-white sm:py-4 ${
                  isTurbo ? 'santa-tap-btn-turbo' : ''
                }`}
              >
                <span>Summon Santa</span>
                <span className="rounded-xl bg-black/25 px-2.5 py-0.5 text-sm tabular-nums">
                  +{activeMultiplier}
                </span>
              </button>
            </div>

            {/* Right Utility Controls: Countries (199), Chat + Unread Badge, Copy Report, Share on X */}
            <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap sm:items-center sm:justify-end sm:gap-2">
              <button
                type="button"
                onClick={() => setDrawerOpen('countries')}
                className="panel-surface font-display inline-flex items-center justify-center gap-1.5 rounded-xl border-b-[3px] px-2.5 py-2 text-xs font-bold text-[#fffaf0] transition hover:border-[#ffca45]/60 sm:px-3 sm:py-2.5"
              >
                <Globe2 className="h-3.5 w-3.5 shrink-0 text-[#ffca45]" />
                <span className="truncate">Countries</span>
              </button>
              <button
                type="button"
                onClick={() => setDrawerOpen('chat')}
                className="panel-surface font-display relative inline-flex items-center justify-center gap-1.5 rounded-xl border-b-[3px] px-2.5 py-2 text-xs font-bold text-[#fffaf0] transition hover:border-[#2ec492]/60 sm:px-3 sm:py-2.5"
              >
                <MessageCircle className="h-3.5 w-3.5 shrink-0 text-[#2ec492]" />
                <span className="truncate">Chat {selectedCountry.flag}</span>
                {unreadChatCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#ef4444] px-1 text-[10px] font-bold text-white shadow">
                    {unreadChatCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={handleCopyReport}
                className="font-display inline-flex items-center justify-center gap-1.5 rounded-xl border-b-[3px] border-[#9a5c08] bg-gradient-to-b from-[#ffca45] to-[#e69f19] px-2.5 py-2 text-xs font-bold text-[#2b1702] shadow transition hover:brightness-105 active:translate-y-[1px] sm:px-3 sm:py-2.5"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Copy className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate">{copied ? 'Copied!' : 'Copy report'}</span>
              </button>
              <a
                href={shareIntentUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Share your race on X"
                className="font-display inline-flex items-center justify-center gap-1.5 rounded-xl border-2 border-white/20 border-b-[3px] border-b-black bg-gradient-to-b from-[#23272f] to-[#08090c] px-2.5 py-2 text-xs font-bold text-white shadow transition hover:brightness-110 active:translate-y-[1px] sm:px-3 sm:py-2.5"
              >
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden="true">
                  <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                </svg>
                <span className="truncate">Share</span>
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* Countries / Country Chat Drawer (Slide-over on Desktop, Bottom Sheet on Mobile) */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-40 flex items-end bg-black/60 lg:items-stretch lg:justify-end"
          onClick={() => setDrawerOpen(null)}
        >
          <div
            className="animate-sheet-up cartoon-card flex h-[78vh] w-full flex-col rounded-t-3xl p-4 lg:h-full lg:w-[420px] lg:rounded-none lg:rounded-l-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="grid flex-1 grid-cols-2 gap-1.5 rounded-2xl border-2 border-white/10 bg-[#081829]/85 p-1">
                <button
                  type="button"
                  onClick={() => setDrawerOpen('countries')}
                  className={`font-display flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                    drawerOpen === 'countries'
                      ? 'bg-[#1a3b5c] text-[#ffe88d] shadow'
                      : 'text-[#9eb9d4] hover:text-white'
                  }`}
                >
                  <Globe2 className="h-3.5 w-3.5" />
                  <span>Countries (199)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerOpen('chat')}
                  className={`font-display flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                    drawerOpen === 'chat'
                      ? 'bg-[#1a3b5c] text-[#7ce0c2] shadow'
                      : 'text-[#9eb9d4] hover:text-white'
                  }`}
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>Chat {selectedCountry.flag}</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(null)}
                aria-label="Close"
                className="rounded-xl p-2 text-[#9eb9d4] hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1">
              {drawerOpen === 'countries' ? (
                <CountryPicker
                  rankedCountries={rankedCountries}
                  selectedId={selectedCountryId}
                  onSelect={(id) => {
                    handleSelectCountry(id);
                    setDrawerOpen(null);
                  }}
                />
              ) : (
                <CountryChat
                  country={selectedCountry}
                  messages={chatMessages}
                  loading={chatLoading}
                  errorText={chatError}
                  currentPlayerId={playerId}
                  onSend={handleSendChat}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Player Profile & Badges Modal */}
      {nameModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setNameModalOpen(false)}
        >
          <form
            onSubmit={handleRenameSubmit}
            onClick={(e) => e.stopPropagation()}
            className="cartoon-card w-full max-w-md rounded-3xl p-5"
          >
            <h3 className="font-display text-lg font-bold text-[#fffaf0]">
              Player profile &amp; badges
            </h3>
            <p className="mt-1 text-xs font-semibold text-[#9eb9d4]">
              Your taps ({formatCount(savedTaps + pendingTotal)}) and best combo ({bestCombo}) stay
              saved automatically.
            </p>
            <input
              type="text"
              autoFocus
              maxLength={MAX_NAME_LENGTH}
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              className="mt-3 w-full rounded-2xl border-2 border-white/15 bg-[#081829]/90 px-3.5 py-2.5 text-sm font-semibold text-[#fffaf0] outline-none focus:border-[#ffca45]"
            />

            <div className="mt-4">
              <div className="font-display mb-2 flex items-center justify-between text-xs font-bold text-[#ffe88d]">
                <span>Badges</span>
                <span className="tabular-nums">
                  {progress.unlocked.length}/{ACHIEVEMENTS.length}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {ACHIEVEMENTS.map((a) => {
                  const unlocked = progress.unlocked.includes(a.id);
                  return (
                    <div
                      key={a.id}
                      className={`rounded-2xl border-2 p-2.5 text-center transition ${
                        unlocked
                          ? 'border-[#ffca45]/60 bg-[#ffca45]/14 text-[#fffaf0]'
                          : 'border-white/10 bg-[#081829]/60 text-[#6e8ba8] opacity-65'
                      }`}
                    >
                      <div className="text-xl leading-none">{a.icon}</div>
                      <div className="font-display mt-1 text-[11px] font-bold">{a.title}</div>
                      <div className="mt-0.5 text-[10px] leading-tight font-semibold opacity-80">
                        {a.desc}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 flex items-center gap-3 rounded-2xl border-2 border-white/12 bg-[#081829]/75 p-2.5">
              <img
                src="/xclaus-story-ru.jpg"
                alt="Баннер xClaus для сторис Instagram"
                referrerPolicy="no-referrer"
                className="h-16 w-9 shrink-0 rounded-lg border border-white/20 object-cover"
              />
              <div className="min-w-0 flex-1">
                <div className="font-display text-xs font-bold text-[#fffaf0]">
                  Instagram Story (9:16)
                </div>
                <div className="text-[10px] font-semibold text-[#9eb9d4]">
                  Готовый баннер на русском
                </div>
              </div>
              <a
                href="/xclaus-story-ru.jpg"
                download="xclaus-story-ru.jpg"
                className="font-display shrink-0 rounded-xl border-b-[2px] border-[#9a5c08] bg-gradient-to-b from-[#ffca45] to-[#e69f19] px-3 py-1.5 text-[11px] font-bold text-[#2b1702] shadow transition hover:brightness-105"
              >
                Скачать
              </a>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNameModalOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#9eb9d4] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="cartoon-btn-green rounded-xl px-5 py-2 text-xs font-bold"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="animate-toast-in font-display pointer-events-none fixed bottom-20 left-1/2 z-50 max-w-[90vw] rounded-2xl border-2 border-[#ffca45]/60 bg-[#0d1f35]/95 px-4 py-2 text-xs font-bold text-[#ffe88d] shadow-2xl">
          {toast}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <GlobalSantaApp />
    </ErrorBoundary>
  );
}
