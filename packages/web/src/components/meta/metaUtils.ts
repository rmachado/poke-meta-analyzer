import {
  STAT_KEYS,
  calcEffectiveSpeed,
  normalizeId,
  totalSp,
} from "@poke-meta-analyzer/shared";
import type {
  CounterCandidate,
  CounterRole,
  MetaThreat,
  RegulationId,
  SpeedLadderEntry,
  SpeedRelation,
  StatKey,
  StatLine,
  SurviveVerdict,
  ThreatModel,
} from "../../types";

export const STAT_LABELS: Readonly<Record<StatKey, string>> = {
  hp: "HP",
  atk: "Atk",
  def: "Def",
  spa: "SpA",
  spd: "SpD",
  spe: "Spe",
};

export const POKEMON_TYPES = [
  "Normal",
  "Fire",
  "Water",
  "Electric",
  "Grass",
  "Ice",
  "Fighting",
  "Poison",
  "Ground",
  "Flying",
  "Psychic",
  "Bug",
  "Rock",
  "Ghost",
  "Dragon",
  "Dark",
  "Steel",
  "Fairy",
] as const;

export const TYPE_BADGE_CLASSES: Readonly<Record<string, string>> = {
  Normal: "bg-stone-500/20 text-stone-200 border-stone-500/40",
  Fire: "bg-orange-500/20 text-orange-200 border-orange-500/40",
  Water: "bg-sky-500/20 text-sky-200 border-sky-500/40",
  Electric: "bg-yellow-500/20 text-yellow-200 border-yellow-500/40",
  Grass: "bg-emerald-500/20 text-emerald-200 border-emerald-500/40",
  Ice: "bg-cyan-500/20 text-cyan-200 border-cyan-500/40",
  Fighting: "bg-red-600/20 text-red-200 border-red-600/40",
  Poison: "bg-purple-500/20 text-purple-200 border-purple-500/40",
  Ground: "bg-amber-600/20 text-amber-200 border-amber-600/40",
  Flying: "bg-indigo-400/20 text-indigo-200 border-indigo-400/40",
  Psychic: "bg-pink-500/20 text-pink-200 border-pink-500/40",
  Bug: "bg-lime-500/20 text-lime-200 border-lime-500/40",
  Rock: "bg-yellow-700/20 text-yellow-200 border-yellow-700/40",
  Ghost: "bg-violet-500/20 text-violet-200 border-violet-500/40",
  Dragon: "bg-indigo-600/20 text-indigo-200 border-indigo-600/40",
  Dark: "bg-slate-600/30 text-slate-200 border-slate-500/50",
  Steel: "bg-slate-400/20 text-slate-200 border-slate-400/40",
  Fairy: "bg-fuchsia-400/20 text-fuchsia-200 border-fuchsia-400/40",
};

export const COUNTER_ROLES: readonly CounterRole[] = [
  "ohko-check",
  "bulky-check",
  "speed-control",
  "redirector",
  "fake-out-pivot",
  "weather-setter",
];

export const COUNTER_ROLE_LABELS: Readonly<Record<CounterRole, string>> = {
  "ohko-check": "OHKO Check",
  "bulky-check": "Bulky Check",
  "speed-control": "Speed Control",
  redirector: "Redirector",
  "fake-out-pivot": "Fake Out / Pivot",
  "weather-setter": "Weather Setter",
};

export const COUNTER_ROLE_CLASSES: Readonly<Record<CounterRole, string>> = {
  "ohko-check": "border-rose-500/40 bg-rose-500/15 text-rose-200",
  "bulky-check": "border-sky-500/40 bg-sky-500/15 text-sky-200",
  "speed-control": "border-indigo-500/40 bg-indigo-500/15 text-indigo-200",
  redirector: "border-amber-500/40 bg-amber-500/15 text-amber-200",
  "fake-out-pivot": "border-teal-500/40 bg-teal-500/15 text-teal-200",
  "weather-setter": "border-cyan-500/40 bg-cyan-500/15 text-cyan-200",
};

export type MinSurviveFilter = "all" | "always" | "roll";
export type WeatherToggle = "" | "Rain" | "Sun" | "Sand" | "Snow";

export interface SpeedFieldState {
  tailwind: boolean;
  trickRoom: boolean;
  weather: WeatherToggle;
}

