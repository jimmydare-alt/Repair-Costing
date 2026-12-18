"use client";

import { useState } from "react";
import { useAuth } from "@/lib/authContext";
import { createBrowserSupabaseClient } from "@/lib/supabaseClient";
import { defaultQuotationBrand, type QuotationBrandGroup, type QuotationBrandProfile } from "@/lib/quotations/branding";
import { cleanColour, type Entry, type Template } from "@/lib/quotations/model";
import { ImageSlot, QuoteField } from "./SectionEditor";

export function QuotationBranding({ templates, onSave }: { templates: Entry<Template>[]; onSave: (entry: Entry<Template>) => void }) {
  const { activeCompany } = useAuth();
  const [group, setGroup] = useState<QuotationBrandGroup>("survey-qa");
  const [edit, setEdit] = useState<QuotationBrandProfile | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const row = templates.find(({ content }) => content.brandProfile?.group === group);
  const profile = edit ?? row?.content.brandProfile ?? defaultQuotationBrand(activeCompany, group);
  const change = (patch: Partial<QuotationBrandProfile>) => { setEdit({ ...profile, ...patch }); setMessage(""); };

  async function save() {
    const client = createBrowserSupabaseClient();
    if (!client || (!profile.useCompanyIdentity && !profile.name.trim())) return;
    setBusy(true); setMessage(""); setError("");
    try {
      const name = group === "survey-qa" ? "Survey and QA branding" : "Remedial branding";
      const content: Template = { applicability: "all", layout: "letter", includeLibrary: false, sections: [], prompts: [], archived: true, brandProfile: profile };
      const values = { name, content, company_id: activeCompany.id, updated_at: new Date().toISOString() };
      const request = row ? client.from("quotation_templates").update(values).eq("id", row.id).eq("company_id", activeCompany.id) : client.from("quotation_templates").insert(values);
      const { data, error: failure } = await request.select("id,name,content").single();
      if (failure || !data) throw new Error(failure?.message ?? "Branding could not be saved.");
      onSave(data as Entry<Template>); setEdit(null); setMessage("Branding saved for new quotations.");
    } catch (issue) { setError(issue instanceof Error ? issue.message : "Branding could not be saved."); }
    finally { setBusy(false); }
  }
  return <section className="app-card grid max-w-3xl gap-4 p-5">
    <h2 className="font-bold">Document branding</h2>
    <label className="grid gap-1 text-sm font-bold">Quotation group<select className="input" disabled={busy} value={group} onChange={(event) => {
      if (edit && !confirm("Discard unsaved document branding changes?")) return;
      setGroup(event.target.value as QuotationBrandGroup); setEdit(null); setMessage(""); setError("");
    }}><option value="survey-qa">Survey and QA</option><option value="remedial">Remedials</option></select></label>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(profile.useCompanyIdentity)} onChange={(event) => change({ useCompanyIdentity: event.target.checked })} />Use the workspace company name, colour and logo</label>
    {!profile.useCompanyIdentity && <fieldset className="grid gap-3" disabled={busy}>
      <div className="grid gap-3 sm:grid-cols-2"><QuoteField label="Issuing company" value={profile.name} onChange={(name) => change({ name })} /><label className="grid gap-1 text-sm font-bold">Document accent<input className="input h-11 w-full" type="color" value={cleanColour(profile.colour)} onChange={(event) => change({ colour: event.target.value })} /></label></div>
      <div className="grid gap-2 sm:grid-cols-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {profile.logo && <img src={profile.logo} className="max-h-20 max-w-full object-contain" alt="Letterhead" />}
        <ImageSlot label="Replace letterhead" onChange={(logo) => change({ logo })} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {profile.footerImage && <img src={profile.footerImage} className="max-h-20 max-w-full object-contain" alt="Footer artwork" />}
        <div className="flex flex-wrap gap-2"><ImageSlot label="Upload footer artwork" onChange={(footerImage) => change({ footerImage })} />{profile.footerImage && <button className="secondary-button" onClick={() => change({ footerImage: undefined })}>Remove footer artwork</button>}</div>
      </div>
    </fieldset>}
    <QuoteField label="Footer and contact details" value={profile.footer ?? ""} onChange={(footer) => change({ footer })} multiline />
    <QuoteField label="Sign-off" value={profile.signOff ?? ""} onChange={(signOff) => change({ signOff })} multiline />
    <QuoteField label="Approved terms" value={profile.terms ?? ""} onChange={(terms) => change({ terms })} multiline />
    {message && <p role="status" className="text-sm text-emerald-800">{message}</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <button className="primary-button justify-self-start" disabled={busy || !edit || (!profile.useCompanyIdentity && !profile.name.trim())} onClick={() => void save()}>{busy ? "Saving..." : "Save branding"}</button>
  </section>;
}
