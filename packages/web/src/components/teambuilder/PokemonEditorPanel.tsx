import {
  deriveIsMega,
  getSpecies,
  normalizeId,
  type RosterEntry,
  type StatLine,
} from "@poke-meta-analyzer/shared";
import { AlertTriangle, Shield, Sparkles, Sword } from "lucide-react";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "../../lib/utils";
import type { PokemonSet, RegulationId, ValidationField } from "../../types";
import { TYPE_BADGE_CLASSES } from "../meta/metaUtils";
import Sprite from "../Sprite";
import { Alert, AlertDescription, AlertTitle, Badge, Card, Label, NativeSelect } from "../ui";
import SearchableCombobox, { type ComboboxOption } from "./SearchableCombobox";
import SpSpreadEditor from "./SpSpreadEditor";
import {
  buildDefaultPokemonSet,
  buildRankedMoveOptions,
  filterMovesByLearnsetIds,
  getCachedLearnset,
  getCachedLearnsetIdsSync,
  getGenderFormPair,
  getLegalItems,
  getOwnMegaStones,
  getSpeciesAbilityOptions,
  safeGetLegalRoster,
  type LegalItemEntry,
  type MoveOption,
  type SpeciesMetaUsage,
} from "./teambuilderUtils";

export interface PokemonEditorHandle {
  focusField: (field: ValidationField) => void;
}

interface PokemonEditorPanelProps {
  teamId: string;
  teamEpoch: number;
  slotIndex: number;
  pokemon: PokemonSet | undefined;
  teamPokemon: readonly PokemonSet[];
  regulationId: RegulationId;
  regulationName: string;
  metaUsageMap: ReadonlyMap<string, SpeciesMetaUsage>;
  onUpdateSlot: (slotIndex: number, next: PokemonSet) => void;
  onPatchSlot: (
    teamId: string,
    slotIndex: number,
    expectedSpeciesId: string,
    expectedEpoch: number,
    updater: (current: PokemonSet) => PokemonSet,
  ) => void;
  onNotify: (message: string, tone?: "success" | "info" | "warning" | "error") => void;
}

