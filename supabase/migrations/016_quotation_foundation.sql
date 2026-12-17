begin;

-- Quotation data is independent of the existing costing records.
insert into public.app_modules (module_key, name, description)
values ('quotation_builder', 'Quotation Builder', 'Create company quotation templates and project quotations')
on conflict (module_key) do update set name = excluded.name, description = excluded.description;

insert into public.company_modules (company_id, module_id, enabled)
select c.id, m.id, lower(trim(c.name)) = 'cogri group'
from public.companies c cross join public.app_modules m
where m.module_key = 'quotation_builder'
on conflict (company_id, module_id) do nothing;

create table if not exists public.quotation_templates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  name text not null,
  content jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.quotation_sections (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  name text not null,
  content jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.project_quotations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  project_id text not null,
  content jsonb not null default '{}'::jsonb,
  issued_at timestamptz,
  issued_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The generic module helper bypasses module switches for super admins.
create or replace function public.quotations_enabled(target_company uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select public.is_company_member(target_company) and exists (
    select 1 from public.company_modules cm join public.app_modules m on m.id = cm.module_id
    join public.companies c on c.id = cm.company_id
    where cm.company_id = target_company and cm.enabled and c.status = 'active'
      and m.module_key = 'quotation_builder'
  );
$$;
revoke all on function public.quotations_enabled(uuid) from public;
grant execute on function public.quotations_enabled(uuid) to authenticated;

alter table public.quotation_templates enable row level security;
alter table public.quotation_sections enable row level security;
alter table public.project_quotations enable row level security;

do $$
declare t text;
begin
  foreach t in array array['quotation_templates', 'quotation_sections', 'project_quotations'] loop
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('drop policy if exists quotation_read on public.%I', t);
    execute format('drop policy if exists quotation_write on public.%I', t);
    if t <> 'project_quotations' then
      execute format('create policy quotation_read on public.%I for select to authenticated using (public.quotations_enabled(company_id))', t);
      execute format('create policy quotation_write on public.%I for all to authenticated using (public.quotations_enabled(company_id) and public.has_company_role(company_id, array[''company_admin'']::public.membership_role[])) with check (public.quotations_enabled(company_id) and public.has_company_role(company_id, array[''company_admin'']::public.membership_role[]))', t);
    end if;
  end loop;
end $$;

-- A quotation cannot refer to a project in a different company.
alter table public.project_quotations drop constraint if exists project_quotations_company_project_fk;
alter table public.project_quotations add constraint project_quotations_company_project_fk foreign key (project_id, company_id) references public.projects(id, company_id) on delete cascade;
create index if not exists project_quotations_project_idx on public.project_quotations(company_id, project_id, updated_at desc);
create index if not exists quotation_templates_company_idx on public.quotation_templates(company_id);
create index if not exists quotation_sections_company_idx on public.quotation_sections(company_id);

create or replace function public.can_access_project_quotation(target_company uuid, target_project text)
returns boolean language sql stable security invoker set search_path = public, pg_temp
as $$
  select public.quotations_enabled(target_company) and exists (
    select 1 from public.projects p where p.id = target_project and p.company_id = target_company and p.deleted_at is null
  );
$$;
revoke all on function public.can_access_project_quotation(uuid, text) from public;
grant execute on function public.can_access_project_quotation(uuid, text) to authenticated;

drop policy if exists quotation_draft_read on public.project_quotations;
create policy quotation_draft_read on public.project_quotations for select to authenticated
using (public.can_access_project_quotation(company_id, project_id));
drop policy if exists quotation_draft_insert on public.project_quotations;
create policy quotation_draft_insert on public.project_quotations for insert to authenticated
with check (issued_at is null and public.can_access_project_quotation(company_id, project_id)
  and public.has_company_role(company_id, array['company_admin', 'manager_editor']::public.membership_role[]));
drop policy if exists quotation_draft_update on public.project_quotations;
create policy quotation_draft_update on public.project_quotations for update to authenticated
using (issued_at is null and public.can_access_project_quotation(company_id, project_id)
  and public.has_company_role(company_id, array['company_admin', 'manager_editor']::public.membership_role[]))
with check (public.can_access_project_quotation(company_id, project_id)
  and public.has_company_role(company_id, array['company_admin', 'manager_editor']::public.membership_role[]));

create or replace function public.guard_project_quotation()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if old.issued_at is not null then raise exception 'An issued quotation cannot be edited.'; end if;
    if (new.id, new.company_id, new.project_id, new.created_at) is distinct from
       (old.id, old.company_id, old.project_id, old.created_at)
       or new.content->'source' is distinct from old.content->'source'
       or new.content->'price' is distinct from old.content->'price'
       or new.content->'brand' is distinct from old.content->'brand' then
      raise exception 'The quotation project, costing and branding snapshot cannot be replaced.';
    end if;
  end if;
  if new.issued_at is not null then
    new.issued_at := clock_timestamp();
    new.issued_by := auth.uid();
  else
    new.issued_by := null;
  end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
drop trigger if exists guard_project_quotation on public.project_quotations;
create trigger guard_project_quotation before insert or update on public.project_quotations
for each row execute function public.guard_project_quotation();

-- Copy by value (including embedded images) without overwriting destination content.
create or replace function public.copy_quotation_template(template_id uuid, destination uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare source public.quotation_templates; copied uuid;
begin
  if not public.is_super_admin() then raise exception 'Only a super admin can copy between companies.'; end if;
  select * into source from public.quotation_templates where id = template_id;
  if not found or source.company_id = destination or not public.quotations_enabled(source.company_id)
     or not exists (select 1 from public.companies where id = destination and status = 'active') then
    raise exception 'Choose an available template and a different active company.';
  end if;
  insert into public.quotation_templates(company_id, name, content)
  values (destination, source.name || ' (copy)', source.content)
  returning id into copied;
  if source.content->>'includeLibrary' = 'true' then
    insert into public.quotation_sections(company_id, name, content)
    select destination, s.name, s.content from public.quotation_sections s
    where s.company_id = source.company_id and coalesce(s.content->>'archived', 'false') <> 'true'
      and not exists (select 1 from public.quotation_sections d where d.company_id = destination and d.content = s.content)
      and (
        source.content->>'applicability' = 'all'
        or (s.content#>>'{section,trigger,kind}' in ('survey', 'test') and source.content->>'applicability' in ('survey', 'qa'))
        or (s.content#>>'{section,trigger,kind}' in ('repair', 'service') and source.content->>'applicability' = 'remedial')
        or (s.content#>>'{section,trigger,kind}' = 'service' and source.content->>'applicability' = 'qa')
      );
  end if;
  return copied;
end;
$$;
revoke all on function public.copy_quotation_template(uuid, uuid) from public;
grant execute on function public.copy_quotation_template(uuid, uuid) to authenticated;

commit;
