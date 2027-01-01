import { AlertTriangle, ArrowRight, CheckCircle2, ShieldAlert, Swords } from "lucide-react";
import type {
  DefensiveProfile,
  MetaThreat,
  OffensiveCoverage,
  RegulationId,
} from "../../types";
import { TYPE_BADGE_CLASSES } from "../meta/metaUtils";
import Sprite from "../Sprite";
import { getThreatsCarryingType } from "./evaluatorUtils";

interface DefensiveCoveragePanelProps {
  defensiveProfile: DefensiveProfile;
  offensiveCoverage: OffensiveCoverage;
  threats: readonly MetaThreat[];
  regulationId: RegulationId;
  onViewThreatCounters: (threatSpeciesId: string) => void;
}

export default function DefensiveCoveragePanel({
  defensiveProfile,
  offensiveCoverage,
  threats,
  regulationId,
  onViewThreatCounters,
}: DefensiveCoveragePanelProps) {
  const threatById = new Map<string, MetaThreat>();
  for (const t of threats) {
    threatById.set(t.pokemon.speciesId, t);
  }

  return (
    <div className="space-y-4">
      {/* Meta Red Flags Banner */}
      {defensiveProfile.redFlags.length > 0 && (
        <div
          role="alert"
          aria-label="Meta defensive red flags"
          className="rounded-xl border border-rose-500/40 bg-rose-950/25 p-4 space-y-2.5"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            Meta Red Flags ({defensiveProfile.redFlags.length})
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {defensiveProfile.redFlags.map((flag) => {
              const carrying = getThreatsCarryingType(threats, flag.type, regulationId, 5);
              return (
                <div
                  key={flag.type}
                  data-testid={`red-flag-${flag.type.toLowerCase()}`}
                  className="rounded-lg border border-rose-500/30 bg-slate-950/60 p-3 text-xs space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                          TYPE_BADGE_CLASSES[flag.type] ??
                          "border-slate-700 bg-slate-800 text-slate-200"
                        }`}
                      >
                        {flag.type}
                      </span>
                      <span className="font-semibold text-rose-200">
                        {flag.weakCount} weak · {flag.metaPrevalencePercent.toFixed(1)}% meta STAB
                      </span>
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300">
                    Weak: <span className="text-rose-200">{flag.weakPokemon.join(", ")}</span>
                  </p>
                  {carrying.length > 0 && (
                    <p className="text-[11px] text-slate-400">
                      Top threats carrying {flag.type} STAB:{" "}
                      <span className="text-slate-200">
                        {carrying
                          .map((t) => `${t.pokemon.species} (${t.usagePercent.toFixed(0)}%)`)
                          .join(", ")}
                      </span>
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {/* 18-Type Defensive Table */}
        <section
          aria-label="18-Type Defensive Table"
          className="lg:col-span-2 rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <ShieldAlert className="h-4 w-4 text-sky-400" />
              18-Type Defensive Profile
            </h3>
            <span className="text-[11px] text-slate-400">
              Weak (2×/4×), Resist &amp; Immunity counts across your team
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-[11px] uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="py-2 pr-3">Type</th>
                  <th className="px-2 py-2 text-center">Weak (4×)</th>
                  <th className="px-2 py-2 text-center">Resist</th>
                  <th className="px-2 py-2 text-center">Immune</th>
                  <th className="px-2 py-2 text-right">Meta STAB</th>
                  <th className="py-2 pl-3">Top STAB Threats</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {defensiveProfile.types.map((entry) => {
                  const topCarriers = entry.isRedFlag || entry.metaThreatCount > 0
                    ? getThreatsCarryingType(threats, entry.type, regulationId, 3)
                    : [];
                  return (
                    <tr
                      key={entry.type}
                      data-testid={`def-type-row-${entry.type.toLowerCase()}`}
                      className={
                        entry.isRedFlag
                          ? "bg-rose-500/10"
                          : entry.weakCount >= 3
                            ? "bg-amber-500/5"
                            : ""
                      }
                    >
                      <td className="py-1.5 pr-3">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`inline-block min-w-[60px] rounded border px-1.5 py-0.5 text-center text-[10px] font-semibold ${
                              TYPE_BADGE_CLASSES[entry.type] ??
                              "border-slate-700 bg-slate-800 text-slate-300"
                            }`}
                          >
                            {entry.type}
                          </span>
                          {entry.isRedFlag && (
                            <span
                              title="Meta Red Flag: 3+ team members weak to a high-prevalence STAB type"
                              className="rounded bg-rose-500/20 px-1 py-0.5 text-[10px] font-semibold text-rose-300"
                            >
                              FLAG
                            </span>
                          )}
                        </div>
                      </td>
                      <td
                        className="px-2 py-1.5 text-center font-mono"
                        title={
                          entry.weakPokemon.length > 0
                            ? `Weak: ${entry.weakPokemon.join(", ")}`
                            : "No weaknesses"
                        }
                      >
                        <span
                          className={
                            entry.weakCount >= 3
                              ? "font-bold text-rose-300"
                              : entry.weakCount >= 2
                                ? "text-amber-300"
                                : entry.weakCount > 0
                                  ? "text-slate-200"
                                  : "text-slate-600"
                          }
                        >
                          {entry.weakCount}
                        </span>
                        {entry.quadWeakCount > 0 && (
                          <span className="ml-1 text-[10px] text-rose-400">
                            ({entry.quadWeakCount})
                          </span>
                        )}
                      </td>
                      <td
                        className="px-2 py-1.5 text-center font-mono"
                        title={
                          entry.resistPokemon.length > 0
                            ? `Resists: ${entry.resistPokemon.join(", ")}`
                            : "No resistances"
                        }
                      >
                        <span
                          className={
                            entry.resistCount >= 2
                              ? "font-semibold text-emerald-300"
                              : entry.resistCount > 0
                                ? "text-emerald-400/90"
                                : "text-slate-600"
                          }
                        >
                          {entry.resistCount}
                        </span>
                      </td>
                      <td
                        className="px-2 py-1.5 text-center font-mono"
                        title={
                          entry.immunePokemon.length > 0
                            ? `Immune: ${entry.immunePokemon.join(", ")}`
                            : "No immunities"
                        }
                      >
                        <span
                          className={
                            entry.immuneCount > 0
                              ? "font-semibold text-sky-300"
                              : "text-slate-600"
                          }
                        >
                          {entry.immuneCount}
                        </span>
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono text-[11px] text-slate-300">
                        {entry.metaThreatCount > 0 ? (
                          <>
                            {entry.metaPrevalencePercent.toFixed(1)}%{" "}
                            <span className="text-slate-500">({entry.metaThreatCount})</span>
                          </>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                      <td className="py-1.5 pl-3 text-[11px] text-slate-400">
                        {topCarriers.length > 0
                          ? topCarriers.map((t) => t.pokemon.species).join(", ")
                          : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Offensive Coverage Gaps */}
        <section
          aria-label="Offensive Coverage Gaps"
          className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3"
        >
          <div className="space-y-0.5">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Swords className="h-4 w-4 text-amber-400" />
              Offensive Coverage Gaps ({offensiveCoverage.coverageGaps.length})
            </h3>
            <p className="text-[11px] text-slate-400">
              Meta threats that no team member reliably 2HKOs or hits super-effectively.
            </p>
          </div>

          {offensiveCoverage.coverageGaps.length === 0 ? (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3 text-xs text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                No coverage gaps detected — at least one team member can 2HKO or hit every active
                meta threat super-effectively.
              </span>
            </div>
          ) : (
            <div className="space-y-2">
              {offensiveCoverage.coverageGaps.map((gap) => {
                const threat = threatById.get(gap.threatSpeciesId);
                return (
                  <div
                    key={gap.threatSpeciesId}
                    data-testid={`coverage-gap-${gap.threatSpeciesId}`}
                    className="rounded-lg border border-amber-500/30 bg-amber-950/15 p-3 text-xs space-y-2"
                  >
                    <div className="flex items-center gap-2.5">
                      <Sprite
                        info={
                          threat?.pokemon ?? {
                            species: gap.threatSpecies,
                            speciesId: gap.threatSpeciesId,
                          }
                        }
                        size={36}
                        title={gap.threatSpecies}
                        className="shrink-0 rounded-lg bg-slate-800"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-semibold text-slate-100">
                            {gap.threatSpecies}
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-amber-300">
                            {gap.usagePercent.toFixed(1)}%
                          </span>
                        </div>
                        <div className="truncate text-[11px] text-slate-400">
                          Best: {gap.bestAttackerSpecies} · {gap.bestMove} (
                          {gap.bestCalc.maxPercent.toFixed(1)}%)
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onViewThreatCounters(gap.threatSpeciesId)}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-sky-200 transition hover:bg-sky-500/20"
                    >
                      View counters in Meta Explorer
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
