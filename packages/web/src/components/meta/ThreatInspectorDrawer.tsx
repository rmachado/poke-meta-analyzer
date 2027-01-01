import {
  CHAMPIONS_LEVEL,
  STAT_KEYS,
  calcEffectiveStats,
  getSpecies,
  totalSp,
} from "@poke-meta-analyzer/shared";
import type {
  CounterCandidate,
  MetaThreat,
  RegulationId,
  ThreatCounterReport,
} from "../../types";
import ItemSprite from "../ItemSprite";
import Sprite from "../Sprite";
import {
  Badge,
  Progress,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "../ui";
import CounterRow from "./CounterRow";
import {
  STAT_LABELS,
  TYPE_BADGE_CLASSES,
  clampUsageBarWidth,
  formatSpSummaryWithTotal,
  formatUsageBadge,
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
  const items = sortDistribution(threat.itemDistribution);
  const abilities = sortDistribution(threat.abilityDistribution);
  const moves = sortDistribution(threat.moveDistribution);
  const natures = threat.natureDistribution ? sortDistribution(threat.natureDistribution) : [];
  const teammates = sortDistribution(threat.teammates);
  const teammateRanks = threat.teammateRanks ?? [];
  const usageLabel =
    threat.usagePercent > 0
      ? `${threat.usagePercent.toFixed(1)}% usage`
      : threat.usageRank !== undefined
        ? `Rank #${threat.usageRank}`
        : `${threat.usagePercent.toFixed(1)}% usage`;

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        aria-label={`${threat.pokemon.species} Threat Inspector`}
        closeLabel="Close threat inspector"
        className="w-full sm:max-w-2xl"
      >
        <SheetHeader className="pb-5">
          <div className="flex items-center gap-4">
            <div className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-2xl border border-border/80 bg-muted/60">
              <Sprite info={threat.pokemon} size={62} title={threat.pokemon.species} />
            </div>
            <div className="min-w-0">
              <SheetTitle className="sr-only">
                {`${threat.pokemon.species} Threat Inspector`}
              </SheetTitle>
              <h2 className="text-xl font-bold tracking-tight text-foreground">
                {threat.pokemon.species}
              </h2>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <Badge variant="success" className="font-mono tabular-nums">
                  {usageLabel}
                </Badge>
                {threat.teamsUsedOn > 0 && (
                  <span className="font-mono text-muted-foreground tabular-nums">
                    ×{threat.teamsUsedOn} teams
                  </span>
                )}
                {(threat.pokemon.types ?? []).map((type) => (
                  <span
                    key={type}
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                      TYPE_BADGE_CLASSES[type] ?? "border-border bg-secondary text-secondary-foreground"
                    }`}
                  >
                    {type}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </SheetHeader>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* Distributions */}
          <div className="grid gap-4 sm:grid-cols-2">
            <DistributionSection
              title="Items"
              entries={items}
              barClass="bg-amber-400"
              maxHeightClass="max-h-56"
              showItemSprite
            />
            <DistributionSection
              title="Abilities"
              entries={abilities}
              barClass="bg-violet-400"
              maxHeightClass="max-h-56"
            />
          </div>

          <DistributionSection
            title="Moves"
            entries={moves}
            barClass="bg-sky-400"
            maxHeightClass="max-h-64"
          />

          {natures.length > 0 && (
            <DistributionSection
              title="Natures (marginal)"
              entries={natures}
              barClass="bg-emerald-400"
              maxHeightClass="max-h-56"
            />
          )}

          {/* Common SP spreads */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Common SP Spreads
              </h3>
              <span className="text-xs text-muted-foreground tabular-nums">
                {threat.commonSpreads.length}
              </span>
            </div>
            {threat.commonSpreads.length === 0 ? (
              <p className="text-xs text-muted-foreground">No spread data available.</p>
            ) : (
              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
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
                    statSummary = STAT_KEYS.map(
                      (k) => `${calc.rawStats[k]} ${STAT_LABELS[k]}`,
                    ).join(" / ");
                  } catch {
                    statSummary = null;
                  }

                  return (
                    <div
                      key={`${spread.nature}-${totalSp(spread.sps)}-${idx}`}
                      className="surface-inset px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-foreground">
                          {spread.nature || (spread.isMarginal ? "SP spread" : "Neutral")}{" "}
                          <span className="font-mono font-normal text-sky-300">
                            {formatSpSummaryWithTotal(spread.sps)}
                          </span>
                        </span>
                        <span className="font-mono text-muted-foreground tabular-nums">
                          {spread.percent.toFixed(1)}%
                          {spread.isMarginal ? " · marginal" : ""}
                        </span>
                      </div>
                      {statSummary && (
                        <div className="mt-1 font-mono text-[11px] text-muted-foreground tabular-nums">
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
          {(teammates.length > 0 || teammateRanks.length > 0) && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Common Teammates
                </h3>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {teammates.length > 0 ? teammates.length : teammateRanks.length}
                </span>
              </div>
              <div className="grid max-h-60 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
                {teammates.length > 0
                  ? teammates.map(([name, pct]) => {
                      const dex = getSpecies(name, regulationId);
                      return (
                        <div
                          key={name}
                          className="surface-inset flex items-center gap-2.5 px-2.5 py-2 text-xs"
                        >
                          <Sprite
                            info={{
                              species: dex?.name ?? name,
                              speciesId: dex?.id,
                              dexNum: dex?.num,
                            }}
                            size={30}
                            title={name}
                            className="shrink-0 rounded-md bg-muted/80"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium text-foreground">{name}</div>
                            <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
                              {pct.toFixed(1)}%
                            </div>
                          </div>
                        </div>
                      );
                    })
                  : teammateRanks.map((name, idx) => {
                      const dex = getSpecies(name, regulationId);
                      return (
                        <div
                          key={name}
                          className="surface-inset flex items-center gap-2.5 px-2.5 py-2 text-xs"
                        >
                          <Sprite
                            info={{
                              species: dex?.name ?? name,
                              speciesId: dex?.id,
                              dexNum: dex?.num,
                            }}
                            size={30}
                            title={name}
                            className="shrink-0 rounded-md bg-muted/80"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium text-foreground">{name}</div>
                            <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
                              {formatUsageBadge(0, idx + 1)}
                            </div>
                          </div>
                        </div>
                      );
                    })}
              </div>
            </section>
          )}

          {/* Ranked Counters */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Ranked Counters ({counterReport?.counters.length ?? 0})
            </h3>
            {!counterReport || counterReport.counters.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No counter calculations available for this threat.
              </p>
            ) : (
              <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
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
      </SheetContent>
    </Sheet>
  );
}

function DistributionSection({
  title,
  entries,
  barClass,
  maxHeightClass = "max-h-56",
  showItemSprite = false,
}: {
  title: string;
  entries: Array<[string, number]>;
  barClass: string;
  maxHeightClass?: string;
  showItemSprite?: boolean;
}) {
  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {title}
        </h3>
        <span className="text-xs text-muted-foreground tabular-nums">{entries.length}</span>
      </div>
      {entries.length === 0 ? (
        <p className="text-xs text-muted-foreground">No data available.</p>
      ) : (
        <div className={`surface-inset ${maxHeightClass} space-y-2 overflow-y-auto p-3.5`}>
          {entries.map(([name, pct]) => (
            <div key={name} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="flex min-w-0 items-center gap-1.5 truncate text-foreground/95">
                  {showItemSprite && <ItemSprite name={name} size={18} />}
                  <span className="truncate">{name}</span>
                </span>
                <span className="ml-2 shrink-0 font-mono text-muted-foreground tabular-nums">
                  {pct.toFixed(1)}%
                </span>
              </div>
              <Progress
                value={clampUsageBarWidth(pct)}
                className="h-1.5"
                indicatorClassName={barClass}
              />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
