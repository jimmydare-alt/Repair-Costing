"use client";

import { useRef, useState } from "react";
import { Plus, RotateCcw, Trash2, Upload } from "lucide-react";
import { A4_HEIGHT, A4_WIDTH, boundCoverItem, coverItem, coverLabels, coverValue, coverValueIsImage, duplicateCoverItems, isAppendixPdf, isCoverPdf, MAX_APPENDIX_PAGES, MAX_APPENDIX_PDF_BYTES, MAX_COVER_FIELDS, MAX_COVER_PDF_BYTES, standardCover, type CoverDesign, type CoverField, type CoverItem, type CoverValues, type PdfAppendix } from "@/lib/quotations/cover";
import { cleanColour, isQuotationImage } from "@/lib/quotations/model";
import { ImageSlot, QuoteField } from "./SectionEditor";
import { quotationImage } from "./images";
import type { PageBackground } from "@/lib/quotations/cover";

export const coverSample: CoverValues = {
  title: "AutoStore Floor Survey Proposal", client: "Example Client Ltd", address: "Warehouse 4\nExample Industrial Estate",
  reference: "Reference: FS.26.2913", revision: "Costing revision: B", date: "18 December 2026", contact: "Project team", company: "CoGri Group"
};
const pct = (value: number, size: number) => `${value / size * 100}%`;

