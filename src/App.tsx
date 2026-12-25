import {
  Check,
  Copy,
  Flame,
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
import { WorldMapCanvas } from './components/WorldMapCanvas.tsx';
import { COUNTRIES, DEFAULT_COUNTRY_ID, getCountryById } from './data/countries.ts';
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
  buildChatReport,
  calcComboMultiplier,
  calcCurrentReignSec,
  calcTakeoverTarget,
  COMBO_RESET_MS,
  formatCount,
  formatDuration,
  isValidCountryCode,
  MAX_NAME_LENGTH,
  rankCountries,
  sanitizeName,
  shouldTakeover,
  TURBO_CHARGE_TARGET,
  TURBO_DURATION_MS,
  type CountryStats,
  type SantaState,
} from './utils/gameLogic.ts';

const LS_PLAYER_NAME = 'global_santa_player_name_v2';
const LS_COUNTRY_ID = 'global_santa_country_id_v2';
const LS_SOUND_ON = 'global_santa_sound_v2';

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
  const saved = readStorage(LS_COUNTRY_ID);
  if (saved && isValidCountryCode(saved)) return saved;
  if (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('ru')) {
    return 'RU';
  }
  return DEFAULT_COUNTRY_ID;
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
        <div className="map-backdrop flex min-h-screen flex-col items-center justify-center p-6 text-center text-[#edf4fc]">
          <h1 className="text-xl font-bold">Произошла ошибка интерфейса</h1>
          <p className="mt-2 max-w-sm text-sm text-[#92abc4]">
            Перезагрузите страницу — ваш профиль и прогресс сохранены в базе данных.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="santa-tap-btn mt-5 rounded-xl px-6 py-2.5 text-sm font-bold text-white"
          >
            Обновить
          </button>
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

