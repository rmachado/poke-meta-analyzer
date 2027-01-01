import { Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import type { MetaThreat } from "../../types";
import Sprite from "../Sprite";
import {
  POKEMON_TYPES,
  TYPE_BADGE_CLASSES,
  clampUsageBarWidth,
  filterThreats,
  formatSpSpreadCompact,
  getTopDistributionEntry,
  sortDistribution,
} from "./metaUtils";

interface TopThreatsViewProps {
  threats: readonly MetaThreat[];
  coreFilter: string[] | null;
  onClearCoreFilter: () => void;
  onSelectThreat: (threat: MetaThreat) => void;
  showTeamCount: boolean;
}

export default function TopThreatsView({
  threats,
  coreFilter,
  onClearCoreFilter,
  onSelectThreat,
  showTeamCount,
}: TopThreatsViewProps) {
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");

  const availableTypes = useMemo(() => {
    const seen = new Set<string>();
    for (const threat of threats) {
      for (const t of threat.pokemon.types ?? []) {
        seen.add(t);
      }
    }
    if (seen.size === 0) return [...POKEMON_TYPES];
    return POKEMON_TYPES.filter((t) => seen.has(t));
  }, [threats]);

  const filtered = useMemo(
    () => filterThreats(threats, { search, typeFilter, coreSpecies: coreFilter }),
    [threats, search, typeFilter, coreFilter],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-[220px] flex-1">
          <span className="sr-only">Search threats</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            aria-label="Search threats"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by species, item, ability, or move…"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
          />
        </label>

        <label className="flex items-center gap-2 text-xs text-slate-400">
          <span>Type</span>
          <select
            aria-label="Filter threats by type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
          >
            <option value="">All types</option>
            {availableTypes.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>

        {coreFilter && coreFilter.length > 0 && (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs text-sky-200">
            <span>Core: {coreFilter.join(" + ")}</span>
            <button
              type="button"
              onClick={onClearCoreFilter}
              aria-label="Clear core filter"
              className="rounded-full p-0.5 hover:bg-sky-500/25"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        <span className="ml-auto text-xs text-slate-500">
          Showing {filtered.length} of {threats.length} threats
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-6 text-center text-xs text-slate-400">
          No threats match your current filters.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((threat) => {
            const topItem = getTopDistributionEntry(threat.itemDistribution);
            const topAbility = getTopDistributionEntry(threat.abilityDistribution);
            const topMoves = sortDistribution(threat.moveDistribution, 4);
            const topSpread = threat.commonSpreads[0];
            const itemLabel = topItem
              ? `${topItem[0]} (${topItem[1].toFixed(1)}%)`
              : threat.pokemon.item || "—";
            const abilityLabel = topAbility
              ? `${topAbility[0]} (${topAbility[1].toFixed(1)}%)`
              : threat.pokemon.ability || "—";

            return (
              <button
                key={threat.pokemon.speciesId}
                type="button"
                onClick={() => onSelectThreat(threat)}
                data-testid={`threat-card-${threat.pokemon.speciesId}`}
                className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 text-left transition hover:border-sky-500/60 hover:bg-slate-900"
              >
                <div className="flex items-start gap-3">
                  <Sprite
                    info={threat.pokemon}
                    size={52}
                    title={threat.pokemon.species}
                    className="shrink-0 rounded-lg bg-slate-800/80"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-slate-100">
                        {threat.pokemon.species}
                      </span>
                      <div className="shrink-0 text-right">
                        <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-mono text-xs font-semibold text-emerald-300">
                          {threat.usagePercent.toFixed(1)}%
                        </span>
                        {showTeamCount && threat.teamsUsedOn > 0 && (
                          <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                            ×{threat.teamsUsedOn}
                          </div>
                        )}
                      </div>
                    </div>

                    {threat.pokemon.types && threat.pokemon.types.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {threat.pokemon.types.map((type) => (
                          <span
                            key={type}
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                              TYPE_BADGE_CLASSES[type] ??
                              "border-slate-700 bg-slate-800 text-slate-300"
                            }`}
                          >
                            {type}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="min-w-0 rounded-lg bg-slate-900/80 px-2 py-1.5">
                    <div className="text-[10px] uppercase tracking-wide text-slate-500">Item</div>
                    <div className="truncate font-medium text-slate-200">{itemLabel}</div>
                  </div>
                  <div className="min-w-0 rounded-lg bg-slate-900/80 px-2 py-1.5">
                    <div className="text-[10px] uppercase tracking-wide text-slate-500">Ability</div>
                    <div className="truncate font-medium text-slate-200">{abilityLabel}</div>
                  </div>
                </div>

                {topMoves.length > 0 && (
                  <div className="space-y-1.5">
                    {topMoves.map(([move, pct]) => (
                      <div key={move} className="space-y-0.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="truncate text-slate-200">{move}</span>
                          <span className="ml-2 shrink-0 font-mono text-slate-400">
                            {pct.toFixed(1)}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                          <div
                            className="h-full rounded-full bg-sky-500"
                            style={{ width: `${clampUsageBarWidth(pct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-auto rounded-lg border border-slate-800/80 bg-slate-900/60 px-2.5 py-1.5 font-mono text-[10px] text-slate-300">
                  {topSpread ? (
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="truncate">
                        {topSpread.nature || "Neutral"} · {formatSpSpreadCompact(topSpread.sps)}
                      </span>
                      <span className="text-slate-500">
                        {topSpread.isMarginal
                          ? "marginal"
                          : `${topSpread.percent.toFixed(1)}%`}
                      </span>
                    </div>
                  ) : (
                    <span className="truncate">
                      {threat.pokemon.nature || "Neutral"} · {formatSpSpreadCompact(threat.pokemon.sps)}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