export interface ComputedSpeedRow {
  entry: SpeedLadderEntry;
  baseSpeed: number;
  rawSpeed: number;
  effectiveSpeed: number;
  modifiers: string[];
  isFastestUnderTr: boolean;
}

export function formatSpSpreadCompact(sps: StatLine): string {
  const parts = STAT_KEYS.filter((k) => sps[k] > 0).map((k) => `${sps[k]} ${STAT_LABELS[k]}`);
  return parts.length > 0 ? parts.join(" / ") : "0 SP";
}

export function formatSpSummaryWithTotal(sps: StatLine): string {
  return `${formatSpSpreadCompact(sps)} (${totalSp(sps)}/66)`;
}

export function sortDistribution(
  distribution: Record<string, number>,
  limit?: number,
): Array<[string, number]> {
  const entries = Object.entries(distribution).sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );
  return limit !== undefined ? entries.slice(0, limit) : entries;
}

export function getTopDistributionEntry(
  distribution: Record<string, number>,
): [string, number] | null {
  const sorted = sortDistribution(distribution, 1);
  return sorted[0] ?? null;
}

export function clampUsageBarWidth(percent: number): number {
  if (!Number.isFinite(percent) || percent <= 0) return 0;
  return Math.min(100, percent);
}

/**
 * Format a threat/counter usage badge honestly: shows `#rank` when the source
 * reports rank order without an overall percentage (e.g. MunchStats / CBD).
 */
export function formatUsageBadge(usagePercent: number, usageRank?: number): string {
  if (usagePercent > 0) return `${usagePercent.toFixed(1)}%`;
  if (usageRank !== undefined && usageRank > 0) return `#${usageRank}`;
  return `${usagePercent.toFixed(1)}%`;
}

export function formatKoBadge(koChance: {
  n: number;
  chance: number;
  text: string;
}): { label: string; className: string } {
  if (koChance.n === 1) {
    return {
      label: "OHKO",
      className:
        koChance.chance >= 1
          ? "border-emerald-500/50 bg-emerald-500/20 text-emerald-200"
          : "border-emerald-500/35 bg-emerald-500/10 text-emerald-300",
    };
  }
  if (koChance.n === 2) {
    return {
      label: "2HKO",
      className: "border-sky-500/40 bg-sky-500/15 text-sky-200",
    };
  }
  if (koChance.n === 3) {
    return {
      label: "3HKO",
      className: "border-amber-500/40 bg-amber-500/15 text-amber-200",
    };
  }
  if (koChance.n >= 4) {
    return {
      label: `${koChance.n}HKO`,
      className: "border-slate-600 bg-slate-800 text-slate-300",
    };
  }
  return {
    label: "—",
    className: "border-slate-700 bg-slate-900 text-slate-400",
  };
}

export function surviveMeta(verdict: SurviveVerdict): {
  label: string;
  dotClass: string;
  textClass: string;
} {
  if (verdict === "always") {
    return {
      label: "Survives",
      dotClass: "bg-emerald-400",
      textClass: "text-emerald-300",
    };
  }
  if (verdict === "roll") {
    return {
      label: "Roll",
      dotClass: "bg-amber-400",
      textClass: "text-amber-300",
    };
  }
  return {
    label: "OHKO'd",
    dotClass: "bg-rose-500",
    textClass: "text-rose-300",
  };
}

export function speedRelationMeta(rel: SpeedRelation): {
  label: string;
  className: string;
} {
  if (rel === "outspeeds") {
    return {
      label: "Outspeeds",
      className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
    };
  }
  if (rel === "tie") {
    return {
      label: "Tie",
      className: "border-amber-500/40 bg-amber-500/10 text-amber-300",
    };
  }
  return {
    label: "Slower",
    className: "border-slate-700 bg-slate-800/80 text-slate-400",
  };
}

export interface ThreatFilterOptions {
  search: string;
  typeFilter: string;
  coreSpecies: string[] | null;
}

