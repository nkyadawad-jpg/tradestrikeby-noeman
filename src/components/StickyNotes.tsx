import { useEffect, useMemo, useState } from "react";
import { Pin, PinOff, Plus, Search, StickyNote as StickyIcon, Trash2, Check, X, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NOTE_COLORS, addNote, deleteNote, readNotes, subscribeNotes, updateNote, type NoteColor, type StickyNote } from "@/lib/sticky-notes";

const fmt = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("en-IN", { maximumFractionDigits: 2 }));
const when = (t: number) => new Date(t).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const tiltOf = (id: string) => {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0;
  return ((Math.abs(h) % 7) - 3) * 0.8;
};

export function StickyNotes() {
  const [notes, setNotes] = useState<StickyNote[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "mine" | "poster">("all");
  const [color, setColor] = useState<NoteColor>("sun");
  const [draftTitle, setDraftTitle] = useState("");
  const [draftBody, setDraftBody] = useState("");

  useEffect(() => {
    const load = () => setNotes(readNotes());
    load();
    return subscribeNotes(load);
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notes
      .filter(n => filter === "all" || (filter === "poster" ? !!n.source : !n.source))
      .filter(n => !q || [n.title, n.body, n.source?.module, n.source?.symbol].some(x => x?.toLowerCase().includes(q)))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt - a.createdAt);
  }, [notes, query, filter]);

  const create = () => {
    if (!draftTitle.trim() && !draftBody.trim()) return;
    addNote({ title: draftTitle.trim() || "Untitled note", body: draftBody, color });
    setDraftTitle("");
    setDraftBody("");
  };

  const posterCount = notes.filter(n => n.source).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold"><StickyIcon className="h-5 w-5 text-gold" />Sticky Notes</h2>
          <p className="text-xs text-muted-foreground">{notes.length} notes · {posterCount} saved from posters · stored on this device until you delete them</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search notes, stock, module" className="h-9 w-56 pl-8" />
          </div>
          <div className="flex rounded-md border border-border bg-background p-0.5">
            {(["all", "mine", "poster"] as const).map(f => (
              <Button key={f} size="sm" variant={filter === f ? "secondary" : "ghost"} className="h-8 px-3 text-xs" onClick={() => setFilter(f)}>
                {f === "all" ? "All" : f === "mine" ? "My notes" : "From posters"}
              </Button>
            ))}
          </div>
        </div>
      </div>

      <div className="sticky-board rounded-xl border border-border p-4 sm:p-6">
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {/* Composer note */}
          <div className={`sticky-note note-${color} relative flex min-h-64 flex-col rounded-sm p-4 pt-6`} style={{ ["--tilt" as string]: "-1.5deg" }}>
            <span className="sticky-tape absolute -top-2 left-1/2 h-5 w-20 -translate-x-1/2 -rotate-2" />
            <div className="mb-1 text-[10px] font-bold uppercase tracking-widest note-ink-muted">New note</div>
            <input value={draftTitle} onChange={e => setDraftTitle(e.target.value)} placeholder="Title…" className="note-field text-lg font-bold" />
            <textarea value={draftBody} onChange={e => setDraftBody(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) create(); }} placeholder="Write a thought, a rule, a level to watch…" className="note-field mt-2 flex-1 resize-none text-sm leading-6" rows={5} />
            <div className="mt-3 flex items-center justify-between">
              <div className="flex gap-1.5" aria-label="Note color">
                {NOTE_COLORS.map(c => (
                  <button key={c} type="button" aria-label={`${c} paper`} aria-pressed={color === c} onClick={() => setColor(c)} className={`note-${c} h-6 w-6 rounded-full border-2 ${color === c ? "border-foreground" : "note-line"}`} />
                ))}
              </div>
              <Button size="sm" onClick={create} className="h-8"><Plus className="mr-1 h-4 w-4" />Stick it</Button>
            </div>
          </div>

          {shown.map(n => <NoteCard key={n.id} note={n} />)}
        </div>
        {shown.length === 0 && (
          <p className="mt-6 text-center text-sm text-muted-foreground">
            {notes.length === 0 ? "Your board is empty. Write a note, or press “Save to sticky notes” on any poster card." : "No notes match your search."}
          </p>
        )}
      </div>
    </div>
  );
}

