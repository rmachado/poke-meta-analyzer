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
} from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "../../lib/utils";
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
import ItemSprite from "../ItemSprite";
import Sprite from "../Sprite";
import {
  Badge,
  Button,
  Input,
  NativeSelect,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "../ui";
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

  useEffect(() => {
    setOptions(createInitialInlineCalcOptions(initialField));
  }, [teamSlot, teamMon.speciesId, threatMon.speciesId, initialField]);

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
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        aria-label={`${teamMon.species} vs ${threatMon.species} Inline Calculator`}
        closeLabel="Close inline calc drawer"
        className="w-full sm:max-w-3xl"
      >
        <SheetHeader className="pb-4">
          <SheetTitle className="sr-only">
            {teamMon.species} vs {threatMon.species} Inline Calculator
          </SheetTitle>
          <div className="flex min-w-0 flex-wrap items-center gap-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-muted/60">
                <Sprite info={teamMon} size={48} title={teamMon.species} />
              </div>
              <div className="min-w-0">
                <div className="text-base font-bold text-sky-200">{teamMon.species}</div>
                <div className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                  {teamMon.item && <ItemSprite name={teamMon.item} size={15} />}
                  <span className="truncate">
                    {[teamMon.item || "No item", teamMon.ability, teamMon.nature || "Neutral"]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </div>
              </div>
            </div>

            <span className="rounded-full border border-border bg-background/70 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              vs
            </span>

            <div className="flex items-center gap-2.5">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-muted/60">
                <Sprite info={threatMon} size={48} title={threatMon.species} />
              </div>
              <div className="min-w-0">
                <div className="text-base font-bold text-foreground">{threatMon.species}</div>
                <div className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                  {threatMon.item && <ItemSprite name={threatMon.item} size={15} />}
                  <span className="truncate">
                    {[threatMon.item || "No item", threatMon.ability, threatMon.nature || "Neutral"]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatSpSummaryWithTotal(threatMon.sps)}
                </div>
              </div>
            </div>
          </div>
        </SheetHeader>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Live Matchup Summary Banner */}
          <div
            data-testid="calc-summary-banner"
            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${verdictStyle.button}`}
          >
            <div className="flex flex-wrap items-center gap-3">
              <span className={`text-sm font-bold uppercase tracking-wide ${verdictStyle.badge}`}>
                {verdictStyle.label}
              </span>
              <span className="flex items-center gap-1.5 font-medium text-foreground">
                <span className={`h-2.5 w-2.5 rounded-full ${survive.dotClass}`} />
                {survive.label}
              </span>
              <span className="font-mono text-foreground tabular-nums">
                <span className={`font-bold ${speedArrow.className}`}>{speedArrow.arrow}</span>{" "}
                {breakdown.userEffectiveSpeed} Spe vs {breakdown.threatEffectiveSpeed} Spe
                {options.trickRoom ? " (TR)" : ""}
              </span>
            </div>
            <div className="font-mono text-xs text-foreground/95 tabular-nums">
              Best: {breakdown.bestUserMove.move} ({breakdown.bestUserMove.minPercent.toFixed(1)}–
              {breakdown.bestUserMove.maxPercent.toFixed(1)}%)
            </div>
          </div>

          {/* Interactive Field & Condition Toggles */}
          <section
            aria-label="Calc condition toggles"
            className="surface-inset space-y-3.5 p-4 text-xs"
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="flex items-center gap-1.5 font-medium text-muted-foreground">
                Weather
                <NativeSelect
                  aria-label="Calc Weather"
                  value={options.weather}
                  onChange={(e) =>
                    setOptions((prev) => ({ ...prev, weather: e.target.value as CalcWeather }))
                  }
                  className="h-9 text-xs"
                  wrapperClassName="w-28"
                >
                  {WEATHER_VALUES.map((w) => (
                    <option key={w || "none"} value={w}>
                      {w || "None"}
                    </option>
                  ))}
                </NativeSelect>
              </label>

              <label className="flex items-center gap-1.5 font-medium text-muted-foreground">
                Terrain
                <NativeSelect
                  aria-label="Calc Terrain"
                  value={options.terrain}
                  onChange={(e) =>
                    setOptions((prev) => ({ ...prev, terrain: e.target.value as CalcTerrain }))
                  }
                  className="h-9 text-xs"
                  wrapperClassName="w-32"
                >
                  {TERRAIN_VALUES.map((t) => (
                    <option key={t || "none"} value={t}>
                      {t || "None"}
                    </option>
                  ))}
                </NativeSelect>
              </label>

              <label className="flex items-center gap-1.5 font-medium text-muted-foreground">
                Target
                <NativeSelect
                  aria-label="Spread or single target"
                  value={options.spreadMode}
                  onChange={(e) =>
                    setOptions((prev) => ({
                      ...prev,
                      spreadMode: e.target.value as SpreadModeOption,
                    }))
                  }
                  className="h-9 text-xs"
                  wrapperClassName="w-40"
                >
                  <option value="auto">Auto</option>
                  <option value="spread">Spread (0.75×)</option>
                  <option value="single">Single-target (1×)</option>
                </NativeSelect>
              </label>

              <Button
                type="button"
                size="xs"
                variant={options.tailwindOurs ? "success-soft" : "outline"}
                aria-pressed={options.tailwindOurs}
                onClick={() =>
                  setOptions((prev) => ({ ...prev, tailwindOurs: !prev.tailwindOurs }))
                }
              >
                <Wind className="h-3.5 w-3.5" />
                TW (ours)
              </Button>
              <Button
                type="button"
                size="xs"
                variant={options.tailwindTheirs ? "destructive-soft" : "outline"}
                aria-pressed={options.tailwindTheirs}
                onClick={() =>
                  setOptions((prev) => ({ ...prev, tailwindTheirs: !prev.tailwindTheirs }))
                }
              >
                <Wind className="h-3.5 w-3.5" />
                TW (theirs)
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                aria-pressed={options.trickRoom}
                onClick={() => setOptions((prev) => ({ ...prev, trickRoom: !prev.trickRoom }))}
                className={
                  options.trickRoom
                    ? "border-fuchsia-500/60 bg-fuchsia-500/20 text-fuchsia-100"
                    : undefined
                }
              >
                Trick Room
              </Button>
            </div>

            {/* Attack / Defense modifiers */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2.5 rounded-xl border border-border/80 bg-card/65 p-3">
                <div className="text-xs font-bold text-sky-300">
                  {teamMon.species} (Yours)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <ToggleChip
                    active={options.isHelpingHand}
                    onClick={() =>
                      setOptions((prev) => ({ ...prev, isHelpingHand: !prev.isHelpingHand }))
                    }
                    label="Helping Hand"
                    icon={<Sparkles className="h-3.5 w-3.5" />}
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
                    icon={<Flame className="h-3.5 w-3.5" />}
                    activeClass="border-orange-500/60 bg-orange-500/20 text-orange-100"
                  />
                  <ToggleChip
                    active={options.userReflect}
                    onClick={() =>
                      setOptions((prev) => ({ ...prev, userReflect: !prev.userReflect }))
                    }
                    label="Our Reflect"
                    icon={<Shield className="h-3.5 w-3.5" />}
                    activeClass="border-indigo-500/60 bg-indigo-500/20 text-indigo-100"
                  />
                  <ToggleChip
                    active={options.userLightScreen}
                    onClick={() =>
                      setOptions((prev) => ({ ...prev, userLightScreen: !prev.userLightScreen }))
                    }
                    label="Our L. Screen"
                    icon={<Shield className="h-3.5 w-3.5" />}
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
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {BOOST_STATS.map((stat) => (
                    <label
                      key={`user-boost-${stat}`}
                      className="flex items-center gap-1 text-[11px] text-muted-foreground"
                    >
                      {STAT_LABELS[stat]}
                      <NativeSelect
                        aria-label={`Your ${STAT_LABELS[stat]} stage`}
                        value={options.userBoosts[stat] ?? 0}
                        onChange={(e) => updateBoost("userBoosts", stat, Number(e.target.value))}
                        className="h-8 pl-2 pr-6 font-mono text-xs"
                        wrapperClassName="w-16"
                      >
                        {STAGE_RANGE.map((s) => (
                          <option key={s} value={s}>
                            {s > 0 ? `+${s}` : s}
                          </option>
                        ))}
                      </NativeSelect>
                    </label>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    className="h-7 px-2 text-[11px]"
                    onClick={() => updateBoost("userBoosts", "atk", -1)}
                  >
                    Intimidate (-1 Atk)
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    className="h-7 px-2 text-[11px]"
                    onClick={() => updateBoost("userBoosts", "atk", 2)}
                  >
                    SD (+2 Atk)
                  </Button>
                </div>
              </div>

              <div className="space-y-2.5 rounded-xl border border-border/80 bg-card/65 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-rose-300">
                    {threatMon.species} (Threat)
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={resetStages}
                    className="h-7 px-2 text-[11px]"
                  >
                    Reset stages
                  </Button>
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
                    icon={<Flame className="h-3.5 w-3.5" />}
                    activeClass="border-orange-500/60 bg-orange-500/20 text-orange-100"
                  />
                  <ToggleChip
                    active={options.threatReflect}
                    onClick={() =>
                      setOptions((prev) => ({ ...prev, threatReflect: !prev.threatReflect }))
                    }
                    label="Reflect"
                    icon={<Shield className="h-3.5 w-3.5" />}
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
                    icon={<Shield className="h-3.5 w-3.5" />}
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
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {BOOST_STATS.map((stat) => (
                    <label
                      key={`threat-boost-${stat}`}
                      className="flex items-center gap-1 text-[11px] text-muted-foreground"
                    >
                      {STAT_LABELS[stat]}
                      <NativeSelect
                        aria-label={`Threat ${STAT_LABELS[stat]} stage`}
                        value={options.threatBoosts[stat] ?? 0}
                        onChange={(e) => updateBoost("threatBoosts", stat, Number(e.target.value))}
                        className="h-8 pl-2 pr-6 font-mono text-xs"
                        wrapperClassName="w-16"
                      >
                        {STAGE_RANGE.map((s) => (
                          <option key={s} value={s}>
                            {s > 0 ? `+${s}` : s}
                          </option>
                        ))}
                      </NativeSelect>
                    </label>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    className="h-7 px-2 text-[11px]"
                    onClick={() => updateBoost("threatBoosts", "atk", -1)}
                  >
                    Intimidate (-1 Atk)
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    className="h-7 px-2 text-[11px]"
                    onClick={() => updateBoost("threatBoosts", "atk", 2)}
                  >
                    SD (+2 Atk)
                  </Button>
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
            className="space-y-3.5 rounded-2xl border border-primary/35 bg-background/70 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-sky-200">
                  <Swords className="h-4 w-4 text-primary" />
                  Live SP Breakpoint Tweaker · {teamMon.species}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Tune native Champions SPs (0–{CHAMPIONS_MAX_STAT_SP} per stat, max{" "}
                  {CHAMPIONS_MAX_TOTAL_SP} total) to test survival and KO breakpoints live.
                </p>
              </div>
              <Badge
                data-testid="drawer-sp-budget"
                variant={spRemaining < 0 ? "destructive" : spRemaining === 0 ? "success" : "default"}
                className="font-mono text-xs tabular-nums py-1 px-3"
              >
                {spTotal}/{CHAMPIONS_MAX_TOTAL_SP} SP (
                {spRemaining >= 0 ? `${spRemaining} left` : `${Math.abs(spRemaining)} over`})
              </Badge>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {STAT_KEYS.map((stat) => {
                const value = draftSps[stat];
                const original = teamMon.sps[stat];
                const changed = value !== original;
                const maxAllowed = getMaxAllowedSpForStat(draftSps, stat);
                const statVal = breakdown.userStats?.[stat];

                return (
                  <div
                    key={stat}
                    className={cn(
                      "space-y-2 rounded-xl border px-3.5 py-2.5 text-xs",
                      changed
                        ? "border-primary/45 bg-primary/10"
                        : "border-border/80 bg-card/65",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        {STAT_LABELS[stat]}
                        {statVal !== undefined && (
                          <span className="ml-1.5 font-mono text-xs font-normal text-sky-300 tabular-nums">
                            Lv.50: {statVal}
                          </span>
                        )}
                      </span>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-sm"
                          aria-label={`Decrease ${STAT_LABELS[stat]} SP`}
                          disabled={value <= 0}
                          onClick={() => updateStatSp(stat, value - 1)}
                          className="h-8 w-8"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </Button>
                        <Input
                          type="number"
                          aria-label={`${STAT_LABELS[stat]} SP`}
                          min={0}
                          max={CHAMPIONS_MAX_STAT_SP}
                          value={value}
                          onChange={(e) => updateStatSp(stat, Number(e.target.value))}
                          className="h-8 w-14 px-1.5 text-center font-mono text-xs tabular-nums"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-sm"
                          aria-label={`Increase ${STAT_LABELS[stat]} SP`}
                          disabled={value >= maxAllowed}
                          onClick={() => updateStatSp(stat, value + 1)}
                          className="h-8 w-8"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                    <div className="flex h-6 items-center">
                      <input
                        type="range"
                        aria-label={`${STAT_LABELS[stat]} SP slider`}
                        min={0}
                        max={CHAMPIONS_MAX_STAT_SP}
                        value={value}
                        onChange={(e) => updateStatSp(stat, Number(e.target.value))}
                        style={
                          {
                            "--slider-fill": `${(Math.max(0, Math.min(CHAMPIONS_MAX_STAT_SP, value)) / CHAMPIONS_MAX_STAT_SP) * 100}%`,
                          } as CSSProperties
                        }
                        className="pma-slider w-full"
                      />
                    </div>
                    {changed && (
                      <div className="font-mono text-[11px] text-sky-300 tabular-nums">
                        was {original} SP ({value - original > 0 ? `+${value - original}` : value - original})
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="text-xs text-rose-300">
                {!spValid && (
                  <span data-testid="drawer-sp-invalid-warning">
                    Reduce total SP to {CHAMPIONS_MAX_TOTAL_SP} or fewer (0–{CHAMPIONS_MAX_STAT_SP}{" "}
                    per stat) to apply.
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!spDirty}
                  onClick={() => setDraftSps({ ...teamMon.sps })}
                >
                  <RotateCcw className="h-4 w-4" />
                  Reset SP
                </Button>
                <Button
                  type="button"
                  variant="success-soft"
                  size="sm"
                  disabled={!canApplySp}
                  title={
                    !spValid
                      ? `Spread exceeds Champions SP rules (0–${CHAMPIONS_MAX_STAT_SP} per stat, max ${CHAMPIONS_MAX_TOTAL_SP} total)`
                      : undefined
                  }
                  onClick={handleApplySp}
                >
                  Apply SP to Team
                </Button>
              </div>
            </div>
          </section>
        </div>
      </SheetContent>
    </Sheet>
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
  icon?: ReactNode;
  activeClass: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? activeClass
          : "border-border bg-background/70 text-muted-foreground hover:border-slate-500 hover:text-foreground",
      )}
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
    <section data-testid={testId} className="surface-inset space-y-2.5 p-4">
      <div className="border-b border-border/75 pb-2">
        <div className={cn("text-[11px] font-semibold uppercase tracking-wider", accentClass)}>
          {subtitle}
        </div>
        <h3 className="text-sm font-bold text-foreground">{title}</h3>
      </div>

      {moves.length === 0 ? (
        <p className="text-xs text-muted-foreground">No moves configured.</p>
      ) : (
        <div className="max-h-[380px] space-y-2 overflow-y-auto pr-1">
          {moves.map((res, idx) => {
            const koBadge = formatKoBadge(res.koChance);
            const effBadge = formatEffectivenessBadge(res.effectiveness);
            return (
              <div
                key={`${res.move}-${idx}`}
                className="space-y-1.5 rounded-xl border border-border/80 bg-card/75 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-semibold text-foreground">{res.move}</span>
                    <span
                      className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                        TYPE_BADGE_CLASSES[res.moveType] ??
                        "border-border bg-secondary text-secondary-foreground"
                      }`}
                    >
                      {res.moveType}
                    </span>
                    {res.category !== "Status" && effBadge && (
                      <span
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${effBadge.className}`}
                      >
                        {effBadge.label}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-bold text-foreground tabular-nums">
                      {res.category === "Status"
                        ? "Status"
                        : `${res.minPercent.toFixed(1)}–${res.maxPercent.toFixed(1)}%`}
                    </span>
                    {res.category !== "Status" && (
                      <span
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${koBadge.className}`}
                      >
                        {koBadge.label}
                      </span>
                    )}
                  </div>
                </div>

                {res.category !== "Status" && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-foreground/85">
                      <span>{res.koChance.text}</span>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {res.minDamage}–{res.maxDamage} / {res.defenderHp} HP
                      </span>
                    </div>
                    <div className="break-words font-mono text-[11px] text-muted-foreground tabular-nums">
                      16 rolls: {formatRollRange(res.rolls)}
                    </div>
                  </>
                )}

                <div className="break-words text-[11px] text-muted-foreground">{res.desc}</div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
