import { CloudRain, CloudSnow, Grid3X3, Shield, Sparkles, Sun, Wind } from "lucide-react";
import type {
  CalcWeather,
  MatchupCell,
  MatchupMatrix,
  MetaThreat,
  PokemonSet,
  RegulationId,
} from "../../types";
import { surviveMeta } from "../meta/metaUtils";
import ItemSprite from "../ItemSprite";
import Sprite from "../Sprite";
import { Badge, Button, Card } from "../ui";
import {
  computeCellSpeedRelation,
  deriveDisplayedVerdict,
  formatCellKo,
  isHeatmapFieldNormal,
  speedArrowMeta,
  verdictCellClasses,
  type HeatmapFieldState,
} from "./evaluatorUtils";

interface MatchupHeatmapProps {
  teamPokemon: readonly PokemonSet[];
  threats: readonly MetaThreat[];
  matchupMatrix: MatchupMatrix;
  regulationId: RegulationId;
  field: HeatmapFieldState;
  loading?: boolean;
  onChangeField: (next: HeatmapFieldState) => void;
  onResetField: () => void;
  onSelectCell: (selection: {
    teamSlot: number;
    threatIndex: number;
    cell: MatchupCell;
  }) => void;
}

const WEATHER_OPTIONS: readonly {
  value: Exclude<CalcWeather, "">;
  label: string;
  activeClass: string;
}[] = [
  { value: "Rain", label: "Rain", activeClass: "border-sky-500/60 bg-sky-500/20 text-sky-100" },
  {
    value: "Sun",
    label: "Sun",
    activeClass: "border-orange-500/60 bg-orange-500/20 text-orange-100",
  },
  {
    value: "Sand",
    label: "Sand",
    activeClass: "border-amber-500/60 bg-amber-500/20 text-amber-100",
  },
  {
    value: "Snow",
    label: "Snow",
    activeClass: "border-cyan-500/60 bg-cyan-500/20 text-cyan-100",
  },
];

