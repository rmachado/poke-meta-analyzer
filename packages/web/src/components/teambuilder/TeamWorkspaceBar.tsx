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
import { Button, Card, Input, NativeSelect } from "../ui";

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
    <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        {renaming ? (
          <div className="flex items-center gap-1.5">
            <Input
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
              className="w-52"
            />
            <Button
              type="button"
              variant="success-soft"
              size="icon"
              onClick={commitRename}
              aria-label="Confirm rename"
            >
              <Check className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => {
                setDraftName(activeTeam.name);
                setRenaming(false);
              }}
              aria-label="Cancel rename"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        ) : (
          <NativeSelect
            aria-label="Active team"
            value={activeTeam.id}
            onChange={(e) => onSelectTeam(e.target.value)}
            wrapperClassName="min-w-[200px]"
          >
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name || "Untitled Team"} ({team.pokemon.length}/6)
              </option>
            ))}
          </NativeSelect>
        )}

        <Button type="button" variant="outline" size="sm" onClick={onCreateTeam}>
          <Plus className="h-4 w-4" />
          New
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setDraftName(activeTeam.name);
            setRenaming(true);
          }}
          aria-label="Rename team"
        >
          <Pencil className="h-4 w-4" />
          Rename
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onDuplicateTeam}
          aria-label="Duplicate team"
        >
          <Copy className="h-4 w-4" />
          Duplicate
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onDeleteTeam}
          aria-label="Delete team"
          className="text-muted-foreground hover:border-rose-500/50 hover:text-rose-200"
        >
          <Trash2 className="h-4 w-4" />
          Delete
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="primary-soft" size="sm" onClick={onOpenImport}>
          <Upload className="h-4 w-4" />
          Import Paste
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onCopyPaste}
          disabled={activeTeam.pokemon.length === 0}
        >
          <Copy className="h-4 w-4" />
          Copy Showdown Paste
        </Button>

        <Button
          type="button"
          variant="success-soft"
          size="sm"
          onClick={onDownloadReport}
          disabled={activeTeam.pokemon.length === 0 || downloadingReport}
        >
          {downloadingReport ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4" />
          )}
          Download Markdown Report
        </Button>
      </div>
    </Card>
  );
}
