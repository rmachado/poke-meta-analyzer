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
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { fetchSpeciesUsage } from "../../api";
import type { PokemonSet, RegulationId } from "../../types";
import {
  STAT_LABELS,
  applySpreadPreset,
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

  // Cancel any in-flight spread fetch when switching team, replacement epoch, slot, species, or regulation, or unmounting.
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

  function handlePreset(preset: SpreadPresetId) {
    cancelPendingSpreadImport();
    onChange({
      ...pokemon,
      sps: applySpreadPreset(preset, baseStats),
    });
  }

  async function handleImportTopMetaSpread() {
    const localSpread = metaUsage?.commonSpreads[0];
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
      // Merge ONLY the fetched nature/SP spread into the latest authoritative set matching
      // the exact replacement epoch so intervening edits or replaced teams are never reverted.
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
      className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4 focus:outline-none focus:ring-1 focus:ring-sky-500/50"
    >
      {/* Header + Budget bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
            Champions Stat Points (SP)
          </h4>
          <p className="text-[11px] text-slate-500">
            0–{CHAMPIONS_MAX_STAT_SP} per stat · max {CHAMPIONS_MAX_TOTAL_SP} total · Level {pokemon.level ?? CHAMPIONS_LEVEL}
          </p>
        </div>

        <label className="flex items-center gap-2 text-xs">
          <span className="text-slate-400">Nature</span>
          <select
            ref={natureSelectRef}
            aria-label="Nature"
            value={pokemon.nature}
            onChange={(e) => {
              cancelPendingSpreadImport();
              onChange({ ...pokemon, nature: e.target.value as NatureName | "" });
            }}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
          >
            <option value="">None</option>
            {NATURE_NAMES.map((nature) => (
              <option key={nature} value={nature}>
                {formatNatureOption(nature)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Prominent XX / 66 SP remaining budget bar */}
      <div
        data-testid="sp-budget-bar"
        data-state={isOver ? "over" : isFull ? "full" : "under"}
        className={`rounded-lg border px-3 py-2 ${budgetTone.border}`}
      >
        <div className="flex items-center justify-between text-xs font-semibold">
          <span className={budgetTone.text}>
            {usedSp} / {CHAMPIONS_MAX_TOTAL_SP} SP
          </span>
          <span className={`text-[11px] ${budgetTone.text}`}>{budgetTone.status}</span>
        </div>
        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-900">
          <div
            className={`h-full transition-all ${budgetTone.bar}`}
            style={{ width: `${barPercent}%` }}
          />
        </div>
      </div>

      {/* One-click spread presets */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => handlePreset("max-offense-speed")}
          className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-sky-500/60 hover:text-sky-200"
        >
          Max Offense + Speed
        </button>
        <button
          type="button"
          onClick={() => handlePreset("bulky-offense")}
          className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-sky-500/60 hover:text-sky-200"
        >
          Bulky Offense
        </button>
        <button
          type="button"
          onClick={handleImportTopMetaSpread}
          disabled={loadingSpread}
          className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-500/20 disabled:opacity-50"
        >
          {loadingSpread ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Download className="h-3 w-3" />
          )}
          Import Top Meta Spread
        </button>
        <button
          type="button"
          onClick={() => handlePreset("reset")}
          className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-400 hover:border-rose-500/50 hover:text-rose-200"
        >
          <RotateCcw className="h-3 w-3" />
          Reset (0 SP)
        </button>
      </div>

      {/* 6 Stat rows */}
      <div className="space-y-1.5">
        <div className="grid grid-cols-[54px_38px_1fr_56px_48px] items-center gap-2 px-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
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
              className="grid grid-cols-[54px_38px_1fr_56px_48px] items-center gap-2 rounded-lg border border-slate-800/80 bg-slate-900/50 px-2 py-1.5 text-xs"
            >
              <div className="flex items-center gap-1 font-semibold">
                <span
                  className={
                    isPlus
                      ? "text-emerald-300"
                      : isMinus
                        ? "text-sky-300"
                        : "text-slate-300"
                  }
                >
                  {STAT_LABELS[stat]}
                </span>
                {isPlus && (
                  <span
                    className="text-[10px] font-bold text-emerald-400"
                    title="+10% from Nature"
                  >
                    +
                  </span>
                )}
                {isMinus && (
                  <span
                    className="text-[10px] font-bold text-sky-400"
                    title="-10% from Nature"
                  >
                    -
                  </span>
                )}
              </div>

              <span className="text-right font-mono text-[11px] text-slate-400">
                {baseStats[stat]}
              </span>

              <input
                type="range"
                min={0}
                max={CHAMPIONS_MAX_STAT_SP}
                step={1}
                aria-label={`${STAT_LABELS[stat]} SP slider`}
                value={Math.max(0, Math.min(CHAMPIONS_MAX_STAT_SP, spValue))}
                onChange={(e) => setStatSp(stat, e.target.value)}
                className="h-1.5 w-full cursor-pointer accent-sky-500"
              />

              <input
                type="number"
                min={0}
                max={CHAMPIONS_MAX_STAT_SP}
                step={1}
                aria-label={`${STAT_LABELS[stat]} SP`}
                value={spValue}
                onChange={(e) => setStatSp(stat, e.target.value)}
                className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-center font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />

              <span
                data-testid={`final-stat-${stat}`}
                className={`text-right font-mono text-xs font-bold ${
                  isPlus
                    ? "text-emerald-300"
                    : isMinus
                      ? "text-sky-300"
                      : "text-slate-100"
                }`}
              >
                {rawStats[stat]}
              </span>
            </div>
          );
        })}
      </div>

      {effectiveNotes.length > 0 && (
        <p className="text-[11px] text-slate-400">
          Battle modifiers: <span className="text-sky-300">{effectiveNotes.join(" · ")}</span>
        </p>
      )}

      {/* Collapsible IVs section (default hidden) */}
      <div className="border-t border-slate-800/80 pt-2">
        <button
          type="button"
          onClick={() => setIvsOpen((prev) => !prev)}
          aria-expanded={ivsOpen}
          className="flex w-full items-center justify-between rounded-md px-1 py-1 text-left text-[11px] text-slate-400 hover:bg-slate-900 hover:text-slate-200"
        >
          <span className="flex items-center gap-1 font-medium">
            {ivsOpen ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
            IVs (Optional — Champions fixes IVs at 31)
          </span>
          {hasCustomIvs && (
            <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-200">
              Custom
            </span>
          )}
        </button>

        {ivsOpen && (
          <div className="mt-2 space-y-2 rounded-lg border border-slate-800 bg-slate-900/50 p-3">
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {STAT_KEYS.map((stat) => {
                const ivValue = pokemon.ivs?.[stat] ?? CHAMPIONS_FIXED_IV;
                return (
                  <label key={stat} className="space-y-1 text-[10px] text-slate-400">
                    <span className="block font-semibold">{STAT_LABELS[stat]} IV</span>
                    <input
                      type="number"
                      min={0}
                      max={CHAMPIONS_FIXED_IV}
                      aria-label={`${STAT_LABELS[stat]} IV`}
                      value={ivValue}
                      onChange={(e) => setStatIv(stat, e.target.value)}
                      className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-center font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                    />
                  </label>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-1.5 text-[10px]">
              <button
                type="button"
                onClick={() => setStatIv("atk", 0)}
                className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-slate-300 hover:border-sky-500"
              >
                0 Atk
              </button>
              <button
                type="button"
                onClick={() => setStatIv("spe", 0)}
                className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-slate-300 hover:border-sky-500"
              >
                0 Spe
              </button>
              <button
                type="button"
                onClick={resetIvs}
                className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-slate-400 hover:border-slate-500 hover:text-slate-200"
              >
                Reset IVs to 31
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