function NoteCard({ note }: { note: StickyNote }) {
  const [confirm, setConfirm] = useState(false);
  const s = note.source;
  return (
    <article className={`sticky-note note-${note.color} relative flex min-h-64 flex-col rounded-sm p-4 pt-6`} style={{ ["--tilt" as string]: `${tiltOf(note.id)}deg` }}>
      {note.pinned
        ? <span className="sticky-pin absolute -top-2 left-1/2 h-5 w-5 -translate-x-1/2 rounded-full" aria-hidden />
        : <span className="sticky-tape absolute -top-2 left-1/2 h-5 w-16 -translate-x-1/2 rotate-2" aria-hidden />}

      <div className="flex items-start justify-between gap-2">
        <input defaultValue={note.title} onBlur={e => e.target.value !== note.title && updateNote(note.id, { title: e.target.value || "Untitled note" })} className="note-field min-w-0 flex-1 text-base font-bold" aria-label="Note title" />
        <div className="flex shrink-0 gap-0.5">
          <button type="button" onClick={() => updateNote(note.id, { pinned: !note.pinned })} className="rounded p-1 note-ink-muted hover:note-ink" aria-label={note.pinned ? "Unpin" : "Pin to top"}>
            {note.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
          </button>
          {confirm ? (
            <>
              <button type="button" onClick={() => deleteNote(note.id)} className="rounded p-1 note-bear" aria-label="Confirm delete"><Check className="h-4 w-4" /></button>
              <button type="button" onClick={() => setConfirm(false)} className="rounded p-1 note-ink-muted" aria-label="Cancel delete"><X className="h-4 w-4" /></button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirm(true)} className="rounded p-1 note-ink-muted" aria-label="Delete note"><Trash2 className="h-4 w-4" /></button>
          )}
        </div>
      </div>

      {s && (
        <div className="mt-2 rounded note-chip p-2 text-[11px]">
          <div className="flex items-center gap-1 font-semibold"><Link2 className="h-3 w-3" />From {s.module}</div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="font-mono text-sm font-black">{s.symbol}</span>
            <span className={`font-bold ${s.direction === "bull" ? "note-bull" : "note-bear"}`}>{s.direction === "bull" ? "BULLISH" : "BEARISH"}{s.score != null ? ` · ${s.score}/100` : ""}</span>
          </div>
          {s.subtitle && <div className="truncate note-ink-muted">{s.subtitle}</div>}
          <div className="mt-1.5 grid grid-cols-3 gap-1 font-mono text-[10px]">
            <Lvl l="Price" v={fmt(s.current)} />
            <Lvl l="Entry" v={fmt(s.entry)} />
            <Lvl l="Stop" v={fmt(s.stop)} tone="note-bear" />
            {s.targets.slice(0, 3).map((t, i) => <Lvl key={i} l={`T${i + 1}`} v={fmt(t)} tone="note-bull" />)}
            {s.stats?.slice(0, Math.max(0, 6 - 3 - s.targets.slice(0, 3).length)).map(([l, v]) => <Lvl key={l} l={l} v={v} />)}
          </div>
          {s.invalidates && <div className="mt-1.5 line-clamp-2 note-ink-muted"><b className="note-bear">Fails if:</b> {s.invalidates}</div>}
        </div>
      )}

      <textarea defaultValue={note.body} onBlur={e => e.target.value !== note.body && updateNote(note.id, { body: e.target.value })} placeholder={s ? "Add your own notes on this setup…" : "Write here…"} className="note-field mt-2 flex-1 resize-none text-sm leading-6" rows={4} aria-label="Note text" />

      <div className="mt-2 flex items-center justify-between border-t note-line pt-2 text-[10px] note-ink-muted">
        <span>{s ? "Saved" : "Written"} {when(note.createdAt)}</span>
        <div className="flex gap-1">
          {NOTE_COLORS.map(c => (
            <button key={c} type="button" aria-label={`Change to ${c}`} onClick={() => updateNote(note.id, { color: c })} className={`note-${c} h-3.5 w-3.5 rounded-full border ${note.color === c ? "border-foreground" : "note-line"}`} />
          ))}
        </div>
      </div>
    </article>
  );
}

function Lvl({ l, v, tone = "" }: { l: string; v: string; tone?: string }) {
  return <div><div className="text-[8px] uppercase note-ink-muted">{l}</div><div className={`font-bold ${tone}`}>{v}</div></div>;
}
