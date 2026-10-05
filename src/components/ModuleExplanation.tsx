import { SquareCheck } from "lucide-react";

export type ModuleExplanationContent = {
  title: string;
  sections: { title: string; items: string[] }[];
  note: string;
};

export function ModuleExplanation({ guide }: { guide: ModuleExplanationContent }) {
  return (
    <section aria-label={`${guide.title} explained`} className="mt-6 min-w-0 rounded-lg border border-border bg-panel p-4 sm:p-5 print:hidden">
      <h2 className="text-base font-semibold text-gold">How {guide.title} works</h2>
      <div className="mt-4 grid min-w-0 gap-x-6 gap-y-5 md:grid-cols-2">
        {guide.sections.map(section => (
          <div key={section.title} className="min-w-0">
            <h3 className="mb-2 text-sm font-semibold text-foreground">{section.title}</h3>
            <ul className="space-y-2">
              {section.items.map(item => (
                <li key={item} className="flex items-start gap-2 text-sm leading-relaxed text-muted-foreground">
                  <SquareCheck aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-gold" />
                  <span className="min-w-0 break-words">{item}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="mt-4 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">{guide.note}</p>
    </section>
  );
}