function CategoryIcon({ category }: { category: MoveOption["category"] }) {
  if (category === "Physical") {
    return (
      <span
        className="inline-flex items-center gap-1 rounded bg-orange-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-orange-200"
        title="Physical"
      >
        <Sword className="h-3 w-3" />
        Phys
      </span>
    );
  }
  if (category === "Special") {
    return (
      <span
        className="inline-flex items-center gap-1 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200"
        title="Special"
      >
        <Sparkles className="h-3 w-3" />
        Spec
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1 rounded bg-slate-600/35 px-1.5 py-0.5 text-[10px] font-semibold text-slate-200"
      title="Status"
    >
      <Shield className="h-3 w-3" />
      Stat
    </span>
  );
}

const PokemonEditorPanel = forwardRef<PokemonEditorHandle, PokemonEditorPanelProps>(
  function PokemonEditorPanel(
    {
      teamId,
      teamEpoch,
      slotIndex,
      pokemon,
      teamPokemon,
      regulationId,
      regulationName,
      metaUsageMap,
      onUpdateSlot,
      onPatchSlot,
      onNotify,
    },
    ref,
  ) {
    const speciesInputRef = useRef<HTMLInputElement | null>(null);
    const itemInputRef = useRef<HTMLInputElement | null>(null);
    const abilitySelectRef = useRef<HTMLSelectElement | null>(null);
    const movesInputRef = useRef<HTMLInputElement | null>(null);
    const natureSelectRef = useRef<HTMLSelectElement | null>(null);
    const spsSectionRef = useRef<HTMLDivElement | null>(null);

    const [learnsetMoves, setLearnsetMoves] = useState<string[]>([]);
    const [loadingLearnset, setLoadingLearnset] = useState(false);

    const moveFilterSeqRef = useRef(0);
    const latestContextRef = useRef({
      teamId,
      teamEpoch,
      slotIndex,
      speciesId: pokemon?.speciesId ?? "",
      regulationId,
    });
    latestContextRef.current = {
      teamId,
      teamEpoch,
      slotIndex,
      speciesId: pokemon?.speciesId ?? "",
      regulationId,
    };

    useEffect(() => {
      moveFilterSeqRef.current += 1;
    }, [teamId, teamEpoch, slotIndex, regulationId]);

    useImperativeHandle(ref, () => ({
      focusField(field: ValidationField) {
        const target =
          field === "species"
            ? speciesInputRef.current
            : field === "item"
              ? itemInputRef.current
              : field === "ability"
                ? abilitySelectRef.current
                : field === "moves"
                  ? movesInputRef.current
                  : field === "nature"
                    ? natureSelectRef.current
                    : spsSectionRef.current;
        if (target) {
          target.scrollIntoView?.({ behavior: "smooth", block: "center" });
          target.focus();
        }
      },
    }));

    const roster = useMemo(() => safeGetLegalRoster(regulationId), [regulationId]);
    const legalItems = useMemo(() => getLegalItems(regulationId), [regulationId]);

    const speciesOptions = useMemo<ComboboxOption<RosterEntry>[]>(() => {
      if (!roster) return [];
      const mapped = roster.map((entry) => {
        const usage = metaUsageMap.get(entry.id)?.usagePercent ?? 0;
        return {
          key: entry.id,
          label: entry.name,
          searchText: `${entry.name} ${entry.baseSpecies} ${entry.types.join(" ")} ${entry.megaStone ?? ""}`,
          data: entry,
          usage,
        };
      });
      mapped.sort((a, b) => {
        if (b.usage !== a.usage) return b.usage - a.usage;
        return a.label.localeCompare(b.label);
      });
      return mapped;
    }, [roster, metaUsageMap]);

    useEffect(() => {
      if (!pokemon?.species || !roster) {
        setLearnsetMoves([]);
        setLoadingLearnset(false);
        return;
      }

      let cancelled = false;
      setLoadingLearnset(true);
      getCachedLearnset(pokemon.species, regulationId)
        .then((moves) => {
          if (!cancelled) setLearnsetMoves(moves);
        })
        .catch(() => {
          if (!cancelled) setLearnsetMoves([]);
        })
        .finally(() => {
          if (!cancelled) setLoadingLearnset(false);
        });

      return () => {
        cancelled = true;
      };
    }, [pokemon?.species, regulationId, roster]);

    const currentMetaUsage = useMemo(() => {
      if (!pokemon) return undefined;
      return metaUsageMap.get(pokemon.speciesId);
    }, [pokemon, metaUsageMap]);

    const ownMegaStones = useMemo(() => {
      if (!pokemon) return [];
      return getOwnMegaStones(pokemon.species, regulationId);
    }, [pokemon, regulationId]);

    const genderPair = useMemo(() => {
      if (!pokemon) return null;
      return getGenderFormPair(pokemon.species, regulationId);
    }, [pokemon, regulationId]);

    const abilityOptions = useMemo(() => {
      if (!pokemon) return [];
      return getSpeciesAbilityOptions(pokemon.species, regulationId);
    }, [pokemon, regulationId]);

    const baseStats = useMemo<StatLine>(() => {
      if (!pokemon) return { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
      const dexSpecies = getSpecies(pokemon.species, regulationId);
      if (dexSpecies) return { ...dexSpecies.baseStats };
      return { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 80 };
    }, [pokemon, regulationId]);

    const heldItemsByOtherSlot = useMemo(() => {
      const map = new Map<string, number>();
      for (let idx = 0; idx < teamPokemon.length; idx++) {
        if (idx === slotIndex) continue;
        const item = teamPokemon[idx]?.item.trim();
        if (!item) continue;
        map.set(normalizeId(item), idx + 1);
      }
      return map;
    }, [teamPokemon, slotIndex]);

    const itemOptions = useMemo<
      ComboboxOption<LegalItemEntry & { isOwnMegaStone: boolean; heldBySlot?: number }>[]
    >(() => {
      const ownSet = new Set(ownMegaStones.map((name) => normalizeId(name)));
      const enriched = legalItems.map((item) => {
        const isOwn = ownSet.has(item.id);
        const heldBySlot = heldItemsByOtherSlot.get(item.id);
        return {
          key: item.id,
          label: item.name,
          searchText: `${item.name} ${item.shortDesc} ${isOwn ? "mega stone" : ""}`,
          data: { ...item, isOwnMegaStone: isOwn, heldBySlot },
        };
      });
      enriched.sort((a, b) => {
        if (a.data.isOwnMegaStone !== b.data.isOwnMegaStone) {
          return a.data.isOwnMegaStone ? -1 : 1;
        }
        return a.label.localeCompare(b.label);
      });
      return enriched;
    }, [legalItems, ownMegaStones, heldItemsByOtherSlot]);

    const rankedMoves = useMemo(
      () =>
        buildRankedMoveOptions(
          learnsetMoves,
          currentMetaUsage?.moveDistribution,
          regulationId,
        ),
      [learnsetMoves, currentMetaUsage?.moveDistribution, regulationId],
    );

    if (!roster) {
      return (
        <Alert variant="warning" className="p-5">
          <AlertTriangle className="h-5 w-5" />
          <div className="space-y-1">
            <AlertTitle className="text-sm">
              Bundled Champions mod data is unavailable for {regulationName}
            </AlertTitle>
            <AlertDescription>
              Select Regulation M-B, M-C, or M-D to use legal-only species, item, ability, and
              learnset pickers.
            </AlertDescription>
          </div>
        </Alert>
      );
    }

    function scheduleLearnsetMoveFilter(
      targetTeamId: string,
      targetTeamEpoch: number,
      targetSlotIndex: number,
      targetSpecies: PokemonSet,
      candidateMoves: readonly string[],
    ) {
      if (candidateMoves.length === 0) return;
      const seq = ++moveFilterSeqRef.current;
      const targetReg = regulationId;

      getCachedLearnset(targetSpecies.species, targetReg)
        .then((legalMoves) => {
          if (seq !== moveFilterSeqRef.current) return;
          const ctx = latestContextRef.current;
          if (
            ctx.teamId !== targetTeamId ||
            ctx.teamEpoch !== targetTeamEpoch ||
            ctx.slotIndex !== targetSlotIndex ||
            ctx.speciesId !== targetSpecies.speciesId ||
            ctx.regulationId !== targetReg
          ) {
            return;
          }
          const legalIds = new Set(legalMoves.map((m) => normalizeId(m)).filter(Boolean));
          const retained = filterMovesByLearnsetIds(candidateMoves, legalIds);
          if (retained.length > 0) {
            onPatchSlot(
              targetTeamId,
              targetSlotIndex,
              targetSpecies.speciesId,
              targetTeamEpoch,
              (current) => ({
                ...current,
                moves: retained,
              }),
            );
          }
        })
        .catch(() => {
          // Keep moves cleared on learnset fetch failure rather than risking illegal moves.
        });
    }

    function handleSelectSpecies(entry: RosterEntry) {
      moveFilterSeqRef.current += 1;
      const next = buildDefaultPokemonSet(entry, regulationId);
      let deferredCandidateMoves: string[] = [];

      if (pokemon) {
        const currentSpecies = getSpecies(pokemon.species, regulationId);
        if (currentSpecies && currentSpecies.baseSpecies === entry.baseSpecies) {
          next.sps = { ...pokemon.sps };
          if (pokemon.ivs) next.ivs = { ...pokemon.ivs };
          if (pokemon.nature) next.nature = pokemon.nature;
          if (pokemon.nickname) next.nickname = pokemon.nickname;

          const cachedIds = getCachedLearnsetIdsSync(entry.name, regulationId);
          if (cachedIds) {
            next.moves = filterMovesByLearnsetIds(pokemon.moves, cachedIds);
          } else {
            next.moves = [];
            deferredCandidateMoves = [...pokemon.moves];
          }
        }
      }

      onUpdateSlot(slotIndex, next);
      if (deferredCandidateMoves.length > 0) {
        scheduleLearnsetMoveFilter(teamId, teamEpoch, slotIndex, next, deferredCandidateMoves);
      }
    }

    function handleSwitchGenderForm(target: RosterEntry) {
      if (!pokemon) return;
      moveFilterSeqRef.current += 1;
      const targetSpecies = getSpecies(target.name, regulationId);
      const targetAbilities = getSpeciesAbilityOptions(target.name, regulationId);
      const currentAbilityId = normalizeId(pokemon.ability);
      const keepAbility = targetAbilities.some((a) => normalizeId(a.name) === currentAbilityId);
      const nextAbility = keepAbility
        ? pokemon.ability
        : targetAbilities.find((a) => a.isMegaAbility)?.name ?? targetAbilities[0]?.name ?? "";
      const nextItem = target.isMega ? target.megaStone ?? pokemon.item : pokemon.item;
      const fixedGender =
        targetSpecies?.gender === "M" || targetSpecies?.gender === "F"
          ? targetSpecies.gender
          : undefined;

      const cachedIds = getCachedLearnsetIdsSync(target.name, regulationId);
      const nextMoves = cachedIds ? filterMovesByLearnsetIds(pokemon.moves, cachedIds) : [];
      const deferredCandidateMoves = cachedIds ? [] : [...pokemon.moves];

      const nextSet: PokemonSet = {
        ...pokemon,
        species: target.name,
        speciesId: target.id,
        dexNum: target.num,
        ...(fixedGender ? { gender: fixedGender } : {}),
        item: nextItem,
        ability: nextAbility,
        moves: nextMoves,
        isMega: deriveIsMega(target.name, nextItem),
        types: [...target.types],
      };

      onUpdateSlot(slotIndex, nextSet);
      if (deferredCandidateMoves.length > 0) {
        scheduleLearnsetMoveFilter(teamId, teamEpoch, slotIndex, nextSet, deferredCandidateMoves);
      }
    }

    function handleSelectItem(itemName: string) {
      if (!pokemon) return;
      onUpdateSlot(slotIndex, {
        ...pokemon,
        item: itemName,
        isMega: deriveIsMega(pokemon.species, itemName),
      });
    }

    function handleSelectMove(moveIndex: number, moveName: string) {
      if (!pokemon) return;
      moveFilterSeqRef.current += 1;
      const nextMoves = [0, 1, 2, 3].map((idx) => pokemon.moves[idx] ?? "");
      nextMoves[moveIndex] = moveName;
      onUpdateSlot(slotIndex, {
        ...pokemon,
        moves: nextMoves.filter((m) => m.trim().length > 0),
      });
    }

    const paddedMoves: string[] = pokemon
      ? [0, 1, 2, 3].map((idx) => pokemon.moves[idx] ?? "")
      : ["", "", "", ""];

    const currentItemHeldByOther = pokemon?.item.trim()
      ? heldItemsByOtherSlot.get(normalizeId(pokemon.item))
      : undefined;

    return (
      <Card className="space-y-5 p-5">
        {/* Header with sprite + species picker */}
        <div className="flex flex-wrap items-start gap-4">
          <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-border/80 bg-muted/60">
            {pokemon ? (
              <Sprite info={pokemon} size={70} title={pokemon.species} />
            ) : (
              <span className="text-xs font-semibold text-muted-foreground">
                Slot {slotIndex + 1}
              </span>
            )}
          </div>

          <div className="min-w-[240px] flex-1 space-y-2.5">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[230px] flex-1 space-y-1.5">
                <Label className="block uppercase tracking-wider">
                  Species / Form / Mega (Slot {slotIndex + 1})
                </Label>
                <SearchableCombobox
                  label="Species"
                  testId="species-picker"
                  inputRef={speciesInputRef}
                  value={pokemon?.species ?? ""}
                  placeholder={`Search legal ${regulationName} species…`}
                  options={speciesOptions}
                  onSelect={(opt) => handleSelectSpecies(opt.data)}
                  renderOption={(opt) => {
                    const entry = opt.data;
                    const bst =
                      entry.baseStats.hp +
                      entry.baseStats.atk +
                      entry.baseStats.def +
                      entry.baseStats.spa +
                      entry.baseStats.spd +
                      entry.baseStats.spe;
                    const usage = metaUsageMap.get(entry.id)?.usagePercent;
                    return (
                      <div className="flex items-center gap-2.5">
                        <Sprite
                          info={{
                            species: entry.name,
                            dexNum: entry.num,
                            item: entry.megaStone,
                            isMega: entry.isMega,
                          }}
                          size={30}
                          className="shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-semibold">{entry.name}</span>
                            {entry.isMega && (
                              <Badge variant="violet" className="px-1.5 py-0 text-[10px]">
                                Mega
                              </Badge>
                            )}
                            {usage !== undefined && usage > 0 && (
                              <span className="font-mono text-xs text-sky-300 tabular-nums">
                                {usage.toFixed(1)}%
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                            <span>{entry.types.join("/")}</span>
                            <span className="font-mono tabular-nums">
                              {entry.baseStats.hp}/{entry.baseStats.atk}/{entry.baseStats.def}/
                              {entry.baseStats.spa}/{entry.baseStats.spd}/{entry.baseStats.spe} (
                              {bst})
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  }}
                />
              </div>

              {pokemon && genderPair && (
                <div className="space-y-1.5">
                  <Label className="block uppercase tracking-wider">Gender Form</Label>
                  <div className="inline-flex h-10 overflow-hidden rounded-lg border border-input bg-background/85">
                    <button
                      type="button"
                      aria-label="Male form"
                      aria-pressed={pokemon.speciesId === genderPair.male.id}
                      onClick={() => handleSwitchGenderForm(genderPair.male)}
                      className={cn(
                        "inline-flex w-11 items-center justify-center text-base font-bold transition",
                        pokemon.speciesId === genderPair.male.id
                          ? "bg-sky-500/25 text-sky-200"
                          : "text-muted-foreground hover:bg-accent hover:text-foreground",
                      )}
                    >
                      ♂
                    </button>
                    <button
                      type="button"
                      aria-label="Female form"
                      aria-pressed={pokemon.speciesId === genderPair.female.id}
                      onClick={() => handleSwitchGenderForm(genderPair.female)}
                      className={cn(
                        "inline-flex w-11 items-center justify-center border-l border-input text-base font-bold transition",
                        pokemon.speciesId === genderPair.female.id
                          ? "bg-fuchsia-500/25 text-fuchsia-200"
                          : "text-muted-foreground hover:bg-accent hover:text-foreground",
                      )}
                    >
                      ♀
                    </button>
                  </div>
                </div>
              )}
            </div>

            {pokemon && pokemon.types && pokemon.types.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {pokemon.types.map((type) => (
                  <span
                    key={type}
                    className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${
                      TYPE_BADGE_CLASSES[type] ??
                      "border-border bg-secondary text-secondary-foreground"
                    }`}
                  >
                    {type}
                  </span>
                ))}
                {currentMetaUsage && currentMetaUsage.usagePercent > 0 && (
                  <Badge variant="default" className="font-mono tabular-nums">
                    Meta {currentMetaUsage.usagePercent.toFixed(1)}%
                  </Badge>
                )}
                {pokemon.isMega && <Badge variant="violet">Mega Evolution</Badge>}
              </div>
            )}
          </div>
        </div>

        {!pokemon ? (
          <div className="rounded-xl border border-dashed border-border bg-background/40 px-6 py-10 text-center text-sm text-muted-foreground">
            Search and pick a legal Pokémon above to configure its item, ability, moves, and native
            Champions SP spread.
          </div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-2">
            {/* Left column: Item, Ability, 4 Moves */}
            <div className="space-y-4">
              <div className="grid gap-3.5 sm:grid-cols-2">
                {/* Item Picker */}
                <div className="space-y-1.5">
                  <Label className="block uppercase tracking-wider">Held Item</Label>
                  <SearchableCombobox
                    label="Item"
                    testId="item-picker"
                    inputRef={itemInputRef}
                    value={pokemon.item}
                    placeholder="Search legal items…"
                    options={itemOptions}
                    onSelect={(opt) => handleSelectItem(opt.data.name)}
                    onClear={() => handleSelectItem("")}
                    renderOption={(opt) => (
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-medium">{opt.data.name}</span>
                            {opt.data.isOwnMegaStone && (
                              <Badge variant="violet" className="px-1.5 py-0 text-[10px]">
                                Own Mega Stone
                              </Badge>
                            )}
                          </div>
                          {opt.data.shortDesc && (
                            <div className="truncate text-[11px] text-muted-foreground">
                              {opt.data.shortDesc}
                            </div>
                          )}
                        </div>
                        {opt.data.heldBySlot && (
                          <Badge variant="warning" className="shrink-0">
                            Slot {opt.data.heldBySlot}
                          </Badge>
                        )}
                      </div>
                    )}
                  />
                  {currentItemHeldByOther && (
                    <p className="flex items-center gap-1.5 text-xs text-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      Also held by Slot {currentItemHeldByOther} (Item Clause violation)
                    </p>
                  )}
                </div>

                {/* Ability Picker */}
                <div className="space-y-1.5">
                  <Label
                    htmlFor={`ability-select-${slotIndex}`}
                    className="block uppercase tracking-wider"
                  >
                    Ability
                  </Label>
                  <NativeSelect
                    id={`ability-select-${slotIndex}`}
                    ref={abilitySelectRef}
                    aria-label="Ability"
                    wrapperClassName="w-full"
                    value={pokemon.ability}
                    onChange={(e) =>
                      onUpdateSlot(slotIndex, { ...pokemon, ability: e.target.value })
                    }
                  >
                    {pokemon.ability &&
                      !abilityOptions.some(
                        (a) => normalizeId(a.name) === normalizeId(pokemon.ability),
                      ) && (
                        <option value={pokemon.ability}>
                          {pokemon.ability} (Current / illegal)
                        </option>
                      )}
                    {abilityOptions.map((opt) => (
                      <option key={opt.name} value={opt.name}>
                        {opt.name} ({opt.slotLabel})
                      </option>
                    ))}
                  </NativeSelect>
                  {pokemon.isMega && (
                    <p className="text-xs text-muted-foreground">
                      Shows both pre-Mega base ability and post-Mega ability.
                    </p>
                  )}
                </div>
              </div>

              {/* 4-Move Selector */}
              <div className="surface-inset space-y-3 p-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground/85">
                    Moves (Legal Learnset)
                  </h4>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {loadingLearnset ? "Loading learnset…" : `${rankedMoves.length} legal moves`}
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {[0, 1, 2, 3].map((moveIdx) => {
                    const currentMove = paddedMoves[moveIdx] ?? "";
                    const chosenByOtherSlot = new Set(
                      paddedMoves
                        .filter((m, idx) => idx !== moveIdx && m.trim().length > 0)
                        .map((m) => normalizeId(m)),
                    );
                    const moveOptions: ComboboxOption<MoveOption>[] = rankedMoves.map((m) => ({
                      key: m.id,
                      label: m.name,
                      searchText: `${m.name} ${m.type} ${m.category}`,
                      disabled: chosenByOtherSlot.has(m.id),
                      data: m,
                    }));

                    return (
                      <div key={moveIdx} className="space-y-1">
                        <span className="block text-xs font-medium text-muted-foreground">
                          Move {moveIdx + 1}
                        </span>
                        <SearchableCombobox
                          label={`Move ${moveIdx + 1}`}
                          testId={`move-picker-${moveIdx}`}
                          inputRef={moveIdx === 0 ? movesInputRef : undefined}
                          value={currentMove}
                          placeholder={loadingLearnset ? "Loading…" : "Select move…"}
                          options={moveOptions}
                          maxResults={80}
                          onSelect={(opt) => handleSelectMove(moveIdx, opt.data.name)}
                          onClear={currentMove ? () => handleSelectMove(moveIdx, "") : undefined}
                          renderOption={(opt) => {
                            const m = opt.data;
                            return (
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-sm font-medium">{m.name}</span>
                                  {m.usagePercent > 0 && (
                                    <Badge
                                      variant="default"
                                      className="px-1.5 py-0 font-mono text-[10px] tabular-nums"
                                    >
                                      {m.usagePercent.toFixed(1)}%
                                    </Badge>
                                  )}
                                  {opt.disabled && (
                                    <span className="text-[10px] font-semibold text-amber-300">
                                      Selected
                                    </span>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                      TYPE_BADGE_CLASSES[m.type] ??
                                      "border-border bg-secondary text-secondary-foreground"
                                    }`}
                                  >
                                    {m.type}
                                  </span>
                                  <CategoryIcon category={m.category} />
                                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                    BP {m.basePower > 0 ? m.basePower : "—"}
                                  </span>
                                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                    Acc {m.accuracy === true ? "—" : `${m.accuracy}%`}
                                  </span>
                                </div>
                              </div>
                            );
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right column: Native Champions SP Spread Editor */}
            <SpSpreadEditor
              teamId={teamId}
              teamEpoch={teamEpoch}
              slotIndex={slotIndex}
              pokemon={pokemon}
              baseStats={baseStats}
              regulationId={regulationId}
              metaUsage={currentMetaUsage}
              onChange={(next) => onUpdateSlot(slotIndex, next)}
              onPatchSlot={onPatchSlot}
              onNotify={onNotify}
              natureSelectRef={natureSelectRef}
              spsSectionRef={spsSectionRef}
            />
          </div>
        )}
      </Card>
    );
  },
);

export default PokemonEditorPanel;
