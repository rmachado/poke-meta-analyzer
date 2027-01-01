import type { RegulationId } from "../formats/index.js";
import {
  CHAMPIONS_MAX_TOTAL_SP,
  STAT_KEYS,
  totalSp,
  type CounterMatrix,
  type StatKey,
  type TeamEvaluation,
  type ThreatModel,
} from "../models/index.js";
import { renderPokepaste } from "../paste/renderer.js";

export interface TeamReportSection {
  title?: string;
  evaluation: TeamEvaluation;
  suggestedLeads?: readonly (readonly string[])[];
  pilotNotes?: string;
  keyInteractions?: readonly string[];
}

export interface MarkdownReportInput {
  title?: string;
  regulationId: RegulationId;
  threatModel?: ThreatModel;
  counterMatrix?: CounterMatrix;
  teams?: readonly TeamReportSection[];
}

export interface EvaluationMarkdownOptions {
  title?: string;
  threatModel?: ThreatModel;
  counterMatrix?: CounterMatrix;
  suggestedLeads?: readonly (readonly string[])[];
  pilotNotes?: string;
  keyInteractions?: readonly string[];
}

const STAT_LABELS: Readonly<Record<StatKey, string>> = {
  hp: "HP",
  atk: "Atk",
  def: "Def",
  spa: "SpA",
  spd: "SpD",
  spe: "Spe",
};

function formatSpSpread(sps: Record<StatKey, number>): string {
  const parts: string[] = [];
  for (const key of STAT_KEYS) {
    if (sps[key] > 0) parts.push(`${sps[key]} ${STAT_LABELS[key]}`);
  }
  return parts.length > 0 ? parts.join(" / ") : "0 SP";
}

function formatLeadEntry(lead: readonly string[]): string | null {
  const members = lead.map((entry) => entry.trim()).filter((entry) => entry.length > 0);
  if (members.length === 0) return null;
  if (members.length === 1) return members[0]!;
  return members.join(" + ");
}

function renderThreatModelSection(threatModel: ThreatModel): string[] {
  const lines: string[] = [
    "## Metagame Snapshot",
    "",
    `**Source:** ${threatModel.sourceSummary}`,
  ];
  if (threatModel.totalTeams > 0) {
    lines.push(`**Teams Analyzed:** ${threatModel.totalTeams}`);
  }
  lines.push("");

  if (threatModel.threats.length > 0) {
    lines.push("### Top Threats", "");
    for (const threat of threatModel.threats) {
      const p = threat.pokemon;
      const moves = p.moves.length > 0 ? p.moves.join(", ") : "—";
      const details = [p.item || "No item", p.ability || "No ability", moves].join(" / ");
      lines.push(`- **${p.species}** (${threat.usagePercent}%) — ${details}`);
    }
    lines.push("");
  }

  if (threatModel.cores.length > 0) {
    lines.push("### Common Cores", "");
    for (const core of threatModel.cores.slice(0, 8)) {
      lines.push(`- **${core.species.join(" + ")}** (${core.usagePercent}%)`);
    }
    lines.push("");
  }

  if (threatModel.archetypes.length > 0) {
    lines.push("### Archetypes", "");
    for (const arch of threatModel.archetypes.slice(0, 6)) {
      const countSuffix = arch.teamCount > 0 ? ` (${arch.teamCount} teams, ${arch.usagePercent}%)` : "";
      lines.push(`- **${arch.name}**${countSuffix}`);
    }
    lines.push("");
  }

  if (threatModel.speedLadder.length > 0) {
    lines.push("### Meta Speed Ladder", "");
    lines.push("| Pokémon | Item / Ability | Nature | Spe SP | Effective | Tailwind |");
    lines.push("| --- | --- | --- | ---: | ---: | ---: |");
    for (const entry of threatModel.speedLadder.slice(0, 15)) {
      const meta = [entry.item, entry.ability].filter(Boolean).join(" / ") || "—";
      lines.push(
        `| ${entry.species} | ${meta} | ${entry.nature || "—"} | ${entry.speSp} | ${entry.effectiveSpeed} | ${entry.tailwindSpeed} |`,
      );
    }
    lines.push("");
  }

  return lines;
}

