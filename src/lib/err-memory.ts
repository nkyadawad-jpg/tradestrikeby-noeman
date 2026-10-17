// Early Reversal Radar on-device setup memory + alert de-duplication (browser localStorage only).
import type { ErrResult, Stage } from "./err-scan";

export type ErrAlert = { id: string; at: number; symbol: string; dir: "BULL" | "BEAR"; stage: Stage; score: number; dataTime: number; note: string };
export type ErrMemo = { key: string; symbol: string; dir: "BULL" | "BEAR"; tf: string; firstSeen: number; dataTime: number; stage: Stage; score: number; trigger: number | null; invalidation: number; history: { at: number; stage: Stage; score: number }[] };

const MK = "tradestrike-err-v2-memory", AK = "tradestrike-err-v2-alerts";
const read = <T,>(k: string): T[] => { try { return JSON.parse(localStorage.getItem(k) ?? "[]") as T[]; } catch { return []; } };
const write = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));
export const readErrMemory = () => read<ErrMemo>(MK);
export const readErrAlerts = () => read<ErrAlert>(AK);
export const deleteErrMemo = (key: string) => write(MK, readErrMemory().filter(m => m.key !== key));
export const clearErrAlerts = () => write(AK, []);

/** Store setups at/above the warning band; alert only on a new setup, a new stage, or a ≥ reAlertDelta score jump. */
export function updateErrMemory(results: ErrResult[], _warn: number, reAlertDelta = 15, enabled: Stage[] = []) {
  const mem = readErrMemory(), alerts = readErrAlerts(), fresh: ErrAlert[] = [], now = Date.now();
  for (const r of results) for (const s of [r.bull, r.bear]) {
    const key = `${r.symbol}|${s.dir}|${r.tf}`, m = mem.find(x => x.key === key);
    const tracked = s.stage !== "NONE";
    if (!m && !tracked) continue;
    const previousStage = m?.stage;
    const changed = !m ? true : m.stage !== s.stage || s.score - m.score >= reAlertDelta;
    if (!m) mem.push({ key, symbol: r.symbol, dir: s.dir, tf: r.tf, firstSeen: s.firstSeen ?? r.dataTime, dataTime: r.dataTime, stage: s.stage, score: s.score, trigger: s.trigger, invalidation: s.invalidation, history: [{ at: r.dataTime, stage: s.stage, score: s.score }] });
    else if (m.dataTime !== r.dataTime || m.stage !== s.stage) {
      Object.assign(m, { dataTime: r.dataTime, stage: s.stage, score: s.score, trigger: s.trigger, invalidation: s.invalidation });
      m.history.push({ at: r.dataTime, stage: s.stage, score: s.score, trigger: s.trigger, invalidation: s.invalidation }); m.history = m.history.slice(-40);
    }
    if (changed && s.stage !== "NONE" && (!enabled.length || enabled.includes(s.stage))) {
      const id = `${key}|${s.stage}|${r.dataTime}`;
      if (!alerts.some(a => a.id === id)) fresh.push({ id, at: now, symbol: r.symbol, dir: s.dir, stage: s.stage, score: s.score, dataTime: r.dataTime, note: m ? `${previousStage} → ${s.stage}` : "New setup" });
    }
  }
  write(MK, mem); write(AK, [...fresh, ...alerts].slice(0, 300));
  return fresh;
}
