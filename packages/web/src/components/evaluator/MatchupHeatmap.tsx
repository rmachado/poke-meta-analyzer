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
import Sprite from "../Sprite";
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
  { value: "Sun", label: "Sun", activeClass: "border-orange-500/60 bg-orange-500/20 text-orange-100" },
  { value: "Sand", label: "Sand", activeClass: "border-amber-500/60 bg-amber-500/20 text-amber-100" },
  { value: "Snow", label: "Snow", activeClass: "border-cyan-500/60 bg-cyan-500/20 text-cyan-100" },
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
    <section
      aria-label="Team vs Meta Matchup Heatmap"
      className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Grid3X3 className="h-4 w-4 text-emerald-400" />
            {teamPokemon.length} × {threats.length} Matchup Heatmap
            {loading && (
              <span className="rounded-full border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-200">
                Updating…
              </span>
            )}
          </h3>
          <p className="text-[11px] text-slate-400">
            Click any cell to open the inline calc drawer and live SP breakpoint tweaker.
          </p>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm border border-emerald-500/50 bg-emerald-500/25" />
            Favored
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm border border-amber-500/50 bg-amber-500/25" />
            Even
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm border border-rose-500/50 bg-rose-500/25" />
            Unfavored
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            Survives
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            Roll
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            OHKO&apos;d
          </span>
          <span className="font-mono text-slate-300">▲ faster · = tie · ▼ slower</span>
        </div>
      </div>

      {/* Global Field Toggles */}
      <div
        aria-label="Global heatmap field toggles"
        className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs"
      >
        <button
          type="button"
          aria-pressed={isNormal}
          onClick={onResetField}
          className={`rounded-lg border px-2.5 py-1.5 font-semibold transition ${
            isNormal
              ? "border-sky-500/60 bg-sky-500/20 text-sky-100"
              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500"
          }`}
        >
          Normal
        </button>

        <button
          type="button"
          aria-pressed={field.tailwindOurs}
          onClick={() => onChangeField({ ...field, tailwindOurs: !field.tailwindOurs })}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-semibold transition ${
            field.tailwindOurs
              ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-100"
              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500"
          }`}
        >
          <Wind className="h-3.5 w-3.5" />
          Tailwind (ours)
        </button>

        <button
          type="button"
          aria-pressed={field.tailwindTheirs}
          onClick={() => onChangeField({ ...field, tailwindTheirs: !field.tailwindTheirs })}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-semibold transition ${
            field.tailwindTheirs
              ? "border-rose-500/60 bg-rose-500/20 text-rose-100"
              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500"
          }`}
        >
          <Wind className="h-3.5 w-3.5" />
          Tailwind (theirs)
        </button>

        <button
          type="button"
          aria-pressed={field.trickRoom}
          onClick={() => onChangeField({ ...field, trickRoom: !field.trickRoom })}
          className={`rounded-lg border px-2.5 py-1.5 font-semibold transition ${
            field.trickRoom
              ? "border-fuchsia-500/60 bg-fuchsia-500/20 text-fuchsia-100"
              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500"
          }`}
        >
          Trick Room
        </button>

        <span className="mx-0.5 hidden h-5 w-px bg-slate-800 sm:inline-block" />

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
            <button
              key={opt.value}
              type="button"
              aria-pressed={active}
              onClick={() => toggleWeather(opt.value)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-semibold transition ${
                active
                  ? opt.activeClass
                  : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {opt.label}
            </button>
          );
        })}

        <span className="mx-0.5 hidden h-5 w-px bg-slate-800 sm:inline-block" />

        <button
          type="button"
          aria-pressed={field.isReflect}
          onClick={() => onChangeField({ ...field, isReflect: !field.isReflect })}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-semibold transition ${
            field.isReflect
              ? "border-indigo-500/60 bg-indigo-500/20 text-indigo-100"
              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500"
          }`}
        >
          <Shield className="h-3.5 w-3.5" />
          Reflect
        </button>

        <button
          type="button"
          aria-pressed={field.isLightScreen}
          onClick={() => onChangeField({ ...field, isLightScreen: !field.isLightScreen })}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-semibold transition ${
            field.isLightScreen
              ? "border-purple-500/60 bg-purple-500/20 text-purple-100"
              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500"
          }`}
        >
          <Shield className="h-3.5 w-3.5" />
          Light Screen
        </button>

        <button
          type="button"
          aria-pressed={field.isHelpingHand}
          onClick={() => onChangeField({ ...field, isHelpingHand: !field.isHelpingHand })}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-semibold transition ${
            field.isHelpingHand
              ? "border-yellow-500/60 bg-yellow-500/20 text-yellow-100"
              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          Helping Hand
        </button>
      </div>

      {/* Scrollable 6 x N table with sticky header & first column */}
      <div className="max-h-[600px] overflow-auto rounded-xl border border-slate-800 bg-slate-950/70">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 top-0 z-30 min-w-[160px] border-b border-r border-slate-800 bg-slate-900 px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Your Team
              </th>
              {threats.map((threat, tIdx) => (
                <th
                  key={`${threat.pokemon.speciesId}-${tIdx}`}
                  className="sticky top-0 z-20 min-w-[96px] border-b border-r border-slate-800/80 bg-slate-900 px-2 py-2 text-center align-bottom"
                >
                  <div className="flex flex-col items-center gap-1">
                    <Sprite
                      info={threat.pokemon}
                      size={32}
                      title={`${threat.pokemon.species} (${threat.usagePercent.toFixed(1)}%)`}
                      className="rounded-md bg-slate-800/80"
                    />
                    <span className="max-w-[84px] truncate text-[10px] font-semibold text-slate-200">
                      {threat.pokemon.species}
                    </span>
                    <span className="font-mono text-[9px] font-normal text-slate-500">
                      {threat.usagePercent.toFixed(1)}%
                    </span>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {teamPokemon.map((mon, slot) => {
              const rowCells = matchupMatrix.cells[slot] ?? [];
              return (
                <tr key={`${mon.speciesId}-${slot}`}>
                  <th
                    scope="row"
                    className="sticky left-0 z-10 border-b border-r border-slate-800 bg-slate-900/95 px-3 py-2 text-left backdrop-blur"
                  >
                    <div className="flex items-center gap-2">
                      <Sprite
                        info={mon}
                        size={32}
                        title={mon.species}
                        className="shrink-0 rounded-md bg-slate-800"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-slate-100">
                          {mon.species}
                        </div>
                        <div className="truncate text-[10px] font-normal text-slate-400">
                          {mon.item || "No item"}
                        </div>
                      </div>
                    </div>
                  </th>
                  {threats.map((threat, tIdx) => {
                    const cell = rowCells[tIdx];
                    if (!cell) {
                      return (
                        <td
                          key={`${slot}-${tIdx}`}
                          className="border-b border-r border-slate-800/60 p-1 text-center text-slate-600"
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
                        key={`${slot}-${threat.pokemon.speciesId}-${tIdx}`}
                        className="border-b border-r border-slate-800/60 p-1"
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
                          className={`flex w-full flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-2 transition focus:outline-none focus:ring-2 focus:ring-sky-400 ${verdictStyle.button}`}
                        >
                          <span className="font-mono text-[11px] font-bold leading-none">
                            {koLabel}
                          </span>
                          <span className="flex items-center gap-1.5 text-[10px] leading-none">
                            <span
                              className={`h-2 w-2 rounded-full ${survive.dotClass}`}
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
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
