import { calcEffectiveSpeed } from "../calc/speed.js";
import { getMove as defaultGetMove, getSpecies as defaultGetSpecies, type DexFacade } from "../dex/facade.js";
import { normalizeId } from "../dex/normalize.js";
import { DEFAULT_REGULATION, type RegulationId } from "../formats/registry.js";
import {
  CHAMPIONS_LEVEL,
  type PlaystyleDetails,
  type PlaystyleDetectionResult,
  type PlaystyleTag,
  type StatLine,
  type Team,
} from "../models/index.js";

export interface PlaystyleOptions {
  regulationId?: RegulationId;
  dexFacade?: DexFacade;
}

const WEATHER_ENABLERS = {
  Rain: {
    tag: "rain" as PlaystyleTag,
    abilities: new Set(["drizzle"]),
    moves: new Set(["raindance"]),
    abuserAbilities: new Set(["swiftswim", "raindish", "hydration", "dryskin"]),
  },
  Sun: {
    tag: "sun" as PlaystyleTag,
    abilities: new Set(["drought", "orichalcumpulse"]),
    moves: new Set(["sunnyday"]),
    abuserAbilities: new Set(["chlorophyll", "protosynthesis", "solarpower", "leafguard", "harvest"]),
  },
  Sand: {
    tag: "sand" as PlaystyleTag,
    abilities: new Set(["sandstream"]),
    moves: new Set(["sandstorm"]),
    abuserAbilities: new Set(["sandrush", "sandforce", "sandveil"]),
  },
  Snow: {
    tag: "snow" as PlaystyleTag,
    abilities: new Set(["snowwarning"]),
    moves: new Set(["snowscape"]),
    abuserAbilities: new Set(["slushrush", "icebody", "snowcloak"]),
  },
} as const;

const TRICK_ROOM_BASE_SPEED_MAX = 65;
const TRICK_ROOM_EFFECTIVE_SPEED_MAX = 90;
const TRICK_ROOM_MIN_SLOW_TEAMMATES = 2;

const STYLE_ALIASES: Readonly<Record<string, PlaystyleTag>> = {
  rain: "rain",
  raindance: "rain",
  sun: "sun",
  sunny: "sun",
  sunnyday: "sun",
  sand: "sand",
  sandstorm: "sand",
  snow: "snow",
  hail: "snow",
  hailstorm: "snow",
  trickroom: "trick-room",
  tr: "trick-room",
  pr: "trick-room",
  room: "trick-room",
  tailwind: "tailwind",
  tw: "tailwind",
  screens: "screens",
  dualscreens: "screens",
  auroraveil: "screens",
  hyperoffense: "hyper-offense",
  ho: "hyper-offense",
  offense: "hyper-offense",
  balance: "balance",
  balanced: "balance",
  bulky: "balance",
  bulkyoffense: "balance",
};

const SUPPORT_MOVE_IDS = new Set([
  "protect",
  "detect",
  "fakeout",
  "followme",
  "ragepowder",
  "helpinghand",
  "tailwind",
  "trickroom",
  "icywind",
  "electroweb",
  "thunderwave",
  "willowisp",
  "taunt",
  "encore",
  "partingshot",
  "reflect",
  "lightscreen",
  "auroraveil",
  "wideguard",
  "quickguard",
  "recover",
  "roost",
  "slackoff",
  "softboiled",
  "moonlight",
  "synthesis",
  "morningsun",
  "substitute",
  "leechseed",
  "yawn",
  "spore",
  "sleeppowder",
  "swordsdance",
  "nastyplot",
  "calmmind",
  "bulkup",
  "irondefense",
  "dragondance",
  "quiverdance",
]);

function getPokemonSpeedInfo(
  mon: Team["pokemon"][number],
  regulationId: RegulationId,
  getSpecies: DexFacade["getSpecies"],
): { baseSpeed: number; effectiveSpeed: number } {
  const species = getSpecies(mon.species, regulationId);
  const baseSpeed = species?.baseStats.spe ?? 0;

  try {
    const res = calcEffectiveSpeed(
      {
        species: mon.species,
        item: mon.item,
        ability: mon.ability,
        level: CHAMPIONS_LEVEL,
        nature: mon.nature,
        sps: mon.sps as StatLine,
        ...(mon.ivs ? { ivs: mon.ivs } : {}),
        moves: mon.moves,
        isMega: mon.isMega,
      },
      { regulationId },
    );
    return { baseSpeed, effectiveSpeed: res.effectiveSpeed };
  } catch {
    return { baseSpeed, effectiveSpeed: baseSpeed + (mon.sps.spe ?? 0) + 20 };
  }
}

/**
 * Deterministically detect a team's playstyle archetypes from actual mechanics.
 *
 * Fixes legacy `playstyle.py` bugs:
 * - `Weather Ball` is NEVER treated as a weather enabler (only true weather-setting
 *   abilities/moves count).
 * - Trick Room checks real **base Speed <= 65** (or effective Level-50 Speed <= 90)
 *   for at least 2 teammates alongside a Trick Room setter, so base-110 Pokémon
 *   with `0` Champions SP are properly rejected.
 */
