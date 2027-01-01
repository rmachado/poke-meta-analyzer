import { AlertTriangle, ArrowRight, CheckCircle2, Plus, ShieldAlert, ShieldPlus, Swords } from "lucide-react";
import { useMemo, useState } from "react";
import type {
  DefensiveProfile,
  MetaThreat,
  OffensiveCoverage,
  PokemonSet,
  RegulationId,
} from "../../types";
import ItemSprite from "../ItemSprite";
import { TYPE_BADGE_CLASSES, formatUsageBadge } from "../meta/metaUtils";
import Sprite from "../Sprite";
import {
  Badge,
  Button,
  Card,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui";
import {
  getDefensiveGapSuggestions,
  getDefensiveGapTypes,
  getThreatsCarryingType,
  type DefensiveGapType,
} from "./evaluatorUtils";

interface DefensiveCoveragePanelProps {
  defensiveProfile: DefensiveProfile;
  offensiveCoverage: OffensiveCoverage;
  threats: readonly MetaThreat[];
  teamPokemon: readonly PokemonSet[];
  regulationId: RegulationId;
  onViewThreatCounters: (threatSpeciesId: string) => void;
  onAddToTeam: (pokemon: PokemonSet) => void;
}

function formatGapReason(gap: DefensiveGapType): string {
  if (gap.severity === "red-flag") {
    return `${gap.weakCount} weak · flag`;
  }
  return `${gap.weakCount} weak · 0 resist`;
}

function formatResistLabel(multiplier: number): string {
  if (multiplier === 0) return "0×";
  if (multiplier <= 0.25) return "¼×";
  return "½×";
}

export default function DefensiveCoveragePanel({
  defensiveProfile,
  offensiveCoverage,
  threats,
  teamPokemon,
  regulationId,
  onViewThreatCounters,
  onAddToTeam,
}: DefensiveCoveragePanelProps) {
  const [selectedGapType, setSelectedGapType] = useState<string | null>(null);

  const threatById = new Map<string, MetaThreat>();
  for (const t of threats) {
    threatById.set(t.pokemon.speciesId, t);
  }

  const gapTypes = useMemo(() => getDefensiveGapTypes(defensiveProfile), [defensiveProfile]);
  const activeFilterType =
    selectedGapType && gapTypes.some((g) => g.type === selectedGapType) ? selectedGapType : null;

  const suggestions = useMemo(
    () =>
      getDefensiveGapSuggestions({
        gapTypes,
        threats,
        teamPokemon,
        regulationId,
        filterType: activeFilterType,
        limit: 9,
      }),
    [gapTypes, threats, teamPokemon, regulationId, activeFilterType],
  );

  return (
    <div className="space-y-4">
      {/* Meta Red Flags Banner */}
      {defensiveProfile.redFlags.length > 0 && (
        <div
          role="alert"
          aria-label="Meta defensive red flags"
          className="space-y-3 rounded-2xl border border-rose-500/45 bg-rose-950/25 p-5 shadow-panel"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            Meta Red Flags ({defensiveProfile.redFlags.length})
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {defensiveProfile.redFlags.map((flag) => {
              const carrying = getThreatsCarryingType(threats, flag.type, regulationId, 5);
              return (
                <div
                  key={flag.type}
                  data-testid={`red-flag-${flag.type.toLowerCase()}`}
                  className="surface-inset space-y-1.5 border-rose-500/30 p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                        TYPE_BADGE_CLASSES[flag.type] ??
                        "border-border bg-secondary text-secondary-foreground"
                      }`}
                    >
                      {flag.type}
                    </span>
                    <span className="font-semibold text-rose-200 tabular-nums">
                      {flag.weakCount} weak · {flag.metaPrevalencePercent.toFixed(1)}% meta STAB
                    </span>
                  </div>
                  <p className="text-xs text-foreground/85">
                    Weak: <span className="font-medium text-rose-200">{flag.weakPokemon.join(", ")}</span>
                  </p>
                  {carrying.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Top threats carrying {flag.type} STAB:{" "}
                      <span className="text-foreground/90">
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

      <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
        {/* Left column: 18-Type Defensive Table (full height, no vertical scroll) */}
        <Card
          aria-label="18-Type Defensive Table"
          className="flex flex-col space-y-3 p-5 lg:col-span-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-bold text-foreground">
              <ShieldAlert className="h-4 w-4 text-primary" />
              18-Type Defensive Profile
            </h3>
            <span className="text-xs text-muted-foreground">
              Weak (2×/4×), Resist &amp; Immunity counts across your team
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border/75 bg-background/50">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Type</TableHead>
                  <TableHead className="text-center">Weak (4×)</TableHead>
                  <TableHead className="text-center">Resist</TableHead>
                  <TableHead className="text-center">Immune</TableHead>
                  <TableHead className="text-right">Meta STAB</TableHead>
                  <TableHead>Top STAB Threats</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {defensiveProfile.types.map((entry) => {
                  const topCarriers =
                    entry.isRedFlag || entry.metaThreatCount > 0
                      ? getThreatsCarryingType(threats, entry.type, regulationId, 3)
                      : [];
                  return (
                    <TableRow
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
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-block min-w-[66px] rounded-md border px-2 py-0.5 text-center text-[11px] font-semibold ${
                              TYPE_BADGE_CLASSES[entry.type] ??
                              "border-border bg-secondary text-secondary-foreground"
                            }`}
                          >
                            {entry.type}
                          </span>
                          {entry.isRedFlag && (
                            <Badge variant="destructive" className="px-1.5 py-0 text-[10px]">
                              FLAG
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell
                        className="text-center font-mono tabular-nums"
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
                                  ? "text-foreground"
                                  : "text-muted-foreground/45"
                          }
                        >
                          {entry.weakCount}
                        </span>
                        {entry.quadWeakCount > 0 && (
                          <span className="ml-1 text-[11px] text-rose-400">
                            ({entry.quadWeakCount})
                          </span>
                        )}
                      </TableCell>
                      <TableCell
                        className="text-center font-mono tabular-nums"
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
                                : "text-muted-foreground/45"
                          }
                        >
                          {entry.resistCount}
                        </span>
                      </TableCell>
                      <TableCell
                        className="text-center font-mono tabular-nums"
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
                              : "text-muted-foreground/45"
                          }
                        >
                          {entry.immuneCount}
                        </span>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-foreground/85 tabular-nums">
                        {entry.metaThreatCount > 0 ? (
                          <>
                            {entry.metaPrevalencePercent.toFixed(1)}%{" "}
                            <span className="text-muted-foreground">
                              ({entry.metaThreatCount})
                            </span>
                          </>
                        ) : (
                          <span className="text-muted-foreground/45">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {topCarriers.length > 0
                          ? topCarriers.map((t) => t.pokemon.species).join(", ")
                          : "—"}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </Card>

        {/* Right column: Offensive & Defensive Coverage Gaps stacked */}
        <div className="flex flex-col gap-4">
          {/* Offensive Coverage Gaps */}
          <Card
            aria-label="Offensive Coverage Gaps"
            className="flex flex-col space-y-3 p-5"
          >
            <div className="space-y-1">
              <h3 className="flex items-center gap-2 text-base font-bold text-foreground">
                <Swords className="h-4 w-4 text-amber-400" />
                Offensive Coverage Gaps ({offensiveCoverage.coverageGaps.length})
              </h3>
              <p className="text-xs text-muted-foreground">
                Meta threats that no team member reliably 2HKOs or hits super-effectively.
              </p>
            </div>

            {offensiveCoverage.coverageGaps.length === 0 ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-950/25 p-4 text-xs text-emerald-100">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>
                  No coverage gaps detected — at least one team member can 2HKO or hit every active
                  meta threat super-effectively.
                </span>
              </div>
            ) : (
              <div className="max-h-[380px] space-y-2.5 overflow-y-auto pr-1">
              {offensiveCoverage.coverageGaps.map((gap) => {
                const threat = threatById.get(gap.threatSpeciesId);
                return (
                  <div
                    key={gap.threatSpeciesId}
                    data-testid={`coverage-gap-${gap.threatSpeciesId}`}
                    className="space-y-2.5 rounded-xl border border-amber-500/35 bg-amber-950/15 p-3.5 text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-muted/60">
                        <Sprite
                          info={
                            threat?.pokemon ?? {
                              species: gap.threatSpecies,
                              speciesId: gap.threatSpeciesId,
                            }
                          }
                          size={38}
                          title={gap.threatSpecies}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-semibold text-foreground">
                            {gap.threatSpecies}
                          </span>
                          <Badge variant="warning" className="shrink-0 font-mono tabular-nums">
                            {gap.usagePercent.toFixed(1)}%
                          </Badge>
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          Best: {gap.bestAttackerSpecies} · {gap.bestMove} (
                          {gap.bestCalc.maxPercent.toFixed(1)}%)
                        </div>
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant="primary-soft"
                      size="sm"
                      onClick={() => onViewThreatCounters(gap.threatSpeciesId)}
                      className="w-full"
                    >
                      View counters in Meta Explorer
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        {/* Defensive Coverage Gaps & Meta Suggestions */}
        <Card
          aria-label="Defensive Coverage Gaps"
          className="flex flex-col space-y-3 p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <h3 className="flex items-center gap-2 text-base font-bold text-foreground">
                <ShieldPlus className="h-4 w-4 text-sky-400" />
                Defensive Coverage Gaps ({gapTypes.length})
              </h3>
              <p className="text-xs text-muted-foreground">
                Meta Pokémon ranked by gaps covered, then meta usage — excludes Pokémon already on
                your team.
              </p>
            </div>
            {activeFilterType && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSelectedGapType(null)}
              >
                Show all gaps
              </Button>
            )}
          </div>

          {gapTypes.length === 0 ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-950/25 p-4 text-xs text-emerald-100">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                No defensive coverage gaps detected — every weakness on your team has at least one
                resistance or immunity, with no stacked meta red flags.
              </span>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter suggestions by gap type">
                <button
                  type="button"
                  aria-pressed={activeFilterType === null}
                  onClick={() => setSelectedGapType(null)}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${
                    activeFilterType === null
                      ? "border-primary/60 bg-primary/15 text-foreground"
                      : "border-border/75 bg-background/50 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  All gaps ({gapTypes.length})
                </button>
                {gapTypes.map((gap) => {
                  const isActive = activeFilterType === gap.type;
                  return (
                    <button
                      key={gap.type}
                      type="button"
                      data-testid={`def-gap-pill-${gap.type.toLowerCase()}`}
                      aria-pressed={isActive}
                      title={
                        gap.weakPokemon.length > 0
                          ? `Weak: ${gap.weakPokemon.join(", ")}`
                          : undefined
                      }
                      onClick={() => setSelectedGapType(isActive ? null : gap.type)}
                      className={`flex items-center gap-1.5 rounded-lg border px-1.5 py-0.5 text-[11px] transition-colors ${
                        isActive
                          ? "border-primary/65 bg-primary/15 ring-1 ring-primary/40"
                          : gap.severity === "red-flag"
                            ? "border-rose-500/40 bg-rose-950/25 hover:border-rose-400/60"
                            : "border-border/75 bg-background/50 hover:border-border"
                      }`}
                    >
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                          TYPE_BADGE_CLASSES[gap.type] ??
                          "border-border bg-secondary text-secondary-foreground"
                        }`}
                      >
                        {gap.type}
                      </span>
                      <span
                        className={`text-[10px] font-medium tabular-nums ${
                          gap.severity === "red-flag" ? "text-rose-200" : "text-muted-foreground"
                        }`}
                      >
                        {formatGapReason(gap)}
                      </span>
                    </button>
                  );
                })}
              </div>

              {suggestions.length === 0 ? (
                <div className="rounded-xl border border-border/75 bg-background/40 p-4 text-xs text-muted-foreground">
                  No other Pokémon in the active meta snapshot resist or are immune to{" "}
                  {activeFilterType ? activeFilterType : "these gap types"}.
                </div>
              ) : (
                <div className="max-h-[420px] space-y-2.5 overflow-y-auto pr-1">
                  {suggestions.map((suggestion) => {
                    const { threat, covered, weakTo } = suggestion;
                    const mon = threat.pokemon;
                    return (
                      <div
                        key={mon.speciesId}
                        data-testid={`def-gap-suggestion-${mon.speciesId}`}
                        className="surface-inset flex flex-col justify-between gap-2.5 p-3.5 text-xs"
                      >
                        <div className="flex items-start gap-3">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-muted/60">
                            <Sprite info={mon} size={38} title={mon.species} />
                          </div>
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-sm font-semibold text-foreground">
                                {mon.species}
                              </span>
                              <Badge variant="secondary" className="shrink-0 font-mono tabular-nums">
                                {formatUsageBadge(threat.usagePercent, threat.usageRank)}
                              </Badge>
                            </div>
                            <div className="flex items-center gap-1.5 truncate text-[11px] text-muted-foreground">
                              {mon.item && <ItemSprite name={mon.item} size={14} />}
                              <span className="truncate">
                                {[mon.item || "No item", mon.ability].filter(Boolean).join(" · ")}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {covered.map((item) => (
                            <span
                              key={`cov-${item.type}`}
                              className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                                item.multiplier === 0
                                  ? "border-sky-500/45 bg-sky-500/15 text-sky-200"
                                  : "border-emerald-500/45 bg-emerald-500/15 text-emerald-200"
                              }`}
                              title={
                                item.source === "ability" && item.abilityName
                                  ? `Immune via ${item.abilityName}`
                                  : `${formatResistLabel(item.multiplier)} damage from ${item.type}`
                              }
                            >
                              {item.multiplier === 0 ? "Immune" : formatResistLabel(item.multiplier)}{" "}
                              {item.type}
                              {item.source === "ability" && item.abilityName
                                ? ` (${item.abilityName})`
                                : ""}
                            </span>
                          ))}
                          {weakTo.map((item) => (
                            <span
                              key={`weak-${item.type}`}
                              className="rounded-md border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200"
                              title={`${item.multiplier}× weak to ${item.type}`}
                            >
                              {item.multiplier}× weak {item.type}
                            </span>
                          ))}
                        </div>

                        <Button
                          type="button"
                          variant="primary-soft"
                          size="sm"
                          onClick={() => onAddToTeam(mon)}
                          aria-label={`Add ${mon.species} to team`}
                          className="w-full font-semibold"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add to Team
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </Card>
        </div>
      </div>
    </div>
  );
}
