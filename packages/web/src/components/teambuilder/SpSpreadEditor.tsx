import {
  CHAMPIONS_FIXED_IV,
  CHAMPIONS_LEVEL,
  CHAMPIONS_MAX_STAT_SP,
  CHAMPIONS_MAX_TOTAL_SP,
  NATURE_MODIFIERS,
  NATURE_NAMES,
  STAT_KEYS,
  calcEffectiveStats,
  calcStats,
  totalSp,
  type NatureName,
  type StatKey,
  type StatLine,
} from "@poke-meta-analyzer/shared";
import { ChevronDown, ChevronRight, Download, Loader2, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { fetchSpeciesUsage } from "../../api";
import { cn } from "../../lib/utils";
import type { PokemonSet, RegulationId } from "../../types";
import { Badge, Button, Input, Label, NativeSelect, Progress } from "../ui";
import {
  STAT_LABELS,
  applySpreadPreset,
  buildUsageByIdMap,
  clampIvInput,
  clampSpInput,
  formatNatureOption,
  type SpeciesMetaUsage,
  type SpreadPresetId,
} from "./teambuilderUtils";

interface SpSpreadEditorProps {
  teamId: string;
  teamEpoch: number;
  slotIndex: number;
  pokemon: PokemonSet;
  baseStats: StatLine;
  regulationId: RegulationId;
  metaUsage?: SpeciesMetaUsage;
  onChange: (next: PokemonSet) => void;
  onPatchSlot: (
    teamId: string,
    slotIndex: number,
    expectedSpeciesId: string,
    expectedEpoch: number,
    updater: (current: PokemonSet) => PokemonSet,
  ) => void;
  onNotify: (message: string, tone?: "success" | "info" | "warning" | "error") => void;
  natureSelectRef?: RefObject<HTMLSelectElement>;
  spsSectionRef?: RefObject<HTMLDivElement>;
}

export default function SpSpreadEditor({
  teamId,
  teamEpoch,
  slotIndex,
  pokemon,
  baseStats,
  regulationId,
  metaUsage,
  onChange,
  onPatchSlot,
  onNotify,
  natureSelectRef,
  spsSectionRef,
}: SpSpreadEditorProps) {
  const [ivsOpen, setIvsOpen] = useState(false);
  const [loadingSpread, setLoadingSpread] = useState(false);

  const spreadAbortRef = useRef<AbortController | null>(null);
  const spreadReqSeqRef = useRef(0);
  const spreadContextRef = useRef({
    teamId,
    teamEpoch,
    slotIndex,
    speciesId: pokemon.speciesId,
    regulationId,
  });
  spreadContextRef.current = {
    teamId,
    teamEpoch,
    slotIndex,
    speciesId: pokemon.speciesId,
    regulationId,
  };

  function cancelPendingSpreadImport() {
    spreadReqSeqRef.current += 1;
    spreadAbortRef.current?.abort();
    spreadAbortRef.current = null;
    setLoadingSpread(false);
  }

  useEffect(() => {
    cancelPendingSpreadImport();
    return () => {
      spreadReqSeqRef.current += 1;
      spreadAbortRef.current?.abort();
      spreadAbortRef.current = null;
    };
  }, [teamId, teamEpoch, slotIndex, pokemon.speciesId, regulationId]);

  const usedSp = totalSp(pokemon.sps);
  const remaining = CHAMPIONS_MAX_TOTAL_SP - usedSp;
  const isOver = usedSp > CHAMPIONS_MAX_TOTAL_SP;
  const isFull = usedSp === CHAMPIONS_MAX_TOTAL_SP;
  const barPercent = Math.min(100, Math.max(0, (usedSp / CHAMPIONS_MAX_TOTAL_SP) * 100));

  const natureMod = pokemon.nature ? NATURE_MODIFIERS[pokemon.nature] : {};

  const sortedNatures = useMemo(() => {
    const usageById = buildUsageByIdMap(metaUsage?.natureDistribution);
    const hasNatureUsage = usageById.size > 0;
    return [...NATURE_NAMES]
      .map((nature) => {
        const key = nature.toLowerCase();
        const usagePercent = usageById.get(key) ?? 0;
        return {
          nature,
          usagePercent,
          showPercent: hasNatureUsage && usagePercent > 0,
        };
      })
      .sort((a, b) => {
        if (b.usagePercent !== a.usagePercent) return b.usagePercent - a.usagePercent;
        return a.nature.localeCompare(b.nature);
      });
  }, [metaUsage?.natureDistribution]);

  const { rawStats, effectiveNotes } = useMemo(() => {
    const raw = calcStats(baseStats, pokemon.sps, pokemon.nature, {
      ivs: pokemon.ivs,
      level: pokemon.level ?? CHAMPIONS_LEVEL,
    });
    let notes: string[] = [];
    try {
      const eff = calcEffectiveStats(
        {
          species: pokemon.species,
          speciesId: pokemon.speciesId,
          dexNum: pokemon.dexNum,
          item: pokemon.item,
          ability: pokemon.ability,
          level: CHAMPIONS_LEVEL,
          nature: pokemon.nature,
          sps: pokemon.sps,
          ...(pokemon.ivs ? { ivs: pokemon.ivs } : {}),
          isMega: pokemon.isMega,
        },
        regulationId,
      );
      notes = eff.notes;
    } catch {
      notes = [];
    }
    return { rawStats: raw, effectiveNotes: notes };
  }, [baseStats, pokemon, regulationId]);

  const hasCustomIvs = useMemo(() => {
    if (!pokemon.ivs) return false;
    return STAT_KEYS.some(
      (k) => pokemon.ivs?.[k] !== undefined && pokemon.ivs[k] !== CHAMPIONS_FIXED_IV,
    );
  }, [pokemon.ivs]);

  function setStatSp(stat: StatKey, rawValue: string | number) {
    cancelPendingSpreadImport();
    const clamped = clampSpInput(rawValue);
    onChange({
      ...pokemon,
      sps: { ...pokemon.sps, [stat]: clamped },
    });
  }

  function setStatIv(stat: StatKey, rawValue: string | number) {
    cancelPendingSpreadImport();
    const clamped = clampIvInput(rawValue);
    const nextIvs: Partial<StatLine> = { ...(pokemon.ivs ?? {}) };
    if (clamped === CHAMPIONS_FIXED_IV) {
      delete nextIvs[stat];
    } else {
      nextIvs[stat] = clamped;
    }
    const stillHasCustom = STAT_KEYS.some(
      (k) => nextIvs[k] !== undefined && nextIvs[k] !== CHAMPIONS_FIXED_IV,
    );
    const { ivs: _removed, ...rest } = pokemon;
    onChange(stillHasCustom ? { ...rest, ivs: nextIvs } : rest);
  }

  function resetIvs() {
    cancelPendingSpreadImport();
    const { ivs: _removed, ...rest } = pokemon;
    onChange(rest);
  }

  const sortedSpreads = useMemo(() => {
    const spreads = metaUsage?.commonSpreads ?? [];
    return [...spreads].sort((a, b) => b.percent - a.percent);
  }, [metaUsage?.commonSpreads]);

  const matchedSpreadIndex = useMemo(() => {
    const idx = sortedSpreads.findIndex(
      (s) =>
        (!s.nature || s.nature === pokemon.nature) &&
        STAT_KEYS.every((k) => s.sps[k] === pokemon.sps[k]),
    );
    return idx >= 0 ? String(idx) : "";
  }, [sortedSpreads, pokemon.nature, pokemon.sps]);

  function handleSelectMetaSpread(indexValue: string) {
    const idx = Number.parseInt(indexValue, 10);
    if (!Number.isInteger(idx) || idx < 0 || idx >= sortedSpreads.length) return;
    const spread = sortedSpreads[idx];
    if (!spread) return;
    cancelPendingSpreadImport();
    onChange({
      ...pokemon,
      ...(spread.nature ? { nature: spread.nature } : {}),
      sps: { ...spread.sps },
    });
    onNotify(
      `Applied meta spread for ${pokemon.species} (${spread.percent.toFixed(1)}% usage).`,
      "success",
    );
  }

  function formatSpreadOptionLabel(spread: (typeof sortedSpreads)[number]): string {
    const parts = STAT_KEYS.filter((k) => spread.sps[k] > 0).map(
      (k) => `${spread.sps[k]} ${STAT_LABELS[k]}`,
    );
    const spreadText = parts.length > 0 ? parts.join(" / ") : "0 SP";
    const natureLabel = spread.nature || "Neutral";
    const marginal = spread.isMarginal ? " · marginal" : "";
    return `${natureLabel} · ${spreadText} · ${spread.percent.toFixed(1)}%${marginal}`;
  }

  function handlePreset(preset: SpreadPresetId) {
    cancelPendingSpreadImport();
    onChange({
      ...pokemon,
      sps: applySpreadPreset(preset, baseStats),
    });
  }

  async function handleImportTopMetaSpread() {
    const localSpread = sortedSpreads[0];
    if (localSpread) {
      cancelPendingSpreadImport();
      onChange({
        ...pokemon,
        ...(localSpread.nature ? { nature: localSpread.nature } : {}),
        sps: { ...localSpread.sps },
      });
      onNotify(
        `Applied top meta spread for ${pokemon.species} (${localSpread.percent.toFixed(1)}% usage).`,
        "success",
      );
      return;
    }

    spreadAbortRef.current?.abort();
    const controller = new AbortController();
    spreadAbortRef.current = controller;
    const reqSeq = ++spreadReqSeqRef.current;
    const requestContext = {
      teamId,
      teamEpoch,
      slotIndex,
      speciesId: pokemon.speciesId,
      species: pokemon.species,
      regulationId,
    };

    const isStillCurrent = () => {
      if (controller.signal.aborted || reqSeq !== spreadReqSeqRef.current) return false;
      const cur = spreadContextRef.current;
      return (
        cur.teamId === requestContext.teamId &&
        cur.teamEpoch === requestContext.teamEpoch &&
        cur.slotIndex === requestContext.slotIndex &&
        cur.speciesId === requestContext.speciesId &&
        cur.regulationId === requestContext.regulationId
      );
    };

    setLoadingSpread(true);
    try {
      const profile = await fetchSpeciesUsage(
        requestContext.species,
        requestContext.regulationId,
        "smogon",
        controller.signal,
      );
      if (!isStillCurrent()) return;
      const top = profile.spreads[0];
      if (!top) {
        onNotify(`No meta spread found for ${requestContext.species}.`, "info");
        return;
      }
      onPatchSlot(
        requestContext.teamId,
        requestContext.slotIndex,
        requestContext.speciesId,
        requestContext.teamEpoch,
        (current) => ({
          ...current,
          ...(top.nature ? { nature: top.nature } : {}),
          sps: { ...top.sps },
        }),
      );
      onNotify(
        `Imported top Smogon spread for ${requestContext.species} (${top.percent.toFixed(1)}% usage).`,
        "success",
      );
    } catch {
      if (!isStillCurrent()) return;
      onNotify(
        `No Smogon spread available for ${requestContext.species} in ${requestContext.regulationId.toUpperCase()}.`,
        "warning",
      );
    } finally {
      if (reqSeq === spreadReqSeqRef.current) {
        spreadAbortRef.current = null;
        setLoadingSpread(false);
      }
    }
  }

  const budgetTone = isOver
    ? {
        border: "border-rose-500/50 bg-rose-950/30",
        bar: "bg-rose-500",
        text: "text-rose-200",
        status: `Over budget by ${Math.abs(remaining)} SP`,
      }
    : isFull
      ? {
          border: "border-emerald-500/40 bg-emerald-950/25",
          bar: "bg-emerald-500",
          text: "text-emerald-200",
          status: "0 SP remaining",
        }
      : {
          border: "border-amber-500/40 bg-amber-950/25",
          bar: "bg-amber-400",
          text: "text-amber-200",
          status: `${remaining} SP remaining`,
        };

  return (
    <div
      ref={spsSectionRef}
      tabIndex={-1}
      className="surface-inset space-y-4 p-4 focus:outline-none focus:ring-2 focus:ring-ring/50"
    >
      {/* Header + Nature */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground/85">
            Champions Stat Points (SP)
          </h4>
          <p className="text-xs text-muted-foreground">
            0–{CHAMPIONS_MAX_STAT_SP} per stat · max {CHAMPIONS_MAX_TOTAL_SP} total · Level{" "}
            {pokemon.level ?? CHAMPIONS_LEVEL}
          </p>
        </div>

        <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <Label>Nature</Label>
          <NativeSelect
            ref={natureSelectRef}
            aria-label="Nature"
            value={pokemon.nature}
            wrapperClassName="w-52"
            onChange={(e) => {
              cancelPendingSpreadImport();
              onChange({ ...pokemon, nature: e.target.value as NatureName | "" });
            }}
          >
            <option value="">None</option>
            {sortedNatures.map(({ nature, usagePercent, showPercent }) => (
              <option key={nature} value={nature}>
                {formatNatureOption(nature)}
                {showPercent ? ` · ${usagePercent.toFixed(1)}%` : ""}
              </option>
            ))}
          </NativeSelect>
        </label>
      </div>

      {/* Prominent XX / 66 SP remaining budget bar */}
      <div
        data-testid="sp-budget-bar"
        data-state={isOver ? "over" : isFull ? "full" : "under"}
        className={cn("rounded-xl border px-3.5 py-2.5", budgetTone.border)}
      >
        <div className="flex items-center justify-between text-xs font-semibold tabular-nums">
          <span className={budgetTone.text}>
            {usedSp} / {CHAMPIONS_MAX_TOTAL_SP} SP
          </span>
          <span className={budgetTone.text}>{budgetTone.status}</span>
        </div>
        <Progress value={barPercent} className="mt-2 h-2.5" indicatorClassName={budgetTone.bar} />
      </div>

      {/* Meta SP spread selector (sorted by usage) & actions */}
      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect
          aria-label="Meta SP spread"
          value={matchedSpreadIndex}
          disabled={sortedSpreads.length === 0}
          onChange={(e) => handleSelectMetaSpread(e.target.value)}
          className="h-9 text-xs"
          wrapperClassName="min-w-[230px] flex-1"
        >
          <option value="">
            {sortedSpreads.length > 0
              ? `Meta SP spreads (${sortedSpreads.length})`
              : "No meta spreads loaded"}
          </option>
          {sortedSpreads.map((spread, idx) => (
            <option key={`${spread.nature}-${idx}-${spread.percent}`} value={String(idx)}>
              {formatSpreadOptionLabel(spread)}
            </option>
          ))}
        </NativeSelect>
        <Button
          type="button"
          variant="primary-soft"
          size="sm"
          onClick={handleImportTopMetaSpread}
          disabled={loadingSpread}
        >
          {loadingSpread ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4" />
          )}
          Import Top Meta Spread
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => handlePreset("reset")}
          className="text-muted-foreground hover:border-rose-500/50 hover:text-rose-200"
        >
          <RotateCcw className="h-4 w-4" />
          Reset (0 SP)
        </Button>
      </div>

      {/* 6 Stat rows */}
      <div className="space-y-2">
        <div className="grid grid-cols-[54px_42px_1fr_68px_52px] items-center gap-2.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          <span>Stat</span>
          <span className="text-right">Base</span>
          <span>SP (0–32)</span>
          <span className="text-center">Value</span>
          <span className="text-right">Lv.50</span>
        </div>

        {STAT_KEYS.map((stat) => {
          const isPlus = stat !== "hp" && natureMod.plus === stat;
          const isMinus = stat !== "hp" && natureMod.minus === stat;
          const spValue = pokemon.sps[stat];

          return (
            <div
              key={stat}
              data-testid={`sp-row-${stat}`}
              className="grid grid-cols-[54px_42px_1fr_68px_52px] items-center gap-2.5 rounded-xl border border-border/75 bg-card/75 px-3 py-2 text-xs"
            >
              <div className="flex items-center gap-1 text-sm font-semibold">
                <span
                  className={cn(
                    isPlus
                      ? "text-emerald-300"
                      : isMinus
                        ? "text-sky-300"
                        : "text-foreground/90",
                  )}
                >
                  {STAT_LABELS[stat]}
                </span>
                {isPlus && (
                  <span
                    className="text-xs font-bold text-emerald-400"
                    title="+10% from Nature"
                  >
                    +
                  </span>
                )}
                {isMinus && (
                  <span className="text-xs font-bold text-sky-400" title="-10% from Nature">
                    -
                  </span>
                )}
              </div>

              <span className="text-right font-mono text-xs text-muted-foreground tabular-nums">
                {baseStats[stat]}
              </span>

              <div className="flex h-8 items-center">
                <input
                  type="range"
                  min={0}
                  max={CHAMPIONS_MAX_STAT_SP}
                  step={1}
                  aria-label={`${STAT_LABELS[stat]} SP slider`}
                  value={Math.max(0, Math.min(CHAMPIONS_MAX_STAT_SP, spValue))}
                  onChange={(e) => setStatSp(stat, e.target.value)}
                  style={
                    {
                      "--slider-fill": `${(Math.max(0, Math.min(CHAMPIONS_MAX_STAT_SP, spValue)) / CHAMPIONS_MAX_STAT_SP) * 100}%`,
                    } as CSSProperties
                  }
                  className="pma-slider w-full"
                />
              </div>

              <Input
                type="number"
                min={0}
                max={CHAMPIONS_MAX_STAT_SP}
                step={1}
                aria-label={`${STAT_LABELS[stat]} SP`}
                value={spValue}
                onChange={(e) => setStatSp(stat, e.target.value)}
                className="h-9 px-2 text-center font-mono text-sm tabular-nums"
              />

              <span
                data-testid={`final-stat-${stat}`}
                className={cn(
                  "text-right font-mono text-sm font-bold tabular-nums",
                  isPlus ? "text-emerald-300" : isMinus ? "text-sky-300" : "text-foreground",
                )}
              >
                {rawStats[stat]}
              </span>
            </div>
          );
        })}
      </div>

      {effectiveNotes.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Battle modifiers: <span className="text-sky-300">{effectiveNotes.join(" · ")}</span>
        </p>
      )}

      {/* Collapsible IVs section (default hidden) */}
      <div className="border-t border-border/75 pt-2.5">
        <button
          type="button"
          onClick={() => setIvsOpen((prev) => !prev)}
          aria-expanded={ivsOpen}
          className="flex h-9 w-full items-center justify-between rounded-lg px-2 text-left text-xs text-muted-foreground transition hover:bg-accent/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex items-center gap-1.5 font-medium">
            {ivsOpen ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
            IVs (Optional — Champions fixes IVs at 31)
          </span>
          {hasCustomIvs && <Badge variant="warning">Custom</Badge>}
        </button>

        {ivsOpen && (
          <div className="mt-2.5 space-y-3 rounded-xl border border-border/80 bg-card/60 p-3.5">
            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
              {STAT_KEYS.map((stat) => {
                const ivValue = pokemon.ivs?.[stat] ?? CHAMPIONS_FIXED_IV;
                return (
                  <label key={stat} className="space-y-1 text-xs text-muted-foreground">
                    <span className="block font-semibold">{STAT_LABELS[stat]} IV</span>
                    <Input
                      type="number"
                      min={0}
                      max={CHAMPIONS_FIXED_IV}
                      aria-label={`${STAT_LABELS[stat]} IV`}
                      value={ivValue}
                      onChange={(e) => setStatIv(stat, e.target.value)}
                      className="h-9 px-1.5 text-center font-mono text-xs tabular-nums"
                    />
                  </label>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setStatIv("atk", 0)}
              >
                0 Atk
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setStatIv("spe", 0)}
              >
                0 Spe
              </Button>
              <Button type="button" variant="outline" size="xs" onClick={resetIvs}>
                Reset IVs to 31
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
