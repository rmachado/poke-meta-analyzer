import { createDefaultCacheStore } from "./cache.js";
import type { MetaProvider, ProviderDeps, ProviderId, ProviderMetadata } from "./base.js";
import { LabMausProvider } from "./labmaus.js";
import { PikalyticsProvider } from "./pikalytics.js";
import { PokepasteProvider } from "./pokepaste.js";
import { SmogonProvider } from "./smogon.js";

export interface ProviderRegistry {
  smogon: SmogonProvider;
  labmaus: LabMausProvider;
  pikalytics: PikalyticsProvider;
  pokepaste: PokepasteProvider;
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
  };
}

export function getProvider(registry: ProviderRegistry, id: ProviderId): MetaProvider {
  return registry[id];
}

export function listProviderMetadata(registry: ProviderRegistry): ProviderMetadata[] {
  return [registry.smogon, registry.labmaus, registry.pikalytics, registry.pokepaste].map(
    (provider) => ({
      id: provider.id,
      name: provider.name,
      supportsTeams: provider.supportsTeams,
      supportsUsage: provider.supportsUsage,
    }),
  );
}
