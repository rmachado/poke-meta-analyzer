import { CloudRain, CloudSnow, Sun, Wind } from "lucide-react";
import { useMemo, useState } from "react";
import type { ThreatModel } from "../../types";
import Sprite from "../Sprite";
import {
  computeSpeedLadderRows,
  type WeatherToggle,
} from "./metaUtils";

interface SpeedLadderViewProps {
  threatModel: ThreatModel;
}

const WEATHER_OPTIONS: readonly {
  value: Exclude<WeatherToggle, "">;
  label: string;
  activeClass: string;
}[] = [
  { value: "Rain", label: "Rain", activeClass: "border-sky-500/60 bg-sky-500/20 text-sky-100" },
  { value: "Sun", label: "Sun", activeClass: "border-orange-500/60 bg-orange-500/20 text-orange-100" },
  { value: "Sand", label: "Sand", activeClass: "border-amber-500/60 bg-amber-500/20 text-amber-100" },
  { value: "Snow", label: "Snow", activeClass: "border-cyan-500/60 bg-cyan-500/20 text-cyan-100" },
];

export default function SpeedLadderView({ threatModel }: SpeedLadderViewProps) {
  const [tailwind, setTailwind] = useState(false);
  const [trickRoom, setTrickRoom] = useState(false);
  const [weather, setWeather] = useState<WeatherToggle>("");

  const rows = useMemo(
    () =>
      computeSpeedLadderRows(
        threatModel,
        { tailwind, trickRoom, weather },
        threatModel.regulationId,
      ),
    [threatModel, tailwind, trickRoom, weather],
  );

  const isNormal = !tailwind && !trickRoom && weather === "";

  function resetToNormal() {
    setTailwind(false);
    setTrickRoom(false);
    setWeather("");
  }

  function toggleWeather(next: Exclude<WeatherToggle, "">) {
    setWeather((prev) => (prev === next ? "" : next));
  }

  if (threatModel.speedLadder.length === 0) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-6 text-center text-xs text-slate-400">
        No speed ladder entries are available for this meta snapshot.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Field toggles */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs">
        <button
          type="button"
          aria-pressed={isNormal}
          onClick={resetToNormal}
          className={`rounded-lg border px-3 py-1.5 font-semibold transition ${
            isNormal
              ? "border-sky-500/60 bg-sky-500/20 text-sky-100"
              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500"
          }`}
        >
          Normal
        </button>

        <button
          type="button"
          aria-pressed={tailwind}
          onClick={() => setTailwind((v) => !v)}
          className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 font-semibold transition ${
            tailwind
              ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-100"
              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500"
          }`}
        >
          <Wind className="h-3.5 w-3.5" />
          Tailwind
        </button>

        <button
          type="button"
          aria-pressed={trickRoom}
          onClick={() => setTrickRoom((v) => !v)}
          className={`rounded-lg border px-3 py-1.5 font-semibold transition ${
            trickRoom
              ? "border-fuchsia-500/60 bg-fuchsia-500/20 text-fuchsia-100"
              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500"
          }`}
        >
          Trick Room
        </button>

        <span className="mx-1 hidden h-5 w-px bg-slate-800 sm:inline-block" />

        {WEATHER_OPTIONS.map((opt) => {
          const active = weather === opt.value;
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
              className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 font-semibold transition ${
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

        {trickRoom && (
          <span className="ml-auto rounded-full border border-fuchsia-500/40 bg-fuchsia-500/15 px-2.5 py-0.5 text-[11px] font-medium text-fuchsia-200">
            Reversed order · slowest moves first
          </span>
        )}
      </div>

      {/* Speed ladder table */}
      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/70">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-900/80 text-[11px] uppercase tracking-wide text-slate-400">
            <tr>
              <th className="px-3 py-2.5 w-12">#</th>
              <th className="px-3 py-2.5">Pokémon</th>
              <th className="px-3 py-2.5 text-right">Base Spe</th>
              <th className="px-3 py-2.5">SP / Nature</th>
              <th className="px-3 py-2.5 text-right">Effective Spe</th>
              <th className="px-3 py-2.5">Active Modifiers</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {rows.map((row, index) => (
              <tr
                key={`${row.entry.speciesId}-${index}`}
                data-testid={`speed-row-${row.entry.speciesId}`}
                className={
                  row.isFastestUnderTr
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
                        species: row.entry.species,
                        speciesId: row.entry.speciesId,
                        item: row.entry.item,
                        isMega: row.entry.isMega,
                      }}
                      size={32}
                      title={row.entry.species}
                      className="shrink-0 rounded-lg bg-slate-800/80"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-100">{row.entry.species}</span>
                        {row.isFastestUnderTr && (
                          <span className="rounded-full border border-fuchsia-400/50 bg-fuchsia-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-fuchsia-200">
                            Fastest in TR
                          </span>
                        )}
                      </div>
                      <div className="truncate text-[11px] text-slate-400">
                        {[row.entry.item || "No item", row.entry.ability].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2 text-right font-mono text-slate-300">{row.baseSpeed}</td>
                <td className="px-3 py-2 font-mono text-slate-300">
                  {row.entry.speSp} Spe
                  <span className="ml-1.5 font-sans text-slate-500">
                    {row.entry.nature || "Neutral"}
                  </span>
                </td>
                <td className="px-3 py-2 text-right">
                  <span className="font-mono text-sm font-bold text-slate-100">
                    {row.effectiveSpeed}
                  </span>
                  {row.effectiveSpeed !== row.rawSpeed && (
                    <span className="ml-1.5 font-mono text-[10px] text-sky-400">
                      (was {row.rawSpeed})
                    </span>
                  )}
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
                    {row.entry.notes.map((note) => (
                      <span
                        key={note}
                        className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-400"
                      >
                        {note}
                      </span>
                    ))}
                    {row.modifiers.length === 0 && row.entry.notes.length === 0 && (
                      <span className="text-slate-600">—</span>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
