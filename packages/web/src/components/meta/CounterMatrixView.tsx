import { normalizeId } from "@poke-meta-analyzer/shared";
import { Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "../../lib/utils";
import type { CounterCandidate, CounterMatrix, CounterRole } from "../../types";
import Sprite from "../Sprite";
import { Badge, Button, Card, Input } from "../ui";
import CounterRow from "./CounterRow";
import {
  COUNTER_ROLES,
  COUNTER_ROLE_LABELS,
  filterCounters,
  type MinSurviveFilter,
} from "./metaUtils";

interface CounterMatrixViewProps {
  counterMatrix: CounterMatrix;
  draftSpeciesIds: Set<string>;
  onAddToTeam: (counter: CounterCandidate) => void;
  focusedThreatId?: string | null;
  onClearFocusedThreat?: () => void;
}

const SURVIVE_OPTIONS: readonly { value: MinSurviveFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "always", label: "Survives Always" },
  { value: "roll", label: "Survives Roll+" },
];

export default function CounterMatrixView({
  counterMatrix,
  draftSpeciesIds,
  onAddToTeam,
  focusedThreatId = null,
  onClearFocusedThreat,
}: CounterMatrixViewProps) {
  const [roleFilter, setRoleFilter] = useState<"all" | CounterRole>("all");
  const [minSurvive, setMinSurvive] = useState<MinSurviveFilter>("all");
  const [metaOnly, setMetaOnly] = useState<boolean>(false);
  const [threatSearch, setThreatSearch] = useState<string>("");
  const [expandedThreats, setExpandedThreats] = useState<Set<string>>(() => new Set());

  const normalizedFocusId = focusedThreatId ? normalizeId(focusedThreatId) : null;
  const focusedReport = useMemo(() => {
    if (!normalizedFocusId) return null;
    return (
      counterMatrix.threats.find(
        (report) => normalizeId(report.threatSpeciesId) === normalizedFocusId,
      ) ?? null
    );
  }, [counterMatrix.threats, normalizedFocusId]);

  const hasActiveFilter = roleFilter !== "all" || minSurvive !== "all" || metaOnly;

  function toggleExpanded(speciesId: string) {
    setExpandedThreats((prev) => {
      const next = new Set(prev);
      if (next.has(speciesId)) {
        next.delete(speciesId);
      } else {
        next.add(speciesId);
      }
      return next;
    });
  }

  const filteredReports = useMemo(() => {
    const query = threatSearch.trim().toLowerCase();
    return counterMatrix.threats
      .filter((report) => {
        if (normalizedFocusId) {
          return normalizeId(report.threatSpeciesId) === normalizedFocusId;
        }
        if (!query) return true;
        return report.threatSpecies.toLowerCase().includes(query);
      })
      .map((report) => ({
        report,
        counters: filterCounters(report.counters, {
          roleFilter,
          minSurvive,
          metaOnly,
        }),
      }));
  }, [counterMatrix.threats, normalizedFocusId, roleFilter, minSurvive, metaOnly, threatSearch]);

  if (counterMatrix.threats.length === 0) {
    return (
      <Card className="p-8 text-center text-sm text-muted-foreground">
        No counter matrix entries are available for this meta snapshot.
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Instant client-side filter controls */}
      <Card className="space-y-3.5 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative min-w-[220px] flex-1">
            <span className="sr-only">Filter threats in counter matrix</span>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Filter threats in counter matrix"
              type="search"
              value={threatSearch}
              onChange={(e) => {
                if (normalizedFocusId && onClearFocusedThreat) {
                  onClearFocusedThreat();
                }
                setThreatSearch(e.target.value);
              }}
              placeholder="Jump to threat…"
              className="pl-10"
            />
          </label>

          {normalizedFocusId && (
            <Badge
              data-testid="focused-threat-chip"
              variant="default"
              className="gap-1.5 py-1 pl-3 pr-1.5 text-xs"
            >
              <span>Focused: {focusedReport?.threatSpecies ?? focusedThreatId}</span>
              {onClearFocusedThreat && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Clear focused threat"
                  onClick={onClearFocusedThreat}
                  className="h-6 w-6 rounded-full hover:bg-primary/20"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              )}
            </Badge>
          )}

          <div className="inline-flex rounded-xl border border-border bg-background/70 p-1">
            <button
              type="button"
              aria-pressed={!metaOnly}
              onClick={() => setMetaOnly(false)}
              className={cn(
                "h-8 rounded-lg px-3 text-xs font-semibold transition",
                !metaOnly
                  ? "bg-primary/15 text-sky-100 border border-primary/40"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              All legal roster
            </button>
            <button
              type="button"
              aria-pressed={metaOnly}
              onClick={() => setMetaOnly(true)}
              className={cn(
                "h-8 rounded-lg px-3 text-xs font-semibold transition",
                metaOnly
                  ? "bg-primary/15 text-sky-100 border border-primary/40"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Meta-relevant only
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Role
          </span>
          <Button
            type="button"
            size="xs"
            variant={roleFilter === "all" ? "primary-soft" : "outline"}
            aria-pressed={roleFilter === "all"}
            onClick={() => setRoleFilter("all")}
            className="rounded-full"
          >
            All
          </Button>
          {COUNTER_ROLES.map((role) => (
            <Button
              key={role}
              type="button"
              size="xs"
              variant={roleFilter === role ? "primary-soft" : "outline"}
              aria-pressed={roleFilter === role}
              onClick={() => setRoleFilter(role)}
              className="rounded-full"
            >
              {COUNTER_ROLE_LABELS[role]}
            </Button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Survivability
          </span>
          {SURVIVE_OPTIONS.map((option) => (
            <Button
              key={option.value}
              type="button"
              size="xs"
              variant={minSurvive === option.value ? "success-soft" : "outline"}
              aria-pressed={minSurvive === option.value}
              onClick={() => setMinSurvive(option.value)}
              className="rounded-full"
            >
              {option.label}
            </Button>
          ))}
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">
            Roster pool: {counterMatrix.poolSize} sets
          </span>
        </div>
      </Card>

      {/* Per-threat counter cards */}
      <div className="space-y-4">
        {filteredReports.map(({ report, counters }) => {
          const defaultLimit = hasActiveFilter ? 25 : 10;
          const isExpanded = expandedThreats.has(report.threatSpeciesId);
          const visibleCounters = isExpanded ? counters : counters.slice(0, defaultLimit);
          const hiddenCount = counters.length - visibleCounters.length;

          return (
            <Card
              key={report.threatSpeciesId}
              aria-label={`Counters for ${report.threatSpecies}`}
              className="space-y-3 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 pb-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-border/70 bg-muted/60">
                    <Sprite
                      info={report.threatPokemon}
                      size={40}
                      title={report.threatSpecies}
                    />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-foreground">
                      {report.threatSpecies}
                    </h3>
                    <div className="text-xs text-muted-foreground tabular-nums">
                      {report.usagePercent > 0
                        ? `${report.usagePercent.toFixed(1)}% usage`
                        : report.usageRank !== undefined
                          ? `Rank #${report.usageRank}`
                          : `${report.usagePercent.toFixed(1)}% usage`}{" "}
                      · {counters.length} of {report.counters.length} counters match
                    </div>
                  </div>
                </div>
              </div>

              {visibleCounters.length === 0 ? (
                <p className="py-3 text-sm text-muted-foreground">
                  No counters match the active filters for {report.threatSpecies}.
                </p>
              ) : (
                <div className="space-y-2.5">
                  <div className="max-h-[480px] space-y-2 overflow-y-auto pr-1">
                    {visibleCounters.map((counter, idx) => (
                      <CounterRow
                        key={`${report.threatSpeciesId}-${counter.pokemon.speciesId}-${counter.pokemon.item}-${idx}`}
                        counter={counter}
                        alreadyOnTeam={draftSpeciesIds.has(counter.pokemon.speciesId)}
                        onAddToTeam={onAddToTeam}
                      />
                    ))}
                  </div>
                  {counters.length > defaultLimit && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => toggleExpanded(report.threatSpeciesId)}
                      className="w-full text-sky-200 hover:text-sky-100"
                    >
                      {isExpanded
                        ? `Show top ${defaultLimit} counters`
                        : `Show all ${counters.length} counters (+${hiddenCount} more)`}
                    </Button>
                  )}
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
