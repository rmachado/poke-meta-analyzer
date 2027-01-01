import { type PlaystyleDetectionResult } from "@poke-meta-analyzer/shared";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";
import { useState } from "react";
import { cn } from "../../lib/utils";
import { MAX_TEAM_SIZE } from "../../state";
import type {
  Regulation,
  Team,
  ValidationField,
  ValidationIssue,
  ValidationResult,
} from "../../types";
import ItemSprite from "../ItemSprite";
import Sprite from "../Sprite";
import { Badge, Button } from "../ui";
import { PLAYSTYLE_META, resolveIssueSlots } from "./teambuilderUtils";

interface TeamStripAndLegalityProps {
  team: Team;
  activeRegulation: Regulation;
  selectedSlot: number;
  onSelectSlot: (slot: number) => void;
  onRemoveSlot: (slot: number) => void;
  validation: ValidationResult | null;
  validating: boolean;
  hasStaleValidation: boolean;
  validationError: string;
  playstyle: PlaystyleDetectionResult | null;
  onValidate: () => void;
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
  hasStaleValidation,
  validationError,
  playstyle,
  onValidate,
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
    <div className="space-y-3.5">
      {/* 6-Slot Horizontal Strip */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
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
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                      meta.className,
                      isPrimary ? "ring-1 ring-white/25" : "opacity-85",
                    )}
                  >
                    {isPrimary ? `★ ${meta.label}` : meta.label}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        <div
          className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6"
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
                  className={cn(
                    "flex min-h-[112px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed p-3 text-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isSelected
                      ? "border-primary bg-primary/10 text-sky-100 ring-1 ring-primary/40"
                      : isNextSlot
                        ? "border-border bg-card/50 text-muted-foreground hover:border-slate-500 hover:bg-card/80 hover:text-foreground"
                        : "cursor-default border-border/50 bg-background/25 text-muted-foreground/45",
                  )}
                >
                  {isNextSlot && <Plus className="h-5 w-5" />}
                  <span className="font-medium">
                    {isNextSlot ? `Slot ${idx + 1}` : `Empty ${idx + 1}`}
                  </span>
                </button>
              );
            }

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
                className={cn(
                  "group relative flex min-h-[112px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border p-3 text-center text-xs transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isSelected
                    ? "border-primary/80 bg-primary/10 shadow-glow"
                    : slotErrors > 0
                      ? "border-rose-500/60 bg-rose-950/25 hover:border-rose-400"
                      : "border-border/80 bg-card/85 hover:border-slate-500/80 hover:bg-card",
                )}
              >
                {slotErrors > 0 && (
                  <span
                    data-testid={`slot-error-badge-${idx}`}
                    title={`${slotErrors} legality error${slotErrors === 1 ? "" : "s"}`}
                    className="absolute left-2 top-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1.5 text-[11px] font-bold text-white"
                  >
                    {slotErrors}
                  </span>
                )}

                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${mon.species} from slot ${idx + 1}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveSlot(idx);
                  }}
                  className="absolute right-1.5 top-1.5 h-7 w-7 text-muted-foreground hover:bg-rose-500/15 hover:text-rose-300"
                >
                  <X className="h-4 w-4" />
                </Button>

                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-muted/60">
                  <Sprite info={mon} size={46} title={mon.species} />
                </div>

                <div className="w-full min-w-0 space-y-0.5">
                  <div className="truncate text-sm font-bold text-foreground">
                    {mon.species}
                    {genderSymbol}
                  </div>
                  <div className="flex items-center justify-center gap-1 truncate text-[11px] text-muted-foreground">
                    {mon.item && <ItemSprite name={mon.item} size={15} />}
                    <span className="truncate">{mon.item || "No item"}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* On-demand Legality Bar (stable min-height, zero CLS during editing) */}
      <div
        data-testid="legality-banner"
        className={cn(
          "rounded-2xl border px-4 py-2.5 text-xs transition-colors",
          team.pokemon.length === 0
            ? "border-border bg-card/60 text-muted-foreground"
            : validationError
              ? "border-amber-500/45 bg-amber-950/30 text-amber-100"
              : validation?.valid
                ? "border-emerald-500/40 bg-emerald-950/25 text-emerald-100"
                : validation
                  ? "border-rose-500/50 bg-rose-950/30 text-rose-100"
                  : "border-border bg-card/70 text-foreground/85",
        )}
      >
        <div className="flex min-h-[38px] flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            {team.pokemon.length === 0 ? (
              <span className="text-sm">
                Add a Pokémon to Slot 1, then click Validate to check {activeRegulation.name}{" "}
                legality.
              </span>
            ) : validationError ? (
              <span className="flex items-center gap-2 text-sm">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                Validation unavailable: {validationError}
              </span>
            ) : validating ? (
              <span className="flex items-center gap-2 text-sm">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                Validating against {activeRegulation.name}…
              </span>
            ) : !validation ? (
              <span className="flex items-center gap-2 text-sm text-muted-foreground">
                <ShieldCheck className="h-4 w-4 shrink-0 text-primary/80" />
                {hasStaleValidation
                  ? "Team changed since last check — click Validate to re-check legality."
                  : `Ready to check ${activeRegulation.name} legality when your team is set.`}
              </span>
            ) : (
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => allIssues.length > 0 && setIssuesExpanded((prev) => !prev)}
                  className="flex items-center gap-2 rounded-md text-left text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                    <Badge variant="warning">
                      {warningIssues.length} warning{warningIssues.length === 1 ? "" : "s"}
                    </Badge>
                  )}
                  {allIssues.length > 0 &&
                    (issuesExpanded ? (
                      <ChevronDown className="h-4 w-4 opacity-75" />
                    ) : (
                      <ChevronRight className="h-4 w-4 opacity-75" />
                    ))}
                </button>
                <span className="font-mono text-xs opacity-70">{validation.formatId}</span>
              </div>
            )}
          </div>

          <Button
            type="button"
            variant={validation && !validation.valid ? "destructive-soft" : "primary-soft"}
            size="sm"
            disabled={team.pokemon.length === 0 || validating}
            onClick={onValidate}
            className="shrink-0 font-semibold"
          >
            {validating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ShieldCheck className="h-4 w-4" />
            )}
            {validating ? "Validating…" : "Validate"}
          </Button>
        </div>

        {validation && allIssues.length > 0 && issuesExpanded && (
          <ul className="mt-2.5 max-h-48 space-y-1 overflow-y-auto border-t border-white/10 pt-2.5 pr-1">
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
                    className={cn(
                      "flex w-full items-start gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition",
                      targetSlot !== undefined ? "hover:bg-white/10" : "cursor-default",
                      isError ? "text-rose-100" : "text-amber-100",
                    )}
                  >
                    <span
                      className={cn(
                        "mt-0.5 shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase",
                        isError
                          ? "bg-rose-600/45 text-rose-100"
                          : "bg-amber-500/30 text-amber-100",
                      )}
                    >
                      {slotLabel}
                    </span>
                    <span className="flex-1">{issue.message}</span>
                    <span className="shrink-0 font-mono text-[11px] opacity-65">
                      {issue.code}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
