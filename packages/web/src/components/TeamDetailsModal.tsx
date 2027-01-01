import {
  CHAMPIONS_FIXED_IV,
  CHAMPIONS_LEVEL,
  CHAMPIONS_MAX_TOTAL_SP,
  STAT_KEYS,
  calcEffectiveStats,
  totalSp,
} from "@poke-meta-analyzer/shared";
import { ExternalLink, Loader2, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { fetchPasteDetails } from "../api";
import type { PokemonSet, RegulationId, StatKey, Team } from "../types";
import { TYPE_BADGE_CLASSES } from "./meta/metaUtils";
import ItemSprite from "./ItemSprite";
import Sprite from "./Sprite";
import {
  Alert,
  AlertDescription,
  Badge,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui";

interface Props {
  team: Team;
  regulationId?: RegulationId;
  onClose: () => void;
}

const STAT_LABELS: Readonly<Record<StatKey, string>> = {
  hp: "HP",
  atk: "Atk",
  def: "Def",
  spa: "SpA",
  spd: "SpD",
  spe: "Spe",
};

function formatSpSpread(mon: PokemonSet): string {
  const parts = STAT_KEYS.filter((k) => mon.sps[k] > 0).map(
    (k) => `${mon.sps[k]} ${STAT_LABELS[k]}`,
  );
  const sum = totalSp(mon.sps);
  const spread = parts.length > 0 ? parts.join(" / ") : "No SPs invested";
  return `${spread} · ${sum}/${CHAMPIONS_MAX_TOTAL_SP} SP`;
}

function formatCustomIvs(ivs: PokemonSet["ivs"]): string | null {
  if (!ivs) return null;
  const parts = STAT_KEYS.filter(
    (k) => ivs[k] !== undefined && ivs[k] !== CHAMPIONS_FIXED_IV,
  ).map((k) => `${ivs[k]} ${STAT_LABELS[k]}`);
  return parts.length > 0 ? parts.join(" / ") : null;
}

function computeDisplayStats(
  mon: PokemonSet,
  regulationId: RegulationId,
): { rawStats: Record<StatKey, number>; notes: string[] } | null {
  try {
    const result = calcEffectiveStats(
      {
        species: mon.species,
        speciesId: mon.speciesId,
        dexNum: mon.dexNum,
        item: mon.item,
        ability: mon.ability,
        level: CHAMPIONS_LEVEL,
        nature: mon.nature,
        sps: mon.sps,
        ...(mon.ivs ? { ivs: mon.ivs } : {}),
        isMega: mon.isMega,
      },
      regulationId,
    );
    return { rawStats: result.rawStats, notes: result.notes };
  } catch {
    return null;
  }
}

export default function TeamDetailsModal({ team, regulationId, onClose }: Props) {
  const hasInlinePokemon = team.pokemon.length > 0;
  const effectiveRegId = regulationId ?? team.regulationId;

  const [fetchedTeam, setFetchedTeam] = useState<Team | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!hasInlinePokemon && Boolean(team.sourceUrl));

  useEffect(() => {
    if (hasInlinePokemon) {
      setFetchedTeam(null);
      setError("");
      setLoading(false);
      return;
    }

    if (!team.sourceUrl) {
      setError("No Pokémon sets or source URL available for this team.");
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError("");
    setFetchedTeam(null);

    fetchPasteDetails(team.sourceUrl, effectiveRegId, controller.signal)
      .then((res) => {
        setFetchedTeam(res.team);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [hasInlinePokemon, team.sourceUrl, effectiveRegId]);

  const details = hasInlinePokemon ? team : fetchedTeam;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        aria-label={team.name || "Team details"}
        closeLabel="Close team details"
        className="max-w-3xl"
      >
        <DialogHeader>
          <DialogTitle>{team.name || "Team"}</DialogTitle>
          <DialogDescription>
            {[
              team.record,
              team.sourceProvider,
              `${details?.pokemon.length ?? team.pokemon.length} mons`,
            ]
              .filter(Boolean)
              .join(" · ")}
            {team.sourceUrl && (
              <>
                {" · "}
                <a
                  href={team.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                >
                  source paste
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[72vh] overflow-y-auto px-6 py-5 space-y-3">
          {error && (
            <Alert variant="destructive">
              <TriangleAlert className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {loading && !error && (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              Loading team…
            </div>
          )}

          {details &&
            details.pokemon.map((p, idx) => {
              const spSummary = formatSpSpread(p);
              const customIvs = formatCustomIvs(p.ivs);
              const stats = computeDisplayStats(p, details.regulationId);
              const genderSymbol = p.gender === "F" ? " ♀" : p.gender === "M" ? " ♂" : "";

              return (
                <div
                  key={`${p.speciesId}-${p.item}-${idx}`}
                  className="surface-inset p-4"
                >
                  <div className="flex items-start gap-4">
                    <div className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-xl border border-border/70 bg-muted/60">
                      <Sprite info={p} size={60} title={p.species} />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-bold text-foreground">
                          {p.species}
                          {genderSymbol}
                        </span>
                        {p.item && (
                          <span className="inline-flex items-center gap-1 text-sm font-medium text-foreground/85">
                            <ItemSprite name={p.item} size={18} />
                            @ {p.item}
                          </span>
                        )}
                        {p.ability && (
                          <span className="text-xs text-muted-foreground">· {p.ability}</span>
                        )}
                        {p.types && p.types.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {p.types.map((type) => (
                              <span
                                key={type}
                                className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                                  TYPE_BADGE_CLASSES[type] ??
                                  "border-border bg-secondary text-secondary-foreground"
                                }`}
                              >
                                {type}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="font-mono text-xs text-sky-300 tabular-nums">
                        SPs: {spSummary}
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span>
                          Nature: <strong className="text-foreground/85">{p.nature || "—"}</strong>
                        </span>
                        <span>Lv. {p.level ?? CHAMPIONS_LEVEL}</span>
                        {customIvs && <span>IVs: {customIvs}</span>}
                        {p.spreadMeta?.isMarginal && (
                          <Badge variant="warning">marginal spread</Badge>
                        )}
                      </div>

                      {stats && (
                        <div className="font-mono text-xs text-foreground/85 tabular-nums">
                          Stats:{" "}
                          {STAT_KEYS.map((k) => `${stats.rawStats[k]} ${STAT_LABELS[k]}`).join(
                            " / ",
                          )}
                          {stats.notes.length > 0 && (
                            <span className="ml-2 font-sans text-muted-foreground">
                              ({stats.notes.join(", ")})
                            </span>
                          )}
                        </div>
                      )}

                      {p.moves.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1.5">
                          {p.moves.map((m) => (
                            <Badge key={m} variant="secondary" className="rounded-md px-2.5 py-1 text-xs font-medium">
                              {m}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
