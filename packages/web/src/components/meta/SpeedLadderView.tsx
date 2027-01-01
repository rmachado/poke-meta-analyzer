import { CloudRain, CloudSnow, Sun, Wind } from "lucide-react";
import { useMemo, useState } from "react";
import type { ThreatModel } from "../../types";
import ItemSprite from "../ItemSprite";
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
import { computeSpeedLadderRows, type WeatherToggle } from "./metaUtils";

interface SpeedLadderViewProps {
  threatModel: ThreatModel;
}

const WEATHER_OPTIONS: readonly {
  value: Exclude<WeatherToggle, "">;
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
      <Card className="p-8 text-center text-sm text-muted-foreground">
        No speed ladder entries are available for this meta snapshot.
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Field toggles */}
      <Card className="flex flex-wrap items-center gap-2 p-4">
        <Button
          type="button"
          size="sm"
          variant={isNormal ? "primary-soft" : "outline"}
          aria-pressed={isNormal}
          onClick={resetToNormal}
        >
          Normal
        </Button>

        <Button
          type="button"
          size="sm"
          variant={tailwind ? "success-soft" : "outline"}
          aria-pressed={tailwind}
          onClick={() => setTailwind((v) => !v)}
        >
          <Wind className="h-4 w-4" />
          Tailwind
        </Button>

        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-pressed={trickRoom}
          onClick={() => setTrickRoom((v) => !v)}
          className={
            trickRoom
              ? "border-fuchsia-500/60 bg-fuchsia-500/20 text-fuchsia-100 hover:bg-fuchsia-500/25"
              : undefined
          }
        >
          Trick Room
        </Button>

        <span className="mx-1 hidden h-6 w-px bg-border sm:inline-block" />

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

        {trickRoom && (
          <Badge variant="violet" className="ml-auto">
            Reversed order · slowest moves first
          </Badge>
        )}
      </Card>

      {/* Speed ladder table with bounded max-height & scrollbar */}
      <Card className="overflow-hidden p-0">
        <div className="max-h-[560px] overflow-auto">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-12">#</TableHead>
                <TableHead>Pokémon</TableHead>
                <TableHead className="text-right">Base Spe</TableHead>
                <TableHead>SP / Nature</TableHead>
                <TableHead className="text-right">Effective Spe</TableHead>
                <TableHead>Active Modifiers</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row, index) => (
                <TableRow
                  key={`${row.entry.speciesId}-${index}`}
                  data-testid={`speed-row-${row.entry.speciesId}`}
                  className={
                    row.isFastestUnderTr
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
                            species: row.entry.species,
                            speciesId: row.entry.speciesId,
                            item: row.entry.item,
                            isMega: row.entry.isMega,
                          }}
                          size={34}
                          title={row.entry.species}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-foreground">
                            {row.entry.species}
                          </span>
                          {row.isFastestUnderTr && (
                            <Badge variant="violet">Fastest in TR</Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                          {row.entry.item && <ItemSprite name={row.entry.item} size={16} />}
                          <span className="truncate">
                            {[row.entry.item || "No item", row.entry.ability]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-mono text-foreground/85 tabular-nums">
                    {row.baseSpeed}
                  </TableCell>
                  <TableCell className="font-mono text-foreground/85 tabular-nums">
                    {row.entry.speSp} Spe
                    <span className="ml-2 font-sans text-muted-foreground">
                      {row.entry.nature || "Neutral"}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    <span className="font-mono text-base font-bold text-foreground">
                      {row.effectiveSpeed}
                    </span>
                    {row.effectiveSpeed !== row.rawSpeed && (
                      <span className="ml-1.5 font-mono text-xs text-sky-400">
                        (was {row.rawSpeed})
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1.5">
                      {row.modifiers.map((mod) => (
                        <Badge key={mod} variant="default">
                          {mod}
                        </Badge>
                      ))}
                      {row.entry.notes.map((note) => (
                        <Badge key={note} variant="outline">
                          {note}
                        </Badge>
                      ))}
                      {row.modifiers.length === 0 && row.entry.notes.length === 0 && (
                        <span className="text-muted-foreground/60">—</span>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
