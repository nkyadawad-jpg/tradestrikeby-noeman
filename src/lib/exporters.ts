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

/** Render the full selected poster theme; convert CSS colors through canvas, never parse color-space numbers as RGB. */
export async function downloadPdf(node: HTMLElement | null, filename: string) {
  if (!node) throw new Error("Nothing to capture yet");
  const [{ toCanvas }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);
  const prev = { width: node.style.width, maxWidth: node.style.maxWidth, minWidth: node.style.minWidth };
  node.style.width = "1000px"; node.style.maxWidth = "none"; node.style.minWidth = "1000px";
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  try {
    const bgRaw = getComputedStyle(node).backgroundColor;
    const bg = bgRaw === "rgba(0, 0, 0, 0)" ? getComputedStyle(document.body).backgroundColor : bgRaw;
    const area = Math.max(1, node.scrollWidth * node.scrollHeight);
    const pixelRatio = isMobile() ? Math.max(0.5, Math.min(2, Math.sqrt(16_000_000 / area))) : 2;
    const opts = { pixelRatio, width: node.scrollWidth, height: node.scrollHeight, backgroundColor: bg, cacheBust: true };
    if (isMobile()) await toCanvas(node, opts).catch(() => undefined);
    const canvas = await toCanvas(node, opts);
    const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const pageW = 210, pageH = 297, margin = 6;
    const usableW = pageW - margin * 2, usableH = pageH - margin * 2;
    const swatch = document.createElement("canvas");
    swatch.width = 1; swatch.height = 1;
    const swatchCtx = swatch.getContext("2d");
    if (!swatchCtx) throw new Error("Your browser could not prepare the PDF background");
    swatchCtx.fillStyle = bg;
    swatchCtx.fillRect(0, 0, 1, 1);
    const rgb = swatchCtx.getImageData(0, 0, 1, 1).data;
    const pxPerMm = canvas.width / usableW;
    const sliceH = Math.floor(usableH * pxPerMm);
    for (let y = 0, page = 0; y < canvas.height; y += sliceH, page++) {
      const h = Math.min(sliceH, canvas.height - y);
      const part = document.createElement("canvas");
      part.width = canvas.width; part.height = h;
      const ctx = part.getContext("2d");
      if (!ctx) throw new Error("Your browser could not prepare this PDF page");
      ctx.fillStyle = bg; ctx.fillRect(0, 0, part.width, h);
      ctx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
      if (page > 0) pdf.addPage();
      pdf.setFillColor(rgb[0] ?? 255, rgb[1] ?? 255, rgb[2] ?? 255);
      pdf.rect(0, 0, pageW, pageH, "F");
      pdf.addImage(part.toDataURL("image/jpeg", 0.92), "JPEG", margin, margin, usableW, h / pxPerMm);
    }
    const blob = pdf.output("blob");
    if (isMobile()) {
      const file = new File([blob], `${filename}.pdf`, { type: "application/pdf" });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.share && nav.canShare?.({ files: [file] })) {
        try { await nav.share({ files: [file], title: filename }); return; }
        catch (e) { if ((e as Error)?.name === "AbortError") return; }
      }
      const url = URL.createObjectURL(blob);
      if (!window.open(url, "_blank")) { const a = document.createElement("a"); a.href = url; a.download = `${filename}.pdf`; a.click(); }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return;
    }
    pdf.save(`${filename}.pdf`);
  } finally {
    node.style.width = prev.width; node.style.maxWidth = prev.maxWidth; node.style.minWidth = prev.minWidth;
  }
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
