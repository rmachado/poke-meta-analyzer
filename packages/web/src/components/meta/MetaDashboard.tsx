import { AlertTriangle, ArrowRight, Gauge, Layers, ShieldAlert, Users } from "lucide-react";
import { useEffect, useMemo, useState, type ComponentType } from "react";
import { cn } from "../../lib/utils";
import { useAppState } from "../../state";
import type { AnalyzeResponse, CounterCandidate, MetaThreat, Team } from "../../types";
import TeamDetailsModal from "../TeamDetailsModal";
import { Badge, Button } from "../ui";
import CoresArchetypesView from "./CoresArchetypesView";
import CounterMatrixView from "./CounterMatrixView";
import SpeedLadderView from "./SpeedLadderView";
import ThreatInspectorDrawer from "./ThreatInspectorDrawer";
import TopThreatsView from "./TopThreatsView";

type MetaSubView = "threats" | "cores" | "counters" | "speed";

const SUB_VIEWS: readonly {
  id: MetaSubView;
  label: string;
  icon: ComponentType<{ className?: string }>;
}[] = [
  { id: "threats", label: "Top Threats", icon: Users },
  { id: "cores", label: "Cores & Archetypes", icon: Layers },
  { id: "counters", label: "Counter Matrix", icon: ShieldAlert },
  { id: "speed", label: "Speed Ladder", icon: Gauge },
];

