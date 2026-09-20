/** Persistent scan/trade log stored in localStorage until the user deletes entries. */

export type ScanLogEntry = {
  id: string;
  kind: "pa-scan" | "double-screen" | "chain-scan" | "options" | "rsi-scan";
  symbol: string;
  label: string;
  setup?: string;
  patterns?: string;
  bias?: string;
  price?: number;
  rsi?: number;
  adx?: number;
  bb?: string;
  score?: number;
  notes?: string;
  createdAt: number;
};

const KEY = "scan_log_v1";
const EVT = "scan-log-changed";

export function readScanLog(): ScanLogEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as ScanLogEntry[]) : [];
  } catch {
    return [];
  }
}

function write(entries: ScanLogEntry[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(entries.slice(0, 2000)));
  } catch {}
  window.dispatchEvent(new Event(EVT));
}

/** Append entries, de-duplicating same kind+symbol logged within the last 2 minutes. */
export function appendScanLog(entries: Omit<ScanLogEntry, "id" | "createdAt">[]) {
  if (entries.length === 0) return;
  const now = Date.now();
  const existing = readScanLog();
  const fresh = entries
    .filter(
      (e) =>
        !existing.some(
          (x) => x.kind === e.kind && x.symbol === e.symbol && x.setup === e.setup && now - x.createdAt < 120_000,
        ),
    )
    .map((e) => ({ ...e, id: crypto.randomUUID(), createdAt: now }));
  if (fresh.length === 0) return;
  write([...fresh, ...existing]);
}

export function deleteScanLog(id: string) {
  write(readScanLog().filter((e) => e.id !== id));
}

export function clearScanLog() {
  write([]);
}

export function subscribeScanLog(fn: () => void) {
  window.addEventListener(EVT, fn);
  window.addEventListener("storage", fn);
  return () => {
    window.removeEventListener(EVT, fn);
    window.removeEventListener("storage", fn);
  };
}
