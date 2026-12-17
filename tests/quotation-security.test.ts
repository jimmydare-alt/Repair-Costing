import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const group = "10000000-0000-0000-0000-000000000001";
const other = "10000000-0000-0000-0000-000000000002";
const disabled = "10000000-0000-0000-0000-000000000003";
const superAdmin = "20000000-0000-0000-0000-000000000001";
const admin = "20000000-0000-0000-0000-000000000002";
const editor = "20000000-0000-0000-0000-000000000003";
const foreign = "20000000-0000-0000-0000-000000000004";
const viewer = "20000000-0000-0000-0000-000000000005";
const db = new PGlite();
const migration = (name: string) => readFileSync(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8");
const scope = async (id: string) => db.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${id}';`);
const sample = { source: { id: "group-project" }, brand: { name: "CoGri Group" }, price: { total: 99 }, title: "Test quote" };

beforeAll(async () => {
  // Supabase supplies these auth roles and functions; application policy code is real.
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated;`);
  await db.exec(migration("001_multi_company_foundation").replace("create extension if not exists pgcrypto;", ""));
  await db.exec(migration("002_company_owned_project_data"));
  await db.exec(migration("003_rls_policies"));
  await db.exec(migration("005_company_admin_hardening"));
  await db.exec(migration("006_rollout_workflow_and_accounts"));
  await db.exec(migration("007_rollout_defaults_and_project_deletion"));
  await db.exec(migration("009_company_distance_and_tenant_isolation"));
  await db.exec(migration("012_rollout_hardening"));
  await db.exec(`delete from public.company_modules; delete from public.companies;
    insert into public.companies (id,name) values ('${group}','CoGri Group'),('${other}','Second Company'),('${disabled}','Disabled Company');
    insert into auth.users (id,email) values ('${superAdmin}','super@example.test'),('${admin}','admin@example.test'),('${editor}','editor@example.test'),('${foreign}','other@example.test'),('${viewer}','viewer@example.test');
    insert into public.profiles(id,status,default_company_id) values ('${superAdmin}','active','${group}'),('${admin}','active','${group}'),('${editor}','active','${group}'),('${foreign}','active','${other}'),('${viewer}','active','${group}') on conflict(id) do update set status=excluded.status,default_company_id=excluded.default_company_id;
    update public.profiles set is_super_admin=true where id='${superAdmin}';
    insert into public.company_memberships(company_id,user_id,role) values
      ('${group}','${admin}','company_admin'),('${group}','${editor}','manager_editor'),
      ('${other}','${foreign}','company_admin'), ('${group}','${foreign}','company_admin'), ('${group}','${viewer}','viewer');
    insert into public.projects(id,company_id,status) values
      ('group-project','${group}','Costing Complete'),('other-project','${other}','Costing Complete');
    grant select on public.projects to authenticated;`);
  await db.exec(migration("016_quotation_foundation"));
  await db.exec(migration("016_quotation_foundation"));
}, 25_000);

afterAll(async () => { await db.close(); });

describe("quotation migration and PostgreSQL permissions", () => {
  it("enables CoGri Group alone, even for super admins", async () => {
    await scope(superAdmin);
    const result = await db.query("select public.quotations_enabled($1) as group_enabled,public.quotations_enabled($2) as other_enabled", [group, other]);
    expect(result.rows).toEqual([{ group_enabled: true, other_enabled: false }]);
  });

  it("permits scoped drafts, blocks other tenants and read-only users from writing, and locks issued content", async () => {
    await scope(editor);
    const saved = await db.query<{ id: string }>("insert into public.project_quotations(company_id,project_id,content) values ($1,$2,$3) returning id", [group, "group-project", sample]);
    const id = saved.rows[0].id;
    await expect(db.query("insert into public.project_quotations(company_id,project_id,content) values ($1,$2,$3)", [group, "other-project", sample])).rejects.toThrow();
    await expect(db.query("insert into public.quotation_templates(company_id,name) values ($1,'No')", [group])).rejects.toThrow();
    await expect(db.query("update public.project_quotations set content=jsonb_set(content,'{price,total}','100') where id=$1", [id])).rejects.toThrow(/snapshot/);
    await scope(foreign);
    expect((await db.query("select id from public.project_quotations where id=$1", [id])).rows).toEqual([]);
    await scope(viewer);
    expect((await db.query("select id from public.project_quotations where id=$1", [id])).rows).toEqual([{ id }]);
    expect((await db.query("update public.project_quotations set content='{}' where id=$1 returning id", [id])).rows).toEqual([]);
    await scope(editor);
    const issued = await db.query("update public.project_quotations set issued_at=now(),content=jsonb_set(content,'{title}','\"Issued\"') where id=$1 returning issued_by", [id]);
    expect(issued.rows).toEqual([{ issued_by: editor }]);
    await scope(superAdmin);
    expect((await db.query("update public.project_quotations set issued_at=null where id=$1 returning id", [id])).rows).toEqual([]);
    await expect(db.query("delete from public.project_quotations where id=$1", [id])).rejects.toThrow(/permission denied/);
    await db.exec(`reset role; update public.projects set deleted_at=now() where id='group-project';`);
    await scope(admin);
    expect((await db.query("select id from public.project_quotations where id=$1", [id])).rows).toEqual([]);
    await db.exec(`reset role; update public.projects set deleted_at=null where id='group-project';`);
  });

  it("copies a template and compatible library content by value only as a super admin", async () => {
    await scope(admin);
    const { rows: [{ id }] } = await db.query<{ id: string }>("insert into public.quotation_templates(company_id,name,content) values ($1,'Original',$2) returning id", [group, { applicability: "remedial", includeLibrary: true }]);
    await db.query("insert into public.quotation_sections(company_id,name,content) values ($1,'Repair',$2)", [group, { section: { trigger: { kind: "repair", key: "Type 3" }, images: ["embedded-image"] } }]);
    await expect(db.query("select public.copy_quotation_template($1,$2)", [id, other])).rejects.toThrow(/super admin/);
    await scope(superAdmin);
    await db.query("select public.copy_quotation_template($1,$2)", [id, other]);
    expect((await db.query("select name from public.quotation_templates where company_id=$1", [other])).rows).toEqual([]);
    await db.exec("reset role");
    const copied = await db.query("select name from public.quotation_templates where company_id=$1", [other]);
    expect(copied.rows).toEqual([{ name: "Original (copy)" }]);
    expect((await db.query("select name from public.quotation_sections where company_id=$1", [other])).rows).toEqual([{ name: "Repair" }]);
    await db.query("update public.quotation_templates set name='Changed destination' where company_id=$1", [other]);
    await scope(admin);
    expect((await db.query("select name from public.quotation_templates where id=$1", [id])).rows).toEqual([{ name: "Original" }]);
  });
});
