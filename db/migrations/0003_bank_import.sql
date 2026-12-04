-- Bank import (Teller). The bank function (owner role) does all writes to links, accounts and imports;
-- members read them through RLS and decide imports only through the RPCs below.

create schema private;
revoke all on schema private from public;

create table bank_links (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households (id) on delete cascade,
  user_id text not null,
  institution_name text not null,
  teller_enrollment_id text not null unique,
  -- disconnected = the bank needs the person to sign in again; removed = they disconnected it themselves
  status text not null default 'active' check (status in ('active', 'disconnected', 'removed')),
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);

create table bank_accounts (
  id text primary key, -- Teller account id (acc_…)
  link_id uuid not null references bank_links (id) on delete cascade,
  household_id uuid not null references households (id) on delete cascade,
  name text not null,
  last_four text not null,
  type text not null,
  subtype text not null,
  include boolean not null default true
);

create table imported_transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households (id) on delete cascade,
  account_id text not null references bank_accounts (id) on delete cascade,
  teller_id text not null unique,
  posted_on date not null,
  amount_cents bigint not null check (amount_cents > 0),
  description text not null,
  merchant text,
  teller_category text,
  status text not null default 'new' check (status in ('new', 'accepted', 'skipped')),
  expense_id uuid references expenses (id) on delete set null,
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index imported_transactions_household_status on imported_transactions (household_id, status);
-- An expense can stand for at most one imported purchase.
create unique index imported_transactions_expense_once on imported_transactions (expense_id) where expense_id is not null;

-- Encrypted Teller access tokens: only the bank function (owner role) can touch these.
create table private.bank_tokens (
  link_id uuid primary key references bank_links (id) on delete cascade,
  token_ciphertext text not null,
  created_at timestamptz not null default now()
);

-- If an accepted purchase's expense is deleted, put the purchase back in the inbox.
create function public.imports_reopen_on_expense_delete() returns trigger
language plpgsql as $$
begin
  if old.expense_id is not null and new.expense_id is null and new.status = 'accepted' then
    new.status := 'new';
    new.decided_by := null;
    new.decided_at := null;
  end if;
  return new;
end $$;
create trigger imports_reopen_on_expense_delete before update on imported_transactions
  for each row execute function public.imports_reopen_on_expense_delete();

-- Privileges --------------------------------------------------------------------
revoke all on bank_links, bank_accounts, imported_transactions from authenticated, anonymous;
revoke all on all tables in schema private from public, authenticated, anonymous;
grant select on bank_links, bank_accounts, imported_transactions to authenticated;
grant update (include) on bank_accounts to authenticated;

alter table bank_links enable row level security;
alter table bank_accounts enable row level security;
alter table imported_transactions enable row level security;
alter table private.bank_tokens enable row level security;

create policy bank_links_select on bank_links for select to authenticated using (is_member(household_id));
create policy bank_accounts_select on bank_accounts for select to authenticated using (is_member(household_id));
create policy bank_accounts_update on bank_accounts for update to authenticated
  using (is_member(household_id)) with check (is_member(household_id));
create policy imported_transactions_select on imported_transactions for select to authenticated using (is_member(household_id));

-- Inbox decisions ----------------------------------------------------------------
-- SECURITY DEFINER because members can't update imports directly; each checks membership itself.

create function public.load_import_for_decision(p_id uuid) returns imported_transactions
language plpgsql stable security definer set search_path = public as $$
declare r imported_transactions;
begin
  select * into r from imported_transactions where id = p_id;
  if not found then raise exception 'not_found'; end if;
  if not is_member(r.household_id) then raise exception 'not_member'; end if;
  return r;
end $$;

create function public.accept_import(p_id uuid, p_category uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  r imported_transactions := load_import_for_decision(p_id);
  uid text := auth.user_id();
  eid uuid;
begin
  -- The row lock makes a simultaneous second accept wait, then find status <> 'new'.
  update imported_transactions set status = 'accepted', decided_by = uid, decided_at = now()
    where id = p_id and status = 'new' returning * into r;
  if not found then raise exception 'already_decided'; end if;
  -- The composite FK on expenses rejects a category from another household.
  insert into expenses (household_id, category_id, amount_cents, spent_on, note, created_by)
    values (r.household_id, p_category, r.amount_cents, r.posted_on, coalesce(r.merchant, r.description), uid)
    returning id into eid;
  update imported_transactions set expense_id = eid where id = p_id;
  return eid;
end $$;

create function public.match_import(p_id uuid, p_expense uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r imported_transactions := load_import_for_decision(p_id);
  eh uuid;
begin
  select household_id into eh from expenses where id = p_expense;
  if eh is distinct from r.household_id then raise exception 'not_found'; end if;
  if exists (select 1 from imported_transactions where expense_id = p_expense) then raise exception 'already_linked'; end if;
  update imported_transactions set status = 'accepted', expense_id = p_expense, decided_by = auth.user_id(), decided_at = now()
    where id = p_id and status = 'new';
  if not found then raise exception 'already_decided'; end if;
end $$;

create function public.skip_import(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r imported_transactions := load_import_for_decision(p_id);
begin
  update imported_transactions set status = 'skipped', decided_by = auth.user_id(), decided_at = now()
    where id = p_id and status = 'new';
  if not found then raise exception 'already_decided'; end if;
end $$;

create function public.unskip_import(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r imported_transactions := load_import_for_decision(p_id);
begin
  update imported_transactions set status = 'new', decided_by = null, decided_at = null
    where id = p_id and status = 'skipped';
  if not found then raise exception 'already_decided'; end if;
end $$;

-- Expenses that look like an inbox purchase: same amount, within 3 days, not already linked.
create function public.possible_matches(p_household uuid)
returns table (import_id uuid, expense_id uuid, spent_on date, category_id uuid)
language plpgsql stable security invoker set search_path = public as $$
begin
  if not is_member(p_household) then raise exception 'not_member'; end if;
  return query
  select i.id, e.id, e.spent_on, e.category_id
  from imported_transactions i
  join expenses e on e.household_id = i.household_id and e.amount_cents = i.amount_cents
                 and abs(e.spent_on - i.posted_on) <= 3
  where i.household_id = p_household and i.status = 'new'
    and not exists (select 1 from imported_transactions j where j.expense_id = e.id)
  order by i.id, abs(e.spent_on - i.posted_on), e.spent_on;
end $$;

revoke execute on function public.load_import_for_decision(uuid), public.accept_import(uuid, uuid),
  public.match_import(uuid, uuid), public.skip_import(uuid), public.unskip_import(uuid),
  public.possible_matches(uuid), public.imports_reopen_on_expense_delete() from public;
grant execute on function public.accept_import(uuid, uuid), public.match_import(uuid, uuid),
  public.skip_import(uuid), public.unskip_import(uuid), public.possible_matches(uuid) to authenticated;
