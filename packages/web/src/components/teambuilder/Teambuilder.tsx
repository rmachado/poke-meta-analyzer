import { detectPlaystyle, renderPokepaste } from "@poke-meta-analyzer/shared";
import { Wrench } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { evaluateTeamApi, validateTeamApi } from "../../api";
import { useAppState } from "../../state";
import type { Team, ValidationField, ValidationResult } from "../../types";
import ImportPasteModal from "./ImportPasteModal";
import PokemonEditorPanel, { type PokemonEditorHandle } from "./PokemonEditorPanel";
import TeamStripAndLegality from "./TeamStripAndLegality";
import TeamWorkspaceBar from "./TeamWorkspaceBar";
import {
  buildFallbackTeamMarkdown,
  getSpeciesMetaUsageMap,
  slugifyFilename,
} from "./teambuilderUtils";

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to textarea fallback
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export default function Teambuilder() {
  const {
    regulationId,
    activeRegulation,
    activeSnapshot,
    teams,
    activeTeam,
    activeTeamEpoch,
    createTeam,
    duplicateTeam,
    renameTeam,
    deleteTeam,
    selectTeam,
    replaceActiveTeamPokemon,
    importTeamAsNew,
    updateTeamSlot,
    patchTeamSlot,
    removeTeamSlot,
    showToast,
  } = useAppState();

  const [selectedSlot, setSelectedSlot] = useState(0);
  const [importOpen, setImportOpen] = useState(false);
  const [validationState, setValidationState] = useState<{
    key: string;
    result: ValidationResult;
  } | null>(null);
  const [validating, setValidating] = useState(false);
  const [validationError, setValidationError] = useState("");
  const [downloadingReport, setDownloadingReport] = useState(false);

  const editorRef = useRef<PokemonEditorHandle | null>(null);
  const validateSeqRef = useRef(0);
  const validateAbortRef = useRef<AbortController | null>(null);
  const pendingJumpFieldRef = useRef<ValidationField | null>(null);
  const latestValidationKeyRef = useRef("");

  useEffect(() => {
    setSelectedSlot((prev) => {
      if (prev > 5) return 0;
      if (prev > activeTeam.pokemon.length) {
        return Math.max(0, activeTeam.pokemon.length);
      }
      return prev;
    });
  }, [activeTeam.id, activeTeam.pokemon.length]);

  useEffect(() => {
    const field = pendingJumpFieldRef.current;
    if (!field) return;
    pendingJumpFieldRef.current = null;
    editorRef.current?.focusField(field);
  }, [selectedSlot]);

  const validationPayloadKey = useMemo(
    () =>
      JSON.stringify({
        teamId: activeTeam.id,
        regulationId,
        pokemon: activeTeam.pokemon,
      }),
    [activeTeam.id, regulationId, activeTeam.pokemon],
  );
  latestValidationKeyRef.current = validationPayloadKey;

  const currentValidation =
    validationState && validationState.key === validationPayloadKey
      ? validationState.result
      : null;

  const hasStaleValidation =
    validationState !== null && validationState.key !== validationPayloadKey;

  // Cancel any in-flight manual validation request when team or regulation changes.
  useEffect(() => {
    validateSeqRef.current += 1;
    validateAbortRef.current?.abort();
    validateAbortRef.current = null;
    setValidating(false);
    setValidationError("");
  }, [validationPayloadKey, regulationId]);

  useEffect(() => {
    return () => {
      validateSeqRef.current += 1;
      validateAbortRef.current?.abort();
    };
  }, []);

  async function handleValidateTeam() {
    if (activeTeam.pokemon.length === 0) return;

    validateAbortRef.current?.abort();
    const controller = new AbortController();
    validateAbortRef.current = controller;
    const seq = ++validateSeqRef.current;
    const keyForRequest = validationPayloadKey;

    setValidating(true);
    setValidationError("");

    try {
      const result = await validateTeamApi(
        {
          regulationId,
          team: {
            id: activeTeam.id,
            name: activeTeam.name,
            regulationId,
            pokemon: activeTeam.pokemon,
          },
          allowIncomplete: activeTeam.pokemon.length < 6,
        },
        controller.signal,
      );
      if (seq !== validateSeqRef.current || controller.signal.aborted) return;
      setValidationState({ key: keyForRequest, result });
    } catch (err: unknown) {
      if (seq !== validateSeqRef.current || controller.signal.aborted) return;
      setValidationState(null);
      setValidationError(err instanceof Error ? err.message : String(err));
    } finally {
      if (seq === validateSeqRef.current && !controller.signal.aborted) {
        setValidating(false);
        validateAbortRef.current = null;
      }
    }
  }

  const playstyle = useMemo(() => {
    if (activeTeam.pokemon.length === 0) return null;
    try {
      return detectPlaystyle(activeTeam, { regulationId });
    } catch {
      return null;
    }
  }, [activeTeam, regulationId]);

  const metaUsageMap = useMemo(
    () => getSpeciesMetaUsageMap(activeSnapshot),
    [activeSnapshot],
  );

  function handleJumpToIssue(slot: number | undefined, field: ValidationField | undefined) {
    if (slot !== undefined && slot >= 0 && slot < 6) {
      if (field) {
        pendingJumpFieldRef.current = field;
      }
      if (slot === selectedSlot && field) {
        pendingJumpFieldRef.current = null;
        editorRef.current?.focusField(field);
      } else {
        setSelectedSlot(slot);
      }
    }
  }

  async function handleCopyPaste() {
    if (activeTeam.pokemon.length === 0) return;
    const paste = renderPokepaste(activeTeam, { regulationId });
    const copied = await copyTextToClipboard(paste);
    if (copied) {
      showToast("Copied lossless Showdown paste to clipboard.", "success");
    } else {
      showToast("Clipboard permission denied — unable to copy paste.", "warning");
    }
  }

  async function handleDownloadReport() {
    if (activeTeam.pokemon.length === 0) return;
    setDownloadingReport(true);
    const teamSnapshot = activeTeam;
    const keySnapshot = validationPayloadKey;
    const regSnapshot = regulationId;
    try {
      let markdown: string;
      if (activeSnapshot) {
        const evaluation = await evaluateTeamApi({
          regulationId: regSnapshot,
          team: {
            id: teamSnapshot.id,
            name: teamSnapshot.name,
            regulationId: regSnapshot,
            pokemon: teamSnapshot.pokemon,
          },
          threatModel: activeSnapshot.threatModel,
        });
        markdown = evaluation.markdown;
      } else {
        let freshValidation: ValidationResult | null = currentValidation;
        if (!freshValidation) {
          try {
            freshValidation = await validateTeamApi({
              regulationId: regSnapshot,
              team: {
                id: teamSnapshot.id,
                name: teamSnapshot.name,
                regulationId: regSnapshot,
                pokemon: teamSnapshot.pokemon,
              },
              allowIncomplete: teamSnapshot.pokemon.length < 6,
            });
            if (keySnapshot === latestValidationKeyRef.current) {
              setValidationState({ key: keySnapshot, result: freshValidation });
            }
          } catch {
            freshValidation = null;
          }
        }
        markdown = buildFallbackTeamMarkdown(
          teamSnapshot,
          regSnapshot,
          freshValidation,
          playstyle,
        );
      }

      const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${slugifyFilename(activeTeam.name)}-${regulationId}.md`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);

      showToast(
        activeSnapshot
          ? "Downloaded up-to-date Markdown evaluation report."
          : "Downloaded Markdown team sheet (load a Meta Snapshot for matchup analysis).",
        "success",
      );
    } catch (err) {
      showToast(
        `Failed to generate Markdown report: ${err instanceof Error ? err.message : String(err)}`,
        "error",
      );
    } finally {
      setDownloadingReport(false);
    }
  }

  function handleImportReplace(imported: Team) {
    replaceActiveTeamPokemon(imported.pokemon, { name: imported.name });
    setSelectedSlot(0);
    showToast(`Imported ${imported.pokemon.length} Pokémon into "${imported.name}".`, "success");
  }

  function handleImportAsNew(imported: Team) {
    importTeamAsNew(imported.name, imported.pokemon);
    setSelectedSlot(0);
    showToast(`Created team "${imported.name}" (${imported.pokemon.length}/6).`, "success");
  }

  return (
    <section aria-label="Interactive Champions Teambuilder" className="space-y-5">
      {/* Header */}
      <div className="space-y-1">
        <h2 className="flex items-center gap-2.5 text-xl font-bold tracking-tight">
          <Wrench className="h-5 w-5 text-primary" />
          Teambuilder
        </h2>
        <p className="text-sm text-muted-foreground">
          {activeRegulation.name} ·{" "}
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-sky-300">
            {activeRegulation.showdownFormatId}
          </code>{" "}
          · Native 0–{activeRegulation.rules.maxStatSp} SP (max {activeRegulation.rules.maxTotalSp}) ·
          Lv. {activeRegulation.rules.level}
        </p>
      </div>

      {/* Multi-team workspace & Import/Export controls */}
      <TeamWorkspaceBar
        teams={teams}
        activeTeam={activeTeam}
        onSelectTeam={(id) => {
          selectTeam(id);
          setSelectedSlot(0);
        }}
        onCreateTeam={() => {
          const created = createTeam();
          setSelectedSlot(0);
          showToast(`Created "${created.name}".`, "info");
        }}
        onDuplicateTeam={() => {
          const copy = duplicateTeam(activeTeam.id);
          if (copy) {
            setSelectedSlot(0);
            showToast(`Duplicated as "${copy.name}".`, "success");
          }
        }}
        onRenameTeam={(name) => renameTeam(activeTeam.id, name)}
        onDeleteTeam={() => {
          const oldName = activeTeam.name;
          deleteTeam(activeTeam.id);
          setSelectedSlot(0);
          showToast(`Deleted "${oldName}".`, "info");
        }}
        onOpenImport={() => setImportOpen(true)}
        onCopyPaste={handleCopyPaste}
        onDownloadReport={handleDownloadReport}
        downloadingReport={downloadingReport}
      />

      {/* 6-Slot Team Strip + Live Legality Banner + Playstyle Badges */}
      <TeamStripAndLegality
        team={activeTeam}
        activeRegulation={activeRegulation}
        selectedSlot={selectedSlot}
        onSelectSlot={setSelectedSlot}
        onRemoveSlot={(idx) => {
          removeTeamSlot(idx);
          if (selectedSlot > idx) {
            setSelectedSlot(selectedSlot - 1);
          }
        }}
        validation={currentValidation}
        validating={validating}
        hasStaleValidation={hasStaleValidation}
        validationError={validationError}
        playstyle={playstyle}
        onValidate={() => void handleValidateTeam()}
        onJumpToIssue={handleJumpToIssue}
      />

      {/* Per-Pokémon Editor Panel */}
      <PokemonEditorPanel
        ref={editorRef}
        teamId={activeTeam.id}
        teamEpoch={activeTeamEpoch}
        slotIndex={selectedSlot}
        pokemon={activeTeam.pokemon[selectedSlot]}
        teamPokemon={activeTeam.pokemon}
        regulationId={regulationId}
        regulationName={activeRegulation.name}
        metaUsageMap={metaUsageMap}
        onUpdateSlot={updateTeamSlot}
        onPatchSlot={patchTeamSlot}
        onNotify={showToast}
      />

      {importOpen && (
        <ImportPasteModal
          regulationId={regulationId}
          regulationName={activeRegulation.name}
          activeTeamHasPokemon={activeTeam.pokemon.length > 0}
          onImportReplace={handleImportReplace}
          onImportAsNew={handleImportAsNew}
          onClose={() => setImportOpen(false)}
        />
      )}
    </section>
  );
}
