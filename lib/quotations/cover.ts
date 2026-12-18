export const A4_WIDTH = 595.28;
export const A4_HEIGHT = 841.89;
export const MAX_COVER_PDF_BYTES = 1_600_000;
export const MAX_APPENDIX_PDF_BYTES = 2_850_000;
export const MAX_COVER_FIELDS = 18;

export const coverLabels = {
  title: "Proposal title", client: "Client", address: "Site address", reference: "Reference",
  revision: "Costing revision", date: "Date", contact: "Client contact", company: "Company",
  logo: "Company logo", image: "Image", text: "Custom text"
} as const;
export type CoverField = keyof typeof coverLabels;
export type CoverItem = {
  id: string; field: CoverField; x: number; y: number; width: number; height: number;
  size: number; bold: boolean; align: "left" | "center" | "right"; colour: string;
  text?: string; image?: string;
};
export type PageBackground = { background?: string; thumbnail?: string };
export type CoverDesign = PageBackground & { items: CoverItem[] };
export type CoverPreset = { design: CoverDesign; archived?: boolean };
export type CoverValues = Partial<Record<CoverField, string>>;
const isPdfData = (value: unknown, limit: number): value is string =>
  typeof value === "string" && value.length <= Math.ceil(limit / 3) * 4 + 30 &&
  /^data:application\/pdf;base64,JVBERi0[A-Za-z0-9+/]*={0,2}$/.test(value);
export const isCoverPdf = (value: unknown): value is string => isPdfData(value, MAX_COVER_PDF_BYTES);
export const isAppendixPdf = (value: unknown): value is string => isPdfData(value, MAX_APPENDIX_PDF_BYTES);

export type PdfAppendix = { id: string; title: string; pdf: string };
export const MAX_APPENDIX_PAGES = 35;

export function coverItem(field: CoverField, id: string, patch: Partial<CoverItem> = {}): CoverItem {
  return { id, field, x: 54, y: 430, width: 470, height: 45, size: 15, bold: false, align: "left", colour: "#202934", ...patch };
}
export const standardCover: CoverDesign = { items: [
  coverItem("logo", "logo", { y: 56, width: 160, height: 75 }),
  coverItem("title", "title", { y: 245, height: 135, size: 36, bold: true }),
  coverItem("client", "client", { y: 415, size: 21, height: 52, bold: true }),
  coverItem("address", "address", { y: 481, height: 105 }),
  coverItem("reference", "reference", { y: 622, height: 30 }),
  coverItem("revision", "revision", { y: 658, height: 30 }),
  coverItem("date", "date", { y: 694, height: 30 })
] };

export function boundCoverItem(item: CoverItem): CoverItem {
  const clamp = (n: number, min: number, max: number) => Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
  const width = clamp(item.width, 22, A4_WIDTH);
  const height = clamp(item.height, 18, A4_HEIGHT);
  return { ...item, width, height, x: clamp(item.x, 0, A4_WIDTH - width), y: clamp(item.y, 0, A4_HEIGHT - height), size: clamp(item.size, 8, 64) };
}

export function coverValue(item: CoverItem, values: CoverValues) {
  return item.field === "text" ? item.text ?? "" : item.field === "image" ? item.image ?? "" : values[item.field] ?? "";
}

export function coverValueIsImage(field: CoverField) {
  return field === "logo" || field === "image";
}

export function duplicateCoverItems(design: CoverDesign) {
  return design.items.flatMap((a, index) => design.items.slice(index + 1)
    .filter((b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y)
    .map((b) => `${coverLabels[a.field]} / ${coverLabels[b.field]}`));
}
