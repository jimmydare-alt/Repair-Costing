import type { Company, CurrencyCode } from "../company";
import type { CostingModule, ProjectRecord } from "../types";
import { assembleQuotationSections, type QuotationSection, type QuotationTrigger } from "./assembly";
import { quotationPriceSnapshot, quotationTriggers } from "./project";

export type Layout = "letter" | "proposal";
export type PriceDisplay = "total" | "breakdown" | "both";
export type Placement = "body" | "appendix" | "cover";
export type Entry<T> = { id: string; name: string; content: T };
export type Template = {
  applicability: CostingModule | "all";
  layout: Layout;
  includeLibrary: boolean;
  sections: QuotationSection[];
  prompts: Array<{ id: string; label: string; required: boolean }>;
  archived?: boolean;
};
export type LibraryEntry = { section: QuotationSection; archived?: boolean };
export type Draft = {
  layout: Layout;
  title: string;
  contact: string;
  clientAddress: string;
  date: string;
  brand: { name: string; colour: string; logo: string };
  source: { id: string; reference: string; revision: string; revisionId?: string; client: string; location: string };
  templateName: string;
  price: ReturnType<typeof quotationPriceSnapshot>;
  priceDisplay: PriceDisplay;
  showRates: boolean;
  sections: QuotationSection[];
  originals: QuotationSection[];
  missing: QuotationTrigger[];
  fields: Array<{ id: string; label: string; required: boolean; value: string }>;
};
export type SavedQuotation = { id: string; content: Draft; issued_at: string | null; updated_at: string };

export const MAX_IMAGE_BYTES = 400_000;
export const MAX_CONTENT_BYTES = 3_900_000;
export const MAX_SECTIONS = 65;
export const MAX_SECTION_IMAGES = 6;
const imagePattern = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;
export const isQuotationImage = (value: unknown): value is string =>
  typeof value === "string" && value.length < Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 30 && imagePattern.test(value);

export function newQuotationSection(title = "", body = "", placement: Placement = "body"): QuotationSection {
  return { id: crypto.randomUUID(), title, body, images: [], placement };
}

export const starterTemplates: Entry<Template>[] = [
  { id: "survey-letter", name: "Survey quotation", content: { applicability: "survey", layout: "letter", includeLibrary: true, sections: [
    { id: "survey-intro", title: "Survey scope", body: "Thank you for your enquiry. This quotation sets out the proposed survey and reporting for the site listed above.", images: [], placement: "body" },
    { id: "survey-terms", title: "Terms and conditions", body: "", images: [], placement: "appendix" }
  ], prompts: [{ id: "access", label: "Access and visit assumptions", required: false }] } },
  { id: "remedial-proposal", name: "Remedial works proposal", content: { applicability: "remedial", layout: "proposal", includeLibrary: true, sections: [
    { id: "rem-cover", title: "Cover image", body: "", images: [], placement: "cover" },
    { id: "rem-scope", title: "Client requirements", body: "", images: [], placement: "body" },
    { id: "rem-terms", title: "Terms and conditions", body: "", images: [], placement: "appendix" }
  ], prompts: [{ id: "visit", label: "Site visit and observations", required: false }, { id: "exclusions", label: "Assumptions and exclusions", required: false }] } },
  { id: "qa-proposal", name: "QA and design review proposal", content: { applicability: "qa", layout: "proposal", includeLibrary: true, sections: [], prompts: [] } }
];

export function quotationDraft(project: ProjectRecord, company: Company, logo: string, template: Entry<Template>, library: QuotationSection[]): Draft {
  const { inputs } = project;
  const assembled = assembleQuotationSections(template.content.sections, template.content.includeLibrary ? library : [], quotationTriggers(project));
  if (!template.content.includeLibrary) assembled.missing = [];
  const sections = assembled.sections.map((section) => {
    const trigger = section.trigger;
    if (!trigger || inputs.pricingMode !== "selectable") return section;
    const packages = inputs.workPackages.filter((item) => trigger.kind === "service" ? item.service === trigger.key
      : trigger.kind === "repair" && item.service === "Repairs" && item.repairs?.repairLines.some((line) => line.repairTypeCode === trigger.key));
    return packages.length === 1 ? { ...section, packageId: packages[0].id } : section;
  });
  const price = quotationPriceSnapshot(project);
  return {
    layout: template.content.layout, title: template.name, contact: "", clientAddress: "",
    date: new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10),
    brand: { name: company.name, colour: company.branding.primaryColour, logo },
    source: { id: project.id, reference: inputs.projectReference, revision: inputs.revision, revisionId: project.revisions?.at(-1)?.id, client: inputs.client, location: inputs.location },
    templateName: template.name, price, priceDisplay: price.options.length ? "both" : "total", showRates: true,
    sections, originals: sections, missing: assembled.missing,
    fields: template.content.prompts.map((prompt) => ({ ...prompt, value: "" }))
  };
}

