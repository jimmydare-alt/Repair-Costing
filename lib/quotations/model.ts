import type { Company, CurrencyCode } from "../company";
import type { CostingModule, ProjectRecord } from "../types";
import { assembleQuotationSections, type QuotationSection, type QuotationTrigger } from "./assembly";
import { quotationPriceSnapshot, quotationScopeQuantities, quotationTriggers, type ScopeQuantity } from "./project";
import { standardCover, type CoverDesign, type CoverValues, type PageBackground, type PdfAppendix } from "./cover";
import { defaultQuotationBrand, quotationBrandGroup, type QuotationBrand, type QuotationBrandProfile } from "./branding";
import { isAutoStoreLetter, oldSurveyPrompts, surveyLetterFacts, surveyOpening, type SurveyLetterFacts } from "./surveyLetter";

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
  deleted?: boolean;
  unpublished?: boolean;
  cover?: CoverDesign;
  firstPageBackground?: PageBackground | null;
  coverPreset?: boolean;
  brandProfile?: QuotationBrandProfile;
  letterStyle?: "survey";
  match?: QuotationTrigger[];
  contentsPage?: boolean;
  appendices?: PdfAppendix[];
};
export type LibraryEntry = { section: QuotationSection; archived?: boolean; coverPreset?: CoverDesign };
export type Draft = {
  layout: Layout;
  title: string;
  contact: string;
  clientAddress: string;
  date: string;
  brand: QuotationBrand;
  source: { id: string; reference: string; revision: string; revisionId?: string; client: string; location: string };
  templateName: string;
  price: ReturnType<typeof quotationPriceSnapshot>;
  priceDisplay: PriceDisplay;
  showRates: boolean;
  sections: QuotationSection[];
  originals: QuotationSection[];
  missing: QuotationTrigger[];
  fields: Array<{ id: string; label: string; required: boolean; value: string }>;
  cover?: CoverDesign;
  firstPageBackground?: PageBackground | null;
  contentsPage?: boolean;
  appendices?: PdfAppendix[];
  issuedPdf?: string;
  scopeQuantities?: ScopeQuantity[];
  showScopeQuantities?: boolean;
  packageLabels?: Record<string, string>;
  packagePresentation?: "options" | "phases";
  selectedWork?: QuotationTrigger[];
  surveyLetter?: SurveyLetterFacts;
};
export type SavedQuotation = { id: string; content: Draft; issued_at: string | null; updated_at: string };

export const MAX_IMAGE_BYTES = 400_000;
export const MAX_CONTENT_BYTES = 3_900_000;
export const MAX_ISSUED_PDF_BYTES = 4_000_000;
export const MAX_SECTIONS = 65;
export const MAX_SECTION_IMAGES = 6;
const imagePattern = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;
export const isQuotationImage = (value: unknown): value is string =>
  typeof value === "string" && value.length < Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 30 && imagePattern.test(value);

export function newQuotationSection(title = "", body = "", placement: Placement = "body"): QuotationSection {
  return { id: crypto.randomUUID(), title, body, images: [], placement };
}

export const starterTemplates: Entry<Template>[] = [
  { id: "survey-letter", name: "Survey quotation", content: { applicability: "survey", layout: "letter", letterStyle: "survey", includeLibrary: true, sections: [
    { id: "survey-terms", title: "Terms and conditions", body: "", images: [], placement: "appendix" }
  ], prompts: [] } },
  { id: "remedial-proposal", name: "Remedial works proposal", content: { applicability: "remedial", layout: "proposal", includeLibrary: true, sections: [
    { id: "rem-cover", title: "Cover image", body: "", images: [], placement: "cover" },
    { id: "rem-scope", title: "Client requirements", body: "", images: [], placement: "body" },
    { id: "rem-terms", title: "Terms and conditions", body: "", images: [], placement: "appendix" }
  ], prompts: [{ id: "visit", label: "Site visit and observations", required: false }, { id: "exclusions", label: "Assumptions and exclusions", required: false }] } },
  { id: "qa-proposal", name: "QA and design review proposal", content: { applicability: "qa", layout: "proposal", includeLibrary: true, sections: [], prompts: [] } }
];

