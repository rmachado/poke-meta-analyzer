import { STAT_KEYS, totalSp } from "@poke-meta-analyzer/shared";
import { AlertTriangle, Link2, Loader2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fetchPasteDetails, parsePaste } from "../../api";
import type { ParsePasteResponse, RegulationId, Team } from "../../types";
import ItemSprite from "../ItemSprite";
import Sprite from "../Sprite";
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Textarea,
} from "../ui";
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
    return () => {
      abortRef.current?.abort();
    };
  }, []);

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
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        aria-label="Import Pokepaste"
        closeLabel="Close import modal"
        className="max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Upload className="h-5 w-5 text-primary" />
            Import Pokepaste
          </DialogTitle>
          <DialogDescription>
            Paste Champions SPs, standard Showdown EVs (auto-converted to 0–32 SP), or an
            allowlisted <code className="rounded bg-muted px-1 text-foreground">pokepast.es</code>{" "}
            URL for {regulationName}.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[75vh] space-y-4 overflow-y-auto px-6 py-5">
          {/* URL fetch */}
          <div className="space-y-1.5">
            <Label className="uppercase tracking-wider">Pokepaste URL</Label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="url"
                  aria-label="Import Pokepaste URL"
                  placeholder="https://pokepast.es/..."
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  className="pl-9"
                />
              </div>
              <Button
                type="button"
                variant="primary-soft"
                onClick={handleFetchUrl}
                disabled={loading || !url.trim()}
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                Fetch URL
              </Button>
            </div>
          </div>

          {/* Text paste */}
          <div className="space-y-2">
            <Label className="uppercase tracking-wider">Showdown / Champions Paste</Label>
            <Textarea
              aria-label="Pokepaste text"
              rows={7}
              value={rawPaste}
              onChange={(e) => setRawPaste(e.target.value)}
              placeholder={
                "Incineroar @ Sitrus Berry\nAbility: Intimidate\nLevel: 50\nEVs: 32 HP / 16 Def / 18 SpD\nCareful Nature\n- Fake Out\n- Flare Blitz\n- Parting Shot\n- Protect"
              }
              className="font-mono text-xs"
            />
            <div className="flex justify-end">
              <Button
                type="button"
                variant="secondary"
                onClick={handleParseText}
                disabled={loading || !rawPaste.trim()}
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                Parse Paste
              </Button>
            </div>
          </div>

          {error && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {preview && (
            <div className="surface-inset space-y-3.5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  Preview ({preview.team.pokemon.length} Pokémon)
                </h3>
                <Input
                  type="text"
                  aria-label="Imported team name"
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  placeholder="Team name"
                  className="h-9 w-56"
                />
              </div>

              {preview.convertedFromEvs && (
                <Alert variant="warning" data-testid="ev-conversion-notice">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription>
                    <strong>Legacy EVs converted:</strong> 0–252 EV spreads in this paste were
                    automatically converted to Champions native 0–32 Stat Points (SPs).
                  </AlertDescription>
                </Alert>
              )}

              {preview.warnings.length > 0 && (
                <ul className="space-y-1 rounded-xl border border-border bg-card/70 px-3.5 py-2.5 text-xs text-amber-200/90">
                  {preview.warnings.map((w, idx) => (
                    <li key={idx}>• {w}</li>
                  ))}
                </ul>
              )}

              <div className="grid gap-2.5 sm:grid-cols-2">
                {preview.team.pokemon.map((mon, idx) => {
                  const spreadText = STAT_KEYS.filter((k) => mon.sps[k] > 0)
                    .map((k) => `${mon.sps[k]} ${STAT_LABELS[k]}`)
                    .join(" / ");
                  return (
                    <div
                      key={`${mon.speciesId}-${idx}`}
                      className="flex items-center gap-2.5 rounded-xl border border-border/80 bg-card/75 p-2.5 text-xs"
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted/70">
                        <Sprite info={mon} size={36} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1 truncate font-semibold text-foreground">
                          <span className="truncate">{mon.species}</span>
                          {mon.item ? (
                            <span className="inline-flex items-center gap-1 font-normal text-muted-foreground">
                              @ <ItemSprite name={mon.item} size={15} /> {mon.item}
                            </span>
                          ) : null}
                        </div>
                        <div className="truncate font-mono text-[11px] text-sky-300 tabular-nums">
                          {spreadText || "0 SP"} ({totalSp(mon.sps)}/66)
                        </div>
                        <div className="truncate text-[11px] text-muted-foreground">
                          {mon.moves.join(" / ") || "No moves"}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <Button type="button" variant="secondary" onClick={() => commitImport("replace")}>
                  {activeTeamHasPokemon ? "Replace Active Team" : "Import Into Team"}
                </Button>
                <Button type="button" variant="success-soft" onClick={() => commitImport("new")}>
                  Import as New Team
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
