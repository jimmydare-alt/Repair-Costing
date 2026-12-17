import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { isQuotationImage, MAX_CONTENT_BYTES, MAX_SECTIONS, MAX_SECTION_IMAGES, type Draft } from "@/lib/quotations/model";
import { renderQuotationPdf, renderQuotationWord } from "@/lib/quotations/render";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const failure = (error: string, status: number) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request) {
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
  const { data: row } = await client.from("project_quotations").select("content,issued_at").eq("id", id).eq("company_id", companyId).maybeSingle();
  if (!row) return failure("Quotation not found or unavailable.", 404);
  const draft = row.content as Draft;
  if (!draft?.source?.reference || !draft?.brand?.name || !Array.isArray(draft.sections) || draft.sections.length > MAX_SECTIONS ||
    Buffer.byteLength(JSON.stringify(draft)) > MAX_CONTENT_BYTES ||
    draft.sections.some((section) => !Array.isArray(section?.images) || section.images.length > MAX_SECTION_IMAGES || !section.images.every(isQuotationImage))) return failure("This quotation contains invalid document content.", 422);
  try {
    const bytes = format === "docx" ? await renderQuotationWord(draft) : await renderQuotationPdf(draft);
    const name = `${draft.source.reference}-quotation${row.issued_at ? "" : "-draft"}`.replace(/[^a-z0-9_-]/gi, "-").slice(0, 120);
    return new NextResponse(new Uint8Array(bytes), { headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": format === "docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/pdf",
      "Content-Disposition": `attachment; filename="${name}.${format}"`,
      "X-Content-Type-Options": "nosniff"
    } });
  } catch {
    return failure("Could not export this quotation. Check its fields and replace any damaged images.", 422);
  }
}
