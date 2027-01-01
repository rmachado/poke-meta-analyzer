import { normalizeId } from "@poke-meta-analyzer/shared";
import { Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import type { CounterCandidate, CounterMatrix, CounterRole } from "../../types";
import Sprite from "../Sprite";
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
      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-6 text-center text-xs text-slate-400">
        No counter matrix entries are available for this meta snapshot.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Instant client-side filter controls */}
      <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative min-w-[200px] flex-1">
            <span className="sr-only">Filter threats in counter matrix</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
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
              className="w-full rounded-lg border border-slate-700 bg-slate-900 py-1.5 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </label>

          {normalizedFocusId && (
            <div
              data-testid="focused-threat-chip"
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/50 bg-sky-500/15 px-2.5 py-1 text-xs font-medium text-sky-100"
            >
              <span>Focused: {focusedReport?.threatSpecies ?? focusedThreatId}</span>
              {onClearFocusedThreat && (
                <button
                  type="button"
                  aria-label="Clear focused threat"
                  onClick={onClearFocusedThreat}
                  className="rounded p-0.5 text-sky-300 hover:bg-sky-500/20 hover:text-white"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          )}

          <div className="inline-flex rounded-lg border border-slate-700 bg-slate-900 p-0.5 text-xs">
            <button
              type="button"
              aria-pressed={!metaOnly}
              onClick={() => setMetaOnly(false)}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                !metaOnly ? "bg-sky-500/20 text-sky-200" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              All legal roster
            </button>
            <button
              type="button"
              aria-pressed={metaOnly}
              onClick={() => setMetaOnly(true)}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                metaOnly ? "bg-sky-500/20 text-sky-200" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Meta-relevant only
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Role
          </span>
          <button
            type="button"
            aria-pressed={roleFilter === "all"}
            onClick={() => setRoleFilter("all")}
            className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
              roleFilter === "all"
                ? "border-sky-500/60 bg-sky-500/20 text-sky-100"
                : "border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-500 hover:text-slate-200"
            }`}
          >
            All
          </button>
          {COUNTER_ROLES.map((role) => (
            <button
              key={role}
              type="button"
              aria-pressed={roleFilter === role}
              onClick={() => setRoleFilter(role)}
              className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                roleFilter === role
                  ? "border-sky-500/60 bg-sky-500/20 text-sky-100"
                  : "border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-500 hover:text-slate-200"
              }`}
            >
              {COUNTER_ROLE_LABELS[role]}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Survivability
          </span>
          {SURVIVE_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={minSurvive === option.value}
              onClick={() => setMinSurvive(option.value)}
              className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                minSurvive === option.value
                  ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-100"
                  : "border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-500 hover:text-slate-200"
              }`}
            >
              {option.label}
            </button>
          ))}
          <span className="ml-auto text-[11px] text-slate-500">
            Roster pool: {counterMatrix.poolSize} sets
          </span>
        </div>
      </div>

      {/* Per-threat counter cards */}
      <div className="space-y-4">
        {filteredReports.map(({ report, counters }) => {
          const defaultLimit = hasActiveFilter ? 25 : 10;
          const isExpanded = expandedThreats.has(report.threatSpeciesId);
          const visibleCounters = isExpanded ? counters : counters.slice(0, defaultLimit);
          const hiddenCount = counters.length - visibleCounters.length;

          return (
            <section
              key={report.threatSpeciesId}
              aria-label={`Counters for ${report.threatSpecies}`}
              className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                <div className="flex items-center gap-2.5">
                  <Sprite
                    info={report.threatPokemon}
                    size={40}
                    title={report.threatSpecies}
                    className="shrink-0 rounded-lg bg-slate-800"
                  />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">{report.threatSpecies}</h3>
                    <div className="text-[11px] text-slate-400">
                      {report.usagePercent.toFixed(1)}% usage ·{" "}
                      {counters.length} of {report.counters.length} counters match
                    </div>
                  </div>
                </div>
              </div>

              {visibleCounters.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No counters match the active filters for {report.threatSpecies}.
                </p>
              ) : (
                <div className="space-y-2">
                  {visibleCounters.map((counter, idx) => (
                    <CounterRow
                      key={`${report.threatSpeciesId}-${counter.pokemon.speciesId}-${counter.pokemon.item}-${idx}`}
                      counter={counter}
                      alreadyOnTeam={draftSpeciesIds.has(counter.pokemon.speciesId)}
                      onAddToTeam={onAddToTeam}
                    />
                  ))}
                  {counters.length > defaultLimit && (
                    <button
                      type="button"
                      onClick={() => toggleExpanded(report.threatSpeciesId)}
                      className="w-full rounded-lg border border-slate-800 bg-slate-950/60 py-1.5 text-xs font-medium text-sky-300 hover:border-slate-600 hover:text-sky-200"
                    >
                      {isExpanded
                        ? `Show top ${defaultLimit} counters`
                        : `Show all ${counters.length} counters (+${hiddenCount} more)`}
                    </button>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
