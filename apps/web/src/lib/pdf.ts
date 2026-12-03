/**
 * Turns the printed A4 pages on screen into one PDF file on the phone / PC (no server work):
 * html2canvas photographs each page, jsPDF puts the pictures on A4 pages. Both load from the CDN on first use.
 * Gujarati text is captured as it is drawn on screen, so fonts never go missing in the PDF.
 */
const H2C = 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/+esm';
const JSPDF = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/+esm';
let libs: Promise<{ html2canvas: any; jsPDF: any }> | null = null;
function load() {
  if (!libs) {
    libs = Promise.all([
      import(/* @vite-ignore */ H2C),
      import(/* @vite-ignore */ JSPDF),
    ])
      .then(([h, j]: any[]) => ({ html2canvas: h.default ?? h, jsPDF: j.jsPDF ?? j.default?.jsPDF ?? j.default }))
      .catch((e) => {
        libs = null;
        throw e;
      });
  }
  return libs;
}

/** Waits until every <img> inside has loaded (or failed), so photos are not blank in the PDF. */
async function imagesReady(root: HTMLElement) {
  await Promise.all(
    [...root.querySelectorAll('img')].map((img) =>
      img.complete ? Promise.resolve() : new Promise<void>((r) => { img.onload = () => r(); img.onerror = () => r(); }),
    ),
  );
}

/** One A4 PDF page per element. onProgress(done, total). */
export async function pagesToPdf(pages: HTMLElement[], onProgress?: (done: number, total: number) => void): Promise<Blob> {
  const { html2canvas, jsPDF } = await load();
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  for (let i = 0; i < pages.length; i++) {
    await imagesReady(pages[i]);
    const canvas = await html2canvas(pages[i], { scale: 1.6, backgroundColor: '#ffffff', useCORS: true, logging: false, windowWidth: 1000 });
    if (i > 0) doc.addPage();
    doc.addImage(canvas.toDataURL('image/jpeg', 0.78), 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
    onProgress?.(i + 1, pages.length);
    await new Promise((r) => setTimeout(r, 0)); // let the progress text paint
  }
  return doc.output('blob');
}

/** Phone: opens the share sheet (WhatsApp etc.). Elsewhere, or if sharing is cancelled/unsupported: downloads. Returns 'shared' | 'downloaded'. */
export async function shareOrDownload(blob: Blob, name: string, share: boolean): Promise<'shared' | 'downloaded'> {
  const file = new File([blob], name, { type: 'application/pdf' });
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
  if (share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: name });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'shared';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return 'downloaded';
}
