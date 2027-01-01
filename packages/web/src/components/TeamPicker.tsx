import { parsePokepasteWithMeta, renderPokepaste } from "@poke-meta-analyzer/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckSquare, Eye, Link2, Loader2, Sparkles, Square, Trophy, X, Zap } from "lucide-react";
import { analyzeMeta, fetchPasteDetails, fetchProviderTeams } from "../api";
import { useAppState } from "../state";
import type { AnalyzeRequest, ProviderId, Team } from "../types";
import { computeDefaultDateRange } from "../utils/dateRange";
import Sprite from "./Sprite";
import TeamDetailsModal from "./TeamDetailsModal";

const SEL_KEY = "pma.selected_teams.v2";
const PASTE_KEY = "pma.pastes.v2";

const SMOGON_ELO_PRESETS: readonly { label: string; value: number }[] = [
  { label: "1760+", value: 1760 },
  { label: "1630+", value: 1630 },
  { label: "1500+", value: 1500 },
  { label: "All", value: 0 },
];

const MIN_TOP_THREATS = 10;
const MAX_TOP_THREATS = 30;

function clampTopThreats(value: number): number {
  if (!Number.isFinite(value)) return 20;
  return Math.max(MIN_TOP_THREATS, Math.min(MAX_TOP_THREATS, Math.round(value)));
}

function readStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function hostOf(url: string | undefined): string {
  if (!url) return "inline";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function tooltipOf(mon: Team["pokemon"][number]): string {
  return mon.item ? `${mon.species} · ${mon.item}` : mon.species;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException
    ? err.name === "AbortError"
    : typeof err === "object" && err !== null && (err as { name?: string }).name === "AbortError";
}

interface ParsedPasteEntry {
  index: number;
  raw: string;
  team: Team | null;
  warnings: string[];
  convertedFromEvs: boolean;
  error: string | null;
}

export default function TeamPicker() {
  const {
    regulationId,
    activeRegulation,
    providers,
    configLoading,
    setActiveSnapshot,
  } = useAppState();

  const [selectedProviderId, setSelectedProviderId] = useState<ProviderId | "">("");
  const [dateRange, setDateRange] = useState<string>(() => computeDefaultDateRange());
  const [eloCutoff, setEloCutoff] = useState<number>(1630);
  const [limit, setLimit] = useState<number>(24);
  const [topThreats, setTopThreats] = useState<number>(20);

  const [fetchedTeams, setFetchedTeams] = useState<Team[]>([]);
  const [selectedTeams, setSelectedTeams] = useState<Team[]>(() =>
    readStoredJson<Team[]>(SEL_KEY, []),
  );
  const [customPastes, setCustomPastes] = useState<string[]>(() =>
    readStoredJson<string[]>(PASTE_KEY, []),
  );

  // Explicit source toggles prevent stale localStorage pastes from silently
  // overriding newly selected provider teams.
  const [includeProviderTeams, setIncludeProviderTeams] = useState<boolean>(false);
  const [includeCustomPastes, setIncludeCustomPastes] = useState<boolean>(false);
  const [includeUsageProvider, setIncludeUsageProvider] = useState<boolean>(true);

  const [loadingTeams, setLoadingTeams] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [quickAnalyzingElo, setQuickAnalyzingElo] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [detailTeam, setDetailTeam] = useState<Team | null>(null);

  // Track in-flight team-list and analysis requests so late responses from an
  // earlier regulation, provider, or superseded click are aborted and ignored.
  const teamsAbortRef = useRef<AbortController | null>(null);
  const teamsGenRef = useRef<number>(0);
  const analyzeAbortRef = useRef<AbortController | null>(null);
  const analyzeGenRef = useRef<number>(0);

  // Pick a valid provider automatically once GET /api/providers resolves.
  useEffect(() => {
    if (providers.length === 0) return;
    setSelectedProviderId((prev) => {
      if (providers.some((p) => p.id === prev)) return prev;
      const preferred =
        providers.find((p) => p.supportsUsage && p.configured !== false) ??
        providers.find((p) => p.configured !== false) ??
        providers[0];
      return preferred ? preferred.id : prev;
    });
  }, [providers]);

  // Abort and clear regulation-scoped team listings when regulation or provider changes.
  useEffect(() => {
    teamsGenRef.current += 1;
    teamsAbortRef.current?.abort();
    teamsAbortRef.current = null;
    setLoadingTeams(false);
    setFetchedTeams([]);
    setWarnings([]);
    setError("");
  }, [regulationId, selectedProviderId]);

  // Abort any in-flight analysis when switching regulations so old-regulation
  // snapshots cannot overwrite the newly selected regulation state.
  useEffect(() => {
    analyzeGenRef.current += 1;
    analyzeAbortRef.current?.abort();
    analyzeAbortRef.current = null;
    setAnalyzing(false);
    setQuickAnalyzingElo(null);
  }, [regulationId]);

  // Cancel any outstanding requests on unmount.
  useEffect(() => {
    return () => {
      teamsGenRef.current += 1;
      teamsAbortRef.current?.abort();
      analyzeGenRef.current += 1;
      analyzeAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SEL_KEY, JSON.stringify(selectedTeams));
    } catch {
      // ignore storage errors
    }
  }, [selectedTeams]);

  useEffect(() => {
    try {
      localStorage.setItem(PASTE_KEY, JSON.stringify(customPastes));
    } catch {
      // ignore storage errors
    }
  }, [customPastes]);

  const activeProvider = useMemo(
    () => providers.find((p) => p.id === selectedProviderId) ?? null,
    [providers, selectedProviderId],
  );

  // Parse custom pokepastes synchronously using the shared lossless parser so
  // users can inspect sprites, sets, SPs, and Level-50 stats in TeamDetailsModal.
  const parsedPastes = useMemo<ParsedPasteEntry[]>(() => {
    return customPastes.map((raw, index) => {
      try {
        const result = parsePokepasteWithMeta(raw, {
          regulationId,
          teamId: `pokepaste:local-${index + 1}`,
          teamName: `Custom paste ${index + 1}`,
          sourceProvider: "pokepaste",
        });
        return {
          index,
          raw,
          team: {
            ...result.team,
            name: result.team.name || `Custom paste ${index + 1}`,
          },
          warnings: result.warnings,
          convertedFromEvs: result.convertedFromEvs,
          error: null,
        };
      } catch (err: unknown) {
        return {
          index,
          raw,
          team: null,
          warnings: [],
          convertedFromEvs: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    });
  }, [customPastes, regulationId]);

  // Only teams matching the active regulation count as active provider team inputs.
  const matchingSelectedTeams = useMemo(
    () => selectedTeams.filter((t) => t.regulationId === regulationId),
    [selectedTeams, regulationId],
  );
  const staleSelectedCount = selectedTeams.length - matchingSelectedTeams.length;

  const providerNeedsAuth =
    Boolean(activeProvider?.authRequired) && activeProvider?.configured === false;
  const isPokepaste = activeProvider?.id === "pokepaste";
  const isUsageProvider = Boolean(activeProvider?.supportsUsage);
  const canFetchTeamList =
    Boolean(activeProvider?.supportsTeams) && !isPokepaste && !providerNeedsAuth;

  async function handleLoadTeams() {
    if (!activeProvider || !canFetchTeamList) return;

    teamsAbortRef.current?.abort();
    const controller = new AbortController();
    teamsAbortRef.current = controller;
    const requestGen = ++teamsGenRef.current;

    setLoadingTeams(true);
    setError("");
    setWarnings([]);
    try {
      const res = await fetchProviderTeams(
        {
          provider: activeProvider.id,
          regulationId,
          dateRange: dateRange.trim() || undefined,
          eloCutoff: activeProvider.supportsUsage ? eloCutoff : undefined,
          limit,
        },
        controller.signal,
      );
      if (requestGen !== teamsGenRef.current || controller.signal.aborted) return;
      setFetchedTeams(res.teams);
      setWarnings(res.warnings);
    } catch (err: unknown) {
      if (requestGen !== teamsGenRef.current || controller.signal.aborted || isAbortError(err)) {
        return;
      }
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (requestGen === teamsGenRef.current && !controller.signal.aborted) {
        setLoadingTeams(false);
      }
    }
  }

  function toggleTeamSelection(team: Team) {
    const exists = selectedTeams.some((item) => item.id === team.id);
    if (exists) {
      setSelectedTeams((prev) => prev.filter((item) => item.id !== team.id));
    } else {
      setSelectedTeams((prev) =>
        prev.some((item) => item.id === team.id) ? prev : [...prev, team],
      );
      setIncludeProviderTeams(true);
    }
  }

  function removeCustomPaste(index: number) {
    const next = customPastes.filter((_, i) => i !== index);
    setCustomPastes(next);
    if (next.length === 0) {
      setIncludeCustomPastes(false);
    }
  }

  const activeTeamInputs = includeProviderTeams ? matchingSelectedTeams : [];
  const activePasteInputs = includeCustomPastes ? customPastes : [];
  const useLiveUsage =
    includeUsageProvider &&
    isUsageProvider &&
    !providerNeedsAuth &&
    activeTeamInputs.length === 0 &&
    activePasteInputs.length === 0;

  const hasValidAnalysisSource =
    activeTeamInputs.length > 0 || activePasteInputs.length > 0 || useLiveUsage;

  const smogonProvider = useMemo(
    () => providers.find((p) => p.id === "smogon") ?? null,
    [providers],
  );
  const canQuickAnalyzeSmogon =
    Boolean(smogonProvider) &&
    !(smogonProvider?.authRequired && smogonProvider?.configured === false);

  async function runAnalyzeRequest(req: AnalyzeRequest, quickElo: number | null = null) {
    analyzeAbortRef.current?.abort();
    const controller = new AbortController();
    analyzeAbortRef.current = controller;
    const requestGen = ++analyzeGenRef.current;

    setAnalyzing(true);
    setQuickAnalyzingElo(quickElo);
    setError("");

    try {
      const snapshot = await analyzeMeta(req, controller.signal);
      if (requestGen !== analyzeGenRef.current || controller.signal.aborted) return;
      setActiveSnapshot(snapshot);
    } catch (err: unknown) {
      if (requestGen !== analyzeGenRef.current || controller.signal.aborted || isAbortError(err)) {
        return;
      }
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (requestGen === analyzeGenRef.current && !controller.signal.aborted) {
        setAnalyzing(false);
        setQuickAnalyzingElo(null);
      }
    }
  }

  async function handleQuickSmogonAnalyze(presetElo: number) {
    if (!canQuickAnalyzeSmogon) return;
    setEloCutoff(presetElo);
    setSelectedProviderId("smogon");
    setIncludeUsageProvider(true);
    await runAnalyzeRequest(
      {
        provider: "smogon",
        regulationId,
        eloCutoff: presetElo,
        topThreats: clampTopThreats(topThreats),
        ensureCounterFilterCoverage: true,
      },
      presetElo,
    );
  }

  async function handleAnalyze() {
    if (!hasValidAnalysisSource) return;

    const req: AnalyzeRequest = {
      regulationId,
      topThreats: clampTopThreats(topThreats),
      ensureCounterFilterCoverage: true,
      ...(dateRange.trim() ? { dateRange: dateRange.trim() } : {}),
    };

    if (activeTeamInputs.length > 0) {
      req.teams = activeTeamInputs;
    }
    if (activePasteInputs.length > 0) {
      req.pastes = activePasteInputs;
    }
    if (useLiveUsage && activeProvider) {
      req.provider = activeProvider.id;
      req.eloCutoff = eloCutoff;
    } else if (activeTeamInputs.length === 0 && activePasteInputs.length > 0) {
      req.provider = "pokepaste";
    }

    await runAnalyzeRequest(req, null);
  }

  return (
    <div className="space-y-4">
      {/* One-click Smogon Ladder quick-start presets */}
      {canQuickAnalyzeSmogon && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-500/25 bg-sky-950/20 px-4 py-3">
          <div className="flex items-center gap-2 text-xs">
            <Zap className="h-4 w-4 shrink-0 text-sky-400" />
            <span className="font-semibold text-sky-100">Smogon Ladder (1-Click):</span>
            <span className="hidden text-slate-400 sm:inline">
              Analyze {activeRegulation.name} instantly via chaos usage stats
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {SMOGON_ELO_PRESETS.map((preset) => {
              const isBusy = analyzing && quickAnalyzingElo === preset.value;
              const isActive = eloCutoff === preset.value && selectedProviderId === "smogon";
              return (
                <button
                  key={preset.value}
                  type="button"
                  disabled={analyzing}
                  onClick={() => void handleQuickSmogonAnalyze(preset.value)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                    isActive
                      ? "border-sky-400 bg-sky-500/25 text-sky-100"
                      : "border-slate-700 bg-slate-900 text-slate-200 hover:border-sky-500/60 hover:bg-sky-500/15 hover:text-sky-100"
                  }`}
                >
                  {isBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Provider & query controls */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="text-xs text-slate-400">Provider</span>
            <select
              aria-label="Provider"
              className="mt-1 block w-56 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
              value={selectedProviderId}
              disabled={configLoading || providers.length === 0}
              onChange={(e) => {
                setSelectedProviderId(e.target.value as ProviderId);
              }}
            >
              {providers.length === 0 && (
                <option value="">
                  {configLoading ? "Loading providers…" : "No providers available"}
                </option>
              )}
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.authRequired && p.configured === false ? " (auth required)" : ""}
                </option>
              ))}
            </select>
          </label>

          {activeProvider?.supportsTeams && !isPokepaste && (
            <>
              <label className="block">
                <span className="text-xs text-slate-400">Date range</span>
                <input
                  aria-label="Date range"
                  className="mt-1 block w-60 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100"
                  value={dateRange}
                  onChange={(e) => setDateRange(e.target.value)}
                  placeholder="YYYY-MM-DD to YYYY-MM-DD"
                />
              </label>

              <label className="block">
                <span className="text-xs text-slate-400"># teams</span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  className="mt-1 block w-20 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                  value={limit}
                  onChange={(e) => setLimit(Math.max(1, Math.min(60, Number(e.target.value) || 1)))}
                />
              </label>
            </>
          )}

          {isUsageProvider && (
            <label className="block">
              <span className="text-xs text-slate-400">ELO cutoff</span>
              <input
                type="number"
                min={0}
                max={3000}
                step={10}
                className="mt-1 block w-24 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                value={eloCutoff}
                onChange={(e) => setEloCutoff(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>
          )}

          <label className="block">
            <span className="text-xs text-slate-400">
              Top threats <span className="font-mono text-slate-200">({topThreats})</span>
            </span>
            <div className="mt-1 flex items-center gap-2">
              <input
                aria-label="Top threats"
                type="range"
                min={MIN_TOP_THREATS}
                max={MAX_TOP_THREATS}
                step={1}
                className="h-9 w-28 accent-sky-500"
                value={topThreats}
                onChange={(e) => setTopThreats(clampTopThreats(Number(e.target.value)))}
              />
            </div>
          </label>

          {activeProvider?.supportsTeams && !isPokepaste && (
            <button
              type="button"
              onClick={handleLoadTeams}
              disabled={loadingTeams || providerNeedsAuth}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold hover:bg-sky-500 disabled:opacity-50"
            >
              {loadingTeams && <Loader2 className="h-4 w-4 animate-spin" />}
              {loadingTeams ? "Loading…" : "Load teams"}
            </button>
          )}
        </div>

        {providerNeedsAuth && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>
              {activeProvider?.statusMessage ??
                `${activeProvider?.name} requires API credentials before teams can be fetched.`}
            </span>
          </div>
        )}

        {activeProvider && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span>Regulation: <strong className="text-slate-200">{activeRegulation.name}</strong></span>
            {activeProvider.supportsUsage && (
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
                Usage stats
              </span>
            )}
            {activeProvider.supportsTeams && (
              <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-sky-300">
                Team lists
              </span>
            )}
          </div>
        )}
      </div>

      {error && (
        <p className="flex items-center gap-1.5 rounded-lg border border-red-900 bg-red-950/50 px-3 py-2 text-sm text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}

      {warnings.length > 0 && (
        <div className="rounded-lg border border-amber-800/60 bg-amber-950/30 px-3 py-2 text-xs text-amber-200 space-y-1">
          {warnings.map((warning, idx) => (
            <div key={idx}>{warning}</div>
          ))}
        </div>
      )}

      {/* Explicit active analysis sources panel */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Active analysis sources
          </h3>
          {staleSelectedCount > 0 && (
            <span className="text-[11px] text-amber-300">
              {staleSelectedCount} saved team(s) belong to another regulation and are excluded.
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {isUsageProvider && (
            <SourcePill
              checked={includeUsageProvider && !providerNeedsAuth}
              disabled={providerNeedsAuth || activeTeamInputs.length > 0 || activePasteInputs.length > 0}
              label={`${activeProvider?.name ?? "Usage"} live stats (${eloCutoff}+)`}
              onToggle={() => setIncludeUsageProvider((v) => !v)}
            />
          )}

          <SourcePill
            checked={includeProviderTeams}
            label={`Selected teams (${matchingSelectedTeams.length})`}
            onToggle={() => setIncludeProviderTeams((v) => !v)}
          />

          <SourcePill
            checked={includeCustomPastes}
            label={`Custom pokepastes (${customPastes.length})`}
            onToggle={() => setIncludeCustomPastes((v) => !v)}
          />
        </div>

        <p className="text-[11px] text-slate-500">
          Sources are combined only when checked above. Saved pokepastes never override selected teams automatically.
        </p>
      </div>

      {/* Custom Pokepaste input & parsed preview cards */}
      {isPokepaste && (
        <div className="space-y-4">
          <PasteArea
            pasted={customPastes}
            regulationId={regulationId}
            onChange={(nextPastes) => {
              setCustomPastes(nextPastes);
              if (nextPastes.length > 0) {
                setIncludeCustomPastes(true);
              }
            }}
            onClear={() => {
              setCustomPastes([]);
              setIncludeCustomPastes(false);
            }}
          />

          {parsedPastes.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">
                  Imported pokepastes{" "}
                  <span className="text-slate-500">({parsedPastes.length})</span>
                </h2>
              </div>
              <div className="space-y-2">
                {parsedPastes.map((entry) => {
                  const team = entry.team;
                  const label = team?.name || `Custom paste ${entry.index + 1}`;
                  return (
                    <div
                      key={`paste-${entry.index}`}
                      className="flex items-center gap-3 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2"
                    >
                      {team && team.pokemon.length > 0 && (
                        <div className="flex items-center shrink-0">
                          {team.pokemon.slice(0, 6).map((p, idx) => (
                            <Sprite
                              key={`paste-${entry.index}-${p.speciesId}-${idx}`}
                              info={p}
                              size={30}
                              title={tooltipOf(p)}
                              className="-ml-1 rounded-full bg-slate-800/80 ring-1 ring-slate-700 first:ml-0"
                            />
                          ))}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold">{label}</div>
                        <div className="truncate text-xs text-slate-400">
                          {entry.error
                            ? `Parse error: ${entry.error}`
                            : [
                                `${team?.pokemon.length ?? 0} mons`,
                                "pokepaste",
                                entry.convertedFromEvs ? "converted from EVs" : "",
                                entry.warnings.length > 0
                                  ? `${entry.warnings.length} warning(s)`
                                  : "",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                        </div>
                      </div>
                      {team && team.pokemon.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setDetailTeam(team)}
                          title="View team details"
                          aria-label={`View details for ${label}`}
                          className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:bg-slate-800 hover:text-sky-300"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => removeCustomPaste(entry.index)}
                        title="Remove"
                        aria-label={`Remove ${label}`}
                        className="p-1 text-slate-500 hover:text-red-400"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Provider team grid */}
      {!isPokepaste && fetchedTeams.length > 0 && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {fetchedTeams.map((team, idx) => {
            const active = selectedTeams.some((s) => s.id === team.id);
            return (
              <div
                key={team.id}
                role="button"
                tabIndex={0}
                onClick={() => toggleTeamSelection(team)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    toggleTeamSelection(team);
                  }
                }}
                className={`cursor-pointer rounded-xl border p-3 text-left transition ${
                  active
                    ? "border-sky-500 bg-sky-500/10"
                    : "border-slate-800 bg-slate-900 hover:border-slate-600"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="block truncate text-sm font-semibold">
                      {team.name || `Team ${idx + 1}`}
                    </span>
                    <div className="mt-0.5 text-xs text-slate-400">
                      {[team.record, `${team.pokemon.length} mons`].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {team.placement === 1 && <Trophy className="h-4 w-4 text-amber-400" />}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDetailTeam(team);
                      }}
                      title="View team details"
                      aria-label={`View details for ${team.name || `Team ${idx + 1}`}`}
                      className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:bg-slate-800 hover:text-sky-300"
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="mt-2 flex gap-1.5">
                  {team.pokemon.slice(0, 6).map((p, monIdx) => (
                    <Sprite
                      key={`${team.id}-${p.speciesId}-${monIdx}`}
                      info={p}
                      size={40}
                      title={tooltipOf(p)}
                      className="rounded-lg bg-slate-800"
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Selected teams summary */}
      {matchingSelectedTeams.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              Selected teams{" "}
              <span className="text-slate-500">({matchingSelectedTeams.length})</span>
            </h2>
            <button
              type="button"
              onClick={() => {
                setSelectedTeams((prev) => prev.filter((t) => t.regulationId !== regulationId));
                setIncludeProviderTeams(false);
              }}
              className="text-xs text-slate-400 hover:text-red-400"
            >
              Clear current regulation
            </button>
          </div>
          <div className="space-y-2">
            {matchingSelectedTeams.map((team) => (
              <div
                key={team.id}
                className="flex items-center gap-3 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2"
              >
                <div className="flex items-center">
                  {team.pokemon.slice(0, 6).map((p, idx) => (
                    <Sprite
                      key={`${team.id}-${p.speciesId}-${idx}`}
                      info={p}
                      size={30}
                      title={tooltipOf(p)}
                      className="-ml-1 rounded-full bg-slate-800/80 ring-1 ring-slate-700 first:ml-0"
                    />
                  ))}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{team.name || "Team"}</div>
                  <div className="truncate text-xs text-slate-400">
                    {[team.record, team.sourceProvider ?? hostOf(team.sourceUrl)]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailTeam(team)}
                  title="View team details"
                  aria-label={`View details for ${team.name || "Team"}`}
                  className="p-1 text-slate-400 hover:text-sky-300"
                >
                  <Eye className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleTeamSelection(team)}
                  title="Remove"
                  aria-label={`Remove ${team.name || "Team"}`}
                  className="p-1 text-slate-500 hover:text-red-400"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Action bar */}
      <div className="sticky bottom-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/90 px-4 py-3 backdrop-blur">
        <span className="text-sm text-slate-300">
          {useLiveUsage && `Ready: ${activeProvider?.name} usage (${activeRegulation.name})`}
          {!useLiveUsage && hasValidAnalysisSource && (
            <>
              Ready: {[
                activeTeamInputs.length > 0 ? `${activeTeamInputs.length} team(s)` : "",
                activePasteInputs.length > 0 ? `${activePasteInputs.length} paste(s)` : "",
              ]
                .filter(Boolean)
                .join(" + ")}
            </>
          )}
          {!hasValidAnalysisSource && "Select or enable at least one analysis source above."}
        </span>
        <button
          type="button"
          disabled={!hasValidAnalysisSource || analyzing}
          onClick={handleAnalyze}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold hover:bg-emerald-500 disabled:opacity-40"
        >
          {analyzing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          {analyzing ? "Analyzing…" : "Analyze Meta"}
        </button>
      </div>

      {detailTeam && (
        <TeamDetailsModal
          team={detailTeam}
          regulationId={regulationId}
          onClose={() => setDetailTeam(null)}
        />
      )}
    </div>
  );
}

function SourcePill({
  checked,
  disabled = false,
  label,
  onToggle,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      onClick={onToggle}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
        disabled
          ? "cursor-not-allowed border-slate-800 bg-slate-950/60 text-slate-600"
          : checked
            ? "border-sky-500/60 bg-sky-500/15 text-sky-200"
            : "border-slate-700 bg-slate-950 text-slate-400 hover:border-slate-500 hover:text-slate-200"
      }`}
    >
      {checked ? (
        <CheckSquare className="h-3.5 w-3.5 shrink-0" />
      ) : (
        <Square className="h-3.5 w-3.5 shrink-0" />
      )}
      {label}
    </button>
  );
}

function PasteArea({
  pasted,
  regulationId,
  onChange,
  onClear,
}: {
  pasted: string[];
  regulationId: Team["regulationId"];
  onChange: (next: string[]) => void;
  onClear: () => void;
}) {
  const [text, setText] = useState(() => (pasted.length > 0 ? pasted.join("\n\n---\n\n") : ""));
  const [pasteUrl, setPasteUrl] = useState("");
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [urlError, setUrlError] = useState("");

  const blockCount = text
    .split(/^\s*---+\s*$/m)
    .map((b) => b.trim())
    .filter(Boolean).length;

  function importPastes() {
    const blocks = text
      .split(/^\s*---+\s*$/m)
      .map((b) => b.trim())
      .filter(Boolean);
    onChange(blocks);
  }

  async function handleFetchUrl() {
    const trimmed = pasteUrl.trim();
    if (!trimmed) return;

    setFetchingUrl(true);
    setUrlError("");
    try {
      const res = await fetchPasteDetails(trimmed, regulationId);
      const rendered = renderPokepaste(res.team, { label: "SPs" }).trim();
      if (!rendered) {
        setUrlError("Fetched paste contained no Pokémon sets.");
        return;
      }
      const nextPastes = [...pasted, rendered];
      setText(nextPastes.join("\n\n---\n\n"));
      onChange(nextPastes);
      setPasteUrl("");
    } catch (err: unknown) {
      setUrlError(err instanceof Error ? err.message : String(err));
    } finally {
      setFetchingUrl(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-[240px] flex-1">
          <span className="flex items-center gap-1 text-xs text-slate-400">
            <Link2 className="h-3.5 w-3.5" />
            Fetch from URL (pokepast.es, pokepaste.es, gist, pastebin)
          </span>
          <input
            aria-label="Pokepaste URL"
            type="url"
            className="mt-1 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
            value={pasteUrl}
            onChange={(e) => setPasteUrl(e.target.value)}
            placeholder="https://pokepast.es/..."
          />
        </label>
        <button
          type="button"
          disabled={fetchingUrl || !pasteUrl.trim()}
          onClick={() => void handleFetchUrl()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
        >
          {fetchingUrl && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Fetch URL
        </button>
      </div>

      {urlError && (
        <p className="flex items-center gap-1.5 rounded-lg border border-red-900 bg-red-950/50 px-3 py-1.5 text-xs text-red-300">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {urlError}
        </p>
      )}

      <p className="text-sm text-slate-400">
        Paste one or more Champions pokepastes below (separate each team with a line of{" "}
        <code className="text-slate-200">---</code>).
      </p>
      <textarea
        aria-label="Pokepaste input"
        className="h-64 w-full rounded-xl border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-100"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={
          "Garchomp @ Life Orb\nAbility: Rough Skin\nLevel: 50\nSPs: 2 HP / 32 Atk / 32 Spe\nJolly Nature\n- Earthquake\n- Dragon Claw\n- Rock Slide\n- Protect\n\n---\n\n..."
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={importPastes}
          className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold hover:bg-sky-500"
        >
          Import {blockCount} {blockCount === 1 ? "paste" : "pastes"}
        </button>
        {pasted.length > 0 && (
          <>
            <span className="text-xs text-slate-400">{pasted.length} loaded</span>
            <button
              type="button"
              onClick={() => {
                setText("");
                setUrlError("");
                onClear();
              }}
              className="text-xs text-slate-400 hover:text-red-400"
            >
              Clear pastes
            </button>
          </>
        )}
      </div>
    </div>
  );
}