function renderCounterMatrixSection(counterMatrix: CounterMatrix): string[] {
  const lines: string[] = [
    "## Counter Matrix (Deterministic)",
    "",
    `*Pool evaluated: ${counterMatrix.poolSize} candidates*`,
    "",
  ];

  for (const report of counterMatrix.threats) {
    lines.push(`### vs ${report.threatSpecies} (${report.usagePercent}%)`, "");
    if (report.counters.length === 0) {
      lines.push("- No counters evaluated.", "");
      continue;
    }
    for (const counter of report.counters.slice(0, 6)) {
      const roles = counter.roles.length > 0 ? ` [${counter.roles.join(", ")}]` : "";
      lines.push(
        `- **${counter.pokemon.species}**${roles} — ${counter.bestAttack.move} ${counter.bestAttack.minPercent}-${counter.bestAttack.maxPercent}% (${counter.bestAttack.koChance.text}); takes ${counter.threatReturn.minPercent}-${counter.threatReturn.maxPercent}% (survive: ${counter.surviveVerdict}, speed: ${counter.speedNormal})`,
      );
    }
    lines.push("");
  }

  return lines;
}

function renderTeamSection(section: TeamReportSection, index?: number): string[] {
  const { evaluation } = section;
  const { team, validation, playstyle, defensiveProfile, offensiveCoverage, matchupMatrix } =
    evaluation;

  const headingPrefix = index !== undefined ? `${index}. ` : "";
  const title = section.title ?? (team.name || "Evaluated Team");
  const errorCount =
    validation.teamIssues.filter((i) => i.severity === "error").length +
    Object.values(validation.pokemonIssues)
      .flat()
      .filter((i) => i.severity === "error").length;

  const legalityBadge = validation.valid
    ? "✅ Legal"
    : `❌ Illegal (${errorCount} error${errorCount === 1 ? "" : "s"})`;

  const lines: string[] = [
    `## ${headingPrefix}${title}`,
    "",
    `**Legality:** ${legalityBadge} | **Playstyle:** ${playstyle.primary} (${playstyle.styles.join(", ")})`,
    "",
  ];

  if (!validation.valid) {
    const allIssues = [
      ...validation.teamIssues,
      ...Object.values(validation.pokemonIssues).flat(),
    ];
    if (allIssues.length > 0) {
      lines.push("### Validation Issues", "");
      for (const issue of allIssues) {
        lines.push(`- **${issue.code}**: ${issue.message}`);
      }
      lines.push("");
    }
  }

  lines.push("### Showdown Pokepaste", "", "```text");
  lines.push(renderPokepaste(team, { regulationId: evaluation.regulationId }));
  lines.push("```", "");

  lines.push("### SP Summary", "");
  lines.push("| Pokémon | Item | Ability | Nature | SP Spread | Total |");
  lines.push("| --- | --- | --- | --- | --- | ---: |");
  for (const mon of team.pokemon) {
    const used = totalSp(mon.sps);
    lines.push(
      `| ${mon.species} | ${mon.item || "—"} | ${mon.ability || "—"} | ${mon.nature || "—"} | ${formatSpSpread(mon.sps)} | ${used}/${CHAMPIONS_MAX_TOTAL_SP} |`,
    );
  }
  lines.push("");

  if (defensiveProfile.redFlags.length > 0) {
    lines.push("### Defensive Red Flags", "");
    for (const flag of defensiveProfile.redFlags) {
      lines.push(
        `- ⚠️ **${flag.type}** (${flag.weakCount} weak: ${flag.weakPokemon.join(", ")}) — ${flag.reason}`,
      );
    }
    lines.push("");
  }

  if (offensiveCoverage.coverageGaps.length > 0) {
    lines.push("### Offensive Coverage Gaps", "");
    for (const gap of offensiveCoverage.coverageGaps) {
      lines.push(
        `- ⚠️ **${gap.threatSpecies}** — best answer: ${gap.bestAttackerSpecies} ${gap.bestMove} (${gap.bestCalc.maxPercent}%, ${gap.maxEffectiveness}×)`,
      );
    }
    lines.push("");
  }

  if (matchupMatrix.threatSpecies.length > 0 && matchupMatrix.teamSpecies.length > 0) {
    const verdictIcon: Record<string, string> = {
      favored: "✅",
      even: "➖",
      unfavored: "⚠️",
    };
    lines.push("### Matchup Matrix", "");
    lines.push(`| Team \\ Threat | ${matchupMatrix.threatSpecies.join(" | ")} |`);
    lines.push(`| --- | ${matchupMatrix.threatSpecies.map(() => ":---:").join(" | ")} |`);
    for (let r = 0; r < matchupMatrix.cells.length; r++) {
      const row = matchupMatrix.cells[r]!;
      const species = matchupMatrix.teamSpecies[r] ?? `Slot ${r + 1}`;
      const cells = row.map((cell) => `${verdictIcon[cell.verdict] ?? ""} ${cell.verdict}`);
      lines.push(`| ${species} | ${cells.join(" | ")} |`);
    }
    lines.push("");
  }

  if (evaluation.interleavedSpeedLadder.length > 0) {
    lines.push("### Speed Notes (Interleaved Ladder)", "");
    lines.push("| Source | Pokémon | Spe SP | Effective | Tailwind | Notes |");
    lines.push("| --- | --- | ---: | ---: | ---: | --- |");
    for (const entry of evaluation.interleavedSpeedLadder.slice(0, 18)) {
      const sourceLabel = entry.source === "team" ? "Team" : "Meta";
      lines.push(
        `| ${sourceLabel} | ${entry.species} | ${entry.speSp} | ${entry.effectiveSpeed} | ${entry.tailwindSpeed} | ${entry.notes.join(", ") || "—"} |`,
      );
    }
    lines.push("");
  }

  if (section.pilotNotes?.trim()) {
    lines.push("### How to Pilot", "", section.pilotNotes.trim(), "");
  }

  if (section.suggestedLeads && section.suggestedLeads.length > 0) {
    const formattedLeads = section.suggestedLeads
      .map(formatLeadEntry)
      .filter((entry): entry is string => entry !== null);
    if (formattedLeads.length > 0) {
      lines.push("### Suggested Leads", "");
      for (const lead of formattedLeads) {
        lines.push(`- ${lead}`);
      }
      lines.push("");
    }
  }

  if (section.keyInteractions && section.keyInteractions.length > 0) {
    lines.push("### Key Interactions", "");
    for (const interaction of section.keyInteractions) {
      if (interaction.trim()) {
        lines.push(`- ${interaction.trim()}`);
      }
    }
    lines.push("");
  }

  return lines;
}

