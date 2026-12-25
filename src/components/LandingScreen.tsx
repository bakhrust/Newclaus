import { ArrowRight, Search } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { COUNTRIES, getCountryById } from '../data/countries.ts';
import {
  formatCount,
  formatDuration,
  MAX_NAME_LENGTH,
  sanitizeName,
  X_PROFILE_URL,
  type RankedCountry,
} from '../utils/gameLogic.ts';
import { WorldMapCanvas } from './WorldMapCanvas.tsx';

interface LandingScreenProps {
  rankedCountries: RankedCountry[];
  leader: RankedCountry | null;
  currentReignSec: number;
  initialName: string;
  initialCountryId: string;
  savedTaps: number;
  entering: boolean;
  enterError: string | null;
  onEnter: (name: string, countryId: string) => Promise<void>;
}

function FestiveGarland() {
  const bulbs = [
    { x: 60, y: 24, color: '#ff5f49', glow: 'rgba(255,95,73,0.75)', cls: 'animate-bulb-a' },
    { x: 180, y: 39, color: '#ffca45', glow: 'rgba(255,202,69,0.8)', cls: 'animate-bulb-b' },
    { x: 300, y: 26, color: '#2ec492', glow: 'rgba(46,196,146,0.75)', cls: 'animate-bulb-c' },
    { x: 420, y: 36, color: '#ff5f49', glow: 'rgba(255,95,73,0.75)', cls: 'animate-bulb-a' },
    { x: 540, y: 22, color: '#ffe88d', glow: 'rgba(255,232,141,0.85)', cls: 'animate-bulb-b' },
    { x: 660, y: 38, color: '#2ec492', glow: 'rgba(46,196,146,0.75)', cls: 'animate-bulb-c' },
    { x: 780, y: 25, color: '#ff5f49', glow: 'rgba(255,95,73,0.75)', cls: 'animate-bulb-a' },
    { x: 900, y: 37, color: '#ffca45', glow: 'rgba(255,202,69,0.8)', cls: 'animate-bulb-b' },
    { x: 1020, y: 24, color: '#2ec492', glow: 'rgba(46,196,146,0.75)', cls: 'animate-bulb-c' },
    { x: 1140, y: 38, color: '#ff5f49', glow: 'rgba(255,95,73,0.75)', cls: 'animate-bulb-a' },
    { x: 1260, y: 26, color: '#ffca45', glow: 'rgba(255,202,69,0.8)', cls: 'animate-bulb-b' },
    { x: 1380, y: 34, color: '#2ec492', glow: 'rgba(46,196,146,0.75)', cls: 'animate-bulb-c' },
  ];

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-10 overflow-hidden" aria-hidden="true">
      <svg
        viewBox="0 0 1440 68"
        preserveAspectRatio="none"
        className="h-12 w-full sm:h-16"
        fill="none"
      >
        <path
          d="M-20 8 Q 180 54 360 12 Q 540 52 720 12 Q 900 52 1080 12 Q 1260 52 1460 8"
          stroke="#194d3b"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <path
          d="M-20 8 Q 180 54 360 12 Q 540 52 720 12 Q 900 52 1080 12 Q 1260 52 1460 8"
          stroke="#2b7a5b"
          strokeWidth="2.5"
          strokeDasharray="6 8"
          strokeLinecap="round"
        />
        {bulbs.map((b) => (
          <g key={b.x} className={b.cls}>
            <circle cx={b.x} cy={b.y + 8} r="13" fill={b.glow} opacity="0.28" />
            <rect x={b.x - 3} y={b.y - 2} width="6" height="5" rx="1.5" fill="#9fb6cd" />
            <ellipse
              cx={b.x}
              cy={b.y + 8}
              rx="6.2"
              ry="8.2"
              fill={b.color}
              stroke="#071423"
              strokeWidth="1.5"
            />
            <ellipse cx={b.x - 1.8} cy={b.y + 5.5} rx="1.6" ry="2.6" fill="rgba(255,255,255,0.65)" />
          </g>
        ))}
      </svg>
    </div>
  );
}