export default function MatchupHeatmap({
  teamPokemon,
  threats,
  matchupMatrix,
  regulationId,
  field,
  loading = false,
  onChangeField,
  onResetField,
  onSelectCell,
}: MatchupHeatmapProps) {
  const isNormal = isHeatmapFieldNormal(field);

  function toggleWeather(next: Exclude<CalcWeather, "">) {
    onChangeField({
      ...field,
      weather: field.weather === next ? "" : next,
    });
  }

  return (
    <Card
      aria-label="Team vs Meta Matchup Heatmap"
      className="space-y-4 p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className="flex flex-wrap items-center gap-2 text-base font-bold text-foreground">
            <Grid3X3 className="h-4 w-4 text-emerald-400" />
            {threats.length} × {teamPokemon.length} Matchup Heatmap
            {loading && <Badge variant="default">Updating…</Badge>}
          </h3>
          <p className="text-xs text-muted-foreground">
            Meta threats as rows, your {teamPokemon.length} team members as columns. Click any cell
            for the inline calc drawer and live SP tweaker.
          </p>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm border border-emerald-500/50 bg-emerald-500/25" />
            Favored
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm border border-amber-500/50 bg-amber-500/25" />
            Even
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm border border-rose-500/50 bg-rose-500/25" />
            Unfavored
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            Survives
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            Roll
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            OHKO&apos;d
          </span>
          <span className="font-mono text-foreground/80">▲ faster · = tie · ▼ slower</span>
        </div>
      </div>

      {/* Global Field Toggles */}
      <div
        aria-label="Global heatmap field toggles"
        className="surface-inset flex flex-wrap items-center gap-2 p-3"
      >
        <Button
          type="button"
          size="sm"
          variant={isNormal ? "primary-soft" : "outline"}
          aria-pressed={isNormal}
          onClick={onResetField}
        >
          Normal
        </Button>

        <Button
          type="button"
          size="sm"
          variant={field.tailwindOurs ? "success-soft" : "outline"}
          aria-pressed={field.tailwindOurs}
          onClick={() => onChangeField({ ...field, tailwindOurs: !field.tailwindOurs })}
        >
          <Wind className="h-4 w-4" />
          Tailwind (ours)
        </Button>

        <Button
          type="button"
          size="sm"
          variant={field.tailwindTheirs ? "destructive-soft" : "outline"}
          aria-pressed={field.tailwindTheirs}
          onClick={() => onChangeField({ ...field, tailwindTheirs: !field.tailwindTheirs })}
        >
          <Wind className="h-4 w-4" />
          Tailwind (theirs)
        </Button>

        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-pressed={field.trickRoom}
          onClick={() => onChangeField({ ...field, trickRoom: !field.trickRoom })}
          className={
            field.trickRoom
              ? "border-fuchsia-500/60 bg-fuchsia-500/20 text-fuchsia-100 hover:bg-fuchsia-500/25"
              : undefined
          }
        >
          Trick Room
        </Button>

        <span className="mx-0.5 hidden h-6 w-px bg-border sm:inline-block" />

        {WEATHER_OPTIONS.map((opt) => {
          const active = field.weather === opt.value;
          const Icon =
            opt.value === "Rain"
              ? CloudRain
              : opt.value === "Sun"
                ? Sun
                : opt.value === "Snow"
                  ? CloudSnow
                  : Wind;
          return (
            <Button
              key={opt.value}
              type="button"
              size="sm"
              variant="outline"
              aria-pressed={active}
              onClick={() => toggleWeather(opt.value)}
              className={active ? opt.activeClass : undefined}
            >
              <Icon className="h-4 w-4" />
              {opt.label}
            </Button>
          );
        })}

        <span className="mx-0.5 hidden h-6 w-px bg-border sm:inline-block" />

        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-pressed={field.isReflect}
          onClick={() => onChangeField({ ...field, isReflect: !field.isReflect })}
          className={
            field.isReflect
              ? "border-indigo-500/60 bg-indigo-500/20 text-indigo-100 hover:bg-indigo-500/25"
              : undefined
          }
        >
          <Shield className="h-4 w-4" />
          Reflect
        </Button>

        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-pressed={field.isLightScreen}
          onClick={() => onChangeField({ ...field, isLightScreen: !field.isLightScreen })}
          className={
            field.isLightScreen
              ? "border-purple-500/60 bg-purple-500/20 text-purple-100 hover:bg-purple-500/25"
              : undefined
          }
        >
          <Shield className="h-4 w-4" />
          Light Screen
        </Button>

        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-pressed={field.isHelpingHand}
          onClick={() => onChangeField({ ...field, isHelpingHand: !field.isHelpingHand })}
          className={
            field.isHelpingHand
              ? "border-yellow-500/60 bg-yellow-500/20 text-yellow-100 hover:bg-yellow-500/25"
              : undefined
          }
        >
          <Sparkles className="h-4 w-4" />
          Helping Hand
        </Button>
      </div>

      {/* Inverted N x 6 scrollable matrix: Meta threats as rows, your 6 team members as columns */}
      <div className="max-h-[600px] overflow-auto rounded-xl border border-border/80 bg-background/60">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 top-0 z-30 min-w-[190px] border-b border-r border-border bg-card px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Meta Threat
              </th>
              {teamPokemon.map((mon, slot) => (
                <th
                  key={`${mon.speciesId}-${slot}`}
                  className="sticky top-0 z-20 min-w-[126px] border-b border-r border-border/80 bg-card px-3 py-3 text-center align-bottom last:border-r-0"
                >
                  <div className="flex flex-col items-center gap-1.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border/70 bg-muted/70">
                      <Sprite info={mon} size={36} title={mon.species} />
                    </div>
                    <span className="max-w-[110px] truncate text-xs font-bold text-foreground">
                      {mon.species}
                    </span>
                    <span className="inline-flex max-w-[118px] items-center gap-1 truncate text-[11px] font-normal text-muted-foreground">
                      {mon.item && <ItemSprite name={mon.item} size={14} />}
                      <span className="truncate">{mon.item || "No item"}</span>
                    </span>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {threats.map((threat, tIdx) => (
              <tr key={`${threat.pokemon.speciesId}-${tIdx}`}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 border-b border-r border-border bg-card/95 px-4 py-2.5 text-left backdrop-blur"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/60">
                      <Sprite
                        info={threat.pokemon}
                        size={34}
                        title={`${threat.pokemon.species} (${threat.usagePercent.toFixed(1)}%)`}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-foreground">
                        {threat.pokemon.species}
                      </div>
                      <div className="font-mono text-[11px] font-normal text-muted-foreground tabular-nums">
                        {threat.usagePercent.toFixed(1)}% usage
                      </div>
                    </div>
                  </div>
                </th>
                {teamPokemon.map((mon, slot) => {
                  const cell = matchupMatrix.cells[slot]?.[tIdx];
                  if (!cell) {
                    return (
                      <td
                        key={`${tIdx}-${slot}`}
                        className="border-b border-r border-border/60 p-1.5 text-center text-muted-foreground/50 last:border-r-0"
                      >
                        —
                      </td>
                    );
                  }

                  const speedRel =
                    field.tailwindOurs && !field.tailwindTheirs && !field.trickRoom
                      ? cell.speedTailwind
                      : !field.tailwindOurs && !field.tailwindTheirs && field.trickRoom
                        ? cell.speedTrickRoom
                        : !field.tailwindOurs && !field.tailwindTheirs && !field.trickRoom
                          ? cell.speedNormal
                          : computeCellSpeedRelation(mon, threat.pokemon, field, regulationId);

                  const verdict = deriveDisplayedVerdict(
                    cell.bestAttack,
                    cell.threatReturn,
                    speedRel,
                  );
                  const verdictStyle = verdictCellClasses(verdict);
                  const survive = surviveMeta(cell.surviveVerdict);
                  const arrow = speedArrowMeta(speedRel);
                  const koLabel = formatCellKo(cell.bestAttack);

                  return (
                    <td
                      key={`${tIdx}-${slot}-${threat.pokemon.speciesId}`}
                      className="border-b border-r border-border/60 p-1.5 last:border-r-0"
                    >
                      <button
                        type="button"
                        data-testid={`heatmap-cell-${slot}-${threat.pokemon.speciesId}`}
                        onClick={() =>
                          onSelectCell({
                            teamSlot: slot,
                            threatIndex: tIdx,
                            cell,
                          })
                        }
                        aria-label={`${mon.species} vs ${threat.pokemon.species}: ${verdictStyle.label}, ${koLabel}, ${survive.label}, ${arrow.label}`}
                        title={`${mon.species} (${cell.bestAttack.move}) → ${threat.pokemon.species}: ${cell.bestAttack.minPercent.toFixed(1)}–${cell.bestAttack.maxPercent.toFixed(1)}% (${cell.bestAttack.koChance.text}) | Return (${cell.threatReturn.move}): ${cell.threatReturn.minPercent.toFixed(1)}–${cell.threatReturn.maxPercent.toFixed(1)}% | Speed: ${arrow.label}`}
                        className={`flex min-h-[54px] w-full flex-col items-center justify-center gap-1 rounded-lg border px-2 py-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${verdictStyle.button}`}
                      >
                        <span className="font-mono text-xs font-bold leading-none tabular-nums">
                          {koLabel}
                        </span>
                        <span className="flex items-center gap-2 text-[11px] leading-none">
                          <span
                            className={`h-2.5 w-2.5 rounded-full ${survive.dotClass}`}
                            aria-hidden="true"
                          />
                          <span
                            className={`font-mono font-bold ${arrow.className}`}
                            aria-hidden="true"
                          >
                            {arrow.arrow}
                          </span>
                        </span>
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
