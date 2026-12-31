declare module "@pkmn/mods/champions" {
  import type { ModData } from "@pkmn/dex";
  export const Abilities: ModData["Abilities"];
  export const Conditions: ModData["Conditions"];
  export const Formats: ReadonlyArray<{
    readonly name: string;
    readonly mod?: string;
    readonly ruleset?: readonly string[];
    readonly banlist?: readonly string[];
  }>;
  export const FormatsData: ModData["FormatsData"];
  export const Items: ModData["Items"];
  export const Learnsets: ModData["Learnsets"];
  export const Moves: ModData["Moves"];
  export const Rulesets: ModData["Rulesets"];
  export const Scripts: ModData["Scripts"];
}

declare module "@pkmn/mods/championsregmb" {
  import type { ModData } from "@pkmn/dex";
  export const Abilities: ModData["Abilities"];
  export const Formats: ReadonlyArray<{
    readonly name: string;
    readonly mod?: string;
    readonly ruleset?: readonly string[];
    readonly banlist?: readonly string[];
  }>;
  export const FormatsData: ModData["FormatsData"];
  export const Items: ModData["Items"];
  export const Learnsets: ModData["Learnsets"];
  export const Moves: ModData["Moves"];
  export const Scripts: ModData["Scripts"];
}
