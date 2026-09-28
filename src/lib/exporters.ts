/** Client-side export helpers: JPEG snapshot of a results panel and .xlsx data export. */

export async function downloadJpeg(node: HTMLElement | null, filename: string) {
  if (!node) throw new Error("Nothing to capture yet");
  const { toJpeg } = await import("html-to-image");
  const nodeBackground = getComputedStyle(node).backgroundColor;
  const dataUrl = await toJpeg(node, {
    quality: 0.95,
    pixelRatio: 2,
    backgroundColor: nodeBackground === "rgba(0, 0, 0, 0)" ? getComputedStyle(document.body).backgroundColor : nodeBackground,
  });
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = `${filename}.jpg`;
  a.click();
}

export async function downloadXlsx(rows: Record<string, unknown>[], filename: string, sheet = "Results") {
  if (rows.length === 0) throw new Error("No rows to export yet");
  const XLSX = await import("xlsx");
  const ws = XLSX.utils.json_to_sheet(rows);
  const widths = Object.keys(rows[0]!).map((k) => ({
    wch: Math.min(38, Math.max(10, k.length + 2, ...rows.map((r) => String(r[k] ?? "").length + 2))),
  }));
  (ws as unknown as { ["!cols"]: unknown })["!cols"] = widths;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheet.slice(0, 31));
  XLSX.writeFile(wb, `${filename}.xlsx`);
}

export const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
