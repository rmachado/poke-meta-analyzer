import {
  DEFAULT_REGULATION,
  RegulationIdSchema,
  listRegulations,
  normalizeId,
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
  Team,
} from "../types";
import {
  deletePersistedSnapshot,
  readPersistedSnapshot,
  writePersistedSnapshot,
} from "./snapshotStore";

export const REGULATION_STORAGE_KEY = "pma.regulation_id.v1";
export const SNAPSHOT_STORAGE_KEY = "pma.meta_snapshot.v1";
export const DRAFT_TEAM_STORAGE_KEY = "pma.draft_team.v1";
export const TEAMBUILDER_STORAGE_KEY = "pma.teambuilder.v1";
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

interface TeambuilderWorkspace {
  version: 1;
  teams: Team[];
  activeTeamIdByReg: Partial<Record<RegulationId, string>>;
}

function createTeamId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `team-${crypto.randomUUID()}`;
    }
  } catch {
    // fallback below
  }
  return `team-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function createEmptyTeam(regulationId: RegulationId, name = "Team 1"): Team {
  return {
    id: createTeamId(),
    name,
    regulationId,
    pokemon: [],
  };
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
      sessionStorage.removeItem(SNAPSHOT_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota/privacy mode failures
  }
}

function readLegacyDraftTeam(expectedRegulationId: RegulationId): PokemonSet[] {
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

function isValidStoredTeam(value: unknown): value is Team {
  if (!isRecord(value)) return false;
  if (typeof value.id !== "string" || !value.id.trim()) return false;
  if (typeof value.name !== "string") return false;
  const reg = RegulationIdSchema.safeParse(value.regulationId);
  if (!reg.success) return false;
  if (!Array.isArray(value.pokemon)) return false;
  return true;
}

function readStoredWorkspace(initialRegulationId: RegulationId): TeambuilderWorkspace {
  let teams: Team[] = [];
  let activeTeamIdByReg: Partial<Record<RegulationId, string>> = {};

  try {
    const raw = localStorage.getItem(TEAMBUILDER_STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed) && Array.isArray(parsed.teams)) {
        teams = parsed.teams.filter(isValidStoredTeam).map((t) => ({
          ...t,
          pokemon: t.pokemon.slice(0, MAX_TEAM_SIZE),
        }));
      }
      if (isRecord(parsed) && isRecord(parsed.activeTeamIdByReg)) {
        for (const [key, val] of Object.entries(parsed.activeTeamIdByReg)) {
          const parsedReg = RegulationIdSchema.safeParse(key);
          if (parsedReg.success && typeof val === "string" && val.trim()) {
            activeTeamIdByReg[parsedReg.data] = val;
          }
        }
      }
    }
  } catch {
    teams = [];
    activeTeamIdByReg = {};
  }

  // Ensure the initial regulation always has at least one team, migrating any
  // legacy sessionStorage draft team when localStorage is empty for that reg.
  if (!teams.some((t) => t.regulationId === initialRegulationId)) {
    const legacyPokemon = readLegacyDraftTeam(initialRegulationId);
    const seed = createEmptyTeam(initialRegulationId, "Team 1");
    seed.pokemon = legacyPokemon;
    teams = [...teams, seed];
    activeTeamIdByReg = { ...activeTeamIdByReg, [initialRegulationId]: seed.id };
  } else {
    const activeId = activeTeamIdByReg[initialRegulationId];
    if (!activeId || !teams.some((t) => t.id === activeId && t.regulationId === initialRegulationId)) {
      const first = teams.find((t) => t.regulationId === initialRegulationId)!;
      activeTeamIdByReg = { ...activeTeamIdByReg, [initialRegulationId]: first.id };
    }
  }

  return { version: 1, teams, activeTeamIdByReg };
}

function writeStoredWorkspace(workspace: TeambuilderWorkspace): void {
  try {
    localStorage.setItem(TEAMBUILDER_STORAGE_KEY, JSON.stringify(workspace));
  } catch {
    // ignore storage quota/privacy mode failures
  }
}

function ensureRegulationHasTeam(
  workspace: TeambuilderWorkspace,
  regulationId: RegulationId,
): TeambuilderWorkspace {
  const regTeams = workspace.teams.filter((t) => t.regulationId === regulationId);
  if (regTeams.length === 0) {
    const seed = createEmptyTeam(regulationId, "Team 1");
    return {
      ...workspace,
      teams: [...workspace.teams, seed],
      activeTeamIdByReg: { ...workspace.activeTeamIdByReg, [regulationId]: seed.id },
    };
  }
  const activeId = workspace.activeTeamIdByReg[regulationId];
  if (!activeId || !regTeams.some((t) => t.id === activeId)) {
    return {
      ...workspace,
      activeTeamIdByReg: { ...workspace.activeTeamIdByReg, [regulationId]: regTeams[0]!.id },
    };
  }
  return workspace;
}

function getActiveTeamFromWorkspace(
  workspace: TeambuilderWorkspace,
  regulationId: RegulationId,
): Team {
  const activeId = workspace.activeTeamIdByReg[regulationId];
  const exact = workspace.teams.find(
    (t) => t.id === activeId && t.regulationId === regulationId,
  );
  if (exact) return exact;
  const fallback = workspace.teams.find((t) => t.regulationId === regulationId);
  if (fallback) return fallback;
  return createEmptyTeam(regulationId, "Team 1");
}

function nextDefaultTeamName(regTeams: readonly Team[]): string {
  const used = new Set(regTeams.map((t) => t.name.trim().toLowerCase()));
  let idx = regTeams.length + 1;
  while (used.has(`team ${idx}`)) {
    idx += 1;
  }
  return `Team ${idx}`;
}

export interface AppStateContextValue {
  regulations: Regulation[];
  regulationId: RegulationId;
  activeRegulation: Regulation;
  setRegulationId: (id: RegulationId) => void;
  providers: ProviderMetadata[];
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  /** Optional one-shot exact threat species ID to focus inside Meta Explorer -> Counter Matrix. */
  metaFocusThreatId: string | null;
  focusThreatCounters: (threatSpeciesId: string) => void;
  clearMetaFocusThreat: () => void;
  activeSnapshot: AnalyzeResponse | null;
  setActiveSnapshot: (snapshot: AnalyzeResponse | null) => void;
  /** Teams saved in localStorage scoped to the active regulation. */
  teams: Team[];
  /** Currently selected team for the active regulation. */
  activeTeam: Team;
  /** Monotonic revision incremented on in-place team replacement or slot removal/shift. */
  activeTeamEpoch: number;
  createTeam: (name?: string) => Team;
  duplicateTeam: (teamId: string) => Team | null;
  renameTeam: (teamId: string, name: string) => void;
  deleteTeam: (teamId: string) => void;
  selectTeam: (teamId: string) => void;
  replaceActiveTeamPokemon: (pokemon: PokemonSet[], opts?: { name?: string }) => void;
  importTeamAsNew: (name: string, pokemon: PokemonSet[]) => Team;
  updateTeamSlot: (slotIndex: number, pokemon: PokemonSet) => void;
  patchTeamSlot: (
    teamId: string,
    slotIndex: number,
    expectedSpeciesId: string,
    expectedEpoch: number,
    updater: (current: PokemonSet) => PokemonSet,
  ) => void;
  removeTeamSlot: (slotIndex: number) => void;
  /** Convenience alias kept in sync with `activeTeam.pokemon`. */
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
  const [metaFocusThreatId, setMetaFocusThreatId] = useState<string | null>(null);
  const [activeSnapshot, setActiveSnapshotState] = useState<AnalyzeResponse | null>(() => {
    const startReg = initialRegulationId ?? readStoredRegulationId() ?? DEFAULT_REGULATION;
    if (initialSnapshot !== undefined) {
      return initialSnapshot && initialSnapshot.regulationId === startReg
        ? initialSnapshot
        : null;
    }
    return readStoredSnapshot(startReg);
  });
  const [workspace, setWorkspace] = useState<TeambuilderWorkspace>(() => {
    const startReg = initialRegulationId ?? readStoredRegulationId() ?? DEFAULT_REGULATION;
    return readStoredWorkspace(startReg);
  });
  const [teamEpochById, setTeamEpochById] = useState<Record<string, number>>({});
  const teamEpochRef = useRef<Record<string, number>>({});
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [configLoading, setConfigLoading] = useState<boolean>(true);
  const [configError, setConfigError] = useState<string>("");
  const [reloadToken, setReloadToken] = useState<number>(0);

  const regulationIdRef = useRef<RegulationId>(regulationId);
  regulationIdRef.current = regulationId;
  const workspaceRef = useRef<TeambuilderWorkspace>(workspace);
  workspaceRef.current = workspace;
  const snapshotMutationGenRef = useRef<number>(0);
  const toastIdRef = useRef<number>(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hydrateSnapshotForRegulation = useCallback((targetReg: RegulationId) => {
    const startGen = snapshotMutationGenRef.current;
    void readPersistedSnapshot(targetReg, isValidStoredSnapshot).then((stored) => {
      if (!stored) return;
      if (regulationIdRef.current !== targetReg) return;
      if (snapshotMutationGenRef.current !== startGen) return;
      setActiveSnapshotState(stored);
      writeStoredSnapshot(stored);
    });
  }, []);

  // Hydrate full snapshot from IndexedDB on initial mount (handles >5MB snapshots
  // and tab restarts that sessionStorage cannot retain).
  useEffect(() => {
    if (initialSnapshot !== undefined) return;
    hydrateSnapshotForRegulation(regulationIdRef.current);
  }, [initialSnapshot, hydrateSnapshotForRegulation]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const commitWorkspace = useCallback(
    (updater: (prev: TeambuilderWorkspace) => TeambuilderWorkspace) => {
      const next = updater(workspaceRef.current);
      workspaceRef.current = next;
      setWorkspace(next);
      writeStoredWorkspace(next);
      return next;
    },
    [],
  );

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

        if (!initialRegulationId && !readStoredRegulationId() && serverDefault) {
          regulationIdRef.current = serverDefault;
          setRegulationIdState(serverDefault);
          const cached = readStoredSnapshot(serverDefault);
          setActiveSnapshotState((prev) =>
            prev && prev.regulationId === serverDefault ? prev : cached,
          );
          if (initialSnapshot === undefined && !cached) {
            hydrateSnapshotForRegulation(serverDefault);
          }
          setWorkspace((prev) => {
            const ensured = ensureRegulationHasTeam(prev, serverDefault!);
            workspaceRef.current = ensured;
            return ensured;
          });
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
  }, [initialRegulationId, initialSnapshot, hydrateSnapshotForRegulation, reloadToken]);

  const focusThreatCounters = useCallback((threatSpeciesId: string) => {
    const normalized = normalizeId(threatSpeciesId);
    if (!normalized) return;
    setMetaFocusThreatId(normalized);
    setActiveTab("meta");
  }, []);

  const clearMetaFocusThreat = useCallback(() => {
    setMetaFocusThreatId(null);
  }, []);

  const setActiveSnapshot = useCallback((snapshot: AnalyzeResponse | null) => {
    const activeReg = regulationIdRef.current;
    if (snapshot !== null && snapshot.regulationId !== activeReg) {
      return;
    }
    snapshotMutationGenRef.current += 1;
    setActiveSnapshotState(snapshot);
    writeStoredSnapshot(snapshot);
    if (snapshot) {
      void writePersistedSnapshot(snapshot);
    } else {
      void deletePersistedSnapshot(activeReg);
    }
  }, []);

  const setRegulationId = useCallback(
    (nextId: RegulationId) => {
      if (nextId === regulationIdRef.current) return;
      regulationIdRef.current = nextId;
      snapshotMutationGenRef.current += 1;
      setRegulationIdState(nextId);
      writeStoredRegulationId(nextId);
      // Do NOT delete the previous regulation's IndexedDB entry; each regulation
      // keeps its own persisted snapshot so switching back restores it immediately.
      const cached = readStoredSnapshot(nextId);
      setActiveSnapshotState(cached);
      if (cached) {
        writeStoredSnapshot(cached);
      } else {
        writeStoredSnapshot(null);
      }
      if (initialSnapshot === undefined) {
        hydrateSnapshotForRegulation(nextId);
      }
      setWorkspace((prev) => {
        const ensured = ensureRegulationHasTeam(prev, nextId);
        workspaceRef.current = ensured;
        return ensured;
      });
    },
    [initialSnapshot, hydrateSnapshotForRegulation],
  );

  const createTeam = useCallback(
    (name?: string): Team => {
      const regId = regulationIdRef.current;
      const regTeams = workspaceRef.current.teams.filter((t) => t.regulationId === regId);
      const created = createEmptyTeam(regId, name?.trim() || nextDefaultTeamName(regTeams));
      commitWorkspace((prev) => ({
        ...prev,
        teams: [...prev.teams, created],
        activeTeamIdByReg: { ...prev.activeTeamIdByReg, [regId]: created.id },
      }));
      return created;
    },
    [commitWorkspace],
  );

  const duplicateTeam = useCallback(
    (teamId: string): Team | null => {
      const source = workspaceRef.current.teams.find((t) => t.id === teamId);
      if (!source) return null;
      const copy: Team = {
        ...source,
        id: createTeamId(),
        name: `${source.name || "Team"} (Copy)`,
        pokemon: source.pokemon.map((mon) => ({
          ...mon,
          sps: { ...mon.sps },
          ...(mon.ivs ? { ivs: { ...mon.ivs } } : {}),
          moves: [...mon.moves],
          ...(mon.types ? { types: [...mon.types] } : {}),
        })),
      };
      commitWorkspace((prev) => ({
        ...prev,
        teams: [...prev.teams, copy],
        activeTeamIdByReg: { ...prev.activeTeamIdByReg, [copy.regulationId]: copy.id },
      }));
      return copy;
    },
    [commitWorkspace],
  );

  const renameTeam = useCallback(
    (teamId: string, name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      commitWorkspace((prev) => ({
        ...prev,
        teams: prev.teams.map((t) => (t.id === teamId ? { ...t, name: trimmed } : t)),
      }));
    },
    [commitWorkspace],
  );

  const deleteTeam = useCallback(
    (teamId: string) => {
      const target = workspaceRef.current.teams.find((t) => t.id === teamId);
      if (!target) return;
      commitWorkspace((prev) => {
        const remaining = prev.teams.filter((t) => t.id !== teamId);
        return ensureRegulationHasTeam(
          { ...prev, teams: remaining },
          target.regulationId,
        );
      });
    },
    [commitWorkspace],
  );

  const selectTeam = useCallback(
    (teamId: string) => {
      const target = workspaceRef.current.teams.find(
        (t) => t.id === teamId && t.regulationId === regulationIdRef.current,
      );
      if (!target) return;
      commitWorkspace((prev) => ({
        ...prev,
        activeTeamIdByReg: { ...prev.activeTeamIdByReg, [target.regulationId]: target.id },
      }));
    },
    [commitWorkspace],
  );

  const bumpTeamEpoch = useCallback((teamId: string) => {
    const next = (teamEpochRef.current[teamId] ?? 0) + 1;
    teamEpochRef.current = { ...teamEpochRef.current, [teamId]: next };
    setTeamEpochById(teamEpochRef.current);
  }, []);

  const replaceActiveTeamPokemon = useCallback(
    (pokemon: PokemonSet[], opts?: { name?: string }) => {
      const regId = regulationIdRef.current;
      const sliced = pokemon.slice(0, MAX_TEAM_SIZE);
      const ensured = ensureRegulationHasTeam(workspaceRef.current, regId);
      const activeId = ensured.activeTeamIdByReg[regId]!;
      bumpTeamEpoch(activeId);
      commitWorkspace(() => ({
        ...ensured,
        teams: ensured.teams.map((t) =>
          t.id === activeId
            ? {
                ...t,
                pokemon: sliced,
                ...(opts?.name?.trim() ? { name: opts.name.trim() } : {}),
              }
            : t,
        ),
      }));
    },
    [bumpTeamEpoch, commitWorkspace],
  );

  const importTeamAsNew = useCallback(
    (name: string, pokemon: PokemonSet[]): Team => {
      const regId = regulationIdRef.current;
      const regTeams = workspaceRef.current.teams.filter((t) => t.regulationId === regId);
      const created: Team = {
        id: createTeamId(),
        name: name.trim() || nextDefaultTeamName(regTeams),
        regulationId: regId,
        pokemon: pokemon.slice(0, MAX_TEAM_SIZE),
      };
      commitWorkspace((prev) => ({
        ...prev,
        teams: [...prev.teams, created],
        activeTeamIdByReg: { ...prev.activeTeamIdByReg, [regId]: created.id },
      }));
      return created;
    },
    [commitWorkspace],
  );

  const updateTeamSlot = useCallback(
    (slotIndex: number, pokemon: PokemonSet) => {
      if (slotIndex < 0 || slotIndex >= MAX_TEAM_SIZE) return;
      const regId = regulationIdRef.current;
      commitWorkspace((prev) => {
        const ensured = ensureRegulationHasTeam(prev, regId);
        const activeId = ensured.activeTeamIdByReg[regId]!;
        return {
          ...ensured,
          teams: ensured.teams.map((t) => {
            if (t.id !== activeId) return t;
            const nextPokemon = [...t.pokemon];
            if (slotIndex < nextPokemon.length) {
              nextPokemon[slotIndex] = pokemon;
            } else {
              nextPokemon.push(pokemon);
            }
            return { ...t, pokemon: nextPokemon.slice(0, MAX_TEAM_SIZE) };
          }),
        };
      });
    },
    [commitWorkspace],
  );

  const patchTeamSlot = useCallback(
    (
      teamId: string,
      slotIndex: number,
      expectedSpeciesId: string,
      expectedEpoch: number,
      updater: (current: PokemonSet) => PokemonSet,
    ) => {
      if (slotIndex < 0 || slotIndex >= MAX_TEAM_SIZE) return;
      const currentEpoch = teamEpochRef.current[teamId] ?? 0;
      if (currentEpoch !== expectedEpoch) return;
      commitWorkspace((prev) => ({
        ...prev,
        teams: prev.teams.map((t) => {
          if (t.id !== teamId) return t;
          const current = t.pokemon[slotIndex];
          if (!current || current.speciesId !== expectedSpeciesId) return t;
          const nextPokemon = [...t.pokemon];
          nextPokemon[slotIndex] = updater(current);
          return { ...t, pokemon: nextPokemon };
        }),
      }));
    },
    [commitWorkspace],
  );

  const removeTeamSlot = useCallback(
    (slotIndex: number) => {
      const regId = regulationIdRef.current;
      const ensured = ensureRegulationHasTeam(workspaceRef.current, regId);
      const activeId = ensured.activeTeamIdByReg[regId]!;
      bumpTeamEpoch(activeId);
      commitWorkspace(() => ({
        ...ensured,
        teams: ensured.teams.map((t) =>
          t.id === activeId
            ? { ...t, pokemon: t.pokemon.filter((_, idx) => idx !== slotIndex) }
            : t,
        ),
      }));
    },
    [bumpTeamEpoch, commitWorkspace],
  );

  const addPokemonToTeam = useCallback(
    (pokemon: PokemonSet): AddToTeamResult => {
      const regId = regulationIdRef.current;
      const currentTeam = getActiveTeamFromWorkspace(workspaceRef.current, regId);
      if (currentTeam.pokemon.length >= MAX_TEAM_SIZE) {
        return { added: false, reason: "full" };
      }
      if (currentTeam.pokemon.some((existing) => existing.speciesId === pokemon.speciesId)) {
        return { added: false, reason: "duplicate" };
      }
      const nextPokemon = [...currentTeam.pokemon, pokemon];
      commitWorkspace((prev) => {
        const ensured = ensureRegulationHasTeam(prev, regId);
        const activeId = ensured.activeTeamIdByReg[regId]!;
        return {
          ...ensured,
          teams: ensured.teams.map((t) =>
            t.id === activeId ? { ...t, pokemon: nextPokemon } : t,
          ),
        };
      });
      return { added: true, slot: nextPokemon.length };
    },
    [commitWorkspace],
  );

  const removePokemonFromTeam = useCallback(
    (index: number) => {
      removeTeamSlot(index);
    },
    [removeTeamSlot],
  );

  const clearDraftTeam = useCallback(() => {
    replaceActiveTeamPokemon([]);
  }, [replaceActiveTeamPokemon]);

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

  const teams = useMemo(
    () => workspace.teams.filter((t) => t.regulationId === regulationId),
    [workspace.teams, regulationId],
  );

  const activeTeam = useMemo(
    () => getActiveTeamFromWorkspace(workspace, regulationId),
    [workspace, regulationId],
  );

  const activeTeamEpoch = teamEpochById[activeTeam.id] ?? 0;

  const draftTeam = activeTeam.pokemon;

  const value = useMemo<AppStateContextValue>(
    () => ({
      regulations,
      regulationId,
      activeRegulation,
      setRegulationId,
      providers,
      activeTab,
      setActiveTab,
      metaFocusThreatId,
      focusThreatCounters,
      clearMetaFocusThreat,
      activeSnapshot,
      setActiveSnapshot,
      teams,
      activeTeam,
      activeTeamEpoch,
      createTeam,
      duplicateTeam,
      renameTeam,
      deleteTeam,
      selectTeam,
      replaceActiveTeamPokemon,
      importTeamAsNew,
      updateTeamSlot,
      patchTeamSlot,
      removeTeamSlot,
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
      metaFocusThreatId,
      focusThreatCounters,
      clearMetaFocusThreat,
      activeSnapshot,
      setActiveSnapshot,
      teams,
      activeTeam,
      activeTeamEpoch,
      createTeam,
      duplicateTeam,
      renameTeam,
      deleteTeam,
      selectTeam,
      replaceActiveTeamPokemon,
      importTeamAsNew,
      updateTeamSlot,
      patchTeamSlot,
      removeTeamSlot,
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
