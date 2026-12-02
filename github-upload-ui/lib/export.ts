import { toPng, getFontEmbedCSS } from "html-to-image";

const download = (href: string, name: string) => {
  const a = document.createElement("a");
  a.href = href; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
};

async function capture(pages: HTMLElement[], ratio = 2.5) {
  await document.fonts.ready;
  const fontEmbedCSS = await getFontEmbedCSS(pages[0]);
  const out: string[] = [];
  for (const p of pages) out.push(await toPng(p, { pixelRatio: ratio, backgroundColor: "#ffffff", fontEmbedCSS, cacheBust: true }));
  return out;
}

export async function exportPdf(pages: HTMLElement[], name: string) {
  const { jsPDF } = await import("jspdf");
  const imgs = await capture(pages, 2.5);
  const pdf = new jsPDF({ unit: "pt", format: "a4", compress: true });
  imgs.forEach((img, i) => {
    if (i) pdf.addPage();
    pdf.addImage(img, "PNG", 0, 0, 595.28, 841.89, undefined, "FAST");
  });
  pdf.save(name + ".pdf");
}

export async function exportPng(pages: HTMLElement[], name: string, only?: number) {
  const sel = only ? [pages[only - 1]] : pages;
  const imgs = await capture(sel, 2.5);
  if (imgs.length === 1) return download(imgs[0], `${name}${only ? "_p" + only : ""}.png`);
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  imgs.forEach((img, i) => zip.file(`${name}_p${i + 1}.png`, img.split(",")[1], { base64: true }));
  const blob = await zip.generateAsync({ type: "blob" });
  const url = URL.createObjectURL(blob);
  download(url, name + "_png.zip");
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