async function loadPdf(file: File, cover: boolean) {
  if (file.size > (cover ? MAX_COVER_PDF_BYTES : MAX_APPENDIX_PDF_BYTES)) throw new Error(`Choose a PDF smaller than ${cover ? "1.6" : "2.85"} MB.`);
  const uri = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(new File([file], file.name, { type: "application/pdf" }));
  });
  if (!(cover ? isCoverPdf(uri) : isAppendixPdf(uri))) throw new Error("The selected file is not a PDF.");
  if (!cover) {
    const { PDFDocument } = await import("pdf-lib");
    const doc = await PDFDocument.load(uri);
    if (!doc.getPageCount() || doc.getPageCount() > MAX_APPENDIX_PAGES) throw new Error("Choose a PDF with 1 to 35 pages.");
    return { uri, thumbnail: undefined };
  }
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerPort ??= new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
  try {
    const doc = await task.promise;
    if (doc.numPages !== 1) throw new Error("A cover background must be exactly one page.");
    const page = await doc.getPage(1);
    if (page.rotate !== 0) throw new Error("Save the cover as an upright PDF without page rotation before uploading.");
    const size = page.getViewport({ scale: 1 });
    if (size.width < 1 || size.height < 1 || size.width > 3500 || size.height > 3500) throw new Error("Unsupported cover page size.");
    const viewport = page.getViewport({ scale: 760 / Math.max(size.width, size.height) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("PDF preview is unavailable.");
    await page.render({ canvasContext: context, viewport }).promise;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
    return { uri, thumbnail: blob ? await quotationImage(blob) : undefined };
  } finally { await task.destroy(); }
}

function PdfUpload({ cover, label = "Upload cover PDF", onLoad }: { cover: boolean; label?: string; onLoad: (file: File, pdf: string, thumbnail?: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const inFlight = useRef(false);
  function read(files: FileList | null) {
    if (!files?.length || inFlight.current) return;
    if (files.length !== 1) { setError("Choose one PDF at a time."); return; }
    const file = files[0];
    inFlight.current = true; setBusy(true); setError("");
    void loadPdf(file, cover).then(({ uri, thumbnail }) => onLoad(file, uri, thumbnail))
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Could not read the PDF."))
      .finally(() => { inFlight.current = false; setBusy(false); });
  }
  return <div>
    <label className={cover ? `flex min-h-14 cursor-pointer flex-wrap items-center gap-2 rounded-lg border border-dashed px-4 py-2 text-sm focus-within:ring-2 ${dragging ? "border-[var(--brand-primary)] bg-slate-100" : "border-slate-400 bg-slate-50"}` : "secondary-button relative cursor-pointer focus-within:ring-2"}
      onDragOver={cover ? (event) => { if (!event.dataTransfer.types.includes("Files")) return; event.preventDefault(); event.dataTransfer.dropEffect = busy ? "none" : "copy"; setDragging(!busy); } : undefined}
      onDragLeave={cover ? () => setDragging(false) : undefined}
      onDrop={cover ? (event) => { event.preventDefault(); setDragging(false); if (!event.currentTarget.closest("fieldset:disabled")) read(event.dataTransfer.files); } : undefined}>
      <Upload size={16} aria-hidden="true" /><b>{busy ? "Reading PDF..." : cover ? label : "Add PDF appendix"}</b>{cover && !busy && <span className="text-slate-600">or drop a one-page PDF</span>}
      <input aria-label={cover ? label : "Add PDF appendix"} className="sr-only" type="file" accept=".pdf,application/pdf" disabled={busy} onChange={(event) => { read(event.currentTarget.files); event.currentTarget.value = ""; }} />
    </label>{error && <p role="alert" className="mt-1 text-sm text-red-700">{error}</p>}
  </div>;
}

export function FirstPageBackground({ value, presets, onChange }: { value?: PageBackground; presets: { id: string; name: string; design: CoverDesign }[]; onChange: (background?: PageBackground) => void }) {
  const [selection, select] = useState("");
  const available = presets.filter(({ design }) => design.background);
  const preset = available.find(({ id }) => id === selection);
  return <section className="grid gap-3">
    <div><h3 className="font-bold">First-page background</h3><p className="text-sm text-slate-600">Use blank letterhead artwork. The quotation text goes over it; no extra page is added.</p></div>
    <PdfUpload cover label={value?.background ? "Replace background PDF" : "Upload background PDF"} onLoad={(_, background, thumbnail) => onChange({ background, thumbnail })} />
    {available.length > 0 && <div className="flex flex-wrap items-end gap-2">
      <label className="grid gap-1 text-sm font-bold">Saved backgrounds<select className="input" value={selection} onChange={(event) => select(event.target.value)}><option value="">Choose a background</option>{available.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>
      <button className="secondary-button" type="button" disabled={!preset} onClick={() => { if (preset) { onChange({ background: preset.design.background, thumbnail: preset.design.thumbnail }); select(""); } }}>Use saved background</button>
    </div>}
    {value?.background && <div className="grid justify-items-start gap-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {isQuotationImage(value.thumbnail) && <img src={value.thumbnail} alt="First-page PDF background" className="w-36 max-w-full border bg-white" />}
      <button type="button" className="secondary-button" onClick={() => onChange(undefined)}>Remove background</button>
    </div>}
  </section>;
}

export function CoverCanvas({ design, values, selected, select, update }: { design: CoverDesign; values: CoverValues; selected?: string; select?: (id: string) => void; update?: (item: CoverItem) => void }) {
  const page = useRef<HTMLDivElement>(null);
  const drag = useRef<{ item: CoverItem; x: number; y: number; width: number; height: number } | null>(null);
  return <div ref={page} className="relative mx-auto aspect-[595.28/841.89] w-full max-w-[500px] overflow-hidden border border-slate-300 bg-white shadow-sm [container-type:inline-size]" aria-label="A4 cover preview">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {isQuotationImage(design.thumbnail) && <img src={design.thumbnail} alt="" className="pointer-events-none absolute inset-0 h-full w-full" />}
    {design.items.map((raw) => {
      const item = boundCoverItem(raw); const value = coverValue(item, values); const picture = coverValueIsImage(item.field);
      const content = picture && isQuotationImage(value) ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={value} alt="" className="h-full w-full object-contain" style={{ objectPosition: `${item.align} top` }} />
      ) : <span className="block whitespace-pre-wrap break-words">{picture ? "" : value || (select ? coverLabels[item.field] : "")}</span>;
      const style = { left: pct(item.x, A4_WIDTH), top: pct(item.y, A4_HEIGHT), width: pct(item.width, A4_WIDTH), height: pct(item.height, A4_HEIGHT), color: cleanColour(item.colour), fontSize: `${item.size / A4_WIDTH * 100}cqw`, fontWeight: item.bold ? 700 : 400, lineHeight: 1.22, textAlign: item.align } as const;
      return select && update ? <button type="button" key={item.id} aria-label={coverLabels[item.field]} aria-pressed={selected === item.id} style={style}
        className={`absolute touch-none cursor-move overflow-hidden border p-0 text-start focus-visible:outline focus-visible:outline-2 ${selected === item.id ? "border-blue-700 bg-blue-50/20" : "border-dashed border-slate-400/70"}`}
        onClick={() => select(item.id)}
        onPointerDown={(event) => {
          if (event.button !== 0 || !page.current) return;
          const box = page.current.getBoundingClientRect(); select(item.id);
          drag.current = { item, x: event.clientX, y: event.clientY, width: box.width, height: box.height };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => { const start = drag.current; if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const move = (value: number) => Math.round(value / 2) * 2;
          update(boundCoverItem({ ...start.item, x: move(start.item.x + (event.clientX - start.x) / start.width * A4_WIDTH), y: move(start.item.y + (event.clientY - start.y) / start.height * A4_HEIGHT) }));
        }}
        onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={(event) => { const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]; if (!direction) return; event.preventDefault(); const step = event.shiftKey ? 10 : 2; update(boundCoverItem({ ...item, x: item.x + direction[0] * step, y: item.y + direction[1] * step })); }}
      >{content}{picture && !value && <span className="text-[11px]">{coverLabels[item.field]}</span>}</button> : <div key={item.id} className="absolute overflow-hidden" style={style}>{content}</div>;
    })}
  </div>;
}

export function CoverDesigner({ design, values = coverSample, onChange, presets = [] }: { design: CoverDesign; values?: CoverValues; onChange: (design: CoverDesign) => void; presets?: Array<{ id: string; name: string; design: CoverDesign }> }) {
  const [id, select] = useState("");
  const [field, setField] = useState<CoverField>("title");
  const [presetId, setPresetId] = useState("");
  const [backgroundOnly, setBackgroundOnly] = useState(false);
  const item = design.items.find((box) => box.id === id);
  const preset = presets.find((entry) => entry.id === presetId);
  const overlaps = duplicateCoverItems(design);
  const update = (value: CoverItem) => onChange({ ...design, items: design.items.map((item) => item.id === value.id ? boundCoverItem(value) : item) });
  return <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(245px,1fr)]">
    <CoverCanvas design={design} values={values} selected={id} select={select} update={update} />
    <div className="grid min-w-0 gap-4">
      <div className="flex flex-wrap gap-2"><PdfUpload cover onLoad={(_file, background, thumbnail) => onChange({ ...design, background, thumbnail })} />
        {design.background && <button className="secondary-button" onClick={() => onChange({ ...design, background: undefined, thumbnail: undefined })}>Remove background</button>}</div>
      {presets.length > 0 && <div className="grid gap-2"><label className="grid gap-1 text-sm font-bold">Saved cover<select className="input min-w-0" value={presetId} onChange={(e) => setPresetId(e.target.value)}><option value="">Select cover</option>{presets.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={backgroundOnly} onChange={(e) => setBackgroundOnly(e.target.checked)} />Background only</label>
        <button className="secondary-button justify-self-start" disabled={!preset} onClick={() => { if (!preset) return; onChange(backgroundOnly ? { ...design, background: preset.design.background, thumbnail: preset.design.thumbnail } : preset.design); select(""); }}>Apply saved cover</button></div>}
      <div className="flex flex-wrap items-end gap-2"><label className="grid min-w-0 flex-1 gap-1 text-sm font-bold">Add cover field<select className="input min-w-0" value={field} onChange={(e) => setField(e.target.value as CoverField)}>{Object.entries(coverLabels).map(([field, label]) => <option key={field} value={field}>{label}</option>)}</select></label>
        <button className="secondary-button" disabled={design.items.length >= MAX_COVER_FIELDS} onClick={() => { const next = coverItem(field, crypto.randomUUID()); onChange({ ...design, items: [...design.items, next] }); select(next.id); }}><Plus size={16} />Add</button></div>
      <label className="grid gap-1 text-sm font-bold">Selected field<select className="input" value={id} onChange={(e) => select(e.target.value)}><option value="">Select on page</option>{design.items.map((box, index) => <option key={box.id} value={box.id}>{index + 1}. {coverLabels[box.field]}</option>)}</select></label>
      {item && <div className="grid gap-2 border-t pt-3">
        <div className="grid grid-cols-2 gap-2">{(["x", "y", "width", "height"] as const).map((key) => <QuoteField key={key} label={({ x: "Left", y: "Top", width: "Width", height: "Height" })[key]} type="number" value={String(Math.round(item[key]))} onChange={(value) => update({ ...item, [key]: Number(value) })} />)}</div>
        {!coverValueIsImage(item.field) && <div className="grid grid-cols-2 gap-2"><QuoteField label="Text size" type="number" value={String(item.size)} onChange={(value) => update({ ...item, size: Number(value) })} /><label className="grid gap-1 text-sm font-bold">Text colour<input type="color" className="input h-11 w-full" value={cleanColour(item.colour)} onChange={(e) => update({ ...item, colour: e.target.value })} /></label></div>}
        <label className="grid gap-1 text-sm font-bold">Alignment<select className="input" value={item.align} onChange={(e) => update({ ...item, align: e.target.value as CoverItem["align"] })}><option>left</option><option>center</option><option>right</option></select></label>
        {!coverValueIsImage(item.field) && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={item.bold} onChange={(e) => update({ ...item, bold: e.target.checked })} />Bold</label>}
        {item.field === "text" && <QuoteField label="Cover text" value={item.text ?? ""} onChange={(text) => update({ ...item, text })} multiline />}
        {item.field === "image" && <ImageSlot label={item.image ? "Replace image" : "Add image"} onChange={(image) => update({ ...item, image })} />}
        <button className="secondary-button justify-self-start" onClick={() => { onChange({ ...design, items: design.items.filter((box) => box.id !== id) }); select(""); }}><Trash2 size={16} />Remove field</button>
      </div>}
      {overlaps.length > 0 && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">Overlapping fields: {overlaps.join(", ")}</p>}
      <button className="secondary-button justify-self-start" onClick={() => { onChange({ ...design, items: standardCover.items }); select(""); }}><RotateCcw size={16} />Reset field layout</button>
    </div>
  </div>;
}

export function PdfAppendices({ items, change }: { items: PdfAppendix[]; change: (items: PdfAppendix[]) => void }) {
  return <div className="grid gap-2"><h3 className="font-bold">PDF appendices</h3>{items.map((item, index) => <div key={item.id} className="flex flex-wrap items-end gap-2"><div className="min-w-0 flex-1"><QuoteField label={`Appendix ${index + 1} title`} value={item.title} onChange={(title) => change(items.map((entry) => entry.id === item.id ? { ...entry, title } : entry))} /></div><button className="secondary-button" onClick={() => change(items.filter((entry) => entry.id !== item.id))}>Remove</button></div>)}
    {items.length < 8 && <PdfUpload cover={false} onLoad={(file, pdf) => change([...items, { id: crypto.randomUUID(), title: file.name.replace(/\.pdf$/i, ""), pdf }])} />}
  </div>;
}
