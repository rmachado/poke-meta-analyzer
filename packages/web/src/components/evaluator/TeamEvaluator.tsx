import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Grid3X3,
  RefreshCw,
  Wrench,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { evaluateTeamApi } from "../../api";
import { useAppState } from "../../state";
import type { CalcFieldOptions, EvaluateResponse, StatLine } from "../../types";
import DefensiveCoveragePanel from "./DefensiveCoveragePanel";
import {
  HEATMAP_FIELD_DEFAULTS,
  getApiFieldKey,
  type HeatmapFieldState,
} from "./evaluatorUtils";
import InlineCalcDrawer from "./InlineCalcDrawer";
import InterleavedSpeedLadder from "./InterleavedSpeedLadder";
import MatchupHeatmap from "./MatchupHeatmap";

const EVALUATE_DEBOUNCE_MS = 180;

export default function TeamEvaluator() {
  const {
    regulationId,
    activeRegulation,
    activeSnapshot,
    activeTeam,
    activeTeamEpoch,
    patchTeamSlot,
    setActiveTab,
    focusThreatCounters,
    showToast,
  } = useAppState();

  const [heatmapField, setHeatmapField] = useState<HeatmapFieldState>(HEATMAP_FIELD_DEFAULTS);
  const [selectedCell, setSelectedCell] = useState<{
    teamSlot: number;
    threatIndex: number;
  } | null>(null);
  const [evalState, setEvalState] = useState<{
    baseKey: string;
    fullKey: string;
    result: EvaluateResponse;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [retryToken, setRetryToken] = useState(0);

  const evalSeqRef = useRef(0);

  const threats = activeSnapshot?.threatModel.threats ?? [];
  const apiFieldKey = useMemo(() => getApiFieldKey(heatmapField), [heatmapField]);
  const apiField = useMemo(
    () => JSON.parse(apiFieldKey) as CalcFieldOptions,
    [apiFieldKey],
  );

  const basePayloadKey = useMemo(() => {
    if (!activeSnapshot || activeTeam.pokemon.length === 0) return "";
    return JSON.stringify({
      teamId: activeTeam.id,
      regulationId,
      pokemon: activeTeam.pokemon,
      snapshotGeneratedAt: activeSnapshot.threatModel.generatedAt,
      sourceSummary: activeSnapshot.threatModel.sourceSummary,
      threatSig: activeSnapshot.threatModel.threats.map((t) => ({
        id: t.pokemon.speciesId,
        usage: t.usagePercent,
        item: t.pokemon.item,
        ability: t.pokemon.ability,
        nature: t.pokemon.nature,
        sps: t.pokemon.sps,
        moves: t.pokemon.moves,
      })),
    });
  }, [activeSnapshot, activeTeam.id, activeTeam.pokemon, regulationId]);

  const fullPayloadKey = basePayloadKey ? `${basePayloadKey}|${apiFieldKey}` : "";

  // Auto-evaluate whenever the active team, active meta snapshot, regulation,
  // or damage-affecting heatmap field toggles change.
  useEffect(() => {
    if (!activeSnapshot || activeTeam.pokemon.length === 0) {
      evalSeqRef.current += 1;
      setEvalState(null);
      setLoading(false);
      setError("");
      setSelectedCell(null);
      return;
    }

    const seq = ++evalSeqRef.current;
    const controller = new AbortController();
    const requestBaseKey = basePayloadKey;
    const requestFullKey = fullPayloadKey;
    setLoading(true);
    setError("");

    const timer = setTimeout(() => {
      evaluateTeamApi(
        {
          regulationId,
          team: {
            id: activeTeam.id,
            name: activeTeam.name,
            regulationId,
            pokemon: activeTeam.pokemon,
          },
          threatModel: activeSnapshot.threatModel,
          field: apiField,
        },
        controller.signal,
      )
        .then((result) => {
          if (seq !== evalSeqRef.current || controller.signal.aborted) return;
          setEvalState({ baseKey: requestBaseKey, fullKey: requestFullKey, result });
        })
        .catch((err: unknown) => {
          if (seq !== evalSeqRef.current || controller.signal.aborted) return;
          setError(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          if (seq === evalSeqRef.current && !controller.signal.aborted) {
            setLoading(false);
          }
        });
    }, EVALUATE_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    activeSnapshot,
    activeTeam,
    apiField,
    basePayloadKey,
    fullPayloadKey,
    regulationId,
    retryToken,
  ]);

  // Keep showing the previous evaluation for the same team+snapshot while a field toggle updates;
  // avoid showing stale data from a different team or snapshot.
  const displayedEvaluation =
    evalState && evalState.baseKey === basePayloadKey ? evalState.result : null;

  const selectedTeamMon =
    selectedCell !== null ? activeTeam.pokemon[selectedCell.teamSlot] : undefined;
  const selectedThreat =
    selectedCell !== null ? threats[selectedCell.threatIndex] : undefined;

  function handleApplySp(slotIndex: number, nextSps: StatLine) {
    const mon = activeTeam.pokemon[slotIndex];
    if (!mon) return;
    patchTeamSlot(activeTeam.id, slotIndex, mon.speciesId, activeTeamEpoch, (cur) => ({
      ...cur,
      sps: { ...nextSps },
    }));
    showToast(`Applied SP spread to ${mon.species} (slot ${slotIndex + 1}).`, "success");
  }

  // Empty states
  if (!activeSnapshot || activeTeam.pokemon.length === 0) {
    return (
      <section aria-label="Team Evaluator" className="space-y-4">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Grid3X3 className="h-4 w-4 text-emerald-400" />
            Team Evaluator
          </h2>
          <p className="text-xs text-slate-400">
            Live {activeRegulation.name} matchup heatmap, defensive weakness profile, offensive
            coverage gaps, inline calc drawer, and interleaved speed ladder.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <BarChart3
                className={`h-4 w-4 ${activeSnapshot ? "text-emerald-400" : "text-amber-400"}`}
              />
              Meta Snapshot
            </div>
            {activeSnapshot ? (
              <p className="text-xs text-emerald-300">
                Loaded: {activeSnapshot.threatModel.sourceSummary} (
                {activeSnapshot.threatModel.threats.length} threats).
              </p>
            ) : (
              <>
                <p className="text-xs text-slate-400">
                  No Meta Snapshot loaded for{" "}
                  <strong className="text-slate-200">{activeRegulation.name}</strong> yet. Run an
                  analysis in Meta Explorer to populate threats and counters.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab("meta")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/20"
                >
                  Open Meta Explorer
                </button>
              </>
            )}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Wrench
                className={`h-4 w-4 ${activeTeam.pokemon.length > 0 ? "text-emerald-400" : "text-amber-400"}`}
              />
              Active Team
            </div>
            {activeTeam.pokemon.length > 0 ? (
              <p className="text-xs text-emerald-300">
                {activeTeam.name} ({activeTeam.pokemon.length}/6 Pokémon ready).
              </p>
            ) : (
              <>
                <p className="text-xs text-slate-400">
                  Your active team <strong className="text-slate-200">{activeTeam.name}</strong> has
                  no Pokémon yet. Add or import a team in the Teambuilder to evaluate it live.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab("teambuilder")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/20"
                >
                  Open Teambuilder
                </button>
              </>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Team Evaluator" className="space-y-6">
      {/* Header & Summary Strip */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Grid3X3 className="h-4 w-4 text-emerald-400" />
            Team Evaluator · {activeTeam.name}
          </h2>
          <p className="text-xs text-slate-400">
            {activeRegulation.name} · {activeTeam.pokemon.length}/6 Pokémon vs{" "}
            {activeSnapshot.threatModel.threats.length} threats (
            {activeSnapshot.threatModel.sourceSummary})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {displayedEvaluation &&
            (() => {
              const issueCount =
                displayedEvaluation.validation.teamIssues.length +
                Object.values(displayedEvaluation.validation.pokemonIssues).reduce(
                  (sum, list) => sum + list.length,
                  0,
                );
              return (
                <>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-medium ${
                      displayedEvaluation.validation.valid
                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                        : "border-amber-500/40 bg-amber-500/15 text-amber-200"
                    }`}
                  >
                    {displayedEvaluation.validation.valid ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <AlertCircle className="h-3.5 w-3.5" />
                    )}
                    {displayedEvaluation.validation.valid
                      ? "Legal"
                      : `${issueCount} legality issue${issueCount === 1 ? "" : "s"}`}
                  </span>
                  <span className="rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 font-medium capitalize text-sky-200">
                    {displayedEvaluation.playstyle.primary.replace("-", " ")}
                  </span>
                </>
              );
            })()}
          <button
            type="button"
            onClick={() => setRetryToken((n) => n + 1)}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-slate-300 hover:border-slate-500 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            {loading ? "Evaluating…" : "Re-evaluate"}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs text-rose-200"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            Evaluation failed: {error}
          </span>
          <button
            type="button"
            onClick={() => setRetryToken((n) => n + 1)}
            className="rounded-lg border border-rose-500/50 px-2.5 py-1 hover:bg-rose-900/40"
          >
            Retry
          </button>
        </div>
      )}

      {!displayedEvaluation && loading && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-center text-xs text-slate-400">
          Evaluating {activeTeam.name} against {threats.length} meta threats…
        </div>
      )}

      {displayedEvaluation && (
        <>
          {/* 1. Defensive Weakness & Offensive Coverage Gaps */}
          <DefensiveCoveragePanel
            defensiveProfile={displayedEvaluation.defensiveProfile}
            offensiveCoverage={displayedEvaluation.offensiveCoverage}
            threats={threats}
            regulationId={regulationId}
            onViewThreatCounters={focusThreatCounters}
          />

          {/* 2. 6 × N Matchup Heatmap */}
          <MatchupHeatmap
            teamPokemon={activeTeam.pokemon}
            threats={threats}
            matchupMatrix={displayedEvaluation.matchupMatrix}
            regulationId={regulationId}
            field={heatmapField}
            loading={loading}
            onChangeField={setHeatmapField}
            onResetField={() => setHeatmapField(HEATMAP_FIELD_DEFAULTS)}
            onSelectCell={({ teamSlot, threatIndex }) =>
              setSelectedCell({ teamSlot, threatIndex })
            }
          />
        </>
      )}

      {/* 4. Interleaved Team vs. Meta Speed Ladder (always live client-side) */}
      <InterleavedSpeedLadder
        teamPokemon={activeTeam.pokemon}
        threatModel={activeSnapshot.threatModel}
        regulationId={regulationId}
      />

      {/* 3. Inline Breakpoint & SP-Tuning Calc Drawer */}
      {selectedCell && selectedTeamMon && selectedThreat && (
        <InlineCalcDrawer
          teamSlot={selectedCell.teamSlot}
          teamMon={selectedTeamMon}
          threatMon={selectedThreat.pokemon}
          regulationId={regulationId}
          initialField={heatmapField}
          onApplySp={handleApplySp}
          onClose={() => setSelectedCell(null)}
        />
      )}
    </section>
  );
}
