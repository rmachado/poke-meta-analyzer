// Global app configuration loaded from the backend once at startup.
// Regulation is set server-side via PMA_DEFAULT_REGULATION; the frontend reads
// it here so there are no hardcoded regulation ids in the UI.

let regId: string | null = null;
let regName: string | null = null;

export function configRegulationId(): string {
  return regId ?? "m-b"; // fallback until the backend config is fetched
}

export function configRegulationName(): string {
  return regName ?? "Regulation M-B";
}

export async function loadConfig(): Promise<void> {
  try {
    const r = await fetch("/api/providers");
    if (!r.ok) return;
    const data = await r.json();
    if (data.regulation_id) regId = data.regulation_id;
    if (data.regulation_name) regName = data.regulation_name;
  } catch {
    /* keep fallbacks */
  }
}