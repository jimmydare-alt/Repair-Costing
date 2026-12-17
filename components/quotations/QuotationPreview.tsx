"use client";

import { cleanColour, isQuotationImage, quotationDocument, type Draft } from "@/lib/quotations/model";

export function QuotationPreview({ draft }: { draft: Draft }) {
  const colour = cleanColour(draft.brand.colour);
  return <article aria-label="Client quotation preview" className="mx-auto w-full max-w-3xl break-words border border-slate-200 bg-white px-5 py-7 shadow-sm sm:px-12 sm:py-10">
    <header className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b-2 pb-4" style={{ borderColor: colour }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {isQuotationImage(draft.brand.logo) && <img src={draft.brand.logo} alt="" className="max-h-12 max-w-36 object-contain" />}
      <b>{draft.brand.name}</b>
    </header>
    <h3 className="mb-5 text-2xl font-bold" style={{ color: colour }}>{draft.title}</h3>
    {quotationDocument(draft).map((block, index) => {
      // eslint-disable-next-line @next/next/no-img-element
      if ("url" in block) return <img key={index} src={block.url} alt="Work illustration" className="mb-4 max-h-64 max-w-full object-contain" />;
      if ("label" in block) return <div key={index} className="flex flex-wrap justify-between gap-x-4 border-b border-slate-200 py-2 text-sm"><span>{block.label}</span><b>{block.text}</b></div>;
      if (block.kind === "text") return <p key={index} className="mb-4 whitespace-pre-wrap text-sm leading-6">{block.text}</p>;
      return <h4 key={index} className={`mb-2 mt-5 font-bold ${block.kind === "page" ? "border-t border-slate-200 pt-4 text-xl" : ""}`} style={{ color: colour }}>{block.text}</h4>;
    })}
  </article>;
}
