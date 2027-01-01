import { CloudRain, CloudSnow, Gauge, Sun, Wind, Zap } from "lucide-react";
import { useMemo, useState } from "react";
import type { CalcWeather, PokemonSet, RegulationId, ThreatModel } from "../../types";
import ItemSprite from "../ItemSprite";
import Sprite from "../Sprite";
import {
  Badge,
  Button,
  Card,
  NativeSelect,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui";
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
    <Card
      aria-label="Interleaved Team vs Meta Speed Ladder"
      className="space-y-4 p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="flex items-center gap-2 text-base font-bold text-foreground">
            <Gauge className="h-4 w-4 text-primary" />
            Interleaved Team vs. Meta Speed Ladder
          </h3>
          <p className="text-xs text-muted-foreground">
            Your team is highlighted in sky blue alongside the active meta speed tiers to spot +1
            speed creeps immediately.
          </p>
        </div>

        {options.trickRoom && (
          <Badge variant="violet">Trick Room · slowest moves first</Badge>
        )}
      </div>

      {/* Toggles */}
      <div className="surface-inset flex flex-wrap items-center gap-2 p-3">
        <Button
          type="button"
          size="sm"
          variant={isNormal ? "primary-soft" : "outline"}
          aria-pressed={isNormal}
          onClick={() => setOptions(INTERLEAVED_LADDER_DEFAULTS)}
        >
          Normal
        </Button>

        <Button
          type="button"
          size="sm"
          variant={options.tailwindOurs ? "success-soft" : "outline"}
          aria-pressed={options.tailwindOurs}
          onClick={() => setOptions((prev) => ({ ...prev, tailwindOurs: !prev.tailwindOurs }))}
        >
          <Wind className="h-4 w-4" />
          Tailwind (ours)
        </Button>

        <Button
          type="button"
          size="sm"
          variant={options.tailwindTheirs ? "destructive-soft" : "outline"}
          aria-pressed={options.tailwindTheirs}
          onClick={() =>
            setOptions((prev) => ({ ...prev, tailwindTheirs: !prev.tailwindTheirs }))
          }
        >
          <Wind className="h-4 w-4" />
          Tailwind (theirs)
        </Button>

        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-pressed={options.trickRoom}
          onClick={() => setOptions((prev) => ({ ...prev, trickRoom: !prev.trickRoom }))}
          className={
            options.trickRoom
              ? "border-fuchsia-500/60 bg-fuchsia-500/20 text-fuchsia-100 hover:bg-fuchsia-500/25"
              : undefined
          }
        >
          Trick Room
        </Button>

        <span className="mx-0.5 hidden h-6 w-px bg-border sm:inline-block" />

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

        <Button
          type="button"
          size="sm"
          variant={options.teamScarfPreview ? "warning" : "outline"}
          aria-pressed={options.teamScarfPreview}
          onClick={() =>
            setOptions((prev) => ({ ...prev, teamScarfPreview: !prev.teamScarfPreview }))
          }
          title="Preview 1.5× Choice Scarf speed on team Pokémon not already holding Choice Scarf"
        >
          <Zap className="h-4 w-4" />
          Team Scarf (1.5×)
        </Button>

        <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          Team Stage
          <NativeSelect
            aria-label="Team speed stage"
            value={options.teamStage}
            onChange={(e) =>
              setOptions((prev) => ({ ...prev, teamStage: Number(e.target.value) }))
            }
            className="h-9 font-mono text-xs"
            wrapperClassName="w-20"
          >
            {STAGE_RANGE.map((s) => (
              <option key={s} value={s}>
                {s > 0 ? `+${s}` : s}
              </option>
            ))}
          </NativeSelect>
        </label>

        <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          Meta Stage
          <NativeSelect
            aria-label="Meta speed stage"
            value={options.metaStage}
            onChange={(e) =>
              setOptions((prev) => ({ ...prev, metaStage: Number(e.target.value) }))
            }
            className="h-9 font-mono text-xs"
            wrapperClassName="w-20"
          >
            {STAGE_RANGE.map((s) => (
              <option key={s} value={s}>
                {s > 0 ? `+${s}` : s}
              </option>
            ))}
          </NativeSelect>
        </label>
      </div>

      {/* Table with max height & scrollbar */}
      <div className="max-h-[560px] overflow-auto rounded-xl border border-border/80 bg-background/55">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-12">#</TableHead>
              <TableHead>Pokémon</TableHead>
              <TableHead className="text-right">Base</TableHead>
              <TableHead>SP / Nature</TableHead>
              <TableHead className="text-right">Effective Spe</TableHead>
              <TableHead className="text-right">Δ Next</TableHead>
              <TableHead>Modifiers</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, index) => {
              const isTeam = row.source === "team";
              return (
                <TableRow
                  key={row.key}
                  data-testid={`interleaved-speed-row-${row.source}-${row.speciesId}`}
                  data-source={row.source}
                  className={
                    isTeam
                      ? "bg-sky-500/15 shadow-[inset_3px_0_0_#38bdf8] hover:bg-sky-500/20"
                      : row.isFastestUnderTr
                        ? "bg-fuchsia-500/10"
                        : index % 2 === 0
                          ? "bg-transparent"
                          : "bg-muted/20"
                  }
                >
                  <TableCell className="font-mono text-muted-foreground tabular-nums">
                    {index + 1}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/60">
                        <Sprite
                          info={{
                            species: row.species,
                            speciesId: row.speciesId,
                            dexNum: row.dexNum,
                            item: row.item,
                            isMega: row.isMega,
                          }}
                          size={34}
                          title={row.species}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-sm font-semibold ${
                              isTeam ? "text-sky-100" : "text-foreground"
                            }`}
                          >
                            {row.species}
                          </span>
                          {isTeam && (
                            <Badge variant="default" className="text-[10px] uppercase">
                              Team #{(row.teamSlot ?? 0) + 1}
                            </Badge>
                          )}
                          {row.isFastestUnderTr && (
                            <Badge variant="violet">Fastest in TR</Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                          {row.item && <ItemSprite name={row.item} size={16} />}
                          <span className="truncate">
                            {[row.item || "No item", row.ability].filter(Boolean).join(" · ")}
                          </span>
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-mono text-foreground/85 tabular-nums">
                    {row.baseSpeed}
                  </TableCell>
                  <TableCell className="font-mono text-foreground/85 tabular-nums">
                    {row.speSp} Spe
                    <span className="ml-2 font-sans text-muted-foreground">
                      {row.nature || "Neutral"}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    <span
                      className={`font-mono text-base font-bold ${
                        isTeam ? "text-sky-200" : "text-foreground"
                      }`}
                    >
                      {row.effectiveSpeed}
                    </span>
                    {row.effectiveSpeed !== row.rawSpeed && (
                      <span className="ml-1.5 font-mono text-xs text-sky-400">
                        (was {row.rawSpeed})
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs text-muted-foreground tabular-nums">
                    {row.gapToNext !== null
                      ? row.gapToNext === 0
                        ? "tie"
                        : `${row.gapToNext > 0 ? "+" : ""}${row.gapToNext}`
                      : "—"}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1.5">
                      {row.modifiers.map((mod) => (
                        <Badge key={mod} variant="default">
                          {mod}
                        </Badge>
                      ))}
                      {row.notes.map((note) => (
                        <Badge key={note} variant="outline">
                          {note}
                        </Badge>
                      ))}
                      {row.modifiers.length === 0 && row.notes.length === 0 && (
                        <span className="text-muted-foreground/55">—</span>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </Card>
  );
}
