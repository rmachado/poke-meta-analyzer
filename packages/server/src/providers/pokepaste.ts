import {
  parsePokepasteWithMeta,
  type DexFacade,
  type ParseResult,
  type RegulationId,
  type SpreadMode,
  type Team,
} from "@poke-meta-analyzer/shared";
import { PASTE_TTL_SECONDS, cachedText, createDefaultCacheStore, type CacheStore } from "./cache.js";
import {
  DEFAULT_MAX_CONCURRENCY,
  fetchValidatedPaste,
  mapWithConcurrency,
  validatePasteUrl,
  type FetchLike,
} from "./http.js";
import {
  stableTeamId,
  type GetUsageOptions,
  type ListTopTeamsOptions,
  type MetaProvider,
  type ProviderDeps,
  type UsageProfile,
} from "./base.js";

export class PokepasteProvider implements MetaProvider {
  readonly id = "pokepaste" as const;
  readonly name = "My own pokepastes";
  readonly supportsTeams = false;
  readonly supportsUsage = false;

  private readonly cache: CacheStore;
  private readonly fetchImpl?: FetchLike;
  private readonly timeoutMs?: number;
  private readonly dexFacade?: DexFacade;

  constructor(deps?: ProviderDeps) {
    this.cache = deps?.cache ?? createDefaultCacheStore();
    this.fetchImpl = deps?.fetchImpl;
    this.timeoutMs = deps?.timeoutMs;
    this.dexFacade = deps?.dexFacade;
  }

  async listTopTeams(_opts: ListTopTeamsOptions): Promise<Team[]> {
    return [];
  }

  async getUsage(_opts: GetUsageOptions): Promise<Record<string, UsageProfile>> {
    return {};
  }

  parsePaste(
    raw: string,
    opts: {
      regulationId: RegulationId;
      spreadMode?: SpreadMode;
      sourceUrl?: string;
      teamId?: string;
      teamName?: string;
    },
  ): ParseResult {
    const idSeed = opts.sourceUrl?.trim() || raw.trim();
    return parsePokepasteWithMeta(raw, {
      regulationId: opts.regulationId,
      spreadMode: opts.spreadMode ?? "auto",
      teamId: opts.teamId ?? stableTeamId("pokepaste", idSeed),
      teamName: opts.teamName,
      sourceProvider: this.id,
      ...(opts.sourceUrl ? { sourceUrl: opts.sourceUrl } : {}),
      dexFacade: this.dexFacade,
    });
  }

  async fetchAndParseUrl(
    rawUrl: string,
    opts: { regulationId: RegulationId; spreadMode?: SpreadMode },
  ): Promise<ParseResult & { sourceUrl: string }> {
    const validatedUrl = validatePasteUrl(rawUrl).toString();
    const text = await cachedText(
      this.cache,
      `paste:${validatedUrl}`,
      PASTE_TTL_SECONDS,
      async () => {
        const fetched = await fetchValidatedPaste(validatedUrl, {
          fetchImpl: this.fetchImpl,
          timeoutMs: this.timeoutMs,
        });
        return fetched.text;
      },
    );

    const parsed = this.parsePaste(text, {
      regulationId: opts.regulationId,
      spreadMode: opts.spreadMode,
      sourceUrl: validatedUrl,
    });

    return {
      ...parsed,
      sourceUrl: validatedUrl,
    };
  }
}

export interface CombineTeamSourcesOptions {
  regulationId: RegulationId;
  providerTeams?: readonly Team[];
  teamUrls?: readonly string[];
  pastes?: readonly string[];
  pokepasteProvider: PokepasteProvider;
}

/**
 * Combine teams from a metagame provider, allowlisted remote paste URLs, and raw
 * user-supplied pastes cleanly without dropping any source (fixes legacy
 * `analysis.py`'s silent drop of `team_urls` when `pastes` was non-empty).
 *
 * Validates all `teamUrls` upfront so any disallowed URL throws `PasteUrlError`
 * before making outbound requests.
 */
export async function combineTeamSources(
  opts: CombineTeamSourcesOptions,
): Promise<{ teams: Team[]; warnings: string[] }> {
  const warnings: string[] = [];
  const teams: Team[] = [...(opts.providerTeams ?? [])];

  // Validate all URLs before fetching any of them.
  const validatedUrls = (opts.teamUrls ?? []).map((url) => validatePasteUrl(url).toString());

  if (validatedUrls.length > 0) {
    const urlResults = await mapWithConcurrency(
      validatedUrls,
      DEFAULT_MAX_CONCURRENCY,
      async (url) => {
        try {
          const parsed = await opts.pokepasteProvider.fetchAndParseUrl(url, {
            regulationId: opts.regulationId,
          });
          return { ok: true as const, parsed, url };
        } catch (err) {
          return {
            ok: false as const,
            url,
            message: err instanceof Error ? err.message : String(err),
          };
        }
      },
    );

    for (const result of urlResults) {
      if (!result.ok) {
        warnings.push(`Failed to fetch team URL ${result.url}: ${result.message}`);
        continue;
      }
      warnings.push(...result.parsed.warnings);
      if (result.parsed.team.pokemon.length > 0) {
        teams.push(result.parsed.team);
      }
    }
  }

  const rawPastes = opts.pastes ?? [];
  for (let i = 0; i < rawPastes.length; i++) {
    const raw = rawPastes[i]!.trim();
    if (!raw) continue;
    const parsed = opts.pokepasteProvider.parsePaste(raw, {
      regulationId: opts.regulationId,
      teamId: stableTeamId(`pokepaste:${i}`, raw),
    });
    warnings.push(...parsed.warnings);
    if (parsed.team.pokemon.length > 0) {
      teams.push(parsed.team);
    }
  }

  return { teams, warnings };
}
