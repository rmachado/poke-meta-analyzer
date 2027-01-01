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
import type { CalcFieldOptions, EvaluateResponse, PokemonSet, StatLine } from "../../types";
import { Alert, AlertDescription, Badge, Button, Card } from "../ui";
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
    addPokemonToTeam,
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
  const apiField = useMemo(() => JSON.parse(apiFieldKey) as CalcFieldOptions, [apiFieldKey]);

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

  function handleAddToTeam(pokemon: PokemonSet) {
    const result = addPokemonToTeam(pokemon);
    if (result.added) {
      showToast(`Added ${pokemon.species} to Teambuilder slot ${result.slot}/6`, "success");
    } else if (result.reason === "duplicate") {
      showToast(`${pokemon.species} is already on your team`, "info");
    } else {
      showToast("Teambuilder is full (6/6). Remove a Pokémon first.", "warning");
    }
  }

  if (!activeSnapshot || activeTeam.pokemon.length === 0) {
    return (
      <section aria-label="Team Evaluator" className="space-y-5">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2.5 text-xl font-bold tracking-tight">
            <Grid3X3 className="h-5 w-5 text-emerald-400" />
            Team Evaluator
          </h2>
          <p className="text-sm text-muted-foreground">
            Live {activeRegulation.name} matchup heatmap, defensive weakness profile, offensive
            coverage gaps, inline calc drawer, and interleaved speed ladder.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Card className="space-y-3 p-6">
            <div className="flex items-center gap-2.5 text-base font-semibold text-foreground">
              <BarChart3
                className={`h-5 w-5 ${activeSnapshot ? "text-emerald-400" : "text-amber-400"}`}
              />
              Meta Snapshot
            </div>
            {activeSnapshot ? (
              <p className="text-sm text-emerald-300">
                Loaded: {activeSnapshot.threatModel.sourceSummary} (
                {activeSnapshot.threatModel.threats.length} threats).
              </p>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  No Meta Snapshot loaded for{" "}
                  <strong className="text-foreground">{activeRegulation.name}</strong> yet. Run an
                  analysis in Meta Explorer to populate threats and counters.
                </p>
                <Button
                  type="button"
                  variant="primary-soft"
                  size="sm"
                  onClick={() => setActiveTab("meta")}
                >
                  Open Meta Explorer
                </Button>
              </>
            )}
          </Card>

          <Card className="space-y-3 p-6">
            <div className="flex items-center gap-2.5 text-base font-semibold text-foreground">
              <Wrench
                className={`h-5 w-5 ${activeTeam.pokemon.length > 0 ? "text-emerald-400" : "text-amber-400"}`}
              />
              Active Team
            </div>
            {activeTeam.pokemon.length > 0 ? (
              <p className="text-sm text-emerald-300">
                {activeTeam.name} ({activeTeam.pokemon.length}/6 Pokémon ready).
              </p>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  Your active team <strong className="text-foreground">{activeTeam.name}</strong>{" "}
                  has no Pokémon yet. Add or import a team in the Teambuilder to evaluate it live.
                </p>
                <Button
                  type="button"
                  variant="primary-soft"
                  size="sm"
                  onClick={() => setActiveTab("teambuilder")}
                >
                  Open Teambuilder
                </Button>
              </>
            )}
          </Card>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Team Evaluator" className="space-y-6">
      {/* Header & Summary Strip */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2.5 text-xl font-bold tracking-tight">
            <Grid3X3 className="h-5 w-5 text-emerald-400" />
            Team Evaluator · {activeTeam.name}
          </h2>
          <p className="text-sm text-muted-foreground">
            {activeRegulation.name} · {activeTeam.pokemon.length}/6 Pokémon vs{" "}
            {activeSnapshot.threatModel.threats.length} threats (
            {activeSnapshot.threatModel.sourceSummary})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
                  <Badge
                    variant={displayedEvaluation.validation.valid ? "success" : "warning"}
                    className="py-1 px-3 text-xs"
                  >
                    {displayedEvaluation.validation.valid ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <AlertCircle className="h-3.5 w-3.5" />
                    )}
                    {displayedEvaluation.validation.valid
                      ? "Legal"
                      : `${issueCount} legality issue${issueCount === 1 ? "" : "s"}`}
                  </Badge>
                  <Badge variant="default" className="py-1 px-3 text-xs capitalize">
                    {displayedEvaluation.playstyle.primary.replace("-", " ")}
                  </Badge>
                </>
              );
            })()}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setRetryToken((n) => n + 1)}
            disabled={loading}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            {loading ? "Evaluating…" : "Re-evaluate"}
          </Button>
        </div>
      </div>

      {error && (
        <Alert variant="destructive" className="items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <AlertDescription>Evaluation failed: {error}</AlertDescription>
          </div>
          <Button
            type="button"
            variant="destructive-soft"
            size="sm"
            onClick={() => setRetryToken((n) => n + 1)}
          >
            Retry
          </Button>
        </Alert>
      )}

      {!displayedEvaluation && loading && (
        <Card className="p-8 text-center text-sm text-muted-foreground">
          Evaluating {activeTeam.name} against {threats.length} meta threats…
        </Card>
      )}

      {displayedEvaluation && (
        <>
          <DefensiveCoveragePanel
            defensiveProfile={displayedEvaluation.defensiveProfile}
            offensiveCoverage={displayedEvaluation.offensiveCoverage}
            threats={threats}
            teamPokemon={activeTeam.pokemon}
            regulationId={regulationId}
            onViewThreatCounters={focusThreatCounters}
            onAddToTeam={handleAddToTeam}
          />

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

      <InterleavedSpeedLadder
        teamPokemon={activeTeam.pokemon}
        threatModel={activeSnapshot.threatModel}
        regulationId={regulationId}
      />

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
