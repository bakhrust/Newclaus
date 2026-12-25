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
        <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#9eb9d4]" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search 199 countries (e.g. Peru, Fiji, IS)..."
          aria-label="Search country"
          className="w-full rounded-2xl border-2 border-white/15 bg-[#081829]/85 py-2 pr-9 pl-9 text-sm font-semibold text-[#fffaf0] placeholder-[#6c859e] outline-none transition focus:border-[#ffca45]"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-[#9eb9d4] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="flex items-center justify-between px-1 text-xs font-bold text-[#9eb9d4]">
        <span>Showing: {filtered.length}</span>
        <span>Ranked by hold time</span>
      </div>

      <div className="thin-scroll min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
        {filtered.length === 0 ? (
          <div className="py-10 text-center text-sm font-semibold text-[#9eb9d4]">
            No country found. Try another name or ISO code.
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
                className={`flex w-full items-center justify-between gap-2 rounded-2xl border-2 px-3 py-2 text-left transition ${
                  isSelected
                    ? 'border-[#2ec492] bg-[#2ec492]/18 shadow-[0_3px_0_rgba(21,109,79,0.55)]'
                    : country.isLeader
                      ? 'border-[#ffca45]/75 bg-[#ffca45]/14 hover:bg-[#ffca45]/20'
                      : 'border-white/8 bg-[#081829]/65 hover:border-white/20 hover:bg-white/8'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="font-display w-6 shrink-0 text-sm font-bold text-[#88a8c7] tabular-nums">
                    {rank}
                  </span>
                  <span className="shrink-0 text-xl leading-none">{country.flag}</span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-bold text-[#fffaf0]">
                        {country.name}
                      </span>
                      {country.isLeader && (
                        <Trophy className="h-3.5 w-3.5 shrink-0 text-[#ffca45]" />
                      )}
                    </div>
                    <div className="text-[11px] font-semibold text-[#88a8c7] tabular-nums">
                      {country.id} · {formatCount(country.votes)} votes
                    </div>
                  </div>
                </div>
                <span
                  className={`font-display shrink-0 text-sm font-bold tabular-nums ${
                    country.isLeader ? 'text-[#ffe88d]' : 'text-[#a6c1db]'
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
