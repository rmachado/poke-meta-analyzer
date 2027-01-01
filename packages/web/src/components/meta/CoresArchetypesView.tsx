import { getSpecies } from "@poke-meta-analyzer/shared";
import { Eye, Filter } from "lucide-react";
import type { MetaArchetype, MetaCore, RegulationId, Team } from "../../types";
import Sprite from "../Sprite";
import { Badge, Button, Card } from "../ui";
import { formatUsageBadge } from "./metaUtils";

interface CoresArchetypesViewProps {
  cores: readonly MetaCore[];
  archetypes: readonly MetaArchetype[];
  regulationId: RegulationId;
  onFilterToCore: (species: string[]) => void;
  onInspectTeam: (team: Team) => void;
}

function spriteInfoForSpecies(name: string, regulationId: RegulationId) {
  const dex = getSpecies(name, regulationId);
  return {
    species: dex?.name ?? name,
    speciesId: dex?.id,
    dexNum: dex?.num,
  };
}

export default function CoresArchetypesView({
  cores,
  archetypes,
  regulationId,
  onFilterToCore,
  onInspectTeam,
}: CoresArchetypesViewProps) {
  const twoMonCores = cores.filter((c) => c.size === 2);
  const threeMonCores = cores.filter((c) => c.size === 3);

  if (twoMonCores.length === 0 && threeMonCores.length === 0 && archetypes.length === 0) {
    return (
      <Card className="p-8 text-center text-sm text-muted-foreground">
        No recurring cores or 6-mon compositions were found in this meta snapshot.
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {twoMonCores.length > 0 && (
        <section className="space-y-3" aria-label="2-mon cores">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            2-Mon Cores ({twoMonCores.length})
          </h3>
          <div className="grid max-h-[540px] grid-cols-1 gap-3.5 overflow-y-auto pr-1 md:grid-cols-2 xl:grid-cols-3">
            {twoMonCores.map((core) => (
              <CoreCard
                key={`2-${core.species.join("|")}`}
                core={core}
                regulationId={regulationId}
                onFilterToCore={onFilterToCore}
              />
            ))}
          </div>
        </section>
      )}

      {threeMonCores.length > 0 && (
        <section className="space-y-3" aria-label="3-mon cores">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            3-Mon Cores ({threeMonCores.length})
          </h3>
          <div className="grid max-h-[540px] grid-cols-1 gap-3.5 overflow-y-auto pr-1 md:grid-cols-2 xl:grid-cols-3">
            {threeMonCores.map((core) => (
              <CoreCard
                key={`3-${core.species.join("|")}`}
                core={core}
                regulationId={regulationId}
                onFilterToCore={onFilterToCore}
              />
            ))}
          </div>
        </section>
      )}

      {archetypes.length > 0 && (
        <section className="space-y-3" aria-label="6-mon compositions">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            6-Mon Compositions ({archetypes.length})
          </h3>
          <div className="grid max-h-[600px] grid-cols-1 gap-3.5 overflow-y-auto pr-1 lg:grid-cols-2">
            {archetypes.map((archetype) => (
              <Card
                key={`${archetype.name}-${archetype.sampleTeam.id}`}
                className="flex flex-col gap-3.5 p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="truncate text-base font-bold text-foreground">
                      {archetype.name}
                    </h4>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {archetype.teamCount > 0 ? `×${archetype.teamCount} teams · ` : ""}
                      {archetype.species.join(" / ")}
                    </p>
                  </div>
                  {archetype.usagePercent > 0 || archetype.teamCount > 0 ? (
                    <Badge variant="success" className="shrink-0 font-mono tabular-nums">
                      {archetype.usagePercent.toFixed(1)}%
                    </Badge>
                  ) : (
                    <Badge variant="secondary" className="shrink-0 text-[11px]">
                      Sample
                    </Badge>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {archetype.sampleTeam.pokemon.length > 0
                    ? archetype.sampleTeam.pokemon.slice(0, 6).map((mon, idx) => (
                        <div
                          key={`${archetype.sampleTeam.id}-${mon.speciesId}-${idx}`}
                          className="flex h-12 w-12 items-center justify-center rounded-xl border border-border/70 bg-muted/60"
                        >
                          <Sprite
                            info={mon}
                            size={40}
                            title={mon.item ? `${mon.species} · ${mon.item}` : mon.species}
                          />
                        </div>
                      ))
                    : archetype.species.slice(0, 6).map((name) => (
                        <div
                          key={`${archetype.name}-${name}`}
                          className="flex h-12 w-12 items-center justify-center rounded-xl border border-border/70 bg-muted/60"
                        >
                          <Sprite
                            info={spriteInfoForSpecies(name, regulationId)}
                            size={40}
                            title={name}
                          />
                        </div>
                      ))}
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onInspectTeam(archetype.sampleTeam)}
                  >
                    <Eye className="h-4 w-4" />
                    Inspect Team
                  </Button>
                  <Button
                    type="button"
                    variant="primary-soft"
                    size="sm"
                    onClick={() => onFilterToCore(archetype.species)}
                  >
                    <Filter className="h-4 w-4" />
                    Filter Threats to Core
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function CoreCard({
  core,
  regulationId,
  onFilterToCore,
}: {
  core: MetaCore;
  regulationId: RegulationId;
  onFilterToCore: (species: string[]) => void;
}) {
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {core.species.map((name) => (
            <div
              key={name}
              className="flex h-12 w-12 items-center justify-center rounded-xl border border-border/70 bg-muted/60"
            >
              <Sprite
                info={spriteInfoForSpecies(name, regulationId)}
                size={40}
                title={name}
              />
            </div>
          ))}
        </div>
        <div className="text-right">
          <Badge variant="success" className="font-mono tabular-nums">
            {formatUsageBadge(core.usagePercent, core.rank)}
          </Badge>
          {core.teamCount > 0 && (
            <div className="mt-1 font-mono text-[11px] text-muted-foreground tabular-nums">
              ×{core.teamCount}
            </div>
          )}
        </div>
      </div>

      <div className="text-sm font-semibold text-foreground">{core.species.join(" + ")}</div>

      <Button
        type="button"
        variant="primary-soft"
        size="sm"
        onClick={() => onFilterToCore(core.species)}
        className="mt-auto w-fit"
      >
        <Filter className="h-4 w-4" />
        Filter Threats to Core
      </Button>
    </Card>
  );
}
