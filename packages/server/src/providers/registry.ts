import { createDefaultCacheStore } from "./cache.js";
import type { MetaProvider, ProviderDeps, ProviderId, ProviderMetadata } from "./base.js";
import { ChampionsBattleDataProvider } from "./cbd.js";
import { LABMAUS_API_TOKEN_ENV_VAR, LabMausProvider } from "./labmaus.js";
import { LimitlessProvider } from "./limitless.js";
import { MunchStatsProvider } from "./munchstats.js";
import { PikalyticsProvider } from "./pikalytics.js";
import { PokepasteProvider } from "./pokepaste.js";
import { SmogonProvider } from "./smogon.js";

export interface ProviderRegistry {
  smogon: SmogonProvider;
  labmaus: LabMausProvider;
  pikalytics: PikalyticsProvider;
  pokepaste: PokepasteProvider;
  munchstats: MunchStatsProvider;
  cbd: ChampionsBattleDataProvider;
  limitless: LimitlessProvider;
}

export function createProviders(deps?: ProviderDeps): ProviderRegistry {
  const sharedDeps: ProviderDeps = {
    ...deps,
    cache: deps?.cache ?? createDefaultCacheStore(),
  };

  return {
    smogon: new SmogonProvider(sharedDeps),
    labmaus: new LabMausProvider(sharedDeps),
    pikalytics: new PikalyticsProvider(sharedDeps),
    pokepaste: new PokepasteProvider(sharedDeps),
    munchstats: new MunchStatsProvider(sharedDeps),
    cbd: new ChampionsBattleDataProvider(sharedDeps),
    limitless: new LimitlessProvider(sharedDeps),
  };
}

export function getProvider(registry: ProviderRegistry, id: ProviderId): MetaProvider {
  return registry[id];
}

export function listProviderMetadata(
  registry: ProviderRegistry,
  options?: { labmausApiToken?: string },
): ProviderMetadata[] {
  return [
    registry.munchstats,
    registry.cbd,
    registry.limitless,
    registry.smogon,
    registry.labmaus,
    registry.pikalytics,
    registry.pokepaste,
  ].map((provider) => {
      if (provider.id === "labmaus") {
        const configured = registry.labmaus.isConfigured(options?.labmausApiToken);
        return {
          id: provider.id,
          name: provider.name,
          supportsTeams: provider.supportsTeams,
          supportsUsage: provider.supportsUsage,
          authRequired: true,
          configured,
          ...(!configured
            ? { statusMessage: `${LABMAUS_API_TOKEN_ENV_VAR} is not configured.` }
            : {}),
        };
      }
      return {
        id: provider.id,
        name: provider.name,
        supportsTeams: provider.supportsTeams,
        supportsUsage: provider.supportsUsage,
        authRequired: false,
        configured: true,
      };
    },
  );
}