export function detectPlaystyle(
  team: Team,
  options?: PlaystyleOptions,
): PlaystyleDetectionResult {
  const regulationId = options?.regulationId ?? team.regulationId ?? DEFAULT_REGULATION;
  const getSpecies = options?.dexFacade ? options.dexFacade.getSpecies : defaultGetSpecies;
  const getMove = options?.dexFacade ? options.dexFacade.getMove : defaultGetMove;

  const pokemon = team.pokemon;
  const styles: PlaystyleTag[] = [];
  const scores: Record<string, number> = {};
  const reasons: string[] = [];

  const weatherSetters: PlaystyleDetails["weatherSetters"] = [];
  const trickRoomSetters: string[] = [];
  const trickRoomSetterIndices = new Set<number>();
  const slowPokemon: PlaystyleDetails["slowPokemon"] = [];
  const slowIndices = new Set<number>();
  const tailwindSetters: string[] = [];
  const screenSetters: PlaystyleDetails["screenSetters"] = [];

  let hasReflect = false;
  let hasLightScreen = false;
  let hasAuroraVeil = false;
  let offensivePokemonCount = 0;
  let supportMoveTotal = 0;
  let attackingMoveTotal = 0;

  const weatherAbuserCounts: Record<"Rain" | "Sun" | "Sand" | "Snow", number> = {
    Rain: 0,
    Sun: 0,
    Sand: 0,
    Snow: 0,
  };

  for (let i = 0; i < pokemon.length; i++) {
    const mon = pokemon[i]!;
    const abilityId = normalizeId(mon.ability);
    const moveIds = mon.moves.map((m) => normalizeId(m)).filter(Boolean);
    const monScreens: string[] = [];

    // Weather enablers (strictly real setters — never Weather Ball!).
    for (const [weatherName, cfg] of Object.entries(WEATHER_ENABLERS) as Array<
      ["Rain" | "Sun" | "Sand" | "Snow", (typeof WEATHER_ENABLERS)[keyof typeof WEATHER_ENABLERS]]
    >) {
      if (cfg.abilities.has(abilityId)) {
        weatherSetters.push({
          species: mon.species,
          weather: weatherName,
          via: mon.ability,
        });
      } else {
        const settingMove = mon.moves.find((m) => cfg.moves.has(normalizeId(m)));
        if (settingMove) {
          weatherSetters.push({
            species: mon.species,
            weather: weatherName,
            via: settingMove,
          });
        }
      }
      if (cfg.abuserAbilities.has(abilityId)) {
        weatherAbuserCounts[weatherName] += 1;
      }
    }

    // Trick Room setter.
    if (moveIds.includes("trickroom")) {
      trickRoomSetters.push(mon.species);
      trickRoomSetterIndices.add(i);
    }

    // Real Speed check for Trick Room compatibility.
    const speedInfo = getPokemonSpeedInfo(mon, regulationId, getSpecies);
    if (
      speedInfo.baseSpeed <= TRICK_ROOM_BASE_SPEED_MAX ||
      speedInfo.effectiveSpeed <= TRICK_ROOM_EFFECTIVE_SPEED_MAX
    ) {
      slowIndices.add(i);
      slowPokemon.push({
        species: mon.species,
        baseSpeed: speedInfo.baseSpeed,
        effectiveSpeed: speedInfo.effectiveSpeed,
      });
    }

    // Tailwind.
    if (moveIds.includes("tailwind")) {
      tailwindSetters.push(mon.species);
    }

    // Screens.
    if (moveIds.includes("reflect")) {
      hasReflect = true;
      monScreens.push("Reflect");
    }
    if (moveIds.includes("lightscreen")) {
      hasLightScreen = true;
      monScreens.push("Light Screen");
    }
    if (moveIds.includes("auroraveil")) {
      hasAuroraVeil = true;
      monScreens.push("Aurora Veil");
    }
    if (monScreens.length > 0) {
      screenSetters.push({ species: mon.species, moves: monScreens });
    }

    // Offensive vs support classification.
    let monAttacking = 0;
    let monSupport = 0;
    for (const rawMove of mon.moves) {
      const moveId = normalizeId(rawMove);
      if (!moveId) continue;
      const dexMove = getMove(rawMove);
      if (dexMove) {
        if (dexMove.category === "Physical" || dexMove.category === "Special") {
          monAttacking += 1;
        } else {
          monSupport += 1;
        }
      } else if (SUPPORT_MOVE_IDS.has(moveId)) {
        monSupport += 1;
      } else {
        monAttacking += 1;
      }
    }
    attackingMoveTotal += monAttacking;
    supportMoveTotal += monSupport;
    if (monAttacking >= 3) {
      offensivePokemonCount += 1;
    }
  }

  // Evaluate weather styles.
  for (const [weatherName, cfg] of Object.entries(WEATHER_ENABLERS) as Array<
    ["Rain" | "Sun" | "Sand" | "Snow", (typeof WEATHER_ENABLERS)[keyof typeof WEATHER_ENABLERS]]
  >) {
    const setters = weatherSetters.filter((s) => s.weather === weatherName);
    if (setters.length === 0) continue;

    const hasAbilitySetter = setters.some((s) => cfg.abilities.has(normalizeId(s.via)));
    const abusers = weatherAbuserCounts[weatherName];
    const score =
      60 +
      (hasAbilitySetter ? 20 : 10) +
      Math.min(20, abusers * 10) +
      Math.min(10, (setters.length - 1) * 5);

    styles.push(cfg.tag);
    scores[cfg.tag] = score;
    const setterSummary = setters.map((s) => `${s.species} (${s.via})`).join(", ");
    reasons.push(
      `${weatherName} enabled by ${setterSummary}` +
        (abusers > 0 ? ` with ${abusers} ${weatherName} abuser${abusers === 1 ? "" : "s"}` : ""),
    );
  }

  // Evaluate Trick Room: requires a setter AND >= 2 *other* slow teammates.
  const hasQualifyingTrickRoom = [...trickRoomSetterIndices].some((setterIdx) => {
    let otherSlow = 0;
    for (const slowIdx of slowIndices) {
      if (slowIdx !== setterIdx) otherSlow += 1;
    }
    return otherSlow >= TRICK_ROOM_MIN_SLOW_TEAMMATES;
  });

  if (hasQualifyingTrickRoom) {
    const score = 70 + Math.min(30, slowPokemon.length * 8);
    styles.push("trick-room");
    scores["trick-room"] = score;
    reasons.push(
      `Trick Room enabled by ${trickRoomSetters.join(", ")} with ${slowPokemon.length} slow Pokémon (base Spe <= ${TRICK_ROOM_BASE_SPEED_MAX} or Level-50 Spe <= ${TRICK_ROOM_EFFECTIVE_SPEED_MAX})`,
    );
  } else if (trickRoomSetters.length > 0) {
    reasons.push(
      `Trick Room setter present (${trickRoomSetters.join(", ")}) but fewer than ${TRICK_ROOM_MIN_SLOW_TEAMMATES} slow teammates qualify (base Spe <= ${TRICK_ROOM_BASE_SPEED_MAX} or Level-50 Spe <= ${TRICK_ROOM_EFFECTIVE_SPEED_MAX})`,
    );
  }

  // Evaluate Tailwind.
  if (tailwindSetters.length > 0) {
    styles.push("tailwind");
    scores["tailwind"] = 50 + Math.min(20, tailwindSetters.length * 10);
    reasons.push(`Tailwind speed control via ${tailwindSetters.join(", ")}`);
  }

  // Evaluate Screens (Aurora Veil OR both Reflect + Light Screen).
  if (hasAuroraVeil || (hasReflect && hasLightScreen)) {
    styles.push("screens");
    scores["screens"] = hasAuroraVeil ? 55 : 52;
    const screenDesc = hasAuroraVeil ? "Aurora Veil" : "Reflect + Light Screen";
    reasons.push(
      `Screens (${screenDesc}) via ${screenSetters.map((s) => s.species).join(", ")}`,
    );
  }

  // Evaluate Hyper Offense vs Balance.
  const teamSize = pokemon.length;
  const hyperOffenseThreshold = teamSize > 0 ? Math.ceil((teamSize * 2) / 3) : 1;
  const isHyperOffense =
    teamSize >= 3 &&
    offensivePokemonCount >= hyperOffenseThreshold &&
    attackingMoveTotal >= supportMoveTotal * 2;

  if (isHyperOffense) {
    styles.push("hyper-offense");
    scores["hyper-offense"] = 45 + Math.min(20, offensivePokemonCount * 3);
    reasons.push(
      `Hyper Offense pressure (${offensivePokemonCount}/${teamSize} Pokémon carry 3+ attacking moves)`,
    );
  } else {
    styles.push("balance");
    scores["balance"] = 40;
    reasons.push(
      `Balance profile (${offensivePokemonCount}/${teamSize} heavy attackers, ${supportMoveTotal} status/support moves)`,
    );
  }

  // Pick primary style by highest deterministic score.
  const primary = styles.reduce<PlaystyleTag>((best, current) => {
    const bestScore = scores[best] ?? 0;
    const currScore = scores[current] ?? 0;
    return currScore > bestScore ? current : best;
  }, styles[0] ?? "balance");

  return {
    primary,
    styles,
    scores,
    reasons,
    details: {
      weatherSetters,
      trickRoomSetters,
      slowPokemon,
      tailwindSetters,
      screenSetters,
      offensivePokemonCount,
    },
  };
}

/** Normalize a free-form playstyle string into a canonical `PlaystyleTag`, if recognized. */
export function normalizePlaystyleTag(raw: string): PlaystyleTag | null {
  const key = normalizeId(raw);
  return STYLE_ALIASES[key] ?? null;
}

/** Return true iff `team` genuinely satisfies the mechanics of the requested playstyle. */
export function matchesPlaystyle(
  team: Team,
  style: string,
  options?: PlaystyleOptions,
): boolean {
  const tag = normalizePlaystyleTag(style);
  if (!tag) return false;
  const detection = detectPlaystyle(team, options);
  return detection.styles.includes(tag);
}