/**
 * Render a full Markdown report containing optional Threat Model, Counter Matrix,
 * and one or more evaluated Champions teams. Safely handles empty and 1-element
 * `suggestedLeads` entries without crashing.
 */
export function renderReportMarkdown(input: MarkdownReportInput): string {
  const heading = input.title ?? `Meta & Team Report — ${input.regulationId.toUpperCase()}`;
  const lines: string[] = [`# ${heading}`, ""];

  if (input.threatModel) {
    lines.push(...renderThreatModelSection(input.threatModel));
  }

  if (input.counterMatrix) {
    lines.push(...renderCounterMatrixSection(input.counterMatrix));
  }

  if (input.teams && input.teams.length > 0) {
    if (input.threatModel || input.counterMatrix) {
      lines.push("---", "");
    }
    if (input.teams.length > 1) {
      lines.push(`# Evaluated Teams (${input.teams.length})`, "");
    }
    for (let i = 0; i < input.teams.length; i++) {
      lines.push(
        ...renderTeamSection(input.teams[i]!, input.teams.length > 1 ? i + 1 : undefined),
      );
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}

/** Convenience wrapper to render a single `TeamEvaluation` to Markdown. */
export function renderEvaluationMarkdown(
  evaluation: TeamEvaluation,
  options?: EvaluationMarkdownOptions,
): string {
  return renderReportMarkdown({
    title: options?.title ?? `Team Evaluation — ${evaluation.regulationId.toUpperCase()}`,
    regulationId: evaluation.regulationId,
    threatModel: options?.threatModel,
    counterMatrix: options?.counterMatrix,
    teams: [
      {
        title: evaluation.team.name || "Evaluated Team",
        evaluation,
        suggestedLeads: options?.suggestedLeads,
        pilotNotes: options?.pilotNotes,
        keyInteractions: options?.keyInteractions,
      },
    ],
  });
}
