import { ArrowUpRight, ShieldAlert, CheckSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import marketImage from "@/assets/market-welcome-hd.jpg";

export function MarketWelcome({ onExplore }: { onExplore: () => void }) {
  return (
    <div>
      <section className="market-welcome relative isolate overflow-hidden">
        <img src={marketImage} width={1920} height={1024} alt="High-definition glossy green and red stock-market candlesticks with price trends and volume bars" className="absolute inset-0 -z-20 h-full w-full object-cover object-right" fetchPriority="high" />
        <div className="market-welcome-shade absolute inset-0 -z-10" />
        <div className="mx-auto max-w-screen-2xl px-5 py-12 sm:px-10 sm:py-16 lg:px-14">
          <p className="mb-5 text-xs font-semibold uppercase tracking-widest text-market-accent">Indian markets · Technical research</p>
          <h1 className="max-w-xl text-4xl font-semibold leading-tight sm:text-6xl">TradeStrike.Ai</h1>
          <p className="mt-5 max-w-md text-base leading-relaxed text-market-muted sm:text-lg">A sharper perspective on price, momentum and market structure.</p>
          <div className="mt-7 border-l-2 border-market-accent pl-4">
            <p className="text-xs uppercase tracking-wider text-market-muted">Created & founded by</p>
            <p className="mt-1 text-xl font-semibold">Noeman Yadawad</p>
          </div>
          <Button className="mt-8 h-12 px-6" onClick={onExplore}>Explore market setups<ArrowUpRight className="h-4 w-4" /></Button>
          <p className="mt-8 text-[10px] uppercase tracking-wider text-market-muted">Illustrative market artwork · Not live quotes</p>
        </div>
      </section>
      <section aria-labelledby="market-disclaimer" className="border-y border-warn/40 bg-warn/5 px-5 py-7 sm:px-10 lg:px-14">
        <div className="mx-auto max-w-screen-2xl">
          <div className="mb-4 flex items-center gap-3"><ShieldAlert className="h-6 w-6 shrink-0 text-warn" /><h2 id="market-disclaimer" className="text-base font-semibold">Important disclaimer</h2></div>
          <div className="grid gap-x-8 gap-y-3 text-sm leading-relaxed text-muted-foreground md:grid-cols-2">
            {[
              "For educational and research purposes only. Nothing in this application is investment advice or a recommendation to buy or sell.",
              "Trading stocks, futures and options involves substantial risk, including loss of capital. No signal, score or wave projection guarantees a result.",
              "Verify prices, timestamps and levels with your broker before acting. Data may be delayed or unavailable; signals use completed candles where specified.",
              "Make your own decisions and consult a SEBI-registered investment adviser when appropriate. This application does not execute orders.",
            ].map(text => <p key={text} className="flex items-start gap-2"><CheckSquare className="mt-1 h-4 w-4 shrink-0 text-warn" /><span>{text}</span></p>)}
          </div>
        </div>
      </section>
    </div>
  );
}