export const cleanColour = (value: string) => /^#[0-9a-f]{6}$/i.test(value) ? value : "#b91c1c";
export function quoteMoney(value: number, currency: CurrencyCode) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(value);
}

export type DocumentBlock =
  | { kind: "heading" | "text" | "page"; text: string }
  | { kind: "image"; url: string }
  | { kind: "price"; label: string; text: string };

export function quotationDocument(draft: Draft): DocumentBlock[] {
  const blocks: DocumentBlock[] = [];
  const text = (value: string) => { if (value.trim()) blocks.push({ kind: "text", text: value }); };
  const heading = (value: string) => blocks.push({ kind: "heading", text: value });
  const addSection = (section: QuotationSection, showHeading = true) => {
    if (!section.body.trim() && !section.images.some(isQuotationImage)) return;
    if (showHeading) heading(section.title);
    text(section.body);
    for (const url of section.images.filter(isQuotationImage)) blocks.push({ kind: "image", url });
  };
  text([draft.date, draft.contact ? `For the attention of ${draft.contact}` : "", draft.source.client, draft.clientAddress, draft.source.location, `Reference: ${draft.source.reference}`].filter(Boolean).join("\n"));
  const cover = draft.sections.filter((section) => section.placement === "cover");
  cover.forEach((section) => addSection(section, false));
  if (draft.layout === "proposal") blocks.push({ kind: "page", text: "Proposal details" });
  const body = draft.sections.filter((section) => section.placement === "body");
  const ungrouped = body.filter((section) => !draft.price.options.some((option) => option.id === section.packageId));
  ungrouped.forEach((section) => addSection(section));
  for (const option of draft.price.options) {
    const sections = body.filter((section) => section.packageId === option.id && (section.body.trim() || section.images.length));
    if (sections.length) {
      heading([option.code, option.name].filter(Boolean).join(". "));
      sections.forEach((section) => addSection(section));
    }
  }
  for (const field of draft.fields.filter((item) => item.value.trim())) { heading(field.label); text(field.value); }
  heading("Pricing");
  const price = (label: string, amount: number) => blocks.push({ kind: "price", label, text: quoteMoney(amount, draft.price.currency) });
  if (draft.priceDisplay !== "total") {
    for (const option of draft.price.options) price([option.code, option.name].filter(Boolean).join(". "), option.proposalTotal);
    if (draft.price.shared !== 0) price("Shared project costs (charged once)", draft.price.shared);
  }
  if (draft.priceDisplay !== "breakdown" || !draft.price.options.length) price(draft.price.options.length > 0 ? "Total for all listed works" : "Total proposal price", draft.price.total);
  if (draft.showRates) for (const rate of draft.price.rates) {
    heading(rate.name);
    price("Productive day rate", rate.daily);
    price("Mobilisation", rate.mobilisation);
    if (rate.standDown > 0) price("Stand-down day rate", rate.standDown);
  }
  const appendix = draft.sections.filter((section) => section.placement === "appendix" && (section.body.trim() || section.images.length));
  if (appendix.length) {
    blocks.push({ kind: "page", text: "Appendices" });
    for (const section of appendix) {
      const option = draft.price.options.find((item) => item.id === section.packageId);
      addSection(option ? { ...section, title: `${option.name}: ${section.title}` } : section);
    }
  }
  return blocks;
}

export function validateQuotation(draft: Draft) {
  if (!draft.title.trim()) return "Enter a quotation title.";
  if (draft.fields.some((item) => item.required && !item.value.trim())) return "Complete the required quotation fields.";
  if (draft.sections.some((section) => (section.body.trim() || section.images.length) && !section.title.trim())) return "Give each included section a heading.";
  if (!draft.sections.some((section) => section.placement === "body" && section.body.trim())) return "Add a description of the proposed work.";
  return "";
}
