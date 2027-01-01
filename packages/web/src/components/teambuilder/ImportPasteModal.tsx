import { STAT_KEYS, totalSp } from "@poke-meta-analyzer/shared";
import { AlertTriangle, Link2, Loader2, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fetchPasteDetails, parsePaste } from "../../api";
import type { ParsePasteResponse, RegulationId, Team } from "../../types";
import Sprite from "../Sprite";
import { STAT_LABELS } from "./teambuilderUtils";

interface ImportPasteModalProps {
  regulationId: RegulationId;
  regulationName: string;
  activeTeamHasPokemon: boolean;
  onImportReplace: (team: Team) => void;
  onImportAsNew: (team: Team) => void;
  onClose: () => void;
}

export default function ImportPasteModal({
  regulationId,
  regulationName,
  activeTeamHasPokemon,
  onImportReplace,
  onImportAsNew,
  onClose,
}: ImportPasteModalProps) {
  const [url, setUrl] = useState("");
  const [rawPaste, setRawPaste] = useState("");
  const [teamName, setTeamName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<ParsePasteResponse | null>(null);
  const abortRef = useRef<AbortController | null>(null);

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
      abortRef.current?.abort();
    };
  }, [onClose]);

  async function handleFetchUrl() {
    const trimmed = url.trim();
    if (!trimmed) {
      setError("Enter an allowlisted pokepast.es URL.");
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError("");
    setPreview(null);
    try {
      const result = await fetchPasteDetails(trimmed, regulationId, controller.signal);
      setPreview(result);
      if (!teamName.trim() && result.team.name.trim()) {
        setTeamName(result.team.name.trim());
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  async function handleParseText() {
    const trimmed = rawPaste.trim();
    if (!trimmed) {
      setError("Paste Showdown or Champions SP team text first.");
      return;
    }

    // Convenience: if user pasted a single URL into the text area, fetch it via URL endpoint.
    if (/^https?:\/\/\S+$/i.test(trimmed)) {
      setUrl(trimmed);
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      setError("");
      setPreview(null);
      try {
        const result = await fetchPasteDetails(trimmed, regulationId, controller.signal);
        setPreview(result);
        if (!teamName.trim() && result.team.name.trim()) {
          setTeamName(result.team.name.trim());
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError("");
    setPreview(null);
    try {
      const result = await parsePaste(
        trimmed,
        { regulationId, spreadMode: "auto" },
        controller.signal,
      );
      if (result.team.pokemon.length === 0) {
        setError("No valid Pokémon sets were found in that paste.");
        return;
      }
      setPreview(result);
      if (!teamName.trim() && result.team.name.trim()) {
        setTeamName(result.team.name.trim());
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  function commitImport(mode: "replace" | "new") {
    if (!preview) return;
    const finalTeam: Team = {
      ...preview.team,
      name: teamName.trim() || preview.team.name.trim() || "Imported Team",
      regulationId,
    };
    if (mode === "replace") {
      onImportReplace(finalTeam);
    } else {
      onImportAsNew(finalTeam);
    }
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Import Pokepaste"
    >
      <div
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <Upload className="h-4 w-4 text-sky-400" />
              Import Pokepaste
            </h2>
            <p className="text-xs text-slate-400">
              Paste Champions SPs, standard Showdown EVs (auto-converted to 0–32 SP), or an allowlisted{" "}
              <code className="text-slate-300">pokepast.es</code> URL for {regulationName}.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* URL fetch */}
        <div className="space-y-1.5">
          <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Pokepaste URL
          </label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Link2 className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="url"
                aria-label="Import Pokepaste URL"
                placeholder="https://pokepast.es/..."
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={handleFetchUrl}
              disabled={loading || !url.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/50 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Fetch URL
            </button>
          </div>
        </div>

        {/* Text paste */}
        <div className="space-y-1.5">
          <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Showdown / Champions Paste
          </label>
          <textarea
            aria-label="Pokepaste text"
            rows={7}
            value={rawPaste}
            onChange={(e) => setRawPaste(e.target.value)}
            placeholder={"Incineroar @ Sitrus Berry\nAbility: Intimidate\nLevel: 50\nEVs: 32 HP / 16 Def / 18 SpD\nCareful Nature\n- Fake Out\n- Flare Blitz\n- Parting Shot\n- Protect"}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-100 placeholder-slate-600 focus:border-sky-500 focus:outline-none"
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleParseText}
              disabled={loading || !rawPaste.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Parse Paste
            </button>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-800/60 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {preview && (
          <div className="space-y-3 rounded-xl border border-slate-700 bg-slate-950/80 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-200">
                Preview ({preview.team.pokemon.length} Pokémon)
              </h3>
              <input
                type="text"
                aria-label="Imported team name"
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="Team name"
                className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            {preview.convertedFromEvs && (
              <div
                data-testid="ev-conversion-notice"
                className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-950/35 px-3 py-2 text-xs text-amber-200"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>
                  <strong>Legacy EVs converted:</strong> 0–252 EV spreads in this paste were automatically converted to Champions native 0–32 Stat Points (SPs).
                </span>
              </div>
            )}

            {preview.warnings.length > 0 && (
              <ul className="space-y-1 rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-2 text-[11px] text-amber-200/90">
                {preview.warnings.map((w, idx) => (
                  <li key={idx}>• {w}</li>
                ))}
              </ul>
            )}

            <div className="grid gap-2 sm:grid-cols-2">
              {preview.team.pokemon.map((mon, idx) => {
                const spreadText = STAT_KEYS.filter((k) => mon.sps[k] > 0)
                  .map((k) => `${mon.sps[k]} ${STAT_LABELS[k]}`)
                  .join(" / ");
                return (
                  <div
                    key={`${mon.speciesId}-${idx}`}
                    className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-xs"
                  >
                    <Sprite info={mon} size={36} className="shrink-0 rounded bg-slate-800" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-slate-100">
                        {mon.species}
                        {mon.item ? <span className="font-normal text-slate-400"> @ {mon.item}</span> : null}
                      </div>
                      <div className="truncate text-[10px] font-mono text-sky-300/90">
                        {spreadText || "0 SP"} ({totalSp(mon.sps)}/66)
                      </div>
                      <div className="truncate text-[10px] text-slate-500">
                        {mon.moves.join(" / ") || "No moves"}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => commitImport("replace")}
                className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700"
              >
                {activeTeamHasPokemon ? "Replace Active Team" : "Import Into Team"}
              </button>
              <button
                type="button"
                onClick={() => commitImport("new")}
                className="rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
              >
                Import as New Team
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
