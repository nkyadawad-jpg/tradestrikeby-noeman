import { StickyNote as StickyIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { saveSnapshotNote, type PosterSnapshot } from "@/lib/sticky-notes";

export function SaveToSticky({ snapshot }: { snapshot: () => PosterSnapshot }) {
  return (
    <Button
      size="sm"
      variant="outline"
      className="border-gold/50 text-gold"
      onClick={() => {
        saveSnapshotNote(snapshot());
        toast.success("Saved to Sticky Notes", { description: "Open the Sticky Notes tab to add your own notes." });
      }}
    >
      <StickyIcon className="mr-1.5 h-4 w-4" />Save to sticky notes
    </Button>
  );
}