function CartoonSantaGlobeMascot() {
  return (
    <div className="animate-float-gentle relative mb-2 inline-flex items-center justify-center" aria-hidden="true">
      <div
        className="absolute inset-0 rounded-full blur-2xl"
        style={{ background: 'radial-gradient(circle, rgba(255, 202, 69, 0.35), transparent 70%)' }}
      />
      <svg
        viewBox="0 0 140 132"
        className="relative h-28 w-28 drop-shadow-[0_10px_18px_rgba(0,0,0,0.45)] sm:h-32 sm:w-32"
        fill="none"
      >
        {/* Twinkling background stars */}
        <path
          d="M16 42 L19 35 L22 42 L29 45 L22 48 L19 55 L16 48 L9 45 Z"
          fill="#ffe88d"
        />
        <path
          d="M121 56 L123 51 L125 56 L130 58 L125 60 L123 65 L121 60 L116 58 Z"
          fill="#ffe88d"
        />
        <circle cx="114" cy="28" r="3" fill="#ffca45" />
        <circle cx="28" cy="96" r="2.5" fill="#2ec492" />

        {/* Cartoon Globe */}
        <circle cx="70" cy="78" r="40" fill="#1e78b4" stroke="#081626" strokeWidth="4" />
        {/* Ocean highlight */}
        <path
          d="M42 66 C45 52, 59 44, 72 45"
          stroke="#6ad2ff"
          strokeWidth="4.5"
          strokeLinecap="round"
          opacity="0.7"
        />
        {/* Continents */}
        <path
          d="M47 64 C52 57, 63 58, 65 66 C66 73, 58 76, 56 84 C54 91, 47 93, 44 85 C40 77, 42 70, 47 64 Z"
          fill="#43c582"
          stroke="#081626"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path
          d="M74 62 C82 56, 95 60, 99 69 C102 77, 94 86, 86 85 C79 84, 80 94, 74 96 C69 97, 68 86, 71 78 C73 72, 69 66, 74 62 Z"
          fill="#43c582"
          stroke="#081626"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        {/* Cozy snow cap around globe */}
        <path
          d="M36 96 C46 112, 94 112, 104 96 C92 104, 82 99, 70 103 C58 99, 48 104, 36 96 Z"
          fill="#fffaf0"
          opacity="0.88"
        />

        {/* Santa Hat */}
        <path
          d="M34 52 C38 22, 68 10, 96 22 C108 27, 114 40, 114 52 Z"
          fill="#ef4444"
          stroke="#081626"
          strokeWidth="3.8"
          strokeLinejoin="round"
        />
        {/* Hat inner highlight */}
        <path
          d="M46 42 C50 26, 68 19, 86 25"
          stroke="#ff8a7a"
          strokeWidth="4"
          strokeLinecap="round"
        />
        {/* Hat pom-pom */}
        <circle cx="112" cy="48" r="10.5" fill="#fffaf0" stroke="#081626" strokeWidth="3.5" />
        {/* Fluffy white fur brim */}
        <rect
          x="29"
          y="46"
          width="74"
          height="16"
          rx="8"
          fill="#fffaf0"
          stroke="#081626"
          strokeWidth="3.6"
        />

        {/* Holly berry sprig on hat brim */}
        <path
          d="M44 48 C36 42, 30 46, 33 53 C38 55, 42 52, 44 48 Z"
          fill="#22c55e"
          stroke="#081626"
          strokeWidth="2.2"
        />
        <path
          d="M44 48 C48 39, 56 41, 54 49 C50 52, 46 51, 44 48 Z"
          fill="#16a34a"
          stroke="#081626"
          strokeWidth="2.2"
        />
        <circle cx="44" cy="49" r="3.8" fill="#ef4444" stroke="#081626" strokeWidth="2" />
        <circle cx="48" cy="52" r="3.4" fill="#ff5f49" stroke="#081626" strokeWidth="2" />
      </svg>
    </div>
  );
}

