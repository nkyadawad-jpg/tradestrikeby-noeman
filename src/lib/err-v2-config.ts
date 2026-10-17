import { z } from 'zod';
export const ERR_METHODS = ['rsiDiv','macdDiv','rsiTurn','macdTurn','structure','failedBreak','adx','candle','volume','atr','bb','shortEma','mtf','elliott'] as const;
export type ErrMethod = typeof ERR_METHODS[number];
export const METHOD_LABELS: Record<ErrMethod,string> = { rsiDiv:'RSI divergence',macdDiv:'MACD divergence',rsiTurn:'RSI momentum change',macdTurn:'MACD histogram change',structure:'Structure failure',failedBreak:'Failed breakout / breakdown',adx:'ADX / DI change',candle:'Candle rejection',volume:'Volume anomaly',atr:'ATR extension',bb:'Bollinger conditions',shortEma:'Short EMA change',mtf:'Multi-timeframe evidence',elliott:'Elliott context' };
export const TF_MS = { '5m':300000,'15m':900000,'1H':3600000,'4H':14400000,Daily:86400000,Weekly:604800000 } as const;
export type RadarTf = keyof typeof TF_MS;
export const radarConfigSchema = z.object({
 sensitivity:z.enum(['Ultra-Early','Balanced','Selective','Custom']).default('Balanced'),
 processing:z.enum(['closed','developing']).default('closed'),
 methods:z.array(z.enum(ERR_METHODS)).default(ERR_METHODS.filter(m=>m!=='elliott')),
 rsiPeriod:z.number().int().min(5).max(50).default(14), macdFast:z.number().int().min(3).max(30).default(12), macdSlow:z.number().int().min(10).max(60).default(26), macdSignal:z.number().int().min(3).max(20).default(9),
 adxPeriod:z.number().int().min(5).max(30).default(14),atrPeriod:z.number().int().min(5).max(40).default(14),bbPeriod:z.number().int().min(5).max(50).default(20),shortEma:z.number().int().min(3).max(30).default(9),
 windows:z.array(z.number().int().min(5).max(60)).min(1).max(3).default([8,15,30]),
 rsiMagnitude:z.number().min(0.1).max(20).default(2),macdMagnitude:z.number().min(0.001).max(2).default(0.03),slope:z.number().min(0.1).max(10).default(0.5),
 pivotK:z.number().int().min(1).max(6).default(2),volPeriod:z.number().int().min(5).max(60).default(20),relativeVolume:z.number().min(1).max(5).default(1.5),atrExtension:z.number().min(0.5).max(8).default(2),
 expiration:z.number().int().min(3).max(100).default(20),minHistory:z.number().int().min(20).max(300).default(60),weakEvents:z.number().int().min(1).max(8).default(2),selectiveConfirm:z.number().int().min(1).max(8).default(1),
 watchEvidence:z.number().int().min(1).max(10).default(2),developEvidence:z.number().int().min(1).max(10).default(3),confirmedEvidence:z.number().int().min(2).max(12).default(4),
 customEligibility:z.enum(['any','primary-or-combination','primary-and-confirmation']).default('any'), showAll:z.boolean().default(true),minScore:z.number().min(0).max(100).default(0),
 detection:z.enum(['5m','15m','1H','4H','Daily']).default('Daily'),context:z.enum(['1H','4H','Daily','Weekly']).default('Weekly'),
}).refine(c=>c.macdSlow>c.macdFast,{message:'MACD slow period must exceed fast period',path:['macdSlow']});
export type RadarConfig = z.infer<typeof radarConfigSchema>;
export const RADAR_DEFAULTS:RadarConfig = radarConfigSchema.parse({});
export function radarConfig(input:unknown):RadarConfig { const parsed=radarConfigSchema.safeParse(input);return parsed.success?parsed.data:{...RADAR_DEFAULTS,methods:[...RADAR_DEFAULTS.methods],windows:[...RADAR_DEFAULTS.windows]}; }