function GlobalSantaApp() {
  const [playerId, setPlayerId] = useState<string>('');
  const [authReady, setAuthReady] = useState(false);

  const [entered, setEntered] = useState(false);
  const [entering, setEntering] = useState(false);
  const [enterError, setEnterError] = useState<string | null>(null);
  const [playerName, setPlayerName] = useState<string>(() => readStorage(LS_PLAYER_NAME) ?? '');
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
  const [sideTab, setSideTab] = useState<'countries' | 'chat'>('countries');
  const [mobileSheet, setMobileSheet] = useState<'countries' | 'chat' | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [pops, setPops] = useState<FloatPop[]>([]);
  const popSeqRef = useRef(0);
  const [nameModalOpen, setNameModalOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState('');

  useEffect(() => {
    sound.enabled = soundEnabled;
    writeStorage(LS_SOUND_ON, soundEnabled ? '1' : '0');
  }, [soundEnabled]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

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
        setEnterError('Не удалось подключить анонимный вход Firebase. Попробуйте обновить страницу.');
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
            flightNonceRef.current += 1;
            setFlightEvent({
              fromId: lastLeaderRef.current,
              toId: nextMeta.leaderId,
              nonce: flightNonceRef.current,
            });
            sound.takeover();
            const winner = getCountryById(nextMeta.leaderId);
            showToast(`Санта летит в ${winner.flag} ${winner.name}!`);
          }
          lastLeaderRef.current = nextMeta.leaderId;
        }
      },
      () => {
        setDbError('Потеряна связь с сервером игры. Попробуйте обновить страницу.');
      },
    );

    const unsubCountries = subscribeCountries(
      (nextMap) => {
        setDbError(null);
        setServerStats(nextMap);
      },
      () => {
        setDbError('Не удалось загрузить рейтинг стран.');
      },
    );

    return () => {
      unsubMeta();
      unsubCountries();
    };
  }, [entered, authReady, showToast]);

  // Subscribe to live chat of the currently selected country
  useEffect(() => {
    if (!entered || !authReady) return;
    setChatLoading(true);
    setChatError(null);
    const unsub = subscribeCountryChat(
      selectedCountryId,
      (msgs) => {
        setChatMessages(msgs);
        setChatLoading(false);
      },
      () => {
        setChatLoading(false);
        setChatError('Не удалось загрузить чат страны.');
      },
    );
    return unsub;
  }, [entered, authReady, selectedCountryId]);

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
          playerName: playerNameRef.current || 'Санта-фанат',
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
      }
    } catch {
      // Return unsent taps back into buffer so nothing is lost on transient error
      for (const [cid, delta] of snapshot) {
        pendingRef.current[cid] = (pendingRef.current[cid] ?? 0) + delta;
      }
      setPendingByCountry({ ...pendingRef.current });
      showToast('Не удалось синхронизировать тапы. Повторим автоматически.');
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
  }, [playerId, showToast]);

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
        ? 'База данных отклонила доступ (проверьте кнопку Publish на вкладке Security → Rules в Firebase Console).'
        : 'Не удалось сохранить профиль. Попробуйте ещё раз.';
      setEnterError(friendly);
    } finally {
      setEntering(false);
    }
  };

  const handleTap = useCallback(() => {
    const now = Date.now();
    const currentlyTurbo = turboUntilMs > now;
    const nextCombo = combo + 1;
    const mult = calcComboMultiplier(nextCombo, currentlyTurbo);

    setCombo(nextCombo);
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
          showToast('ТУРБО ×5 на 6 секунд!');
          return 0;
        }
        return next;
      });
    }

    sound.tap(nextCombo, currentlyTurbo || triggeredTurbo);

    // Floating pop badge
    const popId = ++popSeqRef.current;
    setPops((prev) => [
      ...prev.slice(-8),
      {
        id: popId,
        text: `+${mult}`,
        xPct: 24 + Math.random() * 52,
        isTurbo: currentlyTurbo || triggeredTurbo,
      },
    ]);
    window.setTimeout(() => {
      setPops((prev) => prev.filter((p) => p.id !== popId));
    }, 660);

    // Accumulate pending votes
    const cid = selectedCountryId;
    pendingRef.current[cid] = (pendingRef.current[cid] ?? 0) + mult;
    setPendingByCountry({ ...pendingRef.current });

    const curServerVotes = serverStats.get(cid)?.votes ?? 0;
    const projectedVotes = curServerVotes + pendingRef.current[cid];
    const wouldTakeover =
      !santaState ||
      shouldTakeover(projectedVotes, santaState.leaderVotes, santaState.leaderId === cid);

    scheduleFlush(wouldTakeover);
  }, [combo, scheduleFlush, selectedCountryId, santaState, serverStats, showToast, turboUntilMs]);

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
      playerName: playerName || 'Санта-фанат',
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
    showToast('Отчёт скопирован для чата!');
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleSendChat = async (text: string) => {
    await sendCountryChatMessage({
      countryId: selectedCountryId,
      playerId,
      authorName: playerName || 'Санта-фанат',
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
      showToast(`Имя обновлено: ${updated.name}`);
    } catch {
      showToast('Не удалось обновить имя.');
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

  const activeMultiplier = calcComboMultiplier(combo, isTurbo);

  return (
    <div className="map-backdrop flex min-h-screen flex-col text-[#edf4fc] lg:h-screen lg:overflow-hidden">
      {/* Header */}
      <header className="border-b border-white/10 bg-[#081523]/92 px-3 py-2.5 backdrop-blur sm:px-5">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setEntered(false)}
              className="flex items-center gap-2 text-left transition hover:opacity-90"
              title="На главную"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#e04848] to-[#f4c152] text-sm shadow-lg">
                🎅
              </span>
              <span className="hidden text-sm font-extrabold tracking-tight sm:inline">
                Глобальный <span className="text-[#f4c152]">Санта</span>
              </span>
            </button>

            <div className="h-6 w-px bg-white/12" />

            <div className="flex items-center gap-2">
              <div className="leading-tight">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#ffe192] sm:text-sm">
                  {leaderCountry ? (
                    <>
                      <span>{leaderCountry.flag}</span>
                      <span className="max-w-[130px] truncate sm:max-w-[180px]">
                        {leaderCountry.name}
                      </span>
                    </>
                  ) : (
                    <span>Ждём лидера</span>
                  )}
                </div>
                <div className="text-[10px] text-[#8ea8c2]">
                  {leaderCountry ? 'Держит Санту · защита +10%' : 'Станьте первой страной!'}
                </div>
              </div>
              <div className="rounded-lg border border-[#f4c152]/35 bg-[#f4c152]/12 px-2 py-1 text-xs font-bold text-[#ffe192] tabular-nums sm:text-sm">
                {formatDuration(currentReignSec)}
              </div>
            </div>
          </div>

          {/* Top 5 strip */}
          <div className="thin-scroll flex max-w-full items-center gap-1.5 overflow-x-auto pb-0.5">
            <span className="mr-0.5 hidden shrink-0 items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-[#7f98b2] xl:inline-flex">
              <Trophy className="h-3 w-3 text-[#f4c152]" />
              Топ-5
            </span>
            {top5.map((c, idx) => (
              <button
                key={c.id}
                type="button"
                onClick={() => handleSelectCountry(c.id)}
                className={`flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] transition tabular-nums ${
                  c.id === selectedCountryId
                    ? 'border-[#3fb593]/75 bg-[#3fb593]/18 text-[#e7fbf5]'
                    : c.isLeader
                      ? 'border-[#f4c152]/60 bg-[#f4c152]/12 text-[#ffe192]'
                      : 'border-white/10 bg-white/5 text-[#c5d6e6] hover:bg-white/10'
                }`}
                title={`${c.name} — ${formatDuration(c.holdSec)} · ${formatCount(c.votes)} гол.`}
              >
                <span className="text-[10px] text-[#7f98b2]">{idx + 1}.</span>
                <span>{c.flag}</span>
                <span className="hidden max-w-[78px] truncate md:inline">{c.name}</span>
                <span className="font-semibold">{formatDuration(c.holdSec)}</span>
              </button>
            ))}
          </div>
        </div>
      </header>

      {dbError && (
        <div className="border-b border-[#e04848]/35 bg-[#e04848]/15 px-4 py-1.5 text-center text-xs text-[#ffb8b8]">
          {dbError}
        </div>
      )}

      {/* Main Content */}
      <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-3 p-3 lg:min-h-0 lg:flex-row lg:p-4">
        {/* Map Stage */}
        <section className="panel-surface relative flex min-h-[255px] flex-col overflow-hidden rounded-2xl sm:min-h-[340px] lg:min-h-0 lg:flex-1">
          <div className="pointer-events-none absolute top-3 left-3 z-10 flex items-center gap-2 rounded-lg border border-white/10 bg-[#07111d]/75 px-2.5 py-1 text-[11px] text-[#b2c7dc] backdrop-blur">
            <Globe2 className="h-3.5 w-3.5 text-[#3fb593]" />
            <span>199 стран · клик по точке выбирает страну</span>
          </div>
          {santaState && (
            <div className="pointer-events-none absolute top-3 right-3 z-10 rounded-lg border border-white/10 bg-[#07111d]/75 px-2.5 py-1 text-[11px] text-[#ffe192] tabular-nums backdrop-blur">
              Перелётов: {formatCount(santaState.flightsCount)}
            </div>
          )}
          <div className="min-h-[255px] flex-1 sm:min-h-[340px] lg:min-h-0">
            <WorldMapCanvas
              rankedCountries={rankedCountries}
              leaderId={santaState?.leaderId ?? null}
              selectedId={selectedCountryId}
              flightEvent={flightEvent}
              onSelectCountry={handleSelectCountry}
              onTapSelected={handleTap}
            />
          </div>
        </section>

        {/* Right Control Column (desktop full column, mobile tap panel + sheet openers) */}
        <aside className="flex w-full shrink-0 flex-col gap-3 lg:min-h-0 lg:w-[390px]">
          {/* Selected Country + Tap Control Card */}
          <div className="panel-surface rounded-2xl p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] text-[#8ea8c2]">Ваша страна</div>
                <div className="mt-0.5 flex items-center gap-2">
                  <span className="text-2xl leading-none">{selectedCountry.flag}</span>
                  <h2 className="truncate text-lg font-extrabold text-[#f4f8fd]">
                    {selectedCountry.name}
                  </h2>
                </div>
              </div>
              <div className="shrink-0 text-right tabular-nums">
                <div className="text-lg font-extrabold text-[#f4c152]">
                  {formatCount(selectedCountry.votes)}
                </div>
                <div className="text-[10px] text-[#8ea8c2]">
                  удержание {formatDuration(selectedCountry.holdSec)}
                </div>
              </div>
            </div>

            {/* +10% Takeover Progress */}
            <div className="mt-3">
              <div className="mb-1 flex items-center justify-between text-[11px]">
                <span className={isSelectedLeader ? 'font-semibold text-[#ffe192]' : 'text-[#9cb3ca]'}>
                  {isSelectedLeader
                    ? 'Лидер · защита +10%'
                    : `До перехвата: ${formatCount(Math.max(0, takeoverTarget - selectedCountry.votes))}`}
                </span>
                <span className="text-[#7f98b2] tabular-nums">
                  {isSelectedLeader ? 'Санта у вас!' : `нужно ${formatCount(takeoverTarget)}`}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full transition-all duration-150 ${
                    isSelectedLeader
                      ? 'bg-gradient-to-r from-[#f4c152] to-[#ffe192]'
                      : 'bg-gradient-to-r from-[#3fb593] to-[#f4c152]'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {/* Combo / Turbo meter */}
            <div className="mt-3 flex items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1 font-semibold">
                {isTurbo ? (
                  <span className="inline-flex items-center gap-1 text-[#ffe192]">
                    <Flame className="h-3.5 w-3.5 text-[#f4c152]" />
                    ТУРБО ×5 · {turboLeftSec.toFixed(1)} с
                  </span>
                ) : (
                  <span className="text-[#9cb3ca] tabular-nums">
                    <Sparkles className="mr-1 inline h-3.5 w-3.5 text-[#3fb593]" />
                    Комбо: {combo} (×{activeMultiplier})
                  </span>
                )}
              </span>
              {!isTurbo && (
                <span className="text-[#7f98b2] tabular-nums">
                  Заряд {Math.min(100, turboCharge)}%
                </span>
              )}
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/8">
              <div
                className={`h-full rounded-full transition-all duration-100 ${
                  isTurbo
                    ? 'bg-gradient-to-r from-[#e04848] via-[#f4c152] to-[#ffe192]'
                    : 'bg-gradient-to-r from-[#3fb593] to-[#5ee2ba]'
                }`}
                style={{
                  width: `${isTurbo ? Math.min(100, (turboLeftSec / (TURBO_DURATION_MS / 1000)) * 100) : Math.min(100, turboCharge)}%`,
                }}
              />
            </div>

            {/* Main Tap Button */}
            <div className="relative mt-3.5">
              {pops.map((p) => (
                <span
                  key={p.id}
                  className={`animate-float-pop pointer-events-none absolute -top-2 z-20 font-extrabold drop-shadow ${
                    p.isTurbo ? 'text-xl text-[#ffe192]' : 'text-lg text-white'
                  }`}
                  style={{ left: `${p.xPct}%` }}
                >
                  {p.text}
                </span>
              ))}
              <button
                type="button"
                onClick={handleTap}
                className={`santa-tap-btn flex w-full items-center justify-center gap-2 rounded-2xl py-4 text-base font-extrabold tracking-tight text-white sm:text-lg ${
                  isTurbo ? 'santa-tap-btn-turbo' : ''
                }`}
              >
                <span>Позвать Санту</span>
                <span className="rounded-lg bg-black/20 px-2 py-0.5 text-sm tabular-nums">
                  +{activeMultiplier}
                </span>
              </button>
            </div>
          </div>

          {/* Mobile Action Buttons to open Country Picker / Chat sheets */}
          <div className="grid grid-cols-2 gap-2.5 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileSheet('countries')}
              className="panel-surface flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-[#edf4fc]"
            >
              <Globe2 className="h-4 w-4 text-[#f4c152]" />
              <span>Страны (199)</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileSheet('chat')}
              className="panel-surface flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-[#edf4fc]"
            >
              <MessageCircle className="h-4 w-4 text-[#3fb593]" />
              <span>Чат {selectedCountry.flag}</span>
            </button>
          </div>

          {/* Desktop Tabbed Panel: Countries (199) / Country Chat */}
          <div className="panel-surface hidden min-h-0 flex-1 flex-col overflow-hidden rounded-2xl p-3 lg:flex">
            <div className="mb-2.5 grid grid-cols-2 gap-1 rounded-xl bg-[#07111d]/80 p-1">
              <button
                type="button"
                onClick={() => setSideTab('countries')}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                  sideTab === 'countries'
                    ? 'bg-[#1a3450] text-[#f4c152] shadow'
                    : 'text-[#8ea8c2] hover:text-white'
                }`}
              >
                <Globe2 className="h-3.5 w-3.5" />
                <span>Страны (199)</span>
              </button>
              <button
                type="button"
                onClick={() => setSideTab('chat')}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                  sideTab === 'chat'
                    ? 'bg-[#1a3450] text-[#7ce0c2] shadow'
                    : 'text-[#8ea8c2] hover:text-white'
                }`}
              >
                <MessageCircle className="h-3.5 w-3.5" />
                <span>Чат {selectedCountry.flag}</span>
              </button>
            </div>

            <div className="min-h-0 flex-1">
              {sideTab === 'countries' ? (
                <CountryPicker
                  rankedCountries={rankedCountries}
                  selectedId={selectedCountryId}
                  onSelect={handleSelectCountry}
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
        </aside>
      </div>

      {/* Footer */}
      <footer className="border-t border-white/10 bg-[#081523]/92 px-3 py-2 backdrop-blur sm:px-5">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setNameDraft(playerName);
              setNameModalOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-[#c5d6e6] transition hover:bg-white/10"
          >
            <UserPen className="h-3.5 w-3.5 text-[#3fb593]" />
            <span className="max-w-[130px] truncate font-semibold text-[#edf4fc]">
              {playerName || 'Игрок'}
            </span>
            <span className="text-[#7f98b2] tabular-nums">
              {formatCount(savedTaps + pendingTotal)} тапов
            </span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyReport}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#f4c152]/40 bg-[#f4c152]/12 px-3 py-1.5 text-xs font-semibold text-[#ffe192] transition hover:bg-[#f4c152]/20"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>Скопировать отчёт для чата</span>
            </button>
            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              aria-label={soundEnabled ? 'Выключить звук' : 'Включить звук'}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-[#c5d6e6] transition hover:bg-white/10"
            >
              {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </footer>

      {/* Mobile Bottom Sheet */}
      {mobileSheet && (
        <div
          className="fixed inset-0 z-40 flex items-end bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileSheet(null)}
        >
          <div
            className="animate-sheet-up panel-surface flex h-[76vh] w-full flex-col rounded-t-3xl p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-bold text-[#f4f8fd]">
                {mobileSheet === 'countries'
                  ? 'Все страны мира (199)'
                  : `Чат: ${selectedCountry.flag} ${selectedCountry.name}`}
              </h3>
              <button
                type="button"
                onClick={() => setMobileSheet(null)}
                aria-label="Закрыть"
                className="rounded-lg p-1.5 text-[#92abc4] hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1">
              {mobileSheet === 'countries' ? (
                <CountryPicker
                  rankedCountries={rankedCountries}
                  selectedId={selectedCountryId}
                  onSelect={(id) => {
                    handleSelectCountry(id);
                    setMobileSheet(null);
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

      {/* Rename Modal */}
      {nameModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={() => setNameModalOpen(false)}
        >
          <form
            onSubmit={handleRenameSubmit}
            onClick={(e) => e.stopPropagation()}
            className="panel-surface w-full max-w-sm rounded-2xl p-5"
          >
            <h3 className="text-base font-bold text-[#f4f8fd]">Сменить имя игрока</h3>
            <p className="mt-1 text-xs text-[#8ea8c2]">
              Ваши тапы и рекорд сохраняются в базе данных.
            </p>
            <input
              type="text"
              autoFocus
              maxLength={MAX_NAME_LENGTH}
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              className="mt-3 w-full rounded-xl border border-white/15 bg-[#07111d]/85 px-3 py-2.5 text-sm text-[#edf4fc] outline-none focus:border-[#f4c152]/70"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNameModalOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-[#92abc4] hover:text-white"
              >
                Отмена
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#3fb593] px-4 py-2 text-xs font-bold text-[#06141a] hover:brightness-110"
              >
                Сохранить
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="animate-toast-in pointer-events-none fixed bottom-16 left-1/2 z-50 max-w-[90vw] rounded-xl border border-[#f4c152]/40 bg-[#0d1d30]/95 px-4 py-2 text-xs font-semibold text-[#ffe192] shadow-2xl backdrop-blur">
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
