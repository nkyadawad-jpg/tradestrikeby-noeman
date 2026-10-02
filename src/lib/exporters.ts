/** Client-side export helpers: JPEG snapshot of a results panel and .xlsx data export. */

const isMobile = () =>
  typeof navigator !== "undefined" &&
  (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

export async function downloadJpeg(node: HTMLElement | null, filename: string) {
  if (!node) throw new Error("Nothing to capture yet");
  const { toJpeg } = await import("html-to-image");
  const nodeBackground = getComputedStyle(node).backgroundColor;
  const mobile = isMobile();
  // iOS caps canvas area (~16.7M px); keep the full poster under that limit.
  const area = Math.max(1, node.scrollWidth * node.scrollHeight);
  const pixelRatio = mobile ? Math.max(1, Math.min(2, Math.sqrt(16_000_000 / area))) : 2;
  const opts = {
    quality: 0.95,
    pixelRatio,
    width: node.scrollWidth,
    height: node.scrollHeight,
    cacheBust: true,
    backgroundColor: nodeBackground === "rgba(0, 0, 0, 0)" ? getComputedStyle(document.body).backgroundColor : nodeBackground,
  };
  // Safari often renders an incomplete first pass; warm up once.
  if (mobile) await toJpeg(node, opts).catch(() => undefined);
  const dataUrl = await toJpeg(node, opts);

  if (mobile) {
    const blob = await (await fetch(dataUrl)).blob();
    const file = new File([blob], `${filename}.jpg`, { type: "image/jpeg" });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: filename });
        return;
      } catch (e) {
        if ((e as Error)?.name === "AbortError") return;
      }
    }
    // Fallback: open the image so it can be long-pressed → "Save to Photos".
    const url = URL.createObjectURL(blob);
    const win = window.open(url, "_blank");
    if (!win) {
      const a = document.createElement("a");
      a.href = url;
      a.download = `${filename}.jpg`;
      a.click();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }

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
