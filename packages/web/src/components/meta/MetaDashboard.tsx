import { AlertTriangle, Gauge, Layers, ShieldAlert, Users } from "lucide-react";
import { useEffect, useMemo, useState, type ComponentType } from "react";
import { useAppState } from "../../state";
import type { AnalyzeResponse, CounterCandidate, MetaThreat, Team } from "../../types";
import TeamDetailsModal from "../TeamDetailsModal";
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
    <section aria-label="Active Meta Snapshot" className="space-y-4">
      {/* Snapshot summary header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-950/20 px-4 py-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-emerald-200">
              Active Meta Snapshot · {snapshot.regulationId.toUpperCase()}
            </h3>
            {snapshot.threatModel.source?.isFallback && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-200">
                <AlertTriangle className="h-3 w-3" />
                Fallback source
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400">
            {snapshot.threatModel.sourceSummary} ·{" "}
            {snapshot.threatModel.threats.length} threats ·{" "}
            {snapshot.threatModel.cores.length} cores ·{" "}
            {snapshot.threatModel.archetypes.length} compositions ·{" "}
            {snapshot.counterMatrix.threats.length} counter entries
          </p>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab("evaluator")}
          className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20"
        >
          Open Team Evaluator
        </button>
      </div>

      {/* Sub-view navigation */}
      <div
        role="tablist"
        aria-label="Metagame overview views"
        className="flex flex-wrap gap-1.5 border-b border-slate-800 pb-3"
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
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                active
                  ? "border-sky-500 bg-sky-500/15 text-sky-200"
                  : "border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-600 hover:text-slate-200"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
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