export default function MetaDashboard({ snapshot }: { snapshot: AnalyzeResponse }) {
  const {
    draftTeam,
    addPokemonToTeam,
    showToast,
    setActiveTab,
    metaFocusThreatId,
    clearMetaFocusThreat,
  } = useAppState();
  const [subView, setSubView] = useState<MetaSubView>("threats");
  const [focusedThreatId, setFocusedThreatId] = useState<string | null>(null);
  const [selectedThreat, setSelectedThreat] = useState<MetaThreat | null>(null);
  const [coreFilter, setCoreFilter] = useState<string[] | null>(null);
  const [inspectedTeam, setInspectedTeam] = useState<Team | null>(null);

  useEffect(() => {
    if (!metaFocusThreatId) return;
    setSubView("counters");
    setFocusedThreatId(metaFocusThreatId);
    clearMetaFocusThreat();
  }, [metaFocusThreatId, clearMetaFocusThreat]);

  const draftSpeciesIds = useMemo(
    () => new Set(draftTeam.map((mon) => mon.speciesId)),
    [draftTeam],
  );

  const selectedCounterReport = useMemo(() => {
    if (!selectedThreat) return null;
    return (
      snapshot.counterMatrix.threats.find(
        (report) => report.threatSpeciesId === selectedThreat.pokemon.speciesId,
      ) ?? null
    );
  }, [selectedThreat, snapshot.counterMatrix.threats]);

  function handleAddToTeam(counter: CounterCandidate) {
    const result = addPokemonToTeam(counter.pokemon);
    if (result.added) {
      showToast(
        `Added ${counter.pokemon.species} to Teambuilder slot ${result.slot}/6`,
        "success",
      );
    } else if (result.reason === "duplicate") {
      showToast(`${counter.pokemon.species} is already on your team`, "info");
    } else {
      showToast("Teambuilder is full (6/6). Remove a Pokémon first.", "warning");
    }
  }

  function handleFilterToCore(species: string[]) {
    setCoreFilter(species);
    setSubView("threats");
  }

  return (
    <section aria-label="Active Meta Snapshot" className="space-y-5">
      {/* Snapshot summary header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-500/35 bg-gradient-to-r from-emerald-950/35 via-card/90 to-card/85 px-5 py-4 shadow-panel">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="text-base font-bold text-emerald-100">
              Active Meta Snapshot · {snapshot.regulationId.toUpperCase()}
            </h3>
            {snapshot.threatModel.source?.isFallback && (
              <Badge variant="warning">
                <AlertTriangle className="h-3.5 w-3.5" />
                Fallback source
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground tabular-nums">
            {snapshot.threatModel.sourceSummary} ·{" "}
            <span className="text-foreground/85 font-medium">
              {snapshot.threatModel.threats.length}
            </span>{" "}
            threats ·{" "}
            <span className="text-foreground/85 font-medium">
              {snapshot.threatModel.cores.length}
            </span>{" "}
            cores ·{" "}
            <span className="text-foreground/85 font-medium">
              {snapshot.threatModel.archetypes.length}
            </span>{" "}
            compositions ·{" "}
            <span className="text-foreground/85 font-medium">
              {snapshot.counterMatrix.threats.length}
            </span>{" "}
            counter entries
            {snapshot.threatModel.source?.attribution && (
              <>
                {" · "}
                {snapshot.threatModel.source.attributionUrl ? (
                  <a
                    href={snapshot.threatModel.source.attributionUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="underline decoration-muted-foreground/50 underline-offset-2 hover:text-foreground"
                  >
                    {snapshot.threatModel.source.attribution}
                  </a>
                ) : (
                  <span>{snapshot.threatModel.source.attribution}</span>
                )}
              </>
            )}
          </p>
        </div>

        <Button
          type="button"
          variant="success-soft"
          size="sm"
          onClick={() => setActiveTab("evaluator")}
        >
          Open Team Evaluator
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>

      {/* Sub-view navigation */}
      <div
        role="tablist"
        aria-label="Metagame overview views"
        className="inline-flex min-h-[46px] w-full flex-wrap items-center gap-1.5 rounded-xl border border-border/80 bg-card/70 p-1.5 backdrop-blur sm:w-auto"
      >
        {SUB_VIEWS.map((view) => {
          const Icon = view.icon;
          const active = subView === view.id;
          return (
            <button
              key={view.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubView(view.id)}
              className={cn(
                "inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "border border-primary/45 bg-primary/15 text-sky-100 shadow-sm"
                  : "border border-transparent text-muted-foreground hover:bg-accent/70 hover:text-foreground",
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {view.label}
            </button>
          );
        })}
      </div>

      {/* Sub-view content */}
      {subView === "threats" && (
        <TopThreatsView
          threats={snapshot.threatModel.threats}
          coreFilter={coreFilter}
          onClearCoreFilter={() => setCoreFilter(null)}
          onSelectThreat={setSelectedThreat}
          showTeamCount={snapshot.threatModel.source?.dataKind !== "ladder-usage"}
        />
      )}

      {subView === "cores" && (
        <CoresArchetypesView
          cores={snapshot.threatModel.cores}
          archetypes={snapshot.threatModel.archetypes}
          regulationId={snapshot.regulationId}
          onFilterToCore={handleFilterToCore}
          onInspectTeam={setInspectedTeam}
        />
      )}

      {subView === "counters" && (
        <CounterMatrixView
          counterMatrix={snapshot.counterMatrix}
          draftSpeciesIds={draftSpeciesIds}
          onAddToTeam={handleAddToTeam}
          focusedThreatId={focusedThreatId}
          onClearFocusedThreat={() => setFocusedThreatId(null)}
        />
      )}

      {subView === "speed" && <SpeedLadderView threatModel={snapshot.threatModel} />}

      {selectedThreat && (
        <ThreatInspectorDrawer
          threat={selectedThreat}
          counterReport={selectedCounterReport}
          regulationId={snapshot.regulationId}
          draftSpeciesIds={draftSpeciesIds}
          onAddToTeam={handleAddToTeam}
          onClose={() => setSelectedThreat(null)}
        />
      )}

      {inspectedTeam && (
        <TeamDetailsModal
          team={inspectedTeam}
          regulationId={snapshot.regulationId}
          onClose={() => setInspectedTeam(null)}
        />
      )}
    </section>
  );
}
