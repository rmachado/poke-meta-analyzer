import {
  DEFAULT_REGULATION,
  RegulationIdSchema,
  listRegulations,
} from "@poke-meta-analyzer/shared";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { fetchProviders, fetchRegulations } from "../api";
import type {
  AnalyzeResponse,
  AppTab,
  ProviderMetadata,
  Regulation,
  RegulationId,
} from "../types";

export const REGULATION_STORAGE_KEY = "pma.regulation_id.v1";

function readStoredRegulationId(): RegulationId | null {
  try {
    const raw = localStorage.getItem(REGULATION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = RegulationIdSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function writeStoredRegulationId(regulationId: RegulationId): void {
  try {
    localStorage.setItem(REGULATION_STORAGE_KEY, regulationId);
  } catch {
    // ignore storage quota/privacy mode failures
  }
}

export interface AppStateContextValue {
  regulations: Regulation[];
  regulationId: RegulationId;
  activeRegulation: Regulation;
  setRegulationId: (id: RegulationId) => void;
  providers: ProviderMetadata[];
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  activeSnapshot: AnalyzeResponse | null;
  setActiveSnapshot: (snapshot: AnalyzeResponse | null) => void;
  configLoading: boolean;
  configError: string;
  reloadConfig: () => void;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

export interface AppStateProviderProps {
  children: ReactNode;
  initialTab?: AppTab;
  initialRegulationId?: RegulationId;
}

export function AppStateProvider({
  children,
  initialTab = "meta",
  initialRegulationId,
}: AppStateProviderProps) {
  const [regulations, setRegulations] = useState<Regulation[]>(() =>
    listRegulations(DEFAULT_REGULATION),
  );
  const [regulationId, setRegulationIdState] = useState<RegulationId>(() => {
    if (initialRegulationId) return initialRegulationId;
    return readStoredRegulationId() ?? DEFAULT_REGULATION;
  });
  const [providers, setProviders] = useState<ProviderMetadata[]>([]);
  const [activeTab, setActiveTab] = useState<AppTab>(initialTab);
  const [activeSnapshot, setActiveSnapshotState] = useState<AnalyzeResponse | null>(null);
  const [configLoading, setConfigLoading] = useState<boolean>(true);
  const [configError, setConfigError] = useState<string>("");
  const [reloadToken, setReloadToken] = useState<number>(0);

  const regulationIdRef = useRef<RegulationId>(regulationId);
  regulationIdRef.current = regulationId;

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    async function load() {
      setConfigLoading(true);
      setConfigError("");
      try {
        const [regsResult, providersResult] = await Promise.allSettled([
          fetchRegulations(controller.signal),
          fetchProviders(controller.signal),
        ]);
        if (cancelled) return;

        const errors: string[] = [];
        let loadedRegs: Regulation[] | null = null;
        let serverDefault: RegulationId | null = null;

        if (regsResult.status === "fulfilled" && Array.isArray(regsResult.value)) {
          loadedRegs = regsResult.value;
        } else if (regsResult.status === "rejected") {
          errors.push(`Regulations: ${String(regsResult.reason?.message ?? regsResult.reason)}`);
        }

        if (providersResult.status === "fulfilled") {
          setProviders(providersResult.value.providers);
          serverDefault = providersResult.value.defaultRegulation;
          if (!loadedRegs && Array.isArray(providersResult.value.regulations)) {
            loadedRegs = providersResult.value.regulations;
          }
        } else {
          errors.push(
            `Providers: ${String(providersResult.reason?.message ?? providersResult.reason)}`,
          );
        }

        if (loadedRegs && loadedRegs.length > 0) {
          setRegulations(loadedRegs);
        }

        // Only apply the server default when the user has not explicitly picked a regulation.
        if (!initialRegulationId && !readStoredRegulationId() && serverDefault) {
          regulationIdRef.current = serverDefault;
          setRegulationIdState(serverDefault);
          setActiveSnapshotState((prev) =>
            prev && prev.regulationId === serverDefault ? prev : null,
          );
        }

        if (errors.length > 0) {
          setConfigError(errors.join(" · "));
        }
      } finally {
        if (!cancelled) {
          setConfigLoading(false);
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [initialRegulationId, reloadToken]);

  const setActiveSnapshot = useCallback((snapshot: AnalyzeResponse | null) => {
    if (snapshot !== null && snapshot.regulationId !== regulationIdRef.current) {
      return;
    }
    setActiveSnapshotState(snapshot);
  }, []);

  const setRegulationId = useCallback((nextId: RegulationId) => {
    regulationIdRef.current = nextId;
    setRegulationIdState(nextId);
    writeStoredRegulationId(nextId);
    setActiveSnapshotState((prev) => (prev && prev.regulationId === nextId ? prev : null));
  }, []);

  const reloadConfig = useCallback(() => {
    setReloadToken((n) => n + 1);
  }, []);

  const activeRegulation = useMemo<Regulation>(() => {
    const found = regulations.find((r) => r.id === regulationId);
    if (found) {
      return { ...found, active: true };
    }
    return listRegulations(regulationId).find((r) => r.id === regulationId)!;
  }, [regulations, regulationId]);

  const value = useMemo<AppStateContextValue>(
    () => ({
      regulations,
      regulationId,
      activeRegulation,
      setRegulationId,
      providers,
      activeTab,
      setActiveTab,
      activeSnapshot,
      setActiveSnapshot,
      configLoading,
      configError,
      reloadConfig,
    }),
    [
      regulations,
      regulationId,
      activeRegulation,
      setRegulationId,
      providers,
      activeTab,
      activeSnapshot,
      setActiveSnapshot,
      configLoading,
      configError,
      reloadConfig,
    ],
  );

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error("useAppState must be used within an AppStateProvider");
  }
  return ctx;
}
