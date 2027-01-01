import {
  CHAMPIONS_FIXED_IV,
  CHAMPIONS_LEVEL,
  CHAMPIONS_MAX_TOTAL_SP,
  STAT_KEYS,
  calcEffectiveStats,
  totalSp,
} from "@poke-meta-analyzer/shared";
import { useEffect, useState } from "react";
import { ExternalLink, TriangleAlert, X } from "lucide-react";
import { fetchPasteDetails } from "../api";
import type { PokemonSet, RegulationId, StatKey, Team } from "../types";
import Sprite from "./Sprite";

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
  const parts = STAT_KEYS.filter((k) => mon.sps[k] > 0).map((k) => `${mon.sps[k]} ${STAT_LABELS[k]}`);
  const sum = totalSp(mon.sps);
  const spread = parts.length > 0 ? parts.join(" / ") : "No SPs invested";
  return `${spread} · ${sum}/${CHAMPIONS_MAX_TOTAL_SP} SP`;
}

function formatCustomIvs(ivs: PokemonSet["ivs"]): string | null {
  if (!ivs) return null;
  const parts = STAT_KEYS.filter((k) => ivs[k] !== undefined && ivs[k] !== CHAMPIONS_FIXED_IV).map(
    (k) => `${ivs[k]} ${STAT_LABELS[k]}`,
  );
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

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  const details = hasInlinePokemon ? team : fetchedTeam;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={team.name || "Team details"}
    >
      <div
        className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold">{team.name || "Team"}</h2>
            <p className="text-xs text-slate-400">
              {[team.record, team.sourceProvider, `${details?.pokemon.length ?? team.pokemon.length} mons`]
                .filter(Boolean)
                .join(" · ")}
              {team.sourceUrl && (
                <>
                  {" · "}
                  <a
                    href={team.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sky-400 hover:underline"
                  >
                    source paste{" "}
                    <ExternalLink className="inline-block h-3 w-3 align-[-1px]" />
                  </a>
                </>
              )}
            </p>
          </div>
          <button
            onClick={onClose}
            title="Close"
            aria-label="Close team details"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <p className="mt-4 flex items-center gap-1.5 rounded-lg bg-red-950/50 p-3 text-sm text-red-300">
            <TriangleAlert className="h-4 w-4 shrink-0" />
            {error}
          </p>
        )}

        {loading && !error && (
          <p className="mt-4 text-sm text-slate-400">Loading team…</p>
        )}

        {details && (
          <div className="mt-4 space-y-3">
            {details.pokemon.map((p, idx) => {
              const spSummary = formatSpSpread(p);
              const customIvs = formatCustomIvs(p.ivs);
              const stats = computeDisplayStats(p, details.regulationId);
              const genderSymbol = p.gender === "F" ? " ♀" : p.gender === "M" ? " ♂" : "";

              return (
                <div
                  key={`${p.speciesId}-${p.item}-${idx}`}
                  className="rounded-xl border border-slate-800 bg-slate-950 p-3"
                >
                  <div className="flex items-start gap-3">
                    <Sprite
                      info={p}
                      size={64}
                      title={p.species}
                      className="rounded-lg bg-slate-800 shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">
                          {p.species}
                          {genderSymbol}
                        </span>
                        {p.item && (
                          <span className="text-xs text-slate-300">@ {p.item}</span>
                        )}
                        {p.ability && (
                          <span className="text-xs text-slate-400">· {p.ability}</span>
                        )}
                        {p.types && p.types.length > 0 && (
                          <span className="text-[10px] uppercase tracking-wide text-slate-500">
                            {p.types.join(" / ")}
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] text-sky-300/90 font-mono">
                        SPs: {spSummary}
                      </div>

                      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
                        <span>Nature: {p.nature || "—"}</span>
                        <span>Lv. {p.level ?? CHAMPIONS_LEVEL}</span>
                        {customIvs && <span>IVs: {customIvs}</span>}
                        {p.spreadMeta?.isMarginal && (
                          <span className="text-amber-400/90">marginal spread</span>
                        )}
                      </div>

                      {stats && (
                        <div className="text-[11px] text-slate-300 font-mono">
                          Stats:{" "}
                          {STAT_KEYS.map((k) => `${stats.rawStats[k]} ${STAT_LABELS[k]}`).join(" / ")}
                          {stats.notes.length > 0 && (
                            <span className="ml-2 font-sans text-slate-500">
                              ({stats.notes.join(", ")})
                            </span>
                          )}
                        </div>
                      )}

                      {p.moves.length > 0 && (
                        <div className="pt-1 flex flex-wrap gap-1">
                          {p.moves.map((m) => (
                            <span
                              key={m}
                              className="rounded bg-slate-800 px-1.5 py-0.5 text-xs text-slate-200"
                            >
                              {m}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
