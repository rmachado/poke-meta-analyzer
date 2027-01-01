import { getSpecies } from "@poke-meta-analyzer/shared";
import { Eye, Filter } from "lucide-react";
import type { MetaArchetype, MetaCore, RegulationId, Team } from "../../types";
import Sprite from "../Sprite";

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
      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-6 text-center text-xs text-slate-400">
        No recurring cores or 6-mon compositions were found in this meta snapshot.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {twoMonCores.length > 0 && (
        <section className="space-y-3" aria-label="2-mon cores">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            2-Mon Cores ({twoMonCores.length})
          </h3>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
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
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            3-Mon Cores ({threeMonCores.length})
          </h3>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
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
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            6-Mon Compositions ({archetypes.length})
          </h3>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {archetypes.map((archetype) => (
              <div
                key={`${archetype.name}-${archetype.sampleTeam.id}`}
                className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-950/80 p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="truncate text-sm font-semibold text-slate-100">
                      {archetype.name}
                    </h4>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {archetype.teamCount > 0 ? `×${archetype.teamCount} teams · ` : ""}
                      {archetype.species.join(" / ")}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-xs font-semibold text-emerald-300">
                    {archetype.usagePercent.toFixed(1)}%
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {archetype.sampleTeam.pokemon.length > 0
                    ? archetype.sampleTeam.pokemon.slice(0, 6).map((mon, idx) => (
                        <Sprite
                          key={`${archetype.sampleTeam.id}-${mon.speciesId}-${idx}`}
                          info={mon}
                          size={40}
                          title={mon.item ? `${mon.species} · ${mon.item}` : mon.species}
                          className="rounded-lg bg-slate-800"
                        />
                      ))
                    : archetype.species.slice(0, 6).map((name) => (
                        <Sprite
                          key={`${archetype.name}-${name}`}
                          info={spriteInfoForSpecies(name, regulationId)}
                          size={40}
                          title={name}
                          className="rounded-lg bg-slate-800"
                        />
                      ))}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onInspectTeam(archetype.sampleTeam)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500/60 hover:text-sky-200"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Inspect Team
                  </button>
                  <button
                    type="button"
                    onClick={() => onFilterToCore(archetype.species)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/20"
                  >
                    <Filter className="h-3.5 w-3.5" />
                    Filter Threats to Core
                  </button>
                </div>
              </div>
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
    <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {core.species.map((name) => (
            <Sprite
              key={name}
              info={spriteInfoForSpecies(name, regulationId)}
              size={40}
              title={name}
              className="rounded-lg bg-slate-800"
            />
          ))}
        </div>
        <div className="text-right">
          <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-mono text-xs font-semibold text-emerald-300">
            {core.usagePercent.toFixed(1)}%
          </span>
          {core.teamCount > 0 && (
            <div className="mt-0.5 font-mono text-[10px] text-slate-500">×{core.teamCount}</div>
          )}
        </div>
      </div>

      <div className="text-xs font-medium text-slate-200">{core.species.join(" + ")}</div>

      <button
        type="button"
        onClick={() => onFilterToCore(core.species)}
        className="mt-auto inline-flex w-fit items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-500/20"
      >
        <Filter className="h-3 w-3" />
        Filter Threats to Core
      </button>
    </div>
  );
}
