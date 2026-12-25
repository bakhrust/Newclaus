import { Search, Trophy, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  filterCountries,
  formatCount,
  formatDuration,
  type RankedCountry,
} from '../utils/gameLogic.ts';

interface CountryPickerProps {
  rankedCountries: RankedCountry[];
  selectedId: string;
  onSelect: (countryId: string) => void;
}

export function CountryPicker({ rankedCountries, selectedId, onSelect }: CountryPickerProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(
    () => filterCountries(rankedCountries, query),
    [rankedCountries, query],
  );

  // Preserve global rank index even while searching
  const rankMap = useMemo(() => {
    const map = new Map<string, number>();
    rankedCountries.forEach((c, idx) => map.set(c.id, idx + 1));
    return map;
  }, [rankedCountries]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#92abc4]" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Поиск из 199 стран (напр. Перу, Фиджи, IS)..."
          aria-label="Поиск страны"
          className="w-full rounded-xl border border-white/12 bg-[#07111d]/80 py-2 pr-9 pl-9 text-sm text-[#edf4fc] placeholder-[#6c859e] outline-none transition focus:border-[#f4c152]/65"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Очистить поиск"
            className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-[#92abc4] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="flex items-center justify-between px-1 text-[11px] text-[#92abc4]">
        <span>Найдено: {filtered.length}</span>
        <span>Рейтинг по удержанию</span>
      </div>

      <div className="thin-scroll min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
        {filtered.length === 0 ? (
          <div className="py-10 text-center text-sm text-[#92abc4]">
            Страна не найдена. Попробуйте другое название или код.
          </div>
        ) : (
          filtered.map((country) => {
            const rank = rankMap.get(country.id) ?? 0;
            const isSelected = country.id === selectedId;
            return (
              <button
                key={country.id}
                type="button"
                onClick={() => onSelect(country.id)}
                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                  isSelected
                    ? 'border-[#3fb593]/75 bg-[#3fb593]/15'
                    : country.isLeader
                      ? 'border-[#f4c152]/55 bg-[#f4c152]/10 hover:bg-[#f4c152]/16'
                      : 'border-white/5 bg-[#07111d]/55 hover:border-white/15 hover:bg-white/6'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="w-6 shrink-0 text-xs font-medium text-[#7f98b2] tabular-nums">
                    {rank}
                  </span>
                  <span className="shrink-0 text-lg leading-none">{country.flag}</span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-medium text-[#edf4fc]">
                        {country.name}
                      </span>
                      {country.isLeader && (
                        <Trophy className="h-3.5 w-3.5 shrink-0 text-[#f4c152]" />
                      )}
                    </div>
                    <div className="text-[11px] text-[#7f98b2] tabular-nums">
                      {country.id} · {formatCount(country.votes)} гол.
                    </div>
                  </div>
                </div>
                <span
                  className={`shrink-0 text-xs font-semibold tabular-nums ${
                    country.isLeader ? 'text-[#ffe192]' : 'text-[#92abc4]'
                  }`}
                >
                  {formatDuration(country.holdSec)}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
