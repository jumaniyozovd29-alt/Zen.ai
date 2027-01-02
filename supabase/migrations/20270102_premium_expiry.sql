-- ZENAI Premium expiry migration
-- Apply once to an existing Supabase project. Premium purchases grant one month;
-- this project does not implement automatic recurring billing.

alter table public.profiles
  add column if not exists premium_until timestamptz;

create or replace function public.reserve_usage(p_user_id uuid)
returns table (allowed boolean, remaining integer, plan text)
language plpgsql security definer set search_path = public as $$
declare
  v_limit integer;
  v_usage integer;
  v_plan text;
  v_month date := date_trunc('month', now())::date;
begin
  if auth.uid() is null or auth.uid() <> p_user_id then
    raise exception 'not_allowed';
  end if;

  insert into public.profiles (id) values (p_user_id) on conflict (id) do nothing;

  -- Downgrade an expired Premium account before reserving the next unit.
  update public.profiles
  set plan = 'free', monthly_limit = 250, premium_until = null
  where id = p_user_id
    and plan = 'premium'
    and premium_until is not null
    and premium_until <= now();

  update public.profiles
  set usage_count = case when usage_month <> v_month then 0 else usage_count end,
      usage_month = v_month
  where id = p_user_id;

  select monthly_limit, usage_count, profiles.plan
  into v_limit, v_usage, v_plan
  from public.profiles
  where id = p_user_id
  for update;

  if v_usage >= v_limit then
    return query select false, 0, v_plan;
    return;
  end if;

  update public.profiles
  set usage_count = usage_count + 1
  where id = p_user_id;

  return query select true, v_limit - v_usage - 1, v_plan;
end;
$$;

create or replace function public.activate_premium_from_payme(
  p_provider_payment_id text,
  p_amount_uzs integer
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.payment_orders%rowtype;
  v_perform_time bigint;
begin
  select * into v_order
  from public.payment_orders
  where provider_payment_id = p_provider_payment_id
  for update;

  if not found then
    raise exception 'payment_transaction_not_found';
  end if;

  if v_order.amount_uzs <> p_amount_uzs or p_amount_uzs <> 29000 then
    raise exception 'payment_amount_mismatch';
  end if;

  if v_order.status = 'paid' then
    return coalesce(v_order.perform_time, floor(extract(epoch from v_order.paid_at) * 1000)::bigint);
  end if;

  if v_order.status <> 'pending' then
    raise exception 'payment_order_not_pending';
  end if;

  update public.profiles
  set plan = 'premium',
      monthly_limit = 1500,
      premium_until = greatest(coalesce(premium_until, now()), now()) + interval '1 month'
  where id = v_order.user_id;

  if not found then
    raise exception 'profile_not_found';
  end if;

  v_perform_time := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  update public.payment_orders
  set status = 'paid', paid_at = now(), perform_time = v_perform_time
  where id = v_order.id;

  return v_perform_time;
end;
$$;

revoke all on function public.activate_premium_from_payme(text, integer) from public, anon, authenticated;
grant execute on function public.activate_premium_from_payme(text, integer) to service_role;
