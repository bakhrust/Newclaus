import { ArrowRight, Globe2, MessageCircle, Search, Sparkles } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { COUNTRIES, getCountryById } from '../data/countries.ts';
import {
  formatCount,
  formatDuration,
  MAX_NAME_LENGTH,
  sanitizeName,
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
      setError('Введите имя (от 1 до 24 символов)');
      return;
    }
    setError(null);
    await onEnter(cleaned, countryId);
  };

  return (
    <div className="map-backdrop relative flex min-h-screen w-full flex-col overflow-hidden">
      {/* Animated full-screen winter world map backdrop */}
      <div className="pointer-events-none absolute inset-0 opacity-75">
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
            'radial-gradient(circle at center, rgba(7, 17, 29, 0.35) 0%, rgba(7, 17, 29, 0.84) 72%, rgba(5, 12, 20, 0.96) 100%)',
        }}
      />

      <main className="relative z-10 mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-5 py-10 text-center">
        {leader && (
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#f4c152]/35 bg-[#0d1d30]/80 px-3.5 py-1.5 text-xs text-[#ffe192] backdrop-blur">
            <span>Санта сейчас:</span>
            <span className="font-semibold">
              {leader.flag} {leader.name}
            </span>
            <span className="text-[#92abc4]">·</span>
            <span className="tabular-nums">{formatDuration(currentReignSec)}</span>
          </div>
        )}

        <h1 className="text-4xl font-extrabold tracking-tight text-[#f4f8fd] sm:text-6xl">
          Глобальный <span className="text-[#f4c152]">Санта</span>
        </h1>
        <p className="mt-4 max-w-xl text-sm leading-relaxed text-[#b2c7dc] sm:text-base">
          Новогодняя онлайн-битва всех 199 стран мира. Тапайте за свою страну, перехватывайте
          Санту с порогом +10% и общайтесь в живом чате земляков.
        </p>

        {step === 'hero' ? (
          <div className="mt-8 flex flex-col items-center gap-5">
            <button
              type="button"
              onClick={() => setStep('name')}
              className="santa-tap-btn inline-flex items-center gap-2.5 rounded-2xl px-8 py-4 text-base font-bold text-white shadow-2xl sm:text-lg"
            >
              <span>Войти в игру</span>
              <ArrowRight className="h-5 w-5" />
            </button>

            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-[#9eb5cc]">
              <span className="inline-flex items-center gap-1.5">
                <Globe2 className="h-3.5 w-3.5 text-[#f4c152]" />
                199 стран мира
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-[#3fb593]" />
                Без регистрации и паролей
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MessageCircle className="h-3.5 w-3.5 text-[#f4c152]" />
                Живой чат каждой страны
              </span>
            </div>

            {initialName && (
              <div className="text-xs text-[#8ea8c2] tabular-nums">
                Вы заходили как <span className="font-semibold text-[#edf4fc]">{initialName}</span>
                {savedTaps > 0 ? ` · ${formatCount(savedTaps)} тапов сохранено` : ''}
              </div>
            )}
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="panel-surface mt-7 w-full max-w-md rounded-2xl p-5 text-left shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#f4f8fd]">Вход без регистрации</h2>
              <button
                type="button"
                onClick={() => setStep('hero')}
                className="text-xs text-[#92abc4] hover:text-white"
              >
                Назад
              </button>
            </div>
            <p className="mt-1 text-xs text-[#8ea8c2]">
              Просто введите имя — ваш профиль и результат сохраняются в базе данных автоматически.
            </p>

            <label className="mt-4 block">
              <span className="text-xs font-medium text-[#c5d6e6]">Ваше имя</span>
              <input
                type="text"
                autoFocus
                value={name}
                maxLength={MAX_NAME_LENGTH}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Например, Артём"
                className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#07111d]/85 px-3.5 py-2.5 text-sm text-[#edf4fc] placeholder-[#6c859e] outline-none transition focus:border-[#f4c152]/75"
              />
            </label>

            <div className="mt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#c5d6e6]">Стартовая страна</span>
                <span className="font-semibold text-[#f4c152]">
                  {selectedCountry.flag} {selectedCountry.name}
                </span>
              </div>
              <div className="relative mt-1.5">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#7f98b2]" />
                <input
                  type="text"
                  value={countryQuery}
                  onChange={(e) => setCountryQuery(e.target.value)}
                  placeholder="Найти страну…"
                  className="w-full rounded-t-xl border border-white/12 bg-[#07111d]/85 py-2 pr-3 pl-8 text-xs text-[#edf4fc] placeholder-[#6c859e] outline-none focus:border-[#3fb593]/70"
                />
              </div>
              <div className="thin-scroll max-h-36 overflow-y-auto rounded-b-xl border border-t-0 border-white/12 bg-[#07111d]/70 p-1">
                {matchingCountries.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCountryId(c.id)}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                      c.id === countryId
                        ? 'bg-[#3fb593]/25 font-semibold text-[#e7fbf5]'
                        : 'text-[#c5d6e6] hover:bg-white/6'
                    }`}
                  >
                    <span>{c.flag}</span>
                    <span className="truncate">{c.name}</span>
                    <span className="ml-auto text-[10px] text-[#7f98b2]">{c.id}</span>
                  </button>
                ))}
                {matchingCountries.length === 0 && (
                  <div className="py-3 text-center text-xs text-[#7f98b2]">Ничего не найдено</div>
                )}
              </div>
            </div>

            {(error || enterError) && (
              <div className="mt-2.5 rounded-lg border border-[#e04848]/35 bg-[#e04848]/12 px-3 py-2 text-xs text-[#ffb8b8]">
                {error || enterError}
              </div>
            )}

            <button
              type="submit"
              disabled={entering}
              className="santa-tap-btn mt-5 flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold text-white disabled:opacity-60"
            >
              {entering ? 'Подключаемся…' : 'Поехали!'}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
