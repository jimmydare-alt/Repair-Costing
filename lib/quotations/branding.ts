import type { Company } from "../company";
import type { CostingModule } from "../types";

export type QuotationBrandGroup = "survey-qa" | "remedial";
export type QuotationBrand = {
  name: string;
  colour: string;
  logo: string;
  footer?: string;
  footerImage?: string;
  signOff?: string;
  terms?: string;
};
export type QuotationBrandProfile = QuotationBrand & { group: QuotationBrandGroup; useCompanyIdentity?: boolean };

export const faceLetterhead = "/face-consultants-letterhead.png";
export const faceFooter = "/face-consultants-letter-footer.png";
export const faceLetterheadPdf = "/face-consultants-letterhead.pdf";
export const faceLetterheadPreview = "/face-consultants-letterhead-preview.jpg";
export function quotationBrandGroup(module?: CostingModule): QuotationBrandGroup {
  return module === "survey" || module === "qa" ? "survey-qa" : "remedial";
}

export function defaultQuotationBrand(company: Company, group: QuotationBrandGroup): QuotationBrandProfile {
  if (group === "survey-qa" && company.name.trim().toLowerCase() === "cogri group") {
    return { group, name: "FACE Consultants Ltd", colour: "#00549d", logo: faceLetterhead, footerImage: faceFooter, signOff: "Regards" };
  }
  return { group, name: company.name, colour: company.branding.primaryColour, logo: "", useCompanyIdentity: true };
}
