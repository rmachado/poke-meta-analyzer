import {
  CHAMPIONS_MAX_TOTAL_SP,
  totalSp,
  type PlaystyleDetectionResult,
} from "@poke-meta-analyzer/shared";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Plus,
  X,
} from "lucide-react";
import { useState } from "react";
import { MAX_TEAM_SIZE } from "../../state";
import type {
  Regulation,
  Team,
  ValidationField,
  ValidationIssue,
  ValidationResult,
} from "../../types";
import Sprite from "../Sprite";
import { PLAYSTYLE_META, resolveIssueSlots } from "./teambuilderUtils";

interface TeamStripAndLegalityProps {
  team: Team;
  activeRegulation: Regulation;
  selectedSlot: number;
  onSelectSlot: (slot: number) => void;
  onRemoveSlot: (slot: number) => void;
  validation: ValidationResult | null;
  validating: boolean;
  validationError: string;
  playstyle: PlaystyleDetectionResult | null;
  onJumpToIssue: (slot: number | undefined, field: ValidationField | undefined) => void;
}

export default function TeamStripAndLegality({
  team,
  activeRegulation,
  selectedSlot,
  onSelectSlot,
  onRemoveSlot,
  validation,
  validating,
  validationError,
  playstyle,
  onJumpToIssue,
}: TeamStripAndLegalityProps) {
  const [issuesExpanded, setIssuesExpanded] = useState(true);

  const allIssues: ValidationIssue[] = validation
    ? [
        ...validation.teamIssues,
        ...Object.values(validation.pokemonIssues).flat(),
      ]
    : [];
  const errorIssues = allIssues.filter((i) => i.severity === "error");
  const warningIssues = allIssues.filter((i) => i.severity === "warning");

  // Map both per-slot pokemonIssues and slotless teamIssues (e.g. ITEM_CLAUSE / SPECIES_CLAUSE)
  // to their affected slot indices so every offending slot displays an error badge.
  const slotErrorCounts = Array.from({ length: MAX_TEAM_SIZE }, () => 0);
  if (validation) {
    const countedKeys = new Set<string>();
    const bumpSlot = (slot: number, issue: ValidationIssue) => {
      if (issue.severity !== "error" || slot < 0 || slot >= MAX_TEAM_SIZE) return;
      const dedupeKey = `${slot}:${issue.code}:${issue.message}`;
      if (countedKeys.has(dedupeKey)) return;
      countedKeys.add(dedupeKey);
      slotErrorCounts[slot] = (slotErrorCounts[slot] ?? 0) + 1;
    };

    for (const [rawSlot, issues] of Object.entries(validation.pokemonIssues)) {
      const slot = Number.parseInt(rawSlot, 10);
      if (!Number.isInteger(slot)) continue;
      for (const issue of issues) {
        bumpSlot(slot, issue);
      }
    }

    for (const issue of validation.teamIssues) {
      for (const slot of resolveIssueSlots(issue, team)) {
        bumpSlot(slot, issue);
      }
    }
  }

  return (
    <div className="space-y-3">
      {/* 6-Slot Horizontal Strip */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Team Slots ({team.pokemon.length}/{MAX_TEAM_SIZE})
          </h3>
          {playstyle && team.pokemon.length > 0 && (
            <div
              className="flex flex-wrap items-center gap-1.5"
              aria-label="Detected playstyles"
            >
              {playstyle.styles.map((tag) => {
                const meta = PLAYSTYLE_META[tag];
                const isPrimary = tag === playstyle.primary;
                return (
                  <span
                    key={tag}
                    title={playstyle.reasons.join("\n")}
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.className} ${
                      isPrimary ? "ring-1 ring-white/25" : "opacity-85"
                    }`}
                  >
                    {isPrimary ? `★ ${meta.label}` : meta.label}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        <div
          className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6"
          aria-label="6-slot team strip"
        >
          {Array.from({ length: MAX_TEAM_SIZE }, (_, idx) => {
            const mon = team.pokemon[idx];
            const isSelected = selectedSlot === idx;
            const slotErrors = slotErrorCounts[idx] ?? 0;

            if (!mon) {
              const isNextSlot = idx === team.pokemon.length;
              return (
                <button
                  key={`empty-${idx}`}
                  type="button"
                  data-testid={`team-slot-${idx}`}
                  disabled={!isNextSlot}
                  onClick={() => isNextSlot && onSelectSlot(idx)}
                  className={`flex min-h-[104px] flex-col items-center justify-center gap-1 rounded-xl border border-dashed p-2 text-xs transition ${
                    isSelected
                      ? "border-sky-500 bg-sky-500/10 text-sky-200 ring-1 ring-sky-500/40"
                      : isNextSlot
                        ? "border-slate-700 bg-slate-950/40 text-slate-400 hover:border-slate-500 hover:text-slate-200"
                        : "cursor-default border-slate-800/80 bg-slate-950/20 text-slate-600"
                  }`}
                >
                  {isNextSlot && <Plus className="h-4 w-4" />}
                  <span className="font-medium">
                    {isNextSlot ? `Slot ${idx + 1}` : `Empty ${idx + 1}`}
                  </span>
                </button>
              );
            }

            const spTotal = totalSp(mon.sps);
            const spPillClass =
              spTotal > CHAMPIONS_MAX_TOTAL_SP
                ? "border-rose-500/50 bg-rose-500/20 text-rose-200"
                : spTotal === CHAMPIONS_MAX_TOTAL_SP
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                  : "border-amber-500/40 bg-amber-500/15 text-amber-200";
            const genderSymbol = mon.gender === "F" ? " ♀" : mon.gender === "M" ? " ♂" : "";

            return (
              <div
                key={`slot-${idx}-${mon.speciesId}`}
                data-testid={`team-slot-${idx}`}
                onClick={() => onSelectSlot(idx)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectSlot(idx);
                  }
                }}
                className={`group relative flex min-h-[104px] cursor-pointer flex-col items-center justify-between rounded-xl border p-2 text-center text-xs transition ${
                  isSelected
                    ? "border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/40"
                    : slotErrors > 0
                      ? "border-rose-500/60 bg-rose-950/20 hover:border-rose-400"
                      : "border-slate-800 bg-slate-950/80 hover:border-slate-600"
                }`}
              >
                {slotErrors > 0 && (
                  <span
                    data-testid={`slot-error-badge-${idx}`}
                    title={`${slotErrors} legality error${slotErrors === 1 ? "" : "s"}`}
                    className="absolute left-1.5 top-1.5 inline-flex items-center gap-0.5 rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white"
                  >
                    {slotErrors}
                  </span>
                )}

                <button
                  type="button"
                  aria-label={`Remove ${mon.species} from slot ${idx + 1}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveSlot(idx);
                  }}
                  className="absolute right-1 top-1 rounded p-0.5 text-slate-500 opacity-75 hover:bg-slate-800 hover:text-rose-300 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>

                <Sprite
                  info={mon}
                  size={44}
                  title={mon.species}
                  className="mt-0.5 rounded-lg bg-slate-900/60"
                />

                <div className="w-full min-w-0 space-y-0.5">
                  <div className="truncate font-semibold text-slate-100">
                    {mon.species}
                    {genderSymbol}
                  </div>
                  <div className="truncate text-[10px] text-slate-400">
                    {mon.item || "No item"}
                  </div>
                </div>

                <span
                  className={`mt-1 rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${spPillClass}`}
                >
                  {spTotal}/{CHAMPIONS_MAX_TOTAL_SP}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live Legality Banner */}
      <div
        data-testid="legality-banner"
        className={`rounded-xl border px-3.5 py-2.5 text-xs ${
          team.pokemon.length === 0
            ? "border-slate-800 bg-slate-950/50 text-slate-400"
            : validationError
              ? "border-amber-700/60 bg-amber-950/30 text-amber-200"
              : validation?.valid
                ? "border-emerald-500/40 bg-emerald-950/25 text-emerald-200"
                : validation
                  ? "border-rose-500/50 bg-rose-950/30 text-rose-200"
                  : "border-slate-800 bg-slate-950/50 text-slate-300"
        }`}
      >
        {team.pokemon.length === 0 ? (
          <span>Add a Pokémon to Slot 1 to start live {activeRegulation.name} validation.</span>
        ) : validationError ? (
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
            Live validation unavailable: {validationError}
          </span>
        ) : !validation ? (
          <span className="flex items-center gap-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
            Validating against {activeRegulation.name}…
          </span>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => allIssues.length > 0 && setIssuesExpanded((prev) => !prev)}
                className="flex items-center gap-2 text-left font-semibold"
              >
                {validation.valid ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                )}
                <span>
                  {validation.valid
                    ? team.pokemon.length === MAX_TEAM_SIZE
                      ? `Legal for ${activeRegulation.name}`
                      : `Legal for ${activeRegulation.name} (incomplete: ${team.pokemon.length}/${MAX_TEAM_SIZE})`
                    : `${errorIssues.length} legality issue${errorIssues.length === 1 ? "" : "s"} for ${activeRegulation.name}`}
                </span>
                {warningIssues.length > 0 && (
                  <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-200">
                    {warningIssues.length} warning{warningIssues.length === 1 ? "" : "s"}
                  </span>
                )}
                {validating && <Loader2 className="h-3 w-3 animate-spin text-slate-400" />}
                {allIssues.length > 0 &&
                  (issuesExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5 opacity-75" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 opacity-75" />
                  ))}
              </button>
              <span className="font-mono text-[10px] opacity-75">{validation.formatId}</span>
            </div>

            {allIssues.length > 0 && issuesExpanded && (
              <ul className="space-y-1 border-t border-white/10 pt-2">
                {allIssues.map((issue, idx) => {
                  const isError = issue.severity === "error";
                  const slots = resolveIssueSlots(issue, team);
                  const targetSlot =
                    slots.length === 0
                      ? undefined
                      : slots.length > 1
                        ? (slots.find((s) => s !== selectedSlot) ?? slots[0])
                        : slots[0];
                  const slotLabel =
                    slots.length > 0 ? slots.map((s) => `S${s + 1}`).join(", ") : "Team";
                  return (
                    <li key={`${issue.code}-${slotLabel}-${idx}`}>
                      <button
                        type="button"
                        onClick={() => onJumpToIssue(targetSlot, issue.field)}
                        disabled={targetSlot === undefined}
                        className={`flex w-full items-start gap-2 rounded-md px-2 py-1 text-left text-[11px] transition ${
                          targetSlot !== undefined ? "hover:bg-white/10" : "cursor-default"
                        } ${isError ? "text-rose-100" : "text-amber-100"}`}
                      >
                        <span
                          className={`mt-0.5 shrink-0 rounded px-1 py-0.5 font-mono text-[9px] font-bold uppercase ${
                            isError
                              ? "bg-rose-600/40 text-rose-100"
                              : "bg-amber-500/30 text-amber-100"
                          }`}
                        >
                          {slotLabel}
                        </span>
                        <span className="flex-1">{issue.message}</span>
                        <span className="shrink-0 font-mono text-[10px] opacity-60">
                          {issue.code}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
