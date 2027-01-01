import { AlertCircle, BarChart3, Grid3X3, RefreshCw, Wrench, X } from "lucide-react";
import type { ComponentType } from "react";
import MetaDashboard from "./components/meta/MetaDashboard";
import Sprite from "./components/Sprite";
import TeamPicker from "./components/TeamPicker";
import Toast from "./components/Toast";
import { AppStateProvider, MAX_TEAM_SIZE, useAppState } from "./state";
import type { AppTab, RegulationId } from "./types";

interface NavTab {
  id: AppTab;
  label: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
}

const NAV_TABS: readonly NavTab[] = [
  {
    id: "meta",
    label: "Meta Explorer",
    description: "Browse providers, select meta sample, inspect threats & counters",
    icon: BarChart3,
  },
  {
    id: "teambuilder",
    label: "Teambuilder",
    description: "Build & validate 6-mon Champions teams with native SP spreads",
    icon: Wrench,
  },
  {
    id: "evaluator",
    label: "Team Evaluator",
    description: "Live 6×N matchup heatmap, weaknesses & speed ladder",
    icon: Grid3X3,
  },
];

export function AppShell() {
  const {
    regulations,
    regulationId,
    activeRegulation,
    setRegulationId,
    providers,
    activeTab,
    setActiveTab,
    activeSnapshot,
    draftTeam,
    removePokemonFromTeam,
    clearDraftTeam,
    toast,
    dismissToast,
    configLoading,
    configError,
    reloadConfig,
  } = useAppState();

  const providerSummary =
    providers.length > 0 ? providers.map((p) => p.name).join(" · ") : configLoading ? "Loading…" : "Offline";

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/70 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="min-w-0">
            <h1 className="text-lg font-bold tracking-tight">Poke Meta Analyzer</h1>
            <p className="truncate text-xs text-slate-400">
              Pokémon Champions VGC ·{" "}
              <span data-testid="active-regulation-label" className="text-slate-200 font-medium">
                {activeRegulation.name}
              </span>{" "}
              · {providerSummary}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-400">
              <span className="sr-only sm:not-sr-only">Regulation</span>
              <select
                aria-label="Regulation"
                value={regulationId}
                onChange={(e) => setRegulationId(e.target.value as RegulationId)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                {regulations.map((reg) => (
                  <option key={reg.id} value={reg.id}>
                    {reg.name}
                  </option>
                ))}
              </select>
            </label>

            <nav aria-label="Primary navigation" className="flex gap-1 text-xs font-medium">
              {NAV_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 transition ${
                      active
                        ? "border-sky-500 bg-sky-500/15 text-sky-200"
                        : "border-slate-800 bg-slate-950/40 text-slate-400 hover:border-slate-600 hover:text-slate-200"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-6">
        {configError && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-800/60 bg-amber-950/30 px-4 py-3 text-xs text-amber-200">
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
              Failed to load live server config: {configError}
            </span>
            <button
              type="button"
              onClick={reloadConfig}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-600/50 px-2.5 py-1 hover:bg-amber-900/40"
            >
              <RefreshCw className="h-3 w-3" />
              Retry
            </button>
          </div>
        )}

        {activeTab === "meta" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-base font-semibold">Meta Explorer</h2>
              <p className="text-xs text-slate-400">
                Browse live providers, combine team sets or pokepastes explicitly, and generate a deterministic Threat Model for {activeRegulation.name}.
              </p>
            </div>

            <TeamPicker />

            {activeSnapshot && <MetaDashboard snapshot={activeSnapshot} />}
          </div>
        )}

        {activeTab === "teambuilder" && (
          <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Wrench className="h-5 w-5 text-sky-400" />
              <h2 className="text-base font-semibold">Teambuilder</h2>
            </div>
            <p className="text-sm text-slate-300">
              Interactive 6-Pokémon Champions teambuilder with native Stat Point (SP) editing, Learnset &amp; Item pickers, and live <code className="text-sky-300">@pkmn/sim</code> legality diagnostics arrives in Phase 3.3.
            </p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              <RuleCard label="Regulation" value={activeRegulation.name} />
              <RuleCard label="Format" value={activeRegulation.showdownFormatId} mono />
              <RuleCard
                label="Stat Points"
                value={`0–${activeRegulation.rules.maxStatSp} per stat · <= ${activeRegulation.rules.maxTotalSp} total`}
              />
              <RuleCard
                label="Mechanics"
                value={`Lv. ${activeRegulation.rules.level} · Megas ${activeRegulation.rules.megaEvolution ? "ON" : "OFF"} · Tera ${activeRegulation.rules.terastallization ? "ON" : "OFF"}`}
              />
            </div>

            <div className="space-y-2 border-t border-slate-800 pt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Draft Team Slots ({draftTeam.length}/{MAX_TEAM_SIZE})
                </h3>
                {draftTeam.length > 0 && (
                  <button
                    type="button"
                    onClick={clearDraftTeam}
                    className="text-xs text-slate-400 hover:text-rose-300"
                  >
                    Clear draft team
                  </button>
                )}
              </div>

              {draftTeam.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No Pokémon added yet. Use{" "}
                  <strong className="text-slate-300">+ Add to Team</strong> in Meta Explorer&apos;s Counter Matrix to populate slots.
                </p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {draftTeam.map((mon, idx) => (
                    <div
                      key={`${mon.speciesId}-${idx}`}
                      className="flex items-center gap-2.5 rounded-lg border border-slate-800 bg-slate-950/80 p-2.5 text-xs"
                    >
                      <Sprite
                        info={mon}
                        size={40}
                        title={mon.species}
                        className="shrink-0 rounded-lg bg-slate-800"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold text-slate-100">{mon.species}</div>
                        <div className="truncate text-[11px] text-slate-400">
                          {[mon.item || "No item", mon.ability].filter(Boolean).join(" · ")}
                        </div>
                        {mon.moves.length > 0 && (
                          <div className="truncate text-[10px] text-slate-500">
                            {mon.moves.join(" / ")}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => removePokemonFromTeam(idx)}
                        aria-label={`Remove ${mon.species} from team`}
                        className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-300"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {activeTab === "evaluator" && (
          <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Grid3X3 className="h-5 w-5 text-emerald-400" />
              <h2 className="text-base font-semibold">Team Evaluator</h2>
            </div>
            <p className="text-sm text-slate-300">
              Live 6×N matchup heatmap, defensive weakness grid, coverage gap report, and interleaved speed ladder arrive in Phase 3.4.
            </p>
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4 text-xs text-slate-400">
              {activeSnapshot ? (
                <span>
                  Meta Snapshot loaded for{" "}
                  <strong className="text-emerald-300">{activeRegulation.name}</strong>:{" "}
                  {activeSnapshot.threatModel.threats.length} threats ({activeSnapshot.threatModel.sourceSummary}).
                </span>
              ) : (
                <span>
                  No Meta Snapshot loaded for{" "}
                  <strong className="text-slate-200">{activeRegulation.name}</strong> yet. Run an analysis in{" "}
                  <button
                    type="button"
                    onClick={() => setActiveTab("meta")}
                    className="text-sky-400 hover:underline"
                  >
                    Meta Explorer
                  </button>{" "}
                  to populate threats and counters.
                </span>
              )}
            </div>
          </section>
        )}
      </main>
      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}

function RuleCard({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2">
      <div className="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-0.5 text-slate-200 ${mono ? "font-mono break-all" : "font-medium"}`}>
        {value}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AppStateProvider>
      <AppShell />
    </AppStateProvider>
  );
}