function templateRules({ name, content }: Entry<Template>): QuotationTrigger[] {
  return content.match ?? (content.applicability === "survey" && isAutoStoreLetter(name) ? [{ kind: "survey", key: "AutoStore" }] : []);
}

export function matchingTemplates(templates: Entry<Template>[], project: ProjectRecord) {
  const moduleKey = project.inputs.costingModule ?? "remedial";
  const triggers = quotationTriggers(project);
  const candidates = templates.filter(({ content }) => !content.archived && !content.deleted && !content.unpublished && !content.coverPreset && !content.brandProfile &&
    (content.applicability === moduleKey || content.applicability === "all"));
  const score = (template: Entry<Template>) => {
    const { content } = template;
    const rules = templateRules(template);
    if (rules.some((rule) => !triggers.some((item) => item.kind === rule.kind && item.key === rule.key))) return -1;
    return (content.applicability === moduleKey ? 2 : 1) + rules.reduce((sum, rule) => sum + (rule.kind === "service" ? 5 : 10), 0);
  };
  return [...candidates].sort((a, b) => score(b) - score(a));
}

export function recommendedTemplate(templates: Entry<Template>[], project: ProjectRecord) {
  const triggers = quotationTriggers(project);
  return matchingTemplates(templates, project).find((template) => templateRules(template).every((rule) =>
    triggers.some((item) => item.kind === rule.kind && item.key === rule.key)));
}

export function mergeQuotationCosting(previous: Draft, latest: Draft): Draft {
  const key = (section: QuotationSection) => section.trigger
    ? JSON.stringify([section.id, section.trigger.kind, section.trigger.key]) : section.id;
  const latestByKey = new Map(latest.sections.map((section) => [key(section), section]));
  const kindAndKey = (trigger: QuotationTrigger) => JSON.stringify([trigger.kind, trigger.key]);
  const active = new Set((latest.selectedWork ?? [...latest.sections.flatMap(({ trigger }) => trigger ? [trigger] : []), ...latest.missing]).map(kindAndKey));
  const equivalent = (a: QuotationSection, b: QuotationSection) => a.placement === b.placement && a.trigger && b.trigger && kindAndKey(a.trigger) === kindAndKey(b.trigger);
  const originalKeys = new Set(previous.originals.map(key));
  const sections = previous.sections.flatMap<QuotationSection>((section) => {
    const updated = latestByKey.get(key(section)) ?? latest.sections.find((candidate) => equivalent(candidate, section));
    if (section.trigger && !active.has(kindAndKey(section.trigger))) return [];
    return [{ ...section, packageId: updated?.packageId ?? (latest.price.options.some((option) => option.id === section.packageId) ? section.packageId : undefined) }];
  });
  const additions = latest.sections.filter((section) => section.trigger && !originalKeys.has(key(section)) &&
    !previous.originals.some((item) => equivalent(item, section) && !latestByKey.has(key(item))) &&
    !sections.some((item) => key(item) === key(section)));
  sections.push(...additions);
  return { ...previous, source: latest.source, price: latest.price, missing: latest.missing, sections, issuedPdf: undefined,
    scopeQuantities: latest.scopeQuantities, selectedWork: latest.selectedWork, surveyLetter: previous.surveyLetter ? latest.surveyLetter : undefined,
    originals: [...previous.originals.filter((section) => !section.trigger || active.has(kindAndKey(section.trigger))), ...additions] };
}

export function defaultQuotationTitle(project: ProjectRecord, fallback: string) {
  const triggers = quotationTriggers(project);
  const survey = triggers.find(({ kind }) => kind === "survey");
  if (project.inputs.costingModule === "survey" && survey) return `${survey.key === "Level Survey Only" ? "Level" : survey.key} Survey Proposal`;
  const services = triggers.filter(({ kind }) => kind === "service");
  if (services.length === 1) {
    const repairs = triggers.filter(({ kind }) => kind === "repair");
    if (services[0].key === "Repairs" && repairs.length && repairs.every(({ key }) => /^type 3/i.test(key))) return "Joint Repair Proposal";
    return ({ Repairs: "Floor Repair Proposal", Grinding: "Corrective Grinding Proposal", Screeding: "Screed Overlay Proposal" } as Record<string, string>)[services[0].key] ?? fallback;
  }
  return fallback;
}