export function LandingScreen({
  rankedCountries,
  leader,
  currentReignSec,
  initialName,
  initialCountryId,
  savedTaps,
  entering,
  enterError,
  onEnter,
}: LandingScreenProps) {
  const [step, setStep] = useState<'hero' | 'name'>('hero');
  const [name, setName] = useState(initialName);
  const [countryId, setCountryId] = useState(initialCountryId);
  const [countryQuery, setCountryQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  const selectedCountry = getCountryById(countryId);

  const matchingCountries = useMemo(() => {
    const q = countryQuery.trim().toLowerCase();
    if (!q) return COUNTRIES;
    return COUNTRIES.filter(
      (c) => c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q),
    );
  }, [countryQuery]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeName(name);
    if (!cleaned) {
      setError('Please enter a name (1–24 characters)');
      return;
    }
    setError(null);
    await onEnter(cleaned, countryId);
  };

  return (
    <div className="map-backdrop relative flex min-h-screen w-full flex-col overflow-hidden">
      {/* Animated winter world map backdrop */}
      <div className="pointer-events-none absolute inset-0 opacity-85">
        <WorldMapCanvas
          rankedCountries={rankedCountries}
          leaderId={leader?.id ?? null}
          selectedId={countryId}
          flightEvent={null}
          ambientMode
        />
      </div>
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at center, rgba(7, 20, 35, 0.25) 0%, rgba(7, 20, 35, 0.72) 72%, rgba(5, 14, 24, 0.92) 100%)',
        }}
      />

      <FestiveGarland />

      <main className="relative z-10 mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-5 pt-16 pb-10 text-center">
        {step === 'hero' && <CartoonSantaGlobeMascot />}

        {leader && (
          <div className="mb-3 flex flex-wrap items-center justify-center gap-2 text-xs font-bold text-[#ffe88d]">
            <span>Santa is visiting:</span>
            <span className="text-[#fffaf0]">
              {leader.flag} {leader.name}
            </span>
            <span className="text-[#7fa0be]" aria-hidden="true">
              ·
            </span>
            <span className="tabular-nums">{formatDuration(currentReignSec)}</span>
          </div>
        )}

        <h1 className="font-display text-balance text-5xl font-bold tracking-tight sm:text-7xl">
          <span className="cartoon-title-shadow text-[#fffaf0]">x</span>
          <span className="cartoon-gold-shadow text-[#ffca45]">Claus</span>
        </h1>

        <p className="mt-4 max-w-xl text-balance text-base leading-relaxed font-semibold text-[#d2e4f5] sm:text-lg">
          A live Christmas sleigh race across all 199 countries. Tap for your country, steal Santa
          with the +10% rule, and celebrate in live country chat!
        </p>

        {step === 'hero' ? (
          <div className="mt-8 flex flex-col items-center gap-5">
            <button
              type="button"
              data-start="true"
              onClick={() => setStep('name')}
              className="santa-tap-btn inline-flex items-center gap-3 rounded-3xl px-10 py-4 text-xl font-bold text-white sm:text-2xl"
            >
              <span>Enter Game</span>
              <ArrowRight className="h-6 w-6 stroke-[2.6]" />
            </button>

            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-sm font-bold text-[#b8d0e8]">
              <span>199 countries</span>
              <span className="text-[#ffca45]" aria-hidden="true">
                ·
              </span>
              <span>No sign-up needed</span>
              <span className="text-[#ffca45]" aria-hidden="true">
                ·
              </span>
              <span>Live chat per country</span>
            </div>

            {initialName && (
              <div className="text-xs font-semibold text-[#9eb9d4] tabular-nums">
                Playing as <span className="font-extrabold text-[#fffaf0]">{initialName}</span>
                {savedTaps > 0 ? ` · ${formatCount(savedTaps)} taps saved` : ''}
              </div>
            )}

            <a
              href={X_PROFILE_URL}
              target="_blank"
              rel="noopener noreferrer"
              title="@BakhRustamov"
              aria-label="X (@BakhRustamov)"
              className="font-display inline-flex items-center justify-center gap-2 rounded-2xl border-2 border-white/20 border-b-[4px] border-b-black bg-gradient-to-b from-[#23272f] to-[#08090c] px-5 py-2.5 text-sm font-bold text-white shadow-lg transition hover:brightness-110 active:translate-y-[1px]"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
              </svg>
            </a>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="cartoon-card mt-7 w-full max-w-md rounded-3xl p-6 text-left"
          >
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-2xl font-bold text-[#fffaf0]">Jump right in!</h2>
              <button
                type="button"
                onClick={() => setStep('hero')}
                className="rounded-xl px-2.5 py-1 text-xs font-bold text-[#9eb9d4] transition hover:bg-white/10 hover:text-white"
              >
                Back
              </button>
            </div>
            <p className="mt-1 text-xs font-semibold text-[#9eb9d4]">
              Pick a festive nickname and your starting country — your progress saves automatically.
            </p>

            <label className="mt-4 block">
              <span className="text-xs font-bold text-[#ffe88d]">Your name</span>
              <input
                type="text"
                autoFocus
                value={name}
                maxLength={MAX_NAME_LENGTH}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="e.g. Alex"
                className="mt-1.5 w-full rounded-2xl border-2 border-white/15 bg-[#071423]/90 px-4 py-2.5 text-sm font-semibold text-[#fffaf0] placeholder-[#6c859e] outline-none transition focus:border-[#ffca45]"
              />
            </label>

            <div className="mt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#ffe88d]">Starting country</span>
                <span className="font-extrabold text-[#fffaf0]">
                  {selectedCountry.flag} {selectedCountry.name}
                </span>
              </div>
              <div className="relative mt-1.5">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#7f98b2]" />
                <input
                  type="text"
                  value={countryQuery}
                  onChange={(e) => setCountryQuery(e.target.value)}
                  placeholder="Find a country…"
                  className="w-full rounded-t-2xl border-2 border-white/15 bg-[#071423]/90 py-2 pr-3 pl-9 text-xs font-semibold text-[#fffaf0] placeholder-[#6c859e] outline-none focus:border-[#2ec492]"
                />
              </div>
              <div className="thin-scroll max-h-36 overflow-y-auto rounded-b-2xl border-2 border-t-0 border-white/15 bg-[#071423]/75 p-1.5">
                {matchingCountries.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCountryId(c.id)}
                    className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-semibold transition ${
                      c.id === countryId
                        ? 'bg-[#2ec492]/25 font-bold text-[#e7fbf5]'
                        : 'text-[#d2e4f5] hover:bg-white/8'
                    }`}
                  >
                    <span>{c.flag}</span>
                    <span className="truncate">{c.name}</span>
                    <span className="ml-auto text-[10px] font-bold text-[#7f98b2]">{c.id}</span>
                  </button>
                ))}
                {matchingCountries.length === 0 && (
                  <div className="py-3 text-center text-xs font-semibold text-[#7f98b2]">
                    No matches found
                  </div>
                )}
              </div>
            </div>

            {(error || enterError) && (
              <div className="mt-3 rounded-2xl border-2 border-[#ef4444]/45 bg-[#ef4444]/15 px-3.5 py-2 text-xs font-bold text-[#ffd2d2]">
                {error || enterError}
              </div>
            )}

            <button
              type="submit"
              disabled={entering}
              className="santa-tap-btn mt-5 flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-lg font-bold text-white disabled:opacity-60"
            >
              {entering ? 'Connecting…' : "Let's Go!"}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
