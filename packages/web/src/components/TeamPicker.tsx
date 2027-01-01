import { parsePokepasteWithMeta, renderPokepaste } from "@poke-meta-analyzer/shared";
import {
  AlertCircle,
  CheckSquare,
  Eye,
  Link2,
  Loader2,
  Sparkles,
  Square,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { analyzeMeta, fetchPasteDetails, fetchProviderTeams } from "../api";
import { cn } from "../lib/utils";
import { useAppState } from "../state";
import type { AnalyzeRequest, ProviderId, Team } from "../types";
import { computeDefaultDateRange } from "../utils/dateRange";
import Sprite from "./Sprite";
import TeamDetailsModal from "./TeamDetailsModal";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Card,
  CardContent,
  Input,
  Label,
  NativeSelect,
  Textarea,
} from "./ui";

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
    : typeof err === "object" &&
        err !== null &&
        (err as { name?: string }).name === "AbortError";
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

  const [includeProviderTeams, setIncludeProviderTeams] = useState<boolean>(false);
  const [includeCustomPastes, setIncludeCustomPastes] = useState<boolean>(false);
  const [includeUsageProvider, setIncludeUsageProvider] = useState<boolean>(true);

  const [loadingTeams, setLoadingTeams] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [quickAnalyzingElo, setQuickAnalyzingElo] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [detailTeam, setDetailTeam] = useState<Team | null>(null);

  const teamsAbortRef = useRef<AbortController | null>(null);
  const teamsGenRef = useRef<number>(0);
  const analyzeAbortRef = useRef<AbortController | null>(null);
  const analyzeGenRef = useRef<number>(0);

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

  useEffect(() => {
    teamsGenRef.current += 1;
    teamsAbortRef.current?.abort();
    teamsAbortRef.current = null;
    setLoadingTeams(false);
    setFetchedTeams([]);
    setWarnings([]);
    setError("");
  }, [regulationId, selectedProviderId]);

  useEffect(() => {
    analyzeGenRef.current += 1;
    analyzeAbortRef.current?.abort();
    analyzeAbortRef.current = null;
    setAnalyzing(false);
    setQuickAnalyzingElo(null);
  }, [regulationId]);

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
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-gradient-to-r from-sky-950/50 via-card/90 to-indigo-950/35 px-5 py-3.5 shadow-panel">
          <div className="flex items-center gap-3 text-sm">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-primary/35 bg-primary/15 text-primary">
              <Zap className="h-4 w-4" />
            </div>
            <div>
              <div className="font-semibold text-sky-100">Smogon Ladder (1-Click)</div>
              <div className="text-xs text-muted-foreground">
                Analyze {activeRegulation.name} instantly via chaos usage stats
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {SMOGON_ELO_PRESETS.map((preset) => {
              const isBusy = analyzing && quickAnalyzingElo === preset.value;
              const isActive = eloCutoff === preset.value && selectedProviderId === "smogon";
              return (
                <Button
                  key={preset.value}
                  type="button"
                  size="sm"
                  variant={isActive ? "primary-soft" : "outline"}
                  disabled={analyzing}
                  onClick={() => void handleQuickSmogonAnalyze(preset.value)}
                  className={cn(
                    "font-semibold tabular-nums",
                    isActive && "border-primary/70 ring-1 ring-primary/30",
                  )}
                >
                  {isBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                  {preset.label}
                </Button>
              );
            })}
          </div>
        </div>
      )}

      {/* Provider & query controls */}
      <Card>
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap items-end gap-4">
            <label className="block space-y-1.5">
              <Label>Provider</Label>
              <NativeSelect
                aria-label="Provider"
                wrapperClassName="w-60"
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
              </NativeSelect>
            </label>

            {activeProvider?.supportsTeams && !isPokepaste && (
              <>
                <label className="block space-y-1.5">
                  <Label>Date range</Label>
                  <Input
                    aria-label="Date range"
                    className="w-64 font-mono text-xs"
                    value={dateRange}
                    onChange={(e) => setDateRange(e.target.value)}
                    placeholder="YYYY-MM-DD to YYYY-MM-DD"
                  />
                </label>

                <label className="block space-y-1.5">
                  <Label># teams</Label>
                  <Input
                    type="number"
                    min={1}
                    max={60}
                    className="w-24 tabular-nums"
                    value={limit}
                    onChange={(e) =>
                      setLimit(Math.max(1, Math.min(60, Number(e.target.value) || 1)))
                    }
                  />
                </label>
              </>
            )}

            {isUsageProvider && (
              <label className="block space-y-1.5">
                <Label>ELO cutoff</Label>
                <Input
                  type="number"
                  min={0}
                  max={3000}
                  step={10}
                  className="w-28 tabular-nums"
                  value={eloCutoff}
                  onChange={(e) => setEloCutoff(Math.max(0, Number(e.target.value) || 0))}
                />
              </label>
            )}

            <label className="block space-y-1.5">
              <Label>
                Top threats{" "}
                <span className="font-mono text-foreground tabular-nums">({topThreats})</span>
              </Label>
              <div className="flex h-10 items-center">
                <input
                  aria-label="Top threats"
                  type="range"
                  min={MIN_TOP_THREATS}
                  max={MAX_TOP_THREATS}
                  step={1}
                  className="pma-slider w-36"
                  style={
                    {
                      "--slider-fill": `${((topThreats - MIN_TOP_THREATS) / (MAX_TOP_THREATS - MIN_TOP_THREATS)) * 100}%`,
                    } as CSSProperties
                  }
                  value={topThreats}
                  onChange={(e) => setTopThreats(clampTopThreats(Number(e.target.value)))}
                />
              </div>
            </label>

            {activeProvider?.supportsTeams && !isPokepaste && (
              <Button
                type="button"
                onClick={handleLoadTeams}
                disabled={loadingTeams || providerNeedsAuth}
                className="font-semibold"
              >
                {loadingTeams && <Loader2 className="h-4 w-4 animate-spin" />}
                {loadingTeams ? "Loading…" : "Load teams"}
              </Button>
            )}
          </div>

          {providerNeedsAuth && (
            <Alert variant="warning">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                {activeProvider?.statusMessage ??
                  `${activeProvider?.name} requires API credentials before teams can be fetched.`}
              </AlertDescription>
            </Alert>
          )}

          {activeProvider && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>
                Regulation:{" "}
                <strong className="text-foreground">{activeRegulation.name}</strong>
              </span>
              {activeProvider.supportsUsage && (
                <Badge variant="success">Usage stats</Badge>
              )}
              {activeProvider.supportsTeams && (
                <Badge variant="default">Team lists</Badge>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {warnings.length > 0 && (
        <Alert variant="warning" className="flex-col gap-1">
          {warnings.map((warning, idx) => (
            <div key={idx}>{warning}</div>
          ))}
        </Alert>
      )}

      {/* Explicit active analysis sources panel */}
      <Card>
        <CardContent className="space-y-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Active analysis sources
            </h3>
            {staleSelectedCount > 0 && (
              <span className="text-xs text-amber-300">
                {staleSelectedCount} saved team(s) belong to another regulation and are excluded.
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-2.5">
            {isUsageProvider && (
              <SourcePill
                checked={includeUsageProvider && !providerNeedsAuth}
                disabled={
                  providerNeedsAuth ||
                  activeTeamInputs.length > 0 ||
                  activePasteInputs.length > 0
                }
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

          <p className="text-xs text-muted-foreground">
            Sources are combined only when checked above. Saved pokepastes never override selected
            teams automatically.
          </p>
        </CardContent>
      </Card>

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
            <Card>
              <CardContent className="space-y-3 p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">
                    Imported pokepastes{" "}
                    <span className="text-muted-foreground">({parsedPastes.length})</span>
                  </h2>
                </div>
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {parsedPastes.map((entry) => {
                    const team = entry.team;
                    const label = team?.name || `Custom paste ${entry.index + 1}`;
                    return (
                      <div
                        key={`paste-${entry.index}`}
                        className="surface-inset flex items-center gap-3 px-3.5 py-2.5"
                      >
                        {team && team.pokemon.length > 0 && (
                          <div className="flex shrink-0 items-center">
                            {team.pokemon.slice(0, 6).map((p, idx) => (
                              <Sprite
                                key={`paste-${entry.index}-${p.speciesId}-${idx}`}
                                info={p}
                                size={32}
                                title={tooltipOf(p)}
                                className="-ml-1 rounded-full bg-secondary ring-1 ring-border first:ml-0"
                              />
                            ))}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold">{label}</div>
                          <div className="truncate text-xs text-muted-foreground">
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
                          <Button
                            type="button"
                            variant="outline"
                            size="icon-sm"
                            onClick={() => setDetailTeam(team)}
                            title="View team details"
                            aria-label={`View details for ${label}`}
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => removeCustomPaste(entry.index)}
                          title="Remove"
                          aria-label={`Remove ${label}`}
                          className="text-muted-foreground hover:text-rose-400"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Provider team grid */}
      {!isPokepaste && fetchedTeams.length > 0 && (
        <div className="max-h-[520px] overflow-y-auto pr-1">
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
                  className={cn(
                    "cursor-pointer rounded-2xl border p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-primary/70 bg-primary/10 shadow-glow"
                      : "border-border/80 bg-card/85 hover:border-slate-500/80 hover:bg-card",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="block truncate text-sm font-semibold">
                        {team.name || `Team ${idx + 1}`}
                      </span>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {[team.record, `${team.pokemon.length} mons`].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {team.placement === 1 && <Trophy className="h-4 w-4 text-amber-400" />}
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDetailTeam(team);
                        }}
                        title="View team details"
                        aria-label={`View details for ${team.name || `Team ${idx + 1}`}`}
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {team.pokemon.slice(0, 6).map((p, monIdx) => (
                      <div
                        key={`${team.id}-${p.speciesId}-${monIdx}`}
                        className="flex h-11 w-11 items-center justify-center rounded-xl border border-border/70 bg-muted/60"
                      >
                        <Sprite info={p} size={38} title={tooltipOf(p)} />
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Selected teams summary */}
      {matchingSelectedTeams.length > 0 && (
        <Card>
          <CardContent className="space-y-3 p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">
                Selected teams{" "}
                <span className="text-muted-foreground">({matchingSelectedTeams.length})</span>
              </h2>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => {
                  setSelectedTeams((prev) =>
                    prev.filter((t) => t.regulationId !== regulationId),
                  );
                  setIncludeProviderTeams(false);
                }}
                className="text-muted-foreground hover:text-rose-400"
              >
                Clear current regulation
              </Button>
            </div>
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {matchingSelectedTeams.map((team) => (
                <div
                  key={team.id}
                  className="surface-inset flex items-center gap-3 px-3.5 py-2.5"
                >
                  <div className="flex shrink-0 items-center">
                    {team.pokemon.slice(0, 6).map((p, idx) => (
                      <Sprite
                        key={`${team.id}-${p.speciesId}-${idx}`}
                        info={p}
                        size={32}
                        title={tooltipOf(p)}
                        className="-ml-1 rounded-full bg-secondary ring-1 ring-border first:ml-0"
                      />
                    ))}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{team.name || "Team"}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {[team.record, team.sourceProvider ?? hostOf(team.sourceUrl)]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    onClick={() => setDetailTeam(team)}
                    title="View team details"
                    aria-label={`View details for ${team.name || "Team"}`}
                  >
                    <Eye className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => toggleTeamSelection(team)}
                    title="Remove"
                    aria-label={`Remove ${team.name || "Team"}`}
                    className="text-muted-foreground hover:text-rose-400"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Action bar */}
      <div className="sticky bottom-4 z-30 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/90 bg-card/90 px-5 py-3.5 shadow-2xl backdrop-blur-xl">
        <span className="text-sm text-foreground/85">
          {useLiveUsage && `Ready: ${activeProvider?.name} usage (${activeRegulation.name})`}
          {!useLiveUsage && hasValidAnalysisSource && (
            <>
              Ready:{" "}
              {[
                activeTeamInputs.length > 0 ? `${activeTeamInputs.length} team(s)` : "",
                activePasteInputs.length > 0 ? `${activePasteInputs.length} paste(s)` : "",
              ]
                .filter(Boolean)
                .join(" + ")}
            </>
          )}
          {!hasValidAnalysisSource && "Select or enable at least one analysis source above."}
        </span>
        <Button
          type="button"
          variant="success"
          size="lg"
          disabled={!hasValidAnalysisSource || analyzing}
          onClick={handleAnalyze}
        >
          {analyzing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          {analyzing ? "Analyzing…" : "Analyze Meta"}
        </Button>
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
      className={cn(
        "inline-flex min-h-[38px] items-center gap-2 rounded-full border px-4 py-1.5 text-[13px] font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        disabled
          ? "cursor-not-allowed border-border/60 bg-background/40 text-muted-foreground/50"
          : checked
            ? "border-primary/60 bg-primary/15 text-sky-100 shadow-sm"
            : "border-border bg-background/70 text-muted-foreground hover:border-slate-500 hover:text-foreground",
      )}
    >
      {checked ? (
        <CheckSquare className="h-4 w-4 shrink-0 text-primary" />
      ) : (
        <Square className="h-4 w-4 shrink-0" />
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
    <Card>
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-[260px] flex-1 space-y-1.5">
            <Label className="flex items-center gap-1.5">
              <Link2 className="h-4 w-4" />
              Fetch from URL (pokepast.es, pokepaste.es, gist, pastebin)
            </Label>
            <Input
              aria-label="Pokepaste URL"
              type="url"
              value={pasteUrl}
              onChange={(e) => setPasteUrl(e.target.value)}
              placeholder="https://pokepast.es/..."
            />
          </label>
          <Button
            type="button"
            variant="primary-soft"
            disabled={fetchingUrl || !pasteUrl.trim()}
            onClick={() => void handleFetchUrl()}
          >
            {fetchingUrl && <Loader2 className="h-4 w-4 animate-spin" />}
            Fetch URL
          </Button>
        </div>

        {urlError && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{urlError}</AlertDescription>
          </Alert>
        )}

        <p className="text-sm text-muted-foreground">
          Paste one or more Champions pokepastes below (separate each team with a line of{" "}
          <code className="rounded bg-muted px-1.5 py-0.5 text-foreground">---</code>).
        </p>
        <Textarea
          aria-label="Pokepaste input"
          className="h-64 font-mono text-xs"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            "Garchomp @ Life Orb\nAbility: Rough Skin\nLevel: 50\nSPs: 2 HP / 32 Atk / 32 Spe\nJolly Nature\n- Earthquake\n- Dragon Claw\n- Rock Slide\n- Protect\n\n---\n\n..."
          }
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={importPastes} className="font-semibold">
            Import {blockCount} {blockCount === 1 ? "paste" : "pastes"}
          </Button>
          {pasted.length > 0 && (
            <>
              <span className="text-xs text-muted-foreground">{pasted.length} loaded</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setText("");
                  setUrlError("");
                  onClear();
                }}
                className="text-muted-foreground hover:text-rose-400"
              >
                Clear pastes
              </Button>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
