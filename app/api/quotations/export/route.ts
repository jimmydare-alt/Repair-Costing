import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { isQuotationImage, MAX_CONTENT_BYTES, MAX_ISSUED_PDF_BYTES, MAX_SECTIONS, MAX_SECTION_IMAGES, validateQuotation, type Draft } from "@/lib/quotations/model";
import { renderQuotationPdf, renderQuotationWord } from "@/lib/quotations/render";
import { isAppendixPdf, isCoverPdf } from "@/lib/quotations/cover";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const failure = (error: string, status: number) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

async function handle(request: Request, issue: boolean) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id") ?? "";
  const companyId = searchParams.get("company") ?? "";
  const format = searchParams.get("format") ?? "pdf";
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!token || !url || !key) return failure("Sign in to download a quotation.", 401);
  const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
  if (!uuid.test(id) || !uuid.test(companyId) || !["pdf", "docx"].includes(format)) return failure("Invalid quotation or format.", 400);
  const client = createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: user } = await client.auth.getUser(token);
  if (!user.user) return failure("Your session has expired.", 401);
  // Use the caller's token, never a service key: RLS enforces tenant, module and project access.
  const { data: row } = await client.from("project_quotations").select("content,issued_at,updated_at").eq("id", id).eq("company_id", companyId).maybeSingle();
  if (!row) return failure("Quotation not found or unavailable.", 404);
  const { issuedPdf, ...draft } = (row.content ?? {}) as Draft;
  if (!draft?.source?.reference || !draft?.brand?.name || !Array.isArray(draft.sections) || draft.sections.length > MAX_SECTIONS ||
    Buffer.byteLength(JSON.stringify(draft)) > MAX_CONTENT_BYTES ||
    (draft.cover?.background != null && !isCoverPdf(draft.cover.background)) ||
    (draft.firstPageBackground?.background != null && !isCoverPdf(draft.firstPageBackground.background)) ||
    (draft.appendices != null && (!Array.isArray(draft.appendices) || draft.appendices.length > 8 || draft.appendices.some((item) => !isAppendixPdf(item?.pdf)))) ||
    draft.sections.some((section) => !Array.isArray(section?.images) || section.images.length > MAX_SECTION_IMAGES || !section.images.every(isQuotationImage))) return failure("This quotation contains invalid document content.", 422);
  try {
    if (issue) {
      if (row.issued_at || searchParams.get("updated") !== row.updated_at) return failure("This quotation has changed. Reopen it before issue.", 409);
      const problem = validateQuotation(draft);
      if (problem) return failure(problem, 422);
      const pdf = await renderQuotationPdf(draft);
      if (pdf.length > MAX_ISSUED_PDF_BYTES) return failure("The final PDF is too large to record. Compress the background or appendices first.", 413);
      const { data: saved, error } = await client.from("project_quotations")
        .update({ content: { ...draft, issuedPdf: pdf.toString("base64") }, issued_at: new Date().toISOString() })
        .eq("company_id", companyId).eq("id", id).eq("updated_at", row.updated_at).is("issued_at", null)
        .select("id,issued_at,updated_at").maybeSingle();
      if (error || !saved) return failure("This quotation could not be issued. Check your permissions and reopen the saved draft.", 409);
      return NextResponse.json(saved, { headers: { "Cache-Control": "no-store" } });
    }
    const frozen = row.issued_at && typeof issuedPdf === "string" && issuedPdf.length <= Math.ceil(MAX_ISSUED_PDF_BYTES / 3) * 4 + 8 && /^JVBERi0[A-Za-z0-9+/]*={0,2}$/.test(issuedPdf)
      ? Buffer.from(issuedPdf, "base64") : null;
    const bytes = format === "docx" ? await renderQuotationWord(draft) : frozen ?? await renderQuotationPdf(draft);
    const name = `${draft.source.reference}-quotation${row.issued_at ? "" : "-draft"}`.replace(/[^a-z0-9_-]/gi, "-").slice(0, 120);
    return new NextResponse(new Uint8Array(bytes), { headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": format === "docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/pdf",
      "Content-Disposition": `attachment; filename="${name}.${format}"`,
      "X-Content-Type-Options": "nosniff"
    } });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    return failure(/does not fit its cover box|cover background must be one page|unsupported page size|unsupported cover page size|too many PDF appendix pages/i.test(msg) ? msg : "Could not export this quotation. Check its fields and replace any damaged images or PDF files.", 422);
  }
}
export const GET = (request: Request) => handle(request, false);
export const POST = (request: Request) => handle(request, true);
