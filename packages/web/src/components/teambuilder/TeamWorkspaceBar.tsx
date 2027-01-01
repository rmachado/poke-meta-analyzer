import {
  Check,
  Copy,
  Download,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { Team } from "../../types";

interface TeamWorkspaceBarProps {
  teams: Team[];
  activeTeam: Team;
  onSelectTeam: (teamId: string) => void;
  onCreateTeam: () => void;
  onDuplicateTeam: () => void;
  onRenameTeam: (name: string) => void;
  onDeleteTeam: () => void;
  onOpenImport: () => void;
  onCopyPaste: () => void;
  onDownloadReport: () => void;
  downloadingReport: boolean;
}

export default function TeamWorkspaceBar({
  teams,
  activeTeam,
  onSelectTeam,
  onCreateTeam,
  onDuplicateTeam,
  onRenameTeam,
  onDeleteTeam,
  onOpenImport,
  onCopyPaste,
  onDownloadReport,
  downloadingReport,
}: TeamWorkspaceBarProps) {
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(activeTeam.name);

  useEffect(() => {
    setRenaming(false);
    setDraftName(activeTeam.name);
  }, [activeTeam.id, activeTeam.name]);

  function commitRename() {
    const trimmed = draftName.trim();
    if (trimmed) {
      onRenameTeam(trimmed);
    } else {
      setDraftName(activeTeam.name);
    }
    setRenaming(false);
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-3">
      <div className="flex flex-wrap items-center gap-2">
        {renaming ? (
          <div className="flex items-center gap-1">
            <input
              type="text"
              aria-label="Rename team input"
              value={draftName}
              autoFocus
              onChange={(e) => setDraftName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename();
                if (e.key === "Escape") {
                  setDraftName(activeTeam.name);
                  setRenaming(false);
                }
              }}
              className="w-44 rounded-lg border border-sky-500 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none"
            />
            <button
              type="button"
              onClick={commitRename}
              aria-label="Confirm rename"
              className="rounded-lg border border-emerald-500/50 bg-emerald-500/15 p-1.5 text-emerald-200 hover:bg-emerald-500/25"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setDraftName(activeTeam.name);
                setRenaming(false);
              }}
              aria-label="Cancel rename"
              className="rounded-lg border border-slate-700 bg-slate-950 p-1.5 text-slate-400 hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <select
            aria-label="Active team"
            value={activeTeam.id}
            onChange={(e) => onSelectTeam(e.target.value)}
            className="min-w-[170px] rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-100 focus:border-sky-500 focus:outline-none"
          >
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name || "Untitled Team"} ({team.pokemon.length}/6)
              </option>
            ))}
          </select>
        )}

        <button
          type="button"
          onClick={onCreateTeam}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500/60 hover:text-sky-200"
        >
          <Plus className="h-3.5 w-3.5" />
          New
        </button>

        <button
          type="button"
          onClick={() => {
            setDraftName(activeTeam.name);
            setRenaming(true);
          }}
          aria-label="Rename team"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500"
        >
          <Pencil className="h-3 w-3" />
          Rename
        </button>

        <button
          type="button"
          onClick={onDuplicateTeam}
          aria-label="Duplicate team"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500"
        >
          <Copy className="h-3 w-3" />
          Duplicate
        </button>

        <button
          type="button"
          onClick={onDeleteTeam}
          aria-label="Delete team"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-400 hover:border-rose-500/50 hover:text-rose-200"
        >
          <Trash2 className="h-3 w-3" />
          Delete
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onOpenImport}
          className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25"
        >
          <Upload className="h-3.5 w-3.5" />
          Import Paste
        </button>

        <button
          type="button"
          onClick={onCopyPaste}
          disabled={activeTeam.pokemon.length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-slate-500 disabled:opacity-45"
        >
          <Copy className="h-3.5 w-3.5" />
          Copy Showdown Paste
        </button>

        <button
          type="button"
          onClick={onDownloadReport}
          disabled={activeTeam.pokemon.length === 0 || downloadingReport}
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-45"
        >
          {downloadingReport ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="h-3.5 w-3.5" />
          )}
          Download Markdown Report
        </button>
      </div>
    </div>
  );
}