export function quotationDraft(project: ProjectRecord, company: Company, logo: string, template: Entry<Template>, library: QuotationSection[], identity?: QuotationBrand): Draft {
  const { inputs } = project;
  const selectedWork = quotationTriggers(project);
  const assembled = assembleQuotationSections(template.content.sections, template.content.includeLibrary ? library : [], selectedWork);
  if (!template.content.includeLibrary) assembled.missing = [];
  const sections = assembled.sections.map((original) => {
    let section = original;
    if (inputs.costingModule === "survey" && isAutoStoreLetter(template.name) && section.title === "Survey scope and acceptance limits") {
      const standardOpening = "Further to your request, please find our quotation for carrying out a survey of the agreed AutoStore floor area and checking it for compliance with the following limits.";
      section = { ...section, title: "Acceptance limits", body: section.body.startsWith(standardOpening) ? section.body.slice(standardOpening.length).trimStart() : section.body };
    }
    const trigger = section.trigger;
    if (!trigger || inputs.pricingMode !== "selectable") return section;
    const packages = inputs.workPackages.filter((item) => trigger.kind === "service" ? item.service === trigger.key
      : trigger.kind === "repair" && item.service === "Repairs" && item.repairs?.repairLines.some((line) => line.repairTypeCode === trigger.key));
    return packages.length === 1 ? { ...section, packageId: packages[0].id } : section;
  });
  const price = quotationPriceSnapshot(project);
  const surveyLetter = template.content.layout === "letter" && (template.content.letterStyle === "survey" || isAutoStoreLetter(template.name)) ? surveyLetterFacts(project) : undefined;
  const defaultBrand = defaultQuotationBrand(company, quotationBrandGroup(inputs.costingModule));
  const brand = identity ?? (defaultBrand.useCompanyIdentity ? { name: defaultBrand.name, colour: defaultBrand.colour, logo } : defaultBrand);
  return {
    layout: template.content.layout, title: defaultQuotationTitle(project, template.name), contact: "", clientAddress: "",
    date: new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10),
    brand,
    source: { id: project.id, reference: inputs.projectReference, revision: inputs.revision, revisionId: project.revisions?.at(-1)?.id, client: inputs.client, location: inputs.location },
    templateName: template.name, price, priceDisplay: price.options.length ? "both" : "total", showRates: true,
    sections, originals: sections, missing: assembled.missing,
    fields: template.content.prompts.filter(({ label }) => !surveyLetter || !oldSurveyPrompts.has(label.trim().toLowerCase())).map((prompt) => ({ ...prompt, value: "" })),
    cover: template.content.layout === "proposal" ? template.content.cover ?? standardCover : undefined,
    firstPageBackground: template.content.layout === "letter" ? template.content.firstPageBackground : undefined,
    contentsPage: template.content.layout === "proposal" ? template.content.contentsPage ?? true : false,
    appendices: template.content.appendices ?? [],
    scopeQuantities: quotationScopeQuantities(project), showScopeQuantities: true, selectedWork, surveyLetter
  };
}

export const cleanColour = (value: string) => /^#[0-9a-f]{6}$/i.test(value) ? value : "#b91c1c";
export function quotationDate(value: string) {
  const date = new Date(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" }).format(date) : value;
}
export function quoteMoney(value: number, currency: CurrencyCode) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(value);
}

export type DocumentBlock =
  | { kind: "heading" | "text" | "page"; text: string }
  | { kind: "image"; url: string }
  | { kind: "price"; label: string; text: string }
  | { kind: "side-by-side"; text: string; picture: string };

