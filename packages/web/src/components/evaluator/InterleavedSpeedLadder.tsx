import { CloudRain, CloudSnow, Gauge, Sun, Wind, Zap } from "lucide-react";
import { useMemo, useState } from "react";
import type { CalcWeather, PokemonSet, RegulationId, ThreatModel } from "../../types";
import Sprite from "../Sprite";
import {
  INTERLEAVED_LADDER_DEFAULTS,
  computeInterleavedSpeedRows,
  type InterleavedLadderOptions,
} from "./evaluatorUtils";

interface InterleavedSpeedLadderProps {
  teamPokemon: readonly PokemonSet[];
  threatModel: ThreatModel;
  regulationId: RegulationId;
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

const STAGE_RANGE = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6] as const;

export default function InterleavedSpeedLadder({
  teamPokemon,
  threatModel,
  regulationId,
}: InterleavedSpeedLadderProps) {
  const [options, setOptions] = useState<InterleavedLadderOptions>(INTERLEAVED_LADDER_DEFAULTS);

  const rows = useMemo(
    () => computeInterleavedSpeedRows(teamPokemon, threatModel, options, regulationId),
    [teamPokemon, threatModel, options, regulationId],
  );

  const isNormal =
    !options.tailwindOurs &&
    !options.tailwindTheirs &&
    !options.trickRoom &&
    options.weather === "" &&
    options.terrain === "" &&
    !options.teamScarfPreview &&
    options.teamStage === 0 &&
    options.metaStage === 0;

  function toggleWeather(next: Exclude<CalcWeather, "">) {
    setOptions((prev) => ({ ...prev, weather: prev.weather === next ? "" : next }));
  }

  return (
    <section
      aria-label="Interleaved Team vs Meta Speed Ladder"
      className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Gauge className="h-4 w-4 text-sky-400" />
            Interleaved Team vs. Meta Speed Ladder
          </h3>
          <p className="text-[11px] text-slate-400">
            Your team is highlighted in sky blue alongside the active meta speed tiers to spot +1
            speed creeps immediately.
          </p>
        </div>

        {options.trickRoom && (
          <span className="rounded-full border border-fuchsia-500/40 bg-fuchsia-500/15 px-2.5 py-0.5 text-[11px] font-medium text-fuchsia-200">
            Trick Room · slowest moves first
          </span>
        )}
      </div>

      {/* Toggles */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs">
        <button
          type="button"
          aria-pressed={isNormal}
          onClick={() => setOptions(INTERLEAVED_LADDER_DEFAULTS)}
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
          aria-pressed={options.tailwindOurs}
          onClick={() => setOptions((prev) => ({ ...prev, tailwindOurs: !prev.tailwindOurs }))}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-semibold transition ${
            options.tailwindOurs
              ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-100"
              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500"
          }`}
        >
          <Wind className="h-3.5 w-3.5" />
          Tailwind (ours)
        </button>

        <button
          type="button"
          aria-pressed={options.tailwindTheirs}
          onClick={() =>
            setOptions((prev) => ({ ...prev, tailwindTheirs: !prev.tailwindTheirs }))
          }
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-semibold transition ${
            options.tailwindTheirs
              ? "border-rose-500/60 bg-rose-500/20 text-rose-100"
              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500"
          }`}
        >
          <Wind className="h-3.5 w-3.5" />
          Tailwind (theirs)
        </button>

        <button
          type="button"
          aria-pressed={options.trickRoom}
          onClick={() => setOptions((prev) => ({ ...prev, trickRoom: !prev.trickRoom }))}
          className={`rounded-lg border px-2.5 py-1.5 font-semibold transition ${
            options.trickRoom
              ? "border-fuchsia-500/60 bg-fuchsia-500/20 text-fuchsia-100"
              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500"
          }`}
        >
          Trick Room
        </button>

        <span className="mx-0.5 hidden h-5 w-px bg-slate-800 sm:inline-block" />

        {WEATHER_OPTIONS.map((opt) => {
          const active = options.weather === opt.value;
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

        <button
          type="button"
          aria-pressed={options.teamScarfPreview}
          onClick={() =>
            setOptions((prev) => ({ ...prev, teamScarfPreview: !prev.teamScarfPreview }))
          }
          title="Preview 1.5× Choice Scarf speed on team Pokémon not already holding Choice Scarf"
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-semibold transition ${
            options.teamScarfPreview
              ? "border-amber-500/60 bg-amber-500/20 text-amber-100"
              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500"
          }`}
        >
          <Zap className="h-3.5 w-3.5" />
          Team Scarf (1.5×)
        </button>

        <label className="flex items-center gap-1.5 text-slate-400">
          Team Stage
          <select
            aria-label="Team speed stage"
            value={options.teamStage}
            onChange={(e) =>
              setOptions((prev) => ({ ...prev, teamStage: Number(e.target.value) }))
            }
            className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
          >
            {STAGE_RANGE.map((s) => (
              <option key={s} value={s}>
                {s > 0 ? `+${s}` : s}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-1.5 text-slate-400">
          Meta Stage
          <select
            aria-label="Meta speed stage"
            value={options.metaStage}
            onChange={(e) =>
              setOptions((prev) => ({ ...prev, metaStage: Number(e.target.value) }))
            }
            className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
          >
            {STAGE_RANGE.map((s) => (
              <option key={s} value={s}>
                {s > 0 ? `+${s}` : s}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/70">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-900/80 text-[11px] uppercase tracking-wide text-slate-400">
            <tr>
              <th className="w-12 px-3 py-2.5">#</th>
              <th className="px-3 py-2.5">Pokémon</th>
              <th className="px-3 py-2.5 text-right">Base</th>
              <th className="px-3 py-2.5">SP / Nature</th>
              <th className="px-3 py-2.5 text-right">Effective Spe</th>
              <th className="px-3 py-2.5 text-right">Δ Next</th>
              <th className="px-3 py-2.5">Modifiers</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {rows.map((row, index) => {
              const isTeam = row.source === "team";
              return (
                <tr
                  key={row.key}
                  data-testid={`interleaved-speed-row-${row.source}-${row.speciesId}`}
                  data-source={row.source}
                  className={
                    isTeam
                      ? "bg-sky-500/15 shadow-[inset_3px_0_0_#38bdf8]"
                      : row.isFastestUnderTr
                        ? "bg-fuchsia-500/10"
                        : index % 2 === 0
                          ? "bg-slate-950/30"
                          : "bg-slate-900/20"
                  }
                >
                  <td className="px-3 py-2 font-mono text-slate-500">{index + 1}</td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2.5">
                      <Sprite
                        info={{
                          species: row.species,
                          speciesId: row.speciesId,
                          dexNum: row.dexNum,
                          item: row.item,
                          isMega: row.isMega,
                        }}
                        size={32}
                        title={row.species}
                        className="shrink-0 rounded-lg bg-slate-800/80"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`font-semibold ${isTeam ? "text-sky-100" : "text-slate-100"}`}
                          >
                            {row.species}
                          </span>
                          {isTeam && (
                            <span className="rounded border border-sky-400/50 bg-sky-500/25 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-sky-200">
                              Team #{(row.teamSlot ?? 0) + 1}
                            </span>
                          )}
                          {row.isFastestUnderTr && (
                            <span className="rounded-full border border-fuchsia-400/50 bg-fuchsia-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-fuchsia-200">
                              Fastest in TR
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[11px] text-slate-400">
                          {[row.item || "No item", row.ability].filter(Boolean).join(" · ")}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-slate-300">{row.baseSpeed}</td>
                  <td className="px-3 py-2 font-mono text-slate-300">
                    {row.speSp} Spe
                    <span className="ml-1.5 font-sans text-slate-500">
                      {row.nature || "Neutral"}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <span
                      className={`font-mono text-sm font-bold ${isTeam ? "text-sky-200" : "text-slate-100"}`}
                    >
                      {row.effectiveSpeed}
                    </span>
                    {row.effectiveSpeed !== row.rawSpeed && (
                      <span className="ml-1.5 font-mono text-[10px] text-sky-400">
                        (was {row.rawSpeed})
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-400">
                    {row.gapToNext !== null
                      ? row.gapToNext === 0
                        ? "tie"
                        : `${row.gapToNext > 0 ? "+" : ""}${row.gapToNext}`
                      : "—"}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {row.modifiers.map((mod) => (
                        <span
                          key={mod}
                          className="rounded-full border border-sky-500/35 bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-200"
                        >
                          {mod}
                        </span>
                      ))}
                      {row.notes.map((note) => (
                        <span
                          key={note}
                          className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-400"
                        >
                          {note}
                        </span>
                      ))}
                      {row.modifiers.length === 0 && row.notes.length === 0 && (
                        <span className="text-slate-600">—</span>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
