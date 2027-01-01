import {
  CHAMPIONS_LEVEL,
  STAT_KEYS,
  calcEffectiveStats,
  getSpecies,
  totalSp,
} from "@poke-meta-analyzer/shared";
import { X } from "lucide-react";
import { useEffect } from "react";
import type {
  CounterCandidate,
  MetaThreat,
  RegulationId,
  ThreatCounterReport,
} from "../../types";
import Sprite from "../Sprite";
import CounterRow from "./CounterRow";
import {
  STAT_LABELS,
  TYPE_BADGE_CLASSES,
  clampUsageBarWidth,
  formatSpSummaryWithTotal,
  sortDistribution,
} from "./metaUtils";

interface ThreatInspectorDrawerProps {
  threat: MetaThreat;
  counterReport: ThreatCounterReport | null;
  regulationId: RegulationId;
  draftSpeciesIds: Set<string>;
  onAddToTeam: (counter: CounterCandidate) => void;
  onClose: () => void;
}

export default function ThreatInspectorDrawer({
  threat,
  counterReport,
  regulationId,
  draftSpeciesIds,
  onAddToTeam,
  onClose,
}: ThreatInspectorDrawerProps) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  const items = sortDistribution(threat.itemDistribution);
  const abilities = sortDistribution(threat.abilityDistribution);
  const moves = sortDistribution(threat.moveDistribution);
  const teammates = sortDistribution(threat.teammates);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${threat.pokemon.species} Threat Inspector`}
    >
      <div
        className="flex h-full w-full max-w-2xl flex-col overflow-y-auto border-l border-slate-800 bg-slate-900 p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <Sprite
              info={threat.pokemon}
              size={64}
              title={threat.pokemon.species}
              className="shrink-0 rounded-xl bg-slate-800"
            />
            <div>
              <h2 className="text-lg font-bold text-slate-100">{threat.pokemon.species}</h2>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono font-semibold text-emerald-300">
                  {threat.usagePercent.toFixed(1)}% usage
                </span>
                {threat.teamsUsedOn > 0 && (
                  <span className="font-mono text-slate-400">×{threat.teamsUsedOn} teams</span>
                )}
                {(threat.pokemon.types ?? []).map((type) => (
                  <span
                    key={type}
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                      TYPE_BADGE_CLASSES[type] ?? "border-slate-700 bg-slate-800 text-slate-300"
                    }`}
                  >
                    {type}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close threat inspector"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-6">
          {/* Distributions */}
          <div className="grid gap-4 sm:grid-cols-2">
            <DistributionSection title="Items" entries={items} barClass="bg-amber-500" />
            <DistributionSection title="Abilities" entries={abilities} barClass="bg-violet-500" />
          </div>

          <DistributionSection title="Moves" entries={moves} barClass="bg-sky-500" />

          {/* Common SP spreads */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Common SP Spreads
            </h3>
            {threat.commonSpreads.length === 0 ? (
              <p className="text-xs text-slate-500">No spread data available.</p>
            ) : (
              <div className="space-y-2">
                {threat.commonSpreads.map((spread, idx) => {
                  let statSummary: string | null = null;
                  try {
                    const calc = calcEffectiveStats(
                      {
                        species: threat.pokemon.species,
                        speciesId: threat.pokemon.speciesId,
                        dexNum: threat.pokemon.dexNum,
                        item: threat.pokemon.item,
                        ability: threat.pokemon.ability,
                        level: CHAMPIONS_LEVEL,
                        nature: spread.nature,
                        sps: spread.sps,
                        ...(threat.pokemon.ivs ? { ivs: threat.pokemon.ivs } : {}),
                        isMega: threat.pokemon.isMega,
                      },
                      regulationId,
                    );
                    statSummary = STAT_KEYS.map((k) => `${calc.rawStats[k]} ${STAT_LABELS[k]}`).join(
                      " / ",
                    );
                  } catch {
                    statSummary = null;
                  }

                  return (
                    <div
                      key={`${spread.nature}-${totalSp(spread.sps)}-${idx}`}
                      className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-100">
                          {spread.nature || "Neutral"}{" "}
                          <span className="font-mono font-normal text-sky-300">
                            {formatSpSummaryWithTotal(spread.sps)}
                          </span>
                        </span>
                        <span className="font-mono text-slate-400">
                          {spread.percent.toFixed(1)}%
                          {spread.isMarginal ? " · marginal" : ""}
                        </span>
                      </div>
                      {statSummary && (
                        <div className="mt-1 font-mono text-[11px] text-slate-400">
                          Lv.50: {statSummary}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Teammates */}
          {teammates.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Common Teammates
              </h3>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {teammates.map(([name, pct]) => {
                  const dex = getSpecies(name, regulationId);
                  return (
                    <div
                      key={name}
                      className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-2 py-1.5 text-xs"
                    >
                      <Sprite
                        info={{
                          species: dex?.name ?? name,
                          speciesId: dex?.id,
                          dexNum: dex?.num,
                        }}
                        size={28}
                        title={name}
                        className="shrink-0 rounded bg-slate-800/80"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-slate-200">{name}</div>
                        <div className="font-mono text-[10px] text-slate-400">
                          {pct.toFixed(1)}%
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Ranked Counters */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Ranked Counters ({counterReport?.counters.length ?? 0})
            </h3>
            {!counterReport || counterReport.counters.length === 0 ? (
              <p className="text-xs text-slate-500">
                No counter calculations available for this threat.
              </p>
            ) : (
              <div className="space-y-2">
                {counterReport.counters.map((counter) => (
                  <CounterRow
                    key={`${counter.threatSpeciesId}-${counter.pokemon.speciesId}-${counter.pokemon.item}`}
                    counter={counter}
                    alreadyOnTeam={draftSpeciesIds.has(counter.pokemon.speciesId)}
                    onAddToTeam={onAddToTeam}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function DistributionSection({
  title,
  entries,
  barClass,
}: {
  title: string;
  entries: Array<[string, number]>;
  barClass: string;
}) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">{title}</h3>
      {entries.length === 0 ? (
        <p className="text-xs text-slate-500">No data available.</p>
      ) : (
        <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
          {entries.map(([name, pct]) => (
            <div key={name} className="space-y-0.5">
              <div className="flex items-center justify-between text-xs">
                <span className="truncate text-slate-200">{name}</span>
                <span className="ml-2 shrink-0 font-mono text-slate-400">{pct.toFixed(1)}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full rounded-full ${barClass}`}
                  style={{ width: `${clampUsageBarWidth(pct)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
