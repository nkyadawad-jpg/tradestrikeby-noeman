import type { Opt } from "@/lib/aa-scan";

const fmt = (n: number | null | undefined) => n == null ? "—" : n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const oiHighlight = "bg-oi-highlight text-oi-highlight-foreground font-semibold";

/** Select from already-classified report rows; ties retain the same emphasis. */
export function oiLeaders(options: NonNullable<Opt>) {
  return (["CE", "PE"] as const).flatMap(type =>
    (["Long build-up", "Short build-up"] as const).map(state => {
      const eligible = options.buildup.contracts.filter(c => c.type === type && c.state === state && c.oiChg != null && Number.isFinite(c.oiChg) && c.oiChg > 0);
      const highest = Math.max(...eligible.map(c => c.oiChg ?? 0));
      return { type, state, contracts: eligible.filter(c => c.oiChg === highest) };
    })
  );
}

export function AskAnalystOi({ options }: { options: NonNullable<Opt> }) {
  const leaders = oiLeaders(options);
  const labels = (symbol: string) => leaders.filter(l => l.contracts.some(c => c.symbol === symbol)).map(l => `Highest ${l.type} ${l.state.toLowerCase()}`);
  return <>
    <div className="grid gap-3 sm:grid-cols-2">
      {leaders.map(({ type, state, contracts }) => <div key={`${type}-${state}`}>
        <div className="font-bold text-gold">Highest {type === "CE" ? "Call (CE)" : "Put (PE)"} {state.toLowerCase()}</div>
        {contracts.length ? contracts.map(c => <div key={c.symbol} className="mt-1 space-y-1">
          <div><mark className={`${oiHighlight} inline-block rounded px-1.5 py-0.5`}>₹{fmt(c.strike)} {c.type} · OI added {fmt(c.oiChg)}</mark></div>
          <div>Premium {fmt(c.priceChangePct)}% · OI {fmt(c.oi)}</div>
          <div className="break-all text-muted-foreground">{c.symbol}</div>
        </div>) : <div className="text-muted-foreground">No qualifying contract with available premium and OI changes.</div>}
      </div>)}
    </div>
    <div className="overflow-x-auto pt-2">
      <table className="w-full text-left"><thead><tr className="text-muted-foreground"><th className="pr-2">Strike</th><th className="pr-2">Side</th><th className="pr-2">Premium Δ%</th><th className="pr-2">OI added</th><th>Buildup</th></tr></thead>
        <tbody>{options.buildup.contracts.map(c => {
          const leaderLabels = labels(c.symbol);
          return <tr key={c.symbol} className={`border-t border-border ${leaderLabels.length ? oiHighlight : ""}`}>
            <td className="py-1 pr-2">₹{fmt(c.strike)}</td><td className="pr-2">{c.type}</td><td className="pr-2">{fmt(c.priceChangePct)}</td><td className="pr-2">{fmt(c.oiChg)}</td>
            <td>{c.state}{leaderLabels.map(label => <span key={label} className="block text-[10px]">{label}</span>)}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  </>;
}