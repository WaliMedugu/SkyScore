-- A field can carry a different crop each season (rotation), sometimes with a legume sown between the
-- rows (intercropping), so the crop belongs to the application rather than to the field.
alter table public.applications
  add column crop text,
  add column planting_month integer check (planting_month between 1 and 12),
  add column companion_crop text,
  -- A paper consent form captured by a field agent, waiting for a loan officer to confirm it.
  add column consent_form_ref text,
  add column consent_form_by uuid references public.profiles (id),
  add column consent_form_at timestamptz;

update public.applications a
   set crop = coalesce(a.offer ->> 'crop', f.crop), planting_month = f.planting_month
  from public.farms f
 where f.id = a.farm_id and a.crop is null;

alter table public.applications alter column crop set not null;
create index applications_consent_form_by on public.applications (consent_form_by);
create index applications_consent_waiting on public.applications (consent_form_at) where consent_form_ref is not null;

alter table public.loans add column companion_crop text;
