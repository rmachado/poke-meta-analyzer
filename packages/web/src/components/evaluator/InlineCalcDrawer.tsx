import {
  CHAMPIONS_MAX_STAT_SP,
  CHAMPIONS_MAX_TOTAL_SP,
  STAT_KEYS,
  totalSp,
} from "@poke-meta-analyzer/shared";
import {
  Flame,
  Minus,
  Plus,
  RotateCcw,
  Shield,
  Sparkles,
  Swords,
  Wind,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type {
  CalcTerrain,
  CalcWeather,
  DamageCalcResult,
  PokemonSet,
  RegulationId,
  StatBoosts,
  StatKey,
  StatLine,
} from "../../types";
import {
  STAT_LABELS,
  TYPE_BADGE_CLASSES,
  formatKoBadge,
  formatSpSummaryWithTotal,
  surviveMeta,
} from "../meta/metaUtils";
import Sprite from "../Sprite";
import {
  clampStatSpWithBudget,
  computeMatchupBreakdown,
  createInitialInlineCalcOptions,
  formatEffectivenessBadge,
  formatRollRange,
  getMaxAllowedSpForStat,
  isValidChampionsSpread,
  speedArrowMeta,
  spsEqual,
  verdictCellClasses,
  type HeatmapFieldState,
  type InlineCalcOptions,
  type SpreadModeOption,
} from "./evaluatorUtils";

interface InlineCalcDrawerProps {
  teamSlot: number;
  teamMon: PokemonSet;
  threatMon: PokemonSet;
  regulationId: RegulationId;
  initialField: HeatmapFieldState;
  onApplySp: (slotIndex: number, nextSps: StatLine) => void;
  onClose: () => void;
}

const WEATHER_VALUES: readonly CalcWeather[] = ["", "Sun", "Rain", "Sand", "Snow"];
const TERRAIN_VALUES: readonly CalcTerrain[] = ["", "Electric", "Grassy", "Misty", "Psychic"];
const BOOST_STATS: readonly Exclude<StatKey, "hp">[] = ["atk", "def", "spa", "spd", "spe"];
const STAGE_RANGE = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6] as const;

