import { Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import type { MetaThreat } from "../../types";
import ItemSprite from "../ItemSprite";
import Sprite from "../Sprite";
import { Badge, Button, Card, Input, NativeSelect, Progress } from "../ui";
import {
  POKEMON_TYPES,
  TYPE_BADGE_CLASSES,
  clampUsageBarWidth,
  filterThreats,
  formatSpSpreadCompact,
  formatUsageBadge,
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
        <label className="relative min-w-[240px] flex-1">
          <span className="sr-only">Search threats</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Search threats"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by species, item, ability, or move…"
            className="pl-10"
          />
        </label>

        <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <span>Type</span>
          <NativeSelect
            aria-label="Filter threats by type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            wrapperClassName="w-40"
          >
            <option value="">All types</option>
            {availableTypes.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </NativeSelect>
        </label>

        {coreFilter && coreFilter.length > 0 && (
          <Badge variant="default" className="gap-1.5 py-1 pl-3 pr-1.5 text-xs">
            <span>Core: {coreFilter.join(" + ")}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onClearCoreFilter}
              aria-label="Clear core filter"
              className="h-6 w-6 rounded-full hover:bg-primary/20"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </Badge>
        )}

        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          Showing {filtered.length} of {threats.length} threats
        </span>
      </div>

      {filtered.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">
          No threats match your current filters.
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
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
                className="group flex flex-col gap-3 rounded-2xl border border-border/80 bg-card/85 p-4 text-left shadow-panel transition-all duration-150 hover:border-primary/60 hover:bg-card hover:shadow-glow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex items-start gap-3.5">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-muted/60 transition-transform duration-150 group-hover:scale-105">
                    <Sprite info={threat.pokemon} size={50} title={threat.pokemon.species} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="truncate text-base font-bold text-foreground">
                        {threat.pokemon.species}
                      </span>
                      <div className="shrink-0 text-right">
                        <Badge variant="success" className="font-mono tabular-nums">
                          {formatUsageBadge(threat.usagePercent, threat.usageRank)}
                        </Badge>
                        {showTeamCount && threat.teamsUsedOn > 0 && (
                          <div className="mt-1 font-mono text-[11px] text-muted-foreground tabular-nums">
                            ×{threat.teamsUsedOn}
                          </div>
                        )}
                      </div>
                    </div>

                    {threat.pokemon.types && threat.pokemon.types.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {threat.pokemon.types.map((type) => (
                          <span
                            key={type}
                            className={`rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${
                              TYPE_BADGE_CLASSES[type] ??
                              "border-border bg-secondary text-secondary-foreground"
                            }`}
                          >
                            {type}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="surface-inset min-w-0 px-2.5 py-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Item
                    </div>
                    <div className="flex items-center gap-1.5 truncate font-medium text-foreground/95">
                      <ItemSprite name={topItem?.[0] ?? threat.pokemon.item} size={18} />
                      <span className="truncate">{itemLabel}</span>
                    </div>
                  </div>
                  <div className="surface-inset min-w-0 px-2.5 py-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Ability
                    </div>
                    <div className="truncate font-medium text-foreground/95">{abilityLabel}</div>
                  </div>
                </div>

                {topMoves.length > 0 && (
                  <div className="space-y-1.5">
                    {topMoves.map(([move, pct]) => (
                      <div key={move} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="truncate text-foreground/90">{move}</span>
                          <span className="ml-2 shrink-0 font-mono text-muted-foreground tabular-nums">
                            {pct.toFixed(1)}%
                          </span>
                        </div>
                        <Progress
                          value={clampUsageBarWidth(pct)}
                          className="h-1.5"
                          indicatorClassName="bg-sky-400"
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div className="surface-inset mt-auto px-3 py-2 font-mono text-[11px] text-foreground/85 tabular-nums">
                  {topSpread ? (
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="truncate">
                        {topSpread.nature || "Neutral"} · {formatSpSpreadCompact(topSpread.sps)}
                      </span>
                      <span className="text-muted-foreground">
                        {topSpread.isMarginal ? "marginal" : `${topSpread.percent.toFixed(1)}%`}
                      </span>
                    </div>
                  ) : (
                    <span className="truncate">
                      {threat.pokemon.nature || "Neutral"} ·{" "}
                      {formatSpSpreadCompact(threat.pokemon.sps)}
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
