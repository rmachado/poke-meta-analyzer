import { AlertCircle, BarChart3, Grid3X3, RefreshCw, Wrench } from "lucide-react";
import type { ComponentType } from "react";
import AppLogo from "./components/AppLogo";
import TeamEvaluator from "./components/evaluator/TeamEvaluator";
import MetaDashboard from "./components/meta/MetaDashboard";
import Teambuilder from "./components/teambuilder/Teambuilder";
import TeamPicker from "./components/TeamPicker";
import Toast from "./components/Toast";
import { Alert, AlertDescription, Badge, Button, NativeSelect } from "./components/ui";
import { cn } from "./lib/utils";
import { AppStateProvider, useAppState } from "./state";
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
    description: "Live N×6 matchup heatmap, weaknesses & speed ladder",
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
    toast,
    dismissToast,
    configLoading,
    configError,
    reloadConfig,
  } = useAppState();

  const providerSummary =
    providers.length > 0
      ? providers.map((p) => p.name).join(" · ")
      : configLoading
        ? "Loading…"
        : "Offline";

  return (
    <div className="min-h-screen text-foreground">
      <header className="sticky top-0 z-40 border-b border-border/75 bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-4 px-5 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3.5">
            <AppLogo className="h-10 w-10 drop-shadow-[0_4px_14px_rgba(14,165,233,0.28)]" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight text-foreground">
                  Poke Meta Analyzer
                </h1>
                <Badge variant="default" className="hidden sm:inline-flex">
                  Champions VGC
                </Badge>
              </div>
              <p className="truncate text-xs text-muted-foreground">
                <span
                  data-testid="active-regulation-label"
                  className="font-semibold text-foreground/90"
                >
                  {activeRegulation.name}
                </span>{" "}
                · {providerSummary}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <span className="sr-only sm:not-sr-only">Regulation</span>
              <NativeSelect
                aria-label="Regulation"
                value={regulationId}
                onChange={(e) => setRegulationId(e.target.value as RegulationId)}
                wrapperClassName="w-44"
              >
                {regulations.map((reg) => (
                  <option key={reg.id} value={reg.id}>
                    {reg.name}
                  </option>
                ))}
              </NativeSelect>
            </label>

            <nav
              aria-label="Primary navigation"
              className="flex flex-wrap items-center gap-1 rounded-xl border border-border/80 bg-card/80 p-1 shadow-sm"
            >
              {NAV_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      "inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "border border-primary/45 bg-primary/15 text-sky-100 shadow-sm"
                        : "border border-transparent text-muted-foreground hover:bg-accent/70 hover:text-foreground",
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] space-y-6 px-5 py-6 sm:px-6">
        {configError && (
          <Alert variant="warning" className="items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <AlertDescription className="text-amber-100">
                Failed to load live server config: {configError}
              </AlertDescription>
            </div>
            <Button type="button" variant="warning" size="sm" onClick={reloadConfig}>
              <RefreshCw className="h-4 w-4" />
              Retry
            </Button>
          </Alert>
        )}

        {activeTab === "meta" && (
          <div className="space-y-6">
            <div className="space-y-1">
              <h2 className="flex items-center gap-2.5 text-xl font-bold tracking-tight">
                <BarChart3 className="h-5 w-5 text-primary" />
                Meta Explorer
              </h2>
              <p className="text-sm text-muted-foreground">
                Browse live providers, combine team sets or pokepastes explicitly, and generate a
                deterministic Threat Model for{" "}
                <span className="font-medium text-foreground/90">{activeRegulation.name}</span>.
              </p>
            </div>

            <TeamPicker />

            {activeSnapshot && <MetaDashboard snapshot={activeSnapshot} />}
          </div>
        )}

        {activeTab === "teambuilder" && <Teambuilder />}

        {activeTab === "evaluator" && <TeamEvaluator />}
      </main>

      <Toast toast={toast} onDismiss={dismissToast} />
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