export default function InlineCalcDrawer({
  teamSlot,
  teamMon,
  threatMon,
  regulationId,
  initialField,
  onApplySp,
  onClose,
}: InlineCalcDrawerProps) {
  const [options, setOptions] = useState<InlineCalcOptions>(() =>
    createInitialInlineCalcOptions(initialField),
  );
  const [draftSps, setDraftSps] = useState<StatLine>(() => ({ ...teamMon.sps }));

  // Sync draft SPs when switching to a different cell/slot or when teamMon changes externally.
  useEffect(() => {
    setDraftSps({ ...teamMon.sps });
  }, [
    teamSlot,
    teamMon.speciesId,
    teamMon.sps.hp,
    teamMon.sps.atk,
    teamMon.sps.def,
    teamMon.sps.spa,
    teamMon.sps.spd,
    teamMon.sps.spe,
  ]);

  // Reset calc toggles to match heatmap field when opening a new cell.
  useEffect(() => {
    setOptions(createInitialInlineCalcOptions(initialField));
  }, [teamSlot, teamMon.speciesId, threatMon.speciesId, initialField]);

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

  const breakdown = useMemo(
    () => computeMatchupBreakdown(teamMon, threatMon, draftSps, options, regulationId),
    [teamMon, threatMon, draftSps, options, regulationId],
  );

  const spTotal = totalSp(draftSps);
  const spRemaining = CHAMPIONS_MAX_TOTAL_SP - spTotal;
  const spDirty = !spsEqual(draftSps, teamMon.sps);
  const spValid = isValidChampionsSpread(draftSps);
  const canApplySp = spDirty && spValid;
  const verdictStyle = verdictCellClasses(breakdown.verdict);
  const survive = surviveMeta(breakdown.surviveVerdict);
  const speedArrow = speedArrowMeta(breakdown.speedRelation);

  function updateStatSp(stat: StatKey, nextValue: number) {
    setDraftSps((prev) => clampStatSpWithBudget(prev, stat, nextValue));
  }

  function updateBoost(
    side: "userBoosts" | "threatBoosts",
    stat: Exclude<StatKey, "hp">,
    value: number,
  ) {
    setOptions((prev) => {
      const next: StatBoosts = { ...prev[side] };
      if (value === 0) {
        delete next[stat];
      } else {
        next[stat] = value;
      }
      return { ...prev, [side]: next };
    });
  }

  function resetStages() {
    setOptions((prev) => ({
      ...prev,
      userBoosts: {},
      threatBoosts: {},
    }));
  }

  function handleApplySp() {
    if (!canApplySp) return;
    onApplySp(teamSlot, { ...draftSps });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/75"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${teamMon.species} vs ${threatMon.species} Inline Calculator`}
    >
      <div
        className="flex h-full w-full max-w-3xl flex-col overflow-y-auto border-l border-slate-800 bg-slate-900 p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Sprite
                info={teamMon}
                size={48}
                title={teamMon.species}
                className="shrink-0 rounded-lg bg-slate-800"
              />
              <div className="min-w-0">
                <div className="text-sm font-bold text-sky-200">{teamMon.species}</div>
                <div className="truncate text-[11px] text-slate-400">
                  {[teamMon.item || "No item", teamMon.ability, teamMon.nature || "Neutral"]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </div>
            </div>

            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">vs</span>

            <div className="flex items-center gap-2">
              <Sprite
                info={threatMon}
                size={48}
                title={threatMon.species}
                className="shrink-0 rounded-lg bg-slate-800"
              />
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-100">{threatMon.species}</div>
                <div className="truncate text-[11px] text-slate-400">
                  {[threatMon.item || "No item", threatMon.ability, threatMon.nature || "Neutral"]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
                <div className="font-mono text-[10px] text-slate-500">
                  {formatSpSummaryWithTotal(threatMon.sps)}
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close inline calc drawer"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-5">
          {/* Live Matchup Summary Banner */}
          <div
            data-testid="calc-summary-banner"
            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${verdictStyle.button}`}
          >
            <div className="flex flex-wrap items-center gap-3">
              <span className={`font-bold uppercase tracking-wide ${verdictStyle.badge}`}>
                {verdictStyle.label}
              </span>
              <span className="flex items-center gap-1.5 text-slate-200">
                <span className={`h-2 w-2 rounded-full ${survive.dotClass}`} />
                {survive.label}
              </span>
              <span className="font-mono text-slate-200">
                <span className={`font-bold ${speedArrow.className}`}>{speedArrow.arrow}</span>{" "}
                {breakdown.userEffectiveSpeed} Spe vs {breakdown.threatEffectiveSpeed} Spe
                {options.trickRoom ? " (TR)" : ""}
              </span>
            </div>
            <div className="font-mono text-[11px] text-slate-200">
              Best: {breakdown.bestUserMove.move} ({breakdown.bestUserMove.minPercent.toFixed(1)}–
              {breakdown.bestUserMove.maxPercent.toFixed(1)}%)
            </div>
          </div>

          {/* Interactive Field & Condition Toggles */}
          <section
            aria-label="Calc condition toggles"
            className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs"
          >
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-slate-400">
                Weather
                <select
                  aria-label="Calc Weather"
                  value={options.weather}
                  onChange={(e) =>
                    setOptions((prev) => ({ ...prev, weather: e.target.value as CalcWeather }))
                  }
                  className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  {WEATHER_VALUES.map((w) => (
                    <option key={w || "none"} value={w}>
                      {w || "None"}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1.5 text-slate-400">
                Terrain
                <select
                  aria-label="Calc Terrain"
                  value={options.terrain}
                  onChange={(e) =>
                    setOptions((prev) => ({ ...prev, terrain: e.target.value as CalcTerrain }))
                  }
                  className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  {TERRAIN_VALUES.map((t) => (
                    <option key={t || "none"} value={t}>
                      {t || "None"}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1.5 text-slate-400">
                Target
                <select
                  aria-label="Spread or single target"
                  value={options.spreadMode}
                  onChange={(e) =>
                    setOptions((prev) => ({
                      ...prev,
                      spreadMode: e.target.value as SpreadModeOption,
                    }))
                  }
                  className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  <option value="auto">Auto</option>
                  <option value="spread">Spread (0.75×)</option>
                  <option value="single">Single-target (1×)</option>
                </select>
              </label>

              <button
                type="button"
                aria-pressed={options.tailwindOurs}
                onClick={() =>
                  setOptions((prev) => ({ ...prev, tailwindOurs: !prev.tailwindOurs }))
                }
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-medium transition ${
                  options.tailwindOurs
                    ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-100"
                    : "border-slate-700 bg-slate-900 text-slate-300"
                }`}
              >
                <Wind className="h-3 w-3" />
                TW (ours)
              </button>
              <button
                type="button"
                aria-pressed={options.tailwindTheirs}
                onClick={() =>
                  setOptions((prev) => ({ ...prev, tailwindTheirs: !prev.tailwindTheirs }))
                }
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-medium transition ${
                  options.tailwindTheirs
                    ? "border-rose-500/60 bg-rose-500/20 text-rose-100"
                    : "border-slate-700 bg-slate-900 text-slate-300"
                }`}
              >
                <Wind className="h-3 w-3" />
                TW (theirs)
              </button>
              <button
                type="button"
                aria-pressed={options.trickRoom}
                onClick={() => setOptions((prev) => ({ ...prev, trickRoom: !prev.trickRoom }))}
                className={`rounded-md border px-2 py-1 font-medium transition ${
                  options.trickRoom
                    ? "border-fuchsia-500/60 bg-fuchsia-500/20 text-fuchsia-100"
                    : "border-slate-700 bg-slate-900 text-slate-300"
                }`}
              >
                Trick Room
              </button>
            </div>

            {/* Attack / Defense modifiers */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 rounded-lg border border-slate-800/80 bg-slate-900/60 p-2.5">
                <div className="text-[11px] font-semibold text-sky-300">
                  {teamMon.species} (Yours)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <ToggleChip
                    active={options.isHelpingHand}
                    onClick={() =>
                      setOptions((prev) => ({ ...prev, isHelpingHand: !prev.isHelpingHand }))
                    }
                    label="Helping Hand"
                    icon={<Sparkles className="h-3 w-3" />}
                    activeClass="border-yellow-500/60 bg-yellow-500/20 text-yellow-100"
                  />
                  <ToggleChip
                    active={options.userCrit}
                    onClick={() => setOptions((prev) => ({ ...prev, userCrit: !prev.userCrit }))}
                    label="Crit"
                    activeClass="border-rose-500/60 bg-rose-500/20 text-rose-100"
                  />
                  <ToggleChip
                    active={options.userBurned}
                    onClick={() =>
                      setOptions((prev) => ({ ...prev, userBurned: !prev.userBurned }))
                    }
                    label="Burn"
                    icon={<Flame className="h-3 w-3" />}
                    activeClass="border-orange-500/60 bg-orange-500/20 text-orange-100"
                  />
                  <ToggleChip
                    active={options.userReflect}
                    onClick={() =>
                      setOptions((prev) => ({ ...prev, userReflect: !prev.userReflect }))
                    }
                    label="Our Reflect"
                    icon={<Shield className="h-3 w-3" />}
                    activeClass="border-indigo-500/60 bg-indigo-500/20 text-indigo-100"
                  />
                  <ToggleChip
                    active={options.userLightScreen}
                    onClick={() =>
                      setOptions((prev) => ({ ...prev, userLightScreen: !prev.userLightScreen }))
                    }
                    label="Our L. Screen"
                    icon={<Shield className="h-3 w-3" />}
                    activeClass="border-purple-500/60 bg-purple-500/20 text-purple-100"
                  />
                  <ToggleChip
                    active={options.userAuroraVeil}
                    onClick={() =>
                      setOptions((prev) => ({ ...prev, userAuroraVeil: !prev.userAuroraVeil }))
                    }
                    label="Our Veil"
                    activeClass="border-cyan-500/60 bg-cyan-500/20 text-cyan-100"
                  />
                  <ToggleChip
                    active={options.userFriendGuard}
                    onClick={() =>
                      setOptions((prev) => ({ ...prev, userFriendGuard: !prev.userFriendGuard }))
                    }
                    label="Friend Guard"
                    activeClass="border-teal-500/60 bg-teal-500/20 text-teal-100"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {BOOST_STATS.map((stat) => (
                    <label
                      key={`user-boost-${stat}`}
                      className="flex items-center gap-1 text-[10px] text-slate-400"
                    >
                      {STAT_LABELS[stat]}
                      <select
                        aria-label={`Your ${STAT_LABELS[stat]} stage`}
                        value={options.userBoosts[stat] ?? 0}
                        onChange={(e) => updateBoost("userBoosts", stat, Number(e.target.value))}
                        className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5 font-mono text-[10px] text-slate-100"
                      >
                        {STAGE_RANGE.map((s) => (
                          <option key={s} value={s}>
                            {s > 0 ? `+${s}` : s}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => updateBoost("userBoosts", "atk", -1)}
                    className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-slate-500"
                  >
                    Intimidate (-1 Atk)
                  </button>
                  <button
                    type="button"
                    onClick={() => updateBoost("userBoosts", "atk", 2)}
                    className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-slate-500"
                  >
                    SD (+2 Atk)
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 rounded-lg border border-slate-800/80 bg-slate-900/60 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-rose-300">
                    {threatMon.species} (Threat)
                  </span>
                  <button
                    type="button"
                    onClick={resetStages}
                    className="text-[10px] text-slate-400 hover:text-slate-200"
                  >
                    Reset stages
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <ToggleChip
                    active={options.threatCrit}
                    onClick={() =>
                      setOptions((prev) => ({ ...prev, threatCrit: !prev.threatCrit }))
                    }
                    label="Threat Crit"
                    activeClass="border-rose-500/60 bg-rose-500/20 text-rose-100"
                  />
                  <ToggleChip
                    active={options.threatBurned}
                    onClick={() =>
                      setOptions((prev) => ({ ...prev, threatBurned: !prev.threatBurned }))
                    }
                    label="Threat Burn"
                    icon={<Flame className="h-3 w-3" />}
                    activeClass="border-orange-500/60 bg-orange-500/20 text-orange-100"
                  />
                  <ToggleChip
                    active={options.threatReflect}
                    onClick={() =>
                      setOptions((prev) => ({ ...prev, threatReflect: !prev.threatReflect }))
                    }
                    label="Reflect"
                    icon={<Shield className="h-3 w-3" />}
                    activeClass="border-indigo-500/60 bg-indigo-500/20 text-indigo-100"
                  />
                  <ToggleChip
                    active={options.threatLightScreen}
                    onClick={() =>
                      setOptions((prev) => ({
                        ...prev,
                        threatLightScreen: !prev.threatLightScreen,
                      }))
                    }
                    label="Light Screen"
                    icon={<Shield className="h-3 w-3" />}
                    activeClass="border-purple-500/60 bg-purple-500/20 text-purple-100"
                  />
                  <ToggleChip
                    active={options.threatAuroraVeil}
                    onClick={() =>
                      setOptions((prev) => ({
                        ...prev,
                        threatAuroraVeil: !prev.threatAuroraVeil,
                      }))
                    }
                    label="Aurora Veil"
                    activeClass="border-cyan-500/60 bg-cyan-500/20 text-cyan-100"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {BOOST_STATS.map((stat) => (
                    <label
                      key={`threat-boost-${stat}`}
                      className="flex items-center gap-1 text-[10px] text-slate-400"
                    >
                      {STAT_LABELS[stat]}
                      <select
                        aria-label={`Threat ${STAT_LABELS[stat]} stage`}
                        value={options.threatBoosts[stat] ?? 0}
                        onChange={(e) => updateBoost("threatBoosts", stat, Number(e.target.value))}
                        className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5 font-mono text-[10px] text-slate-100"
                      >
                        {STAGE_RANGE.map((s) => (
                          <option key={s} value={s}>
                            {s > 0 ? `+${s}` : s}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => updateBoost("threatBoosts", "atk", -1)}
                    className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-slate-500"
                  >
                    Intimidate (-1 Atk)
                  </button>
                  <button
                    type="button"
                    onClick={() => updateBoost("threatBoosts", "atk", 2)}
                    className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-slate-500"
                  >
                    SD (+2 Atk)
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Move Breakdowns */}
          <div className="grid gap-4 lg:grid-cols-2">
            <MoveBreakdownSection
              title={`${teamMon.species} → ${threatMon.species}`}
              subtitle="Your Attack"
              accentClass="text-sky-300"
              moves={breakdown.userMoves}
              testId="user-moves-breakdown"
            />
            <MoveBreakdownSection
              title={`${threatMon.species} → ${teamMon.species}`}
              subtitle="Return Fire"
              accentClass="text-rose-300"
              moves={breakdown.threatMoves}
              testId="threat-moves-breakdown"
            />
          </div>

          {/* Live SP Breakpoint Tweaker */}
          <section
            aria-label="Live SP Breakpoint Tweaker"
            className="space-y-3 rounded-xl border border-sky-500/30 bg-slate-950/80 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-sky-200">
                  <Swords className="h-4 w-4 text-sky-400" />
                  Live SP Breakpoint Tweaker · {teamMon.species}
                </h3>
                <p className="text-[11px] text-slate-400">
                  Tune native Champions SPs (0–{CHAMPIONS_MAX_STAT_SP} per stat, max{" "}
                  {CHAMPIONS_MAX_TOTAL_SP} total) to test survival and KO breakpoints live.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span
                  data-testid="drawer-sp-budget"
                  className={`rounded-full border px-2.5 py-0.5 font-mono font-semibold ${
                    spRemaining < 0
                      ? "border-rose-500/50 bg-rose-500/15 text-rose-200"
                      : spRemaining === 0
                        ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200"
                        : "border-sky-500/40 bg-sky-500/15 text-sky-200"
                  }`}
                >
                  {spTotal}/{CHAMPIONS_MAX_TOTAL_SP} SP ({spRemaining >= 0 ? `${spRemaining} left` : `${Math.abs(spRemaining)} over`})
                </span>
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              {STAT_KEYS.map((stat) => {
                const value = draftSps[stat];
                const original = teamMon.sps[stat];
                const changed = value !== original;
                const maxAllowed = getMaxAllowedSpForStat(draftSps, stat);
                const statVal = breakdown.userStats?.[stat];

                return (
                  <div
                    key={stat}
                    className={`space-y-1 rounded-lg border px-3 py-2 text-xs ${
                      changed
                        ? "border-sky-500/40 bg-sky-500/10"
                        : "border-slate-800 bg-slate-900/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-200">
                        {STAT_LABELS[stat]}
                        {statVal !== undefined && (
                          <span className="ml-1.5 font-mono text-[11px] font-normal text-sky-300">
                            Lv.50: {statVal}
                          </span>
                        )}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Decrease ${STAT_LABELS[stat]} SP`}
                          disabled={value <= 0}
                          onClick={() => updateStatSp(stat, value - 1)}
                          className="rounded border border-slate-700 bg-slate-950 p-0.5 text-slate-300 hover:border-slate-500 disabled:opacity-40"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <input
                          type="number"
                          aria-label={`${STAT_LABELS[stat]} SP`}
                          min={0}
                          max={CHAMPIONS_MAX_STAT_SP}
                          value={value}
                          onChange={(e) => updateStatSp(stat, Number(e.target.value))}
                          className="w-12 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-center font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          aria-label={`Increase ${STAT_LABELS[stat]} SP`}
                          disabled={value >= maxAllowed}
                          onClick={() => updateStatSp(stat, value + 1)}
                          className="rounded border border-slate-700 bg-slate-950 p-0.5 text-slate-300 hover:border-slate-500 disabled:opacity-40"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      aria-label={`${STAT_LABELS[stat]} SP slider`}
                      min={0}
                      max={CHAMPIONS_MAX_STAT_SP}
                      value={value}
                      onChange={(e) => updateStatSp(stat, Number(e.target.value))}
                      className="h-1.5 w-full cursor-pointer accent-sky-400"
                    />
                    {changed && (
                      <div className="text-[10px] font-mono text-sky-300">
                        was {original} SP ({value - original > 0 ? `+${value - original}` : value - original})
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="text-[11px] text-rose-300">
                {!spValid && (
                  <span data-testid="drawer-sp-invalid-warning">
                    Reduce total SP to {CHAMPIONS_MAX_TOTAL_SP} or fewer (0–{CHAMPIONS_MAX_STAT_SP}{" "}
                    per stat) to apply.
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!spDirty}
                  onClick={() => setDraftSps({ ...teamMon.sps })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-500 disabled:opacity-40"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset SP
                </button>
                <button
                  type="button"
                  disabled={!canApplySp}
                  title={
                    !spValid
                      ? `Spread exceeds Champions SP rules (0–${CHAMPIONS_MAX_STAT_SP} per stat, max ${CHAMPIONS_MAX_TOTAL_SP} total)`
                      : undefined
                  }
                  onClick={handleApplySp}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/60 bg-emerald-500/20 px-4 py-1.5 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/30 disabled:opacity-40"
                >
                  Apply SP to Team
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function ToggleChip({
  active,
  onClick,
  label,
  icon,
  activeClass,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  icon?: React.ReactNode;
  activeClass: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
        active
          ? activeClass
          : "border-slate-700 bg-slate-950 text-slate-400 hover:border-slate-500 hover:text-slate-200"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function MoveBreakdownSection({
  title,
  subtitle,
  accentClass,
  moves,
  testId,
}: {
  title: string;
  subtitle: string;
  accentClass: string;
  moves: readonly DamageCalcResult[];
  testId: string;
}) {
  return (
    <section
      data-testid={testId}
      className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5"
    >
      <div className="border-b border-slate-800 pb-2">
        <div className={`text-[10px] font-semibold uppercase tracking-wide ${accentClass}`}>
          {subtitle}
        </div>
        <h3 className="text-xs font-bold text-slate-100">{title}</h3>
      </div>

      {moves.length === 0 ? (
        <p className="text-xs text-slate-500">No moves configured.</p>
      ) : (
        <div className="space-y-2">
          {moves.map((res, idx) => {
            const koBadge = formatKoBadge(res.koChance);
            const effBadge = formatEffectivenessBadge(res.effectiveness);
            return (
              <div
                key={`${res.move}-${idx}`}
                className="space-y-1 rounded-lg border border-slate-800 bg-slate-900/70 p-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-slate-100">{res.move}</span>
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                        TYPE_BADGE_CLASSES[res.moveType] ??
                        "border-slate-700 bg-slate-800 text-slate-300"
                      }`}
                    >
                      {res.moveType}
                    </span>
                    {res.category !== "Status" && effBadge && (
                      <span
                        className={`rounded border px-1 py-0.5 text-[10px] font-semibold ${effBadge.className}`}
                      >
                        {effBadge.label}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-bold text-slate-100">
                      {res.category === "Status"
                        ? "Status"
                        : `${res.minPercent.toFixed(1)}–${res.maxPercent.toFixed(1)}%`}
                    </span>
                    {res.category !== "Status" && (
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${koBadge.className}`}
                      >
                        {koBadge.label}
                      </span>
                    )}
                  </div>
                </div>

                {res.category !== "Status" && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
                      <span>{res.koChance.text}</span>
                      <span className="font-mono text-[10px] text-slate-500">
                        {res.minDamage}–{res.maxDamage} / {res.defenderHp} HP
                      </span>
                    </div>
                    <div className="break-words font-mono text-[10px] text-slate-500">
                      16 rolls: {formatRollRange(res.rolls)}
                    </div>
                  </>
                )}

                <div className="break-words text-[10px] text-slate-400">{res.desc}</div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
