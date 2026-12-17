"use client";

import { ProductShell } from "@/components/AppShell";
import { QuotationTemplateAdmin } from "@/components/quotations/QuotationTemplateAdmin";
import { useAuth } from "@/lib/authContext";
import { hasPermission } from "@/lib/company";

export default function QuotationTemplatesPage() {
  const auth = useAuth();
  const allowed = auth.session && auth.enabledModules.includes("quotation_builder") && hasPermission(auth.role, "company.manage");
  return <ProductShell view="Admin Rates" pathname="/quotation-templates">
    {allowed ? <QuotationTemplateAdmin key={auth.activeCompany.id} /> : <section className="app-card p-5"><h2 className="text-xl font-bold">Quotation templates unavailable</h2><p className="mt-2 text-sm text-slate-600">This area requires an enabled company and administrator access.</p></section>}
  </ProductShell>;
}
