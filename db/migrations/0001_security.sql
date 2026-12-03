-- Security: every row belongs to a household; only members can touch it.
-- The Data API runs queries as role `authenticated`, with auth.user_id() = JWT sub.

-- Helpers -------------------------------------------------------------------

create function public.is_member(hid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from household_members where household_id = hid and user_id = auth.user_id())
$$;

create function public.create_household(p_name text, p_display_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  uid text := auth.user_id();
  hid uuid;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if exists (select 1 from household_members where user_id = uid) then raise exception 'already_in_household'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'name_required'; end if;
  insert into households (name, created_by) values (trim(p_name), uid) returning id into hid;
  insert into household_members (household_id, user_id, display_name, role)
    values (hid, uid, coalesce(nullif(trim(p_display_name), ''), 'Me'), 'owner');
  -- Starter categories go in with the household so a dropped connection can't leave it empty.
  insert into categories (household_id, name, color, sort_order) values
    (hid, 'Groceries', '#7BC47F', 0), (hid, 'Rent', '#6C9BD2', 1), (hid, 'Bills', '#E0A458', 2),
    (hid, 'Fun', '#E57AA8', 3), (hid, 'Other', '#A99CD9', 4);
  return hid;
end $$;

-- 10-character codes without look-alike characters (no 0/O, 1/I): ~1e15 combinations.
-- Only the newest unused code works; making a new one retires the old ones.
create function public.create_invite() returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  uid text := auth.user_id();
  hid uuid;
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  c text;
begin
  select household_id into hid from household_members where user_id = uid;
  if hid is null then raise exception 'not_member'; end if;
  update household_invites set expires_at = now() where household_id = hid and used_by is null and expires_at > now();
  loop
    select string_agg(substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1), '') into c
      from generate_series(1, 10);
    begin
      insert into household_invites (code, household_id, created_by, expires_at)
        values (c, hid, uid, now() + interval '7 days');
      return c;
    exception when unique_violation then
      -- collision: try another code
    end;
  end loop;
end $$;

create function public.join_household(p_code text, p_display_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  uid text := auth.user_id();
  c text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  hid uuid;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if exists (select 1 from household_members where user_id = uid) then raise exception 'already_in_household'; end if;
  select household_id into hid from household_invites
    where code = c and used_by is null and expires_at > now()
    for update;
  if hid is null then raise exception 'invalid_code'; end if;
  -- v1 households are couples.
  if (select count(*) from household_members where household_id = hid) >= 2 then raise exception 'household_full'; end if;
  update household_invites set used_by = uid, used_at = now() where code = c;
  insert into household_members (household_id, user_id, display_name, role)
    values (hid, uid, coalesce(nullif(trim(p_display_name), ''), 'Partner'), 'member');
  return hid;
end $$;

revoke execute on function public.is_member(uuid), public.create_household(text, text),
  public.create_invite(), public.join_household(text, text) from public;
grant execute on function public.is_member(uuid), public.create_household(text, text),
  public.create_invite(), public.join_household(text, text) to authenticated;

-- Row-level security ----------------------------------------------------------

alter table households enable row level security;
alter table household_members enable row level security;
alter table household_invites enable row level security;
alter table categories enable row level security;
alter table monthly_budgets enable row level security;
alter table category_budgets enable row level security;
alter table expenses enable row level security;

-- Start from nothing: Neon's Data API setup may add broad default privileges on new tables.
revoke all on all tables in schema public from authenticated, anonymous;

-- Membership tables are written only through the functions above.
grant select on households, household_members, household_invites to authenticated;
grant select, insert, update, delete on categories, monthly_budgets, category_budgets to authenticated;
grant select, insert, delete on expenses to authenticated;
-- Who logged an expense, and where it lives, can't be changed after the fact.
grant update (category_id, amount_cents, spent_on, note, updated_at) on expenses to authenticated;

create policy households_select on households for select to authenticated using (is_member(id));
create policy household_members_select on household_members for select to authenticated using (is_member(household_id));
create policy household_invites_select on household_invites for select to authenticated using (is_member(household_id));

create policy categories_all on categories for all to authenticated
  using (is_member(household_id)) with check (is_member(household_id));

create policy monthly_budgets_all on monthly_budgets for all to authenticated
  using (is_member(household_id)) with check (is_member(household_id));

create policy category_budgets_all on category_budgets for all to authenticated
  using (exists (select 1 from monthly_budgets mb where mb.id = monthly_budget_id and is_member(mb.household_id)))
  with check (exists (
    select 1 from monthly_budgets mb join categories c on c.household_id = mb.household_id
    where mb.id = monthly_budget_id and c.id = category_id and is_member(mb.household_id)));

create policy expenses_select on expenses for select to authenticated using (is_member(household_id));
create policy expenses_insert on expenses for insert to authenticated
  with check (is_member(household_id) and created_by = auth.user_id());
create policy expenses_update on expenses for update to authenticated
  using (is_member(household_id)) with check (is_member(household_id));
create policy expenses_delete on expenses for delete to authenticated using (is_member(household_id));

-- Belt and braces for the column grant above: who logged an expense, and its household, never change.
create function public.expenses_lock_owner() returns trigger
language plpgsql as $$
begin
  if new.created_by is distinct from old.created_by or new.household_id is distinct from old.household_id then
    raise exception 'expense_owner_immutable';
  end if;
  return new;
end $$;

create trigger expenses_lock_owner before update on expenses
  for each row execute function public.expenses_lock_owner();
