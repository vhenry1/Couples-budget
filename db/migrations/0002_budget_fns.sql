-- Budget logic shared by both partners. SECURITY INVOKER: RLS still applies.
--
-- Carry-over for a category in month M:
--   carried   = Σ over budget months before M of (budgeted − spent)
--   available = budgeted(M) + carried
-- Only months with a monthly_budgets row count; spending before the first budget month is ignored.
-- Computed on every read (never stored) so edits to old expenses flow forward.

create function public.ensure_month_budget(p_household uuid, p_month date) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  target date := date_trunc('month', p_month)::date;
  bid uuid;
  prev_id uuid;
  cur date;
begin
  if not is_member(p_household) then raise exception 'not_member'; end if;

  select id into bid from monthly_budgets where household_id = p_household and month = target;
  if bid is not null then return bid; end if;

  select id, month into prev_id, cur from monthly_budgets
    where household_id = p_household and month < target order by month desc limit 1;

  if prev_id is null then
    -- Nothing earlier. Only the household's very first month is created empty;
    -- months before an existing first budget stay unbudgeted.
    if exists (select 1 from monthly_budgets where household_id = p_household) then return null; end if;
    insert into monthly_budgets (household_id, month, total_cents) values (p_household, target, 0)
      on conflict (household_id, month) do nothing;
  else
    -- Copy forward one month at a time so skipped months get budgets too.
    loop
      cur := (cur + interval '1 month')::date;
      exit when cur > target;
      bid := null;
      insert into monthly_budgets (household_id, month, total_cents)
        select p_household, cur, total_cents from monthly_budgets where id = prev_id
        on conflict (household_id, month) do nothing
        returning id into bid;
      if bid is not null then
        insert into category_budgets (monthly_budget_id, category_id, amount_cents)
          select bid, cb.category_id, cb.amount_cents
          from category_budgets cb join categories c on c.id = cb.category_id
          where cb.monthly_budget_id = prev_id and c.archived_at is null;
      end if;
      select id into prev_id from monthly_budgets where household_id = p_household and month = cur;
    end loop;
  end if;

  select id into bid from monthly_budgets where household_id = p_household and month = target;
  return bid;
end $$;

create function public.month_summary(p_household uuid, p_month date)
returns table (category_id uuid, name text, color text,
               budgeted_cents bigint, carried_cents bigint, spent_cents bigint, available_cents bigint)
language plpgsql stable security invoker set search_path = public as $$
declare
  target date := date_trunc('month', p_month)::date;
begin
  if not is_member(p_household) then raise exception 'not_member'; end if;
  return query
  with budget_months as (
    select id, month from monthly_budgets where household_id = p_household
  ),
  budgeted as (
    select bm.month, cb.category_id, cb.amount_cents
    from budget_months bm join category_budgets cb on cb.monthly_budget_id = bm.id
  ),
  spent as (
    select date_trunc('month', e.spent_on)::date as month, e.category_id, sum(e.amount_cents) as cents
    from expenses e
    where e.household_id = p_household
    group by 1, 2
  ),
  lines as (
    select c.id, c.name, c.color, c.sort_order,
      coalesce((select sum(b.amount_cents) from budgeted b where b.category_id = c.id and b.month = target), 0) as bud,
      coalesce((select sum(b.amount_cents) from budgeted b where b.category_id = c.id and b.month < target), 0)
        - coalesce((select sum(s.cents) from spent s join budget_months bm on bm.month = s.month
                    where s.category_id = c.id and s.month < target), 0) as car,
      coalesce((select sum(s.cents) from spent s where s.category_id = c.id and s.month = target), 0) as spe
    from categories c
    where c.household_id = p_household and c.archived_at is null
  )
  select l.id, l.name, l.color, l.bud::bigint, l.car::bigint, l.spe::bigint, (l.bud + l.car)::bigint
  from lines l
  order by l.sort_order, l.name;
end $$;

create function public.month_totals(p_household uuid, p_month date)
returns table (total_cents bigint, available_cents bigint, spent_cents bigint, assigned_cents bigint)
language plpgsql stable security invoker set search_path = public as $$
declare
  target date := date_trunc('month', p_month)::date;
begin
  if not is_member(p_household) then raise exception 'not_member'; end if;
  return query
  with t as (
    select coalesce((select mb.total_cents from monthly_budgets mb
                     where mb.household_id = p_household and mb.month = target), 0) as total
  ),
  s as (select coalesce(sum(ms.carried_cents), 0) as carried, coalesce(sum(ms.budgeted_cents), 0) as assigned
        from month_summary(p_household, p_month) ms),
  e as (select coalesce(sum(x.amount_cents), 0) as spent from expenses x
        where x.household_id = p_household and date_trunc('month', x.spent_on)::date = target)
  select t.total::bigint, (t.total + s.carried)::bigint, e.spent::bigint, s.assigned::bigint
  from t, s, e;
end $$;

revoke execute on function public.ensure_month_budget(uuid, date), public.month_summary(uuid, date),
  public.month_totals(uuid, date) from public;
grant execute on function public.ensure_month_budget(uuid, date), public.month_summary(uuid, date),
  public.month_totals(uuid, date) to authenticated;
