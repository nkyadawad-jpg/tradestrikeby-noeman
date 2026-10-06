/** On-device sticky notes. Entries stay until the user deletes them individually. */

export type NoteColor = "sun" | "rose" | "mint" | "sky" | "lilac";
export const NOTE_COLORS: NoteColor[] = ["sun", "rose", "mint", "sky", "lilac"];

export type PosterSnapshot = {
  module: string;
  symbol: string;
  subtitle?: string;
  direction: "bull" | "bear";
  badge?: string;
  score?: number;
  grade?: string;
  current?: number | null;
  entry?: number | null;
  stop?: number | null;
  targets: number[];
  rr1?: number | null;
  invalidates?: string;
  stats?: [string, string][];
};

export type StickyNote = {
  id: string;
  title: string;
  body: string;
  color: NoteColor;
  pinned: boolean;
  source?: PosterSnapshot;
  createdAt: number;
  updatedAt: number;
};

const KEY = "tradestrike_sticky_notes_v1";
const EVT = "sticky-notes-changed";

export function readNotes(): StickyNote[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as StickyNote[]) : [];
  } catch {
    return [];
  }
}

function write(notes: StickyNote[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(notes));
  } catch {}
  window.dispatchEvent(new Event(EVT));
}

export function addNote(n: Partial<StickyNote> & { title: string }): StickyNote {
  const now = Date.now();
  const note: StickyNote = {
    id: crypto.randomUUID(),
    body: "",
    color: NOTE_COLORS[Math.floor(Math.random() * NOTE_COLORS.length)],
    pinned: false,
    createdAt: now,
    updatedAt: now,
    ...n,
  };
  write([note, ...readNotes()]);
  return note;
}

export function updateNote(id: string, patch: Partial<StickyNote>) {
  write(readNotes().map(n => (n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n)));
}

export function deleteNote(id: string) {
  write(readNotes().filter(n => n.id !== id));
}

export function subscribeNotes(fn: () => void) {
  window.addEventListener(EVT, fn);
  window.addEventListener("storage", fn);
  return () => {
    window.removeEventListener(EVT, fn);
    window.removeEventListener("storage", fn);
  };
}

export function saveSnapshotNote(source: PosterSnapshot) {
  return addNote({
    title: `${source.symbol} · ${source.direction === "bull" ? "Bullish" : "Bearish"}`,
    source,
    color: source.direction === "bull" ? "mint" : "rose",
  });
}
