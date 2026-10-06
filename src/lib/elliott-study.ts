export type ElliottTargetMode = 'wave3' | 'wave5' | 'waveC';
export type ElliottStudyStage = 'cycle' | 'wave3' | 'wave5' | 'correction';
export type ElliottStudyPoint = { label: string; price: number };
export const ELLIOTT_CYCLE: ElliottStudyPoint[] = [
  { label: '0', price: 100 }, { label: '1', price: 140 },
  { label: '2', price: 120 }, { label: '3', price: 184.72 },
  { label: '4', price: 160 }, { label: '5', price: 200 },
  { label: 'A', price: 170 }, { label: 'B', price: 185 }, { label: 'C', price: 155 },
];
export function elliottStudyPoints(bull: boolean) {
  return ELLIOTT_CYCLE.map(p => ({ ...p, price: bull ? p.price : 300 - p.price }));
}
export function elliottStudyTargets(a: number, b: number, c: number, bull: boolean, mode: ElliottTargetMode) {
  if (![a,b,c].every(v => Number.isFinite(v) && v > 0)) return { error: 'Use a positive price in every anchor.', levels: [] };
  const sign = bull ? 1 : -1;
  if ((b-a)*sign <= 0) return { error: 'Anchor B must be above A for an upward measured wave, or below A for a downward measured wave.', levels: [] };
  if (mode === 'wave3' && ((c-a)*sign <= 0 || (b-c)*sign <= 0)) return { error: 'Wave 2 must finish strictly between the Wave 1 origin and its end in this standard impulse example.', levels: [] };
  if (mode === 'wave5' && (c-b)*sign <= 0) return { error: 'For this standard impulse example, Wave 4 must finish beyond the Wave 1 end without entering its price territory.', levels: [] };
  if (mode === 'waveC' && (b-c)*sign <= 0) return { error: 'Wave B must move back against Wave A before projecting Wave C.', levels: [] };
  const ratios = mode === 'wave3' ? [1,1.618,2.618] : mode === 'wave5' ? [.618,1,1.618] : [1,1.618];
  return { error: null, levels: ratios.map(ratio => ({ ratio, price: c + (b-a)*ratio })) };
}
export const ELLIOTT_WAVE_LESSONS = [
  { label: '1', title: 'The first push', text: 'Price makes its first clear move away from a turning point. In a rising example, it forms a higher high. At this moment it is only a possible Wave 1: it could still be a bounce inside a larger decline.' },
  { label: '2', title: 'The first pullback', text: 'Price gives back part of Wave 1. Imagine climbing stairs, then stepping back to rest. In a standard impulse it must not move beyond the start of Wave 1. A 50–61.8% retracement is a common reference, not a requirement.' },
  { label: '3', title: 'The next strong push', text: 'Price moves in the original direction and goes beyond the end of Wave 1. This is often the strongest leg. It cannot be the shortest of Waves 1, 3 and 5 once all three are complete; it does not have to be the longest.' },
  { label: '4', title: 'Another pause', text: 'Price pulls back or moves sideways after Wave 3. In a standard impulse it must not enter Wave 1’s price territory. A shallow 23.6–38.2% pullback is common. Wave 4 may look different from Wave 2: this is the alternation guideline, not a rule.' },
  { label: '5', title: 'The last push of this sequence', text: 'Price makes another move with the trend. Momentum can be weaker than in Wave 3, but divergence is optional. Wave 5 can extend, or occasionally end before Wave 3’s extreme (a truncation). A finished fifth wave does not automatically mean a new bear market.' },
  { label: 'A–B–C', title: 'The correction', text: 'After five waves, a correction often unwinds part of the advance: A moves against the trend, B bounces, C moves against it again. Do not assume every three visible swings is a complete correction; flats, triangles and combinations can take longer.' },
] as const;