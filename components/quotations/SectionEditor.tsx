"use client";

import { useId, useState } from "react";
import { ArrowDown, ArrowUp, ImagePlus, Pencil, RotateCcw, Trash2 } from "lucide-react";
import type { QuotationSection } from "@/lib/quotations/assembly";
import { isQuotationImage, MAX_SECTION_IMAGES } from "@/lib/quotations/model";
import { quotationImage } from "./images";

export function ImageSlot({ label, onChange, disabled }: { label: string; onChange: (image: string) => void; disabled?: boolean }) {
  const id = useId();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return <div className="min-w-0"><label htmlFor={id} className={`secondary-button relative cursor-pointer focus-within:ring-2 focus-within:ring-[var(--brand-primary)] ${busy || disabled ? "pointer-events-none opacity-60" : ""}`}><ImagePlus size={16} />{busy ? "Preparing image..." : label}<input className="sr-only left-0 top-0" id={id} type="file" accept="image/png,image/jpeg,image/webp" disabled={busy || disabled} onChange={async (event) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setError(""); setBusy(true);
    try { onChange(await quotationImage(file)); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not read the image."); }
    finally { setBusy(false); }
  }} /></label>{error && <p role="alert" className="mt-1 text-sm text-red-700">{error}</p>}</div>;
}

export function QuoteField({ label, value, onChange, multiline = false, type = "text", required = false }: { label: string; value: string; onChange: (value: string) => void; multiline?: boolean; type?: string; required?: boolean }) {
  return <label className="grid min-w-0 gap-1 text-sm font-bold">{label}{multiline
    ? <textarea className="input min-h-28 w-full font-normal" value={value} maxLength={14_000} required={required} onChange={(event) => onChange(event.target.value)} />
    : <input className="input w-full min-w-0 font-normal" type={type} required={required} value={value} maxLength={260} onChange={(event) => onChange(event.target.value)} />}</label>;
}

export function SectionEditor({ section, change, hidePlacement, options = [] }: { section: QuotationSection; change: (next: QuotationSection) => void; hidePlacement?: boolean; options?: Array<{ id: string; name: string }> }) {
  return <div className="grid gap-4">
    <QuoteField label="Section heading" value={section.title} onChange={(title) => change({ ...section, title })} />
    <div className="grid gap-3 sm:grid-cols-2">
      {!hidePlacement && <label className="grid gap-1 text-sm font-bold">Document placement<select className="input" value={section.placement} onChange={(event) => change({ ...section, placement: event.target.value as QuotationSection["placement"] })}><option value="body">Main proposal</option><option value="appendix">Appendix</option><option value="cover">Cover</option></select></label>}
      {options.length > 1 && <label className="grid gap-1 text-sm font-bold">Quote option<select className="input" value={section.packageId ?? ""} onChange={(event) => change({ ...section, packageId: event.target.value || undefined })}><option value="">All works</option>{options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}</select></label>}
    </div>
    <QuoteField label="Description" value={section.body} multiline onChange={(body) => change({ ...section, body })} />
    {section.images.length > 0 && <label className="grid gap-1 text-sm font-bold">Image layout<select className="input" value={section.layout ?? "stacked"} onChange={(event) => change({ ...section, layout: event.target.value as QuotationSection["layout"] })}><option value="stacked">Text, then full-width image</option><option value="side-by-side">Text beside image</option><option value="image-first">Full-width image, then text</option></select></label>}
    <div className="grid gap-3 sm:grid-cols-2">{section.images.map((image, index) => <div key={index} className="grid min-w-0 gap-2 rounded-lg border p-2">
      {/* Inline images are validated uploads, not remote requests. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {isQuotationImage(image) && <img className="h-28 w-full object-contain" src={image} alt={`${section.title || "Section"} image ${index + 1}`} />}
      <div className="flex flex-wrap gap-2"><ImageSlot label="Replace" onChange={(value) => change({ ...section, images: section.images.map((original, i) => i === index ? value : original) })} /><button type="button" className="secondary-button" aria-label={`Remove image ${index + 1}`} onClick={() => change({ ...section, images: section.images.filter((_, i) => i !== index) })}><Trash2 size={16} /></button></div>
    </div>)}</div>
    {section.images.length < MAX_SECTION_IMAGES && <ImageSlot label="Add image" onChange={(image) => change({ ...section, images: [...section.images, image] })} />}
  </div>;
}

export function SectionList({ sections, selected, select, change, restore, add, originals = [] }: { sections: QuotationSection[]; selected: string; select: (id: string) => void; change: (sections: QuotationSection[]) => void; restore?: (section: QuotationSection) => void; add: () => void; originals?: QuotationSection[] }) {
  const removed = originals.filter((section) => !sections.some(({ id }) => id === section.id));
  function move(index: number, direction: number) {
    const next = [...sections];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    change(next);
  }
  return <div className="grid content-start gap-2">
    {sections.map((section, index) => <div key={section.id} className={`flex min-w-0 flex-wrap items-center gap-1 rounded-lg border p-2 ${selected === section.id ? "border-[var(--brand-primary)] bg-slate-50" : "border-slate-200"}`}>
      <button type="button" aria-pressed={selected === section.id} className="flex min-h-10 min-w-0 flex-1 items-center gap-2 px-2 text-left" onClick={() => select(section.id)}><Pencil size={15} className="shrink-0" /><span className="min-w-0 break-words"><b>{section.title || "Untitled section"}</b><small className="block capitalize text-slate-600">{section.trigger ? `From costing: ${section.trigger.key}` : section.placement}</small></span></button>
      <button type="button" className="secondary-button !px-2" title="Move up" aria-label={`Move ${section.title} up`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={15} /></button>
      <button type="button" className="secondary-button !px-2" title="Move down" aria-label={`Move ${section.title} down`} disabled={index === sections.length - 1} onClick={() => move(index, 1)}><ArrowDown size={15} /></button>
      <button type="button" className="secondary-button !px-2" title="Remove section" aria-label={`Remove ${section.title}`} onClick={() => change(sections.filter(({ id }) => id !== section.id))}><Trash2 size={15} /></button>
    </div>)}
    <button type="button" className="secondary-button justify-self-start" onClick={add}>Add section</button>
    {restore && removed.map((section) => <button key={section.id} type="button" className="secondary-button justify-self-start" onClick={() => restore(section)}><RotateCcw size={15} />Restore {section.title}</button>)}
  </div>;
}
