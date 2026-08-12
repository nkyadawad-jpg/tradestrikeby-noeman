import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Download, FileSpreadsheet, Image as ImageIcon, Loader2 } from "lucide-react";
import { downloadJpeg, downloadXlsx, stamp } from "@/lib/exporters";
import { toast } from "sonner";

export function ExportButtons({
  targetRef,
  rows,
  filename,
  sheet,
  className,
}: {
  targetRef: React.RefObject<HTMLElement | null>;
  rows: () => Record<string, unknown>[];
  filename: string;
  sheet?: string;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);

  async function run(kind: "jpeg" | "xlsx") {
    setBusy(true);
    try {
      const name = `${filename}-${stamp()}`;
      if (kind === "jpeg") await downloadJpeg(targetRef.current, name);
      else await downloadXlsx(rows(), name, sheet ?? filename);
      toast.success(`Downloaded ${kind === "jpeg" ? "JPEG snapshot" : "Excel file"}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" disabled={busy} className={`h-9 ${className ?? ""}`}>
          {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
          Download
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => void run("jpeg")}>
          <ImageIcon className="mr-2 h-4 w-4" /> JPEG snapshot
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => void run("xlsx")}>
          <FileSpreadsheet className="mr-2 h-4 w-4" /> Excel (.xlsx)
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
