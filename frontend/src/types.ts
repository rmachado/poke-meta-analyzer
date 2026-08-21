// TypeScript mirror of the backend Pydantic models.

export interface Pokemon {
  id: string;
  name: string;
  gender: string;
  types: string[];
  item: string;
  ability: string;
  level: number;
  nature: string;
  evs: Record<string, number>;
  ivs: Record<string, number>;
  moves: string[];
  is_mega: boolean;
  source_url: string;
}

export interface Team {
  name: string;
  record: string;
  placement: number;
  pokemon: Pokemon[];
  source_url: string;
  source_provider: string;
}

export interface TeamPokemonSummary {
  name: string;
  id: string;
  is_mega: boolean;
  item: string;
}

export interface TeamSummary {
  name: string;
  record: string;
  placement: number;
  pokemon: TeamPokemonSummary[];
  url: string;
}

export interface SetFrequency {
  pokemon: Pokemon;
  usage_percent: number;
  item_percent: number;
  ability_percent: number;
  move_percents: Record<string, number>;
}

export interface MetaThreat {
  set_frequency: SetFrequency;
  teams_used_on: number;
  archetype: string;
}

export interface Archetype {
  name: string;
  usage_count: number;
  threats: string[];
}

export interface ThreatModel {
  regulation_id: string;
  date_range: string;
  threats: MetaThreat[];
  archetypes: Archetype[];
}

export interface CounterOption {
  pokemon: string;
  roles: string[];
  reasoning: string;
  ko_after: string;
  survives: string;
  calc_note: string;
}

export interface ThreatCounter {
  threat_name: string;
  counters: CounterOption[];
}

export interface CounterMatrix {
  entries: ThreatCounter[];
}

export interface Matchup {
  archetype: string;
  verdict: string;
  reasoning: string;
}

export interface ProposedTeam {
  title: string;
  team: Team;
  archetype_label: string;
  how_to_pilot: string;
  suggested_leads: string[][];
  key_interactions: string[];
  good_against: Matchup[];
  weaknesses: string[];
  pokepaste: string;
}

export interface BuildResult {
  report_id: string;
  regulation_id: string;
  threat_model: ThreatModel;
  counter_matrix: CounterMatrix;
  teams: ProposedTeam[];
  markdown: string;
}

export interface AnalyzeRequest {
  regulation_id: string;
  date_range: string;
  team_urls: string[];
  pastes?: string[];
  provider: string;
  num_teams: number;
  top_threats: number;
}

export interface BuildRequest {
  regulation_id: string;
  builder_id: string;
  num_teams: number;
  targets: string[];
  extra_instructions: string;
}

export type SSEEvent =
  | { event: "progress"; data: string | { stage: string; threats?: number; message?: string } }
  | { event: "analysis"; data: { threat_model: ThreatModel; counter_matrix: CounterMatrix } }
  | { event: "team"; data: ProposedTeam }
  | { event: "error"; data: string }
  | { event: "result"; data: BuildResult };

export interface RefineMessage {
  role: "user" | "assistant";
  content: string;
}

export interface RefineChatRequest {
  regulation_id: string;
  team: ProposedTeam;
  messages: RefineMessage[];
  message: string;
}

export interface RefineChatResponse {
  team: ProposedTeam;
  reply: string;
}