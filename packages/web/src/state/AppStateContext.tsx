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
  PokemonSet,
  ProviderMetadata,
  Regulation,
  RegulationId,
} from "../types";

export const REGULATION_STORAGE_KEY = "pma.regulation_id.v1";
export const SNAPSHOT_STORAGE_KEY = "pma.meta_snapshot.v1";
export const DRAFT_TEAM_STORAGE_KEY = "pma.draft_team.v1";
export const MAX_TEAM_SIZE = 6;

export type ToastTone = "success" | "info" | "warning" | "error";

export interface ToastMessage {
  id: number;
  message: string;
  tone: ToastTone;
}

export type AddToTeamResult =
  | { added: true; slot: number }
  | { added: false; reason: "full" | "duplicate" };

interface StoredDraftTeam {
  regulationId: RegulationId;
  pokemon: PokemonSet[];
}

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isValidStoredSnapshot(
  value: unknown,
  expectedRegulationId: RegulationId,
): value is AnalyzeResponse {
  if (!isRecord(value)) return false;
  if (value.regulationId !== expectedRegulationId) return false;

  const tm = value.threatModel;
  const cm = value.counterMatrix;
  if (!isRecord(tm) || !isRecord(cm)) return false;

  if (
    tm.regulationId !== expectedRegulationId ||
    typeof tm.sourceSummary !== "string" ||
    typeof tm.totalTeams !== "number" ||
    !Array.isArray(tm.threats) ||
    !Array.isArray(tm.cores) ||
    !Array.isArray(tm.archetypes) ||
    !Array.isArray(tm.speedLadder)
  ) {
    return false;
  }

  if (
    cm.regulationId !== expectedRegulationId ||
    typeof cm.poolSize !== "number" ||
    !Array.isArray(cm.threats)
  ) {
    return false;
  }

  return true;
}

function readStoredSnapshot(expectedRegulationId: RegulationId): AnalyzeResponse | null {
  try {
    const raw = sessionStorage.getItem(SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidStoredSnapshot(parsed, expectedRegulationId) ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredSnapshot(snapshot: AnalyzeResponse | null): void {
  try {
    if (!snapshot) {
      sessionStorage.removeItem(SNAPSHOT_STORAGE_KEY);
      return;
    }
    try {
      sessionStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // Full legal-roster counter matrices can exceed sessionStorage's ~5MB quota.
      // Fall back to keeping the full ThreatModel + top 10 counters per threat so
      // reloads still preserve the active snapshot while React state retains all rows.
      const compact: AnalyzeResponse = {
        ...snapshot,
        counterMatrix: {
          ...snapshot.counterMatrix,
          threats: snapshot.counterMatrix.threats.map((threat) => ({
            ...threat,
            counters: threat.counters.slice(0, 10),
          })),
        },
      };
      try {
        sessionStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(compact));
      } catch {
        sessionStorage.removeItem(SNAPSHOT_STORAGE_KEY);
      }
    }
  } catch {
    // ignore storage quota/privacy mode failures
  }
}

function readStoredDraftTeam(expectedRegulationId: RegulationId): PokemonSet[] {
  try {
    const raw = sessionStorage.getItem(DRAFT_TEAM_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Partial<StoredDraftTeam>;
    if (
      !parsed ||
      parsed.regulationId !== expectedRegulationId ||
      !Array.isArray(parsed.pokemon)
    ) {
      return [];
    }
    return parsed.pokemon.slice(0, MAX_TEAM_SIZE);
  } catch {
    return [];
  }
}

function writeStoredDraftTeam(regulationId: RegulationId, pokemon: PokemonSet[]): void {
  try {
    if (pokemon.length === 0) {
      sessionStorage.removeItem(DRAFT_TEAM_STORAGE_KEY);
      return;
    }
    const payload: StoredDraftTeam = { regulationId, pokemon };
    sessionStorage.setItem(DRAFT_TEAM_STORAGE_KEY, JSON.stringify(payload));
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
  draftTeam: PokemonSet[];
  addPokemonToTeam: (pokemon: PokemonSet) => AddToTeamResult;
  removePokemonFromTeam: (index: number) => void;
  clearDraftTeam: () => void;
  toast: ToastMessage | null;
  showToast: (message: string, tone?: ToastTone) => void;
  dismissToast: () => void;
  configLoading: boolean;
  configError: string;
  reloadConfig: () => void;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

export interface AppStateProviderProps {
  children: ReactNode;
  initialTab?: AppTab;
  initialRegulationId?: RegulationId;
  initialSnapshot?: AnalyzeResponse | null;
}

export function AppStateProvider({
  children,
  initialTab = "meta",
  initialRegulationId,
  initialSnapshot,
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
  const [activeSnapshot, setActiveSnapshotState] = useState<AnalyzeResponse | null>(() => {
    const startReg = initialRegulationId ?? readStoredRegulationId() ?? DEFAULT_REGULATION;
    if (initialSnapshot !== undefined) {
      return initialSnapshot && initialSnapshot.regulationId === startReg
        ? initialSnapshot
        : null;
    }
    return readStoredSnapshot(startReg);
  });
  const [draftTeam, setDraftTeam] = useState<PokemonSet[]>(() => {
    const startReg = initialRegulationId ?? readStoredRegulationId() ?? DEFAULT_REGULATION;
    return readStoredDraftTeam(startReg);
  });
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [configLoading, setConfigLoading] = useState<boolean>(true);
  const [configError, setConfigError] = useState<string>("");
  const [reloadToken, setReloadToken] = useState<number>(0);

  const regulationIdRef = useRef<RegulationId>(regulationId);
  regulationIdRef.current = regulationId;
  const draftTeamRef = useRef<PokemonSet[]>(draftTeam);
  draftTeamRef.current = draftTeam;
  const toastIdRef = useRef<number>(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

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
          setDraftTeam(readStoredDraftTeam(serverDefault));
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
    writeStoredSnapshot(snapshot);
  }, []);

  const setRegulationId = useCallback((nextId: RegulationId) => {
    regulationIdRef.current = nextId;
    setRegulationIdState(nextId);
    writeStoredRegulationId(nextId);
    setActiveSnapshotState((prev) => {
      const next = prev && prev.regulationId === nextId ? prev : null;
      if (next !== prev) {
        writeStoredSnapshot(next);
      }
      return next;
    });
    setDraftTeam(readStoredDraftTeam(nextId));
  }, []);

  const addPokemonToTeam = useCallback((pokemon: PokemonSet): AddToTeamResult => {
    const current = draftTeamRef.current;
    if (current.length >= MAX_TEAM_SIZE) {
      return { added: false, reason: "full" };
    }
    if (current.some((existing) => existing.speciesId === pokemon.speciesId)) {
      return { added: false, reason: "duplicate" };
    }
    const next = [...current, pokemon];
    draftTeamRef.current = next;
    setDraftTeam(next);
    writeStoredDraftTeam(regulationIdRef.current, next);
    return { added: true, slot: next.length };
  }, []);

  const removePokemonFromTeam = useCallback((index: number) => {
    setDraftTeam((prev) => {
      const next = prev.filter((_, i) => i !== index);
      draftTeamRef.current = next;
      writeStoredDraftTeam(regulationIdRef.current, next);
      return next;
    });
  }, []);

  const clearDraftTeam = useCallback(() => {
    draftTeamRef.current = [];
    setDraftTeam([]);
    writeStoredDraftTeam(regulationIdRef.current, []);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback((message: string, tone: ToastTone = "success") => {
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
    }
    const id = ++toastIdRef.current;
    setToast({ id, message, tone });
    toastTimerRef.current = setTimeout(() => {
      setToast((prev) => (prev && prev.id === id ? null : prev));
      toastTimerRef.current = null;
    }, 3500);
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
      draftTeam,
      addPokemonToTeam,
      removePokemonFromTeam,
      clearDraftTeam,
      toast,
      showToast,
      dismissToast,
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
      draftTeam,
      addPokemonToTeam,
      removePokemonFromTeam,
      clearDraftTeam,
      toast,
      showToast,
      dismissToast,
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