export function filterThreats(
  threats: readonly MetaThreat[],
  options: ThreatFilterOptions,
): MetaThreat[] {
  const query = options.search.trim().toLowerCase();
  const typeFilter = options.typeFilter.trim().toLowerCase();
  const coreIds =
    options.coreSpecies && options.coreSpecies.length > 0
      ? new Set(options.coreSpecies.map((name) => normalizeId(name)))
      : null;

  return threats.filter((threat) => {
    if (coreIds && !coreIds.has(threat.pokemon.speciesId)) {
      return false;
    }

    if (typeFilter) {
      const types = threat.pokemon.types ?? [];
      if (!types.some((t) => t.toLowerCase() === typeFilter)) {
        return false;
      }
    }

    if (query) {
      const haystack = [
        threat.pokemon.species,
        threat.pokemon.item,
        threat.pokemon.ability,
        ...threat.pokemon.moves,
        ...Object.keys(threat.itemDistribution),
        ...Object.keys(threat.abilityDistribution),
        ...Object.keys(threat.moveDistribution),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }

    return true;
  });
}

export interface CounterFilterOptions {
  roleFilter: "all" | CounterRole;
  minSurvive: MinSurviveFilter;
  metaOnly: boolean;
}

export function filterCounters(
  counters: readonly CounterCandidate[],
  options: CounterFilterOptions,
): CounterCandidate[] {
  return counters.filter((counter) => {
    if (options.roleFilter !== "all" && !counter.roles.includes(options.roleFilter)) {
      return false;
    }

    if (options.minSurvive === "always" && counter.surviveVerdict !== "always") {
      return false;
    }
    if (options.minSurvive === "roll" && counter.surviveVerdict === "never") {
      return false;
    }

    if (options.metaOnly && !counter.isFromUsage && counter.usagePercent <= 0) {
      return false;
    }

    return true;
  });
}

export function computeSpeedLadderRows(
  threatModel: ThreatModel,
  field: SpeedFieldState,
  regulationId: RegulationId = threatModel.regulationId,
): ComputedSpeedRow[] {
  const threatById = new Map<string, MetaThreat>();
  for (const threat of threatModel.threats) {
    threatById.set(threat.pokemon.speciesId, threat);
  }

  const rows: ComputedSpeedRow[] = threatModel.speedLadder.map((entry) => {
    const matched = threatById.get(entry.speciesId);
    const setInput = {
      species: entry.species,
      speciesId: entry.speciesId,
      ...(matched ? { dexNum: matched.pokemon.dexNum } : {}),
      item: entry.item,
      ability: entry.ability,
      level: 50 as const,
      nature: entry.nature,
      sps: matched
        ? { ...matched.pokemon.sps, spe: entry.speSp }
        : { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: entry.speSp },
      ...(matched?.pokemon.ivs ? { ivs: matched.pokemon.ivs } : {}),
      isMega: entry.isMega,
    };

    try {
      const calc = calcEffectiveSpeed(setInput, {
        weather: field.weather,
        tailwind: field.tailwind,
        regulationId,
      });
      return {
        entry,
        baseSpeed: entry.baseSpeed,
        rawSpeed: calc.rawSpeed,
        effectiveSpeed: calc.effectiveSpeed,
        modifiers: calc.modifiers,
        isFastestUnderTr: false,
      };
    } catch {
      const fallbackSpeed = field.tailwind ? entry.tailwindSpeed : entry.effectiveSpeed;
      return {
        entry,
        baseSpeed: entry.baseSpeed,
        rawSpeed: entry.effectiveSpeed,
        effectiveSpeed: fallbackSpeed,
        modifiers: field.tailwind ? ["Tailwind (2×)"] : [],
        isFastestUnderTr: false,
      };
    }
  });

  rows.sort((a, b) => {
    if (field.trickRoom) {
      return (
        a.effectiveSpeed - b.effectiveSpeed ||
        a.baseSpeed - b.baseSpeed ||
        a.entry.species.localeCompare(b.entry.species)
      );
    }
    return (
      b.effectiveSpeed - a.effectiveSpeed ||
      b.baseSpeed - a.baseSpeed ||
      a.entry.species.localeCompare(b.entry.species)
    );
  });

  if (field.trickRoom && rows.length > 0) {
    const minSpeed = rows[0]!.effectiveSpeed;
    for (const row of rows) {
      if (row.effectiveSpeed === minSpeed) {
        row.isFastestUnderTr = true;
      }
    }
  }

  return rows;
}
