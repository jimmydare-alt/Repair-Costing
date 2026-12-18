"use client";

import { cleanColour, isQuotationImage, quotationCoverValues, quotationDocument, type Draft } from "@/lib/quotations/model";
import { CoverCanvas } from "./CoverDesigner";
import { faceFooter, faceLetterhead, faceLetterheadPreview } from "@/lib/quotations/branding";

export function QuotationPreview({ draft }: { draft: Draft }) {
  const colour = cleanColour(draft.brand.colour);
  const letter = Boolean(draft.surveyLetter);
  const background = draft.firstPageBackground?.thumbnail;
  const backgroundImage = isQuotationImage(background) || background === faceLetterheadPreview ? background : undefined;
  const logo = isQuotationImage(draft.brand.logo) || draft.brand.logo === faceLetterhead ? draft.brand.logo : undefined;
  const footer = isQuotationImage(draft.brand.footerImage) || draft.brand.footerImage === faceFooter ? draft.brand.footerImage : undefined;
  const blocks = quotationDocument(draft);
  const pageBreak = letter ? blocks.findIndex(({ kind }) => kind === "page") : -1;
  const renderBlocks = (entries: typeof blocks) => entries.map((block, index) => {
    // eslint-disable-next-line @next/next/no-img-element
    if ("url" in block) return <img key={index} src={block.url} alt="Work illustration" className="mb-4 max-h-64 max-w-full object-contain" />;
    if (block.kind === "side-by-side") return <div key={index} className="mb-4 grid gap-3 sm:grid-cols-2"><p className="whitespace-pre-wrap text-sm leading-6">{block.text}</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={block.picture} alt="Work illustration" className="max-h-64 max-w-full object-contain" /></div>;
    if ("label" in block) return <div key={index} className="flex flex-wrap justify-between gap-x-4 border-b border-slate-200 py-2 text-sm"><span>{block.label}</span><b>{block.text}</b></div>;
    if (block.kind === "text") return <p key={index} className="mb-4 whitespace-pre-wrap text-sm leading-relaxed">{block.text}</p>;
    return <h4 key={index} className={letter ? "mb-2 mt-4 text-sm font-bold text-slate-900 underline" : `mb-2 mt-5 font-bold ${block.kind === "page" ? "border-t border-slate-200 pt-4 text-xl" : ""}`} style={letter ? undefined : { color: colour }}>{block.text}</h4>;
  });
  if (letter || backgroundImage) return <div aria-label="Client quotation preview" className="mx-auto grid w-full min-w-0 max-w-3xl gap-4 break-words">
    <article className="overflow-hidden border border-slate-200 bg-white shadow-sm">
      {backgroundImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={backgroundImage} alt={draft.brand.name} className="block h-auto max-h-28 w-full object-cover object-top" />
      ) : <header className="px-5 pt-6 sm:px-12">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {logo ? <img src={logo} className="max-h-20 max-w-full object-contain" alt={draft.brand.name} /> : <b>{draft.brand.name}</b>}
      </header>}
      <div className="px-5 py-5 sm:px-12 sm:py-7">{!letter && <h3 className="mb-5 text-2xl font-bold">{draft.title}</h3>}{renderBlocks(pageBreak < 0 ? blocks : blocks.slice(0, pageBreak))}</div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {backgroundImage ? <img src={backgroundImage} alt="" className="block h-20 w-full object-cover object-bottom sm:h-32" /> : footer ? <img src={footer} alt="" className="mx-auto w-full max-w-[96%]" /> : null}
    </article>
    {pageBreak >= 0 && <article className="border border-slate-200 bg-white px-5 py-7 shadow-sm sm:px-12">{renderBlocks(blocks.slice(pageBreak))}</article>}
  </div>;
  return <div className="grid min-w-0 gap-4">{draft.cover && <CoverCanvas design={draft.cover} values={quotationCoverValues(draft)} />}<article aria-label="Client quotation preview" className="mx-auto w-full max-w-3xl break-words border border-slate-200 bg-white px-5 py-7 shadow-sm sm:px-12 sm:py-10">
    <header className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b-2 pb-4" style={{ borderColor: colour }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {isQuotationImage(draft.brand.logo) && <img src={draft.brand.logo} alt="" className="max-h-12 max-w-36 object-contain" />}
      <b>{draft.brand.name}</b>
    </header>
    <h3 className="mb-5 text-2xl font-bold" style={{ color: colour }}>{draft.title}</h3>
    {renderBlocks(blocks)}
    {Boolean(draft.appendices?.length) && <div className="mt-4 border-t pt-3"><h4 className="font-bold">Attached PDF pages</h4>{draft.appendices?.map(({ id, title }) => <p key={id} className="text-sm">{title}</p>)}</div>}
  </article></div>;
}