export function quotationCoverValues(draft: Draft): CoverValues {
  return {
    title: draft.title, client: draft.source.client, address: draft.source.location || draft.clientAddress, reference: `Reference: ${draft.source.reference}`,
    revision: `Costing revision: ${draft.source.revision}`, date: quotationDate(draft.date), contact: draft.contact, company: draft.brand.name, logo: draft.brand.logo
  };
}
export function quotationPackageLabel(draft: Draft, option: Draft["price"]["options"][number]) {
  const override = Object.hasOwn(draft.packageLabels ?? {}, option.id) ? draft.packageLabels?.[option.id] : undefined;
  return override?.trim() || (draft.packagePresentation === "phases" ? `Phase ${draft.price.options.findIndex(({ id }) => id === option.id) + 1}: ${option.name}` : [option.code, option.name].filter(Boolean).join(". "));
}

export function quotationDocument(draft: Draft): DocumentBlock[] {
  const blocks: DocumentBlock[] = [];
  const text = (value: string) => { if (value.trim()) blocks.push({ kind: "text", text: value }); };
  const heading = (value: string) => blocks.push({ kind: "heading", text: value });
  const addSection = (section: QuotationSection, showHeading = true) => {
    if (!section.body.trim() && !section.images.some(isQuotationImage)) return;
    if (showHeading) heading(section.title);
    const pictures = section.images.filter(isQuotationImage);
    if (section.layout === "side-by-side" && section.body.trim() && pictures.length) {
      blocks.push({ kind: "side-by-side", text: section.body, picture: pictures[0] });
      for (const url of pictures.slice(1)) blocks.push({ kind: "image", url });
    } else {
      if (section.layout !== "image-first") text(section.body);
      for (const url of pictures) blocks.push({ kind: "image", url });
      if (section.layout === "image-first") text(section.body);
    }
  };
  const letter = draft.surveyLetter;
  if (letter) {
    text(quotationDate(draft.date));
    text([draft.source.client && `FAO: ${draft.source.client}`, draft.clientAddress].filter(Boolean).join("\n"));
    text(`Ref: ${draft.source.reference}`);
    text(draft.contact.trim() ? `Dear ${draft.contact.trim()},` : "Dear Sir or Madam,");
    text(surveyOpening(letter, draft.scopeQuantities ?? [], draft.source.location));
  } else {
    text([quotationDate(draft.date), draft.contact ? `For the attention of ${draft.contact}` : "", draft.source.client, draft.clientAddress, draft.source.location, `Reference: ${draft.source.reference}`].filter(Boolean).join("\n"));
  }
  const cover = draft.sections.filter((section) => section.placement === "cover");
  if (!draft.cover) cover.forEach((section) => addSection(section, false));
  if (draft.layout === "proposal" && !draft.cover) blocks.push({ kind: "page", text: "Proposal details" });
  if (draft.cover) cover.forEach((section) => addSection(section));
  const accessSection = letter && isAutoStoreLetter(draft.templateName) ? draft.sections.find((section) => section.title === "Site access and information required" && section.placement === "body") : undefined;
  const body = draft.sections.filter((section) => section.placement === "body" && section !== accessSection);
  const ungrouped = body.filter((section) => !draft.price.options.some((option) => option.id === section.packageId));
  ungrouped.forEach((section) => addSection(section));
  for (const option of draft.price.options) {
    const sections = body.filter((section) => section.packageId === option.id && (section.body.trim() || section.images.length));
    if (sections.length) {
      heading(quotationPackageLabel(draft, option));
      sections.forEach((section) => addSection(section));
    }
  }
  for (const field of draft.fields.filter((item) => item.value.trim())) { heading(field.label); text(field.value); }
  if (!letter && draft.showScopeQuantities && draft.scopeQuantities?.length) {
    heading("Scope quantities");
    for (const row of draft.scopeQuantities) {
      const option = draft.price.options.find(({ id }) => id === row.packageId);
      blocks.push({ kind: "price", label: option ? `${quotationPackageLabel(draft, option)}: ${row.label}` : row.label,
        text: `${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 3 }).format(row.quantity)} ${row.unit}` });
    }
  }
  if (letter && isAutoStoreLetter(draft.templateName)) blocks.push({ kind: "page", text: "Cost" });
  else heading(letter ? "Cost" : "Pricing");
  const price = (label: string, amount: number) => blocks.push({ kind: "price", label, text: quoteMoney(amount, draft.price.currency) });
  if (draft.priceDisplay !== "total") {
    if (draft.price.options.length > 1) text(draft.packagePresentation === "phases" ? "The following phases form one proposal." : "Prices are shown separately for the listed options.");
    for (const option of draft.price.options) {
      const label = quotationPackageLabel(draft, option);
      price(option.basis === "day_rate" && option.days ? `${label} (estimate for ${option.days} site days)` : label, option.proposalTotal);
    }
    if (draft.price.shared !== 0) price("Shared project costs (charged once)", draft.price.shared);
  }
  if (draft.priceDisplay !== "breakdown" || !draft.price.options.length) {
    if (letter && !draft.price.options.length) {
      const total = quoteMoney(draft.price.total, draft.price.currency);
      text(letter.dayRate ? `The estimated price for the programme below is ${total}. This is a day-rate quotation, not a fixed lump sum.` : `The cost to carry out the above survey works will be ${total}.`);
    }
    else price(draft.price.options.length > 0 ? draft.packagePresentation === "phases" ? "Total for all phases" : "Total for all listed works" : "Total proposal price", draft.price.total);
  }
  if (draft.showRates) for (const rate of draft.price.rates) {
    heading(rate.name);
    price("Productive day rate", rate.daily);
    price("Mobilisation", rate.mobilisation);
    if (rate.standDown > 0) price("Stand-down day rate", rate.standDown);
  }
  if (letter) {
    const programme = [
      letter.visits && `${letter.visits} planned site ${letter.visits === 1 ? "visit" : "visits"}`,
      letter.siteDays && `${letter.siteDays} ${letter.siteDays === 1 ? "day" : "days"} on site`,
      letter.travelDays && `${letter.travelDays} ${letter.travelDays === 1 ? "day" : "days"} of travel`
    ].filter(Boolean);
    if (programme.length) text(`The quotation allows for ${programme.join(", ")}.`);
    if (accessSection) addSection(accessSection);
    if (letter.report || letter.errorPlan) {
      heading("Reporting");
      text(letter.report && letter.errorPlan ? "The price includes an electronic copy of the survey report and error plans." : letter.report ? "The price includes an electronic copy of the survey report." : "The price includes the survey error plans.");
    }
  }
  if (draft.brand.terms?.trim()) { heading("Terms and conditions"); text(draft.brand.terms); }
  if (letter || draft.brand.signOff?.trim()) text([draft.brand.signOff || "Regards", draft.brand.name].join("\n"));
  const appendix = draft.sections.filter((section) => section.placement === "appendix" && (section.body.trim() || section.images.length));
  if (appendix.length) {
    blocks.push({ kind: "page", text: "Appendices" });
    for (const section of appendix) {
      const option = draft.price.options.find((item) => item.id === section.packageId);
      addSection(option ? { ...section, title: `${quotationPackageLabel(draft, option)}: ${section.title}` } : section);
    }
  }
  return blocks;
}

export function quotationContents(draft: Draft, blocks = quotationDocument(draft)) {
  return [...new Set([...blocks.flatMap((block) => block.kind === "heading" || block.kind === "page" ? [block.text] : []),
    ...(draft.appendices ?? []).map(({ title }) => title)])];
}

export function validateQuotation(draft: Draft) {
  if (!draft.title.trim()) return "Enter a quotation title.";
  if (draft.fields.some((item) => item.required && !item.value.trim())) return "Complete the required quotation fields.";
  if (draft.sections.some((section) => (section.body.trim() || section.images.length) && !section.title.trim())) return "Give each included section a heading.";
  if (!draft.sections.some((section) => section.placement === "body" && section.body.trim())) return "Add a description of the proposed work.";
  return "";
}
