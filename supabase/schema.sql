-- ZENAI Supabase schema
create extension if not exists "pgcrypto";

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  plan text not null default 'free' check (plan in ('free','premium')),
  monthly_limit integer not null default 250 check (monthly_limit in (250,1500)),
  usage_count integer not null default 0 check (usage_count >= 0),
  usage_month date not null default date_trunc('month', now())::date,
  premium_until timestamptz,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.reserve_usage(p_user_id uuid)
returns table (allowed boolean, remaining integer, plan text)
language plpgsql security definer set search_path = public as $$
declare v_limit integer; v_usage integer; v_plan text; v_month date := date_trunc('month', now())::date;
begin
  if auth.uid() is null or auth.uid() <> p_user_id then
    raise exception 'not_allowed';
  end if;
  insert into public.profiles (id) values (p_user_id) on conflict (id) do nothing;
  update public.profiles
  set plan = 'free', monthly_limit = 250, premium_until = null
  where id = p_user_id and plan = 'premium' and premium_until is not null and premium_until <= now();
  update public.profiles set usage_count = case when usage_month <> v_month then 0 else usage_count end, usage_month = v_month where id = p_user_id;
  select monthly_limit, usage_count, profiles.plan into v_limit, v_usage, v_plan from public.profiles where id = p_user_id for update;
  if v_usage >= v_limit then return query select false, 0, v_plan; end if;
  update public.profiles set usage_count = usage_count + 1 where id = p_user_id;
  return query select true, v_limit - v_usage - 1, v_plan;
end;
$$;

grant execute on function public.reserve_usage(uuid) to authenticated;

create or replace function public.refund_usage(p_user_id uuid)
returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() <> 'service_role' then
    raise exception 'not_allowed';
  end if;
  update public.profiles
  set usage_count = greatest(usage_count - 1, 0)
  where id = p_user_id
    and usage_month = date_trunc('month', now())::date
    and usage_count > 0;
  return found;
end;
$$;

revoke all on function public.refund_usage(uuid) from public, anon, authenticated;
grant execute on function public.refund_usage(uuid) to service_role;

create table if not exists public.payment_orders (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  plan text not null check (plan in ('premium')),
  amount_uzs integer not null check (amount_uzs = 29000),
  status text not null default 'pending' check (status in ('pending','paid','cancelled','failed')),
  provider_payment_id text unique,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

alter table public.payment_orders enable row level security;
drop policy if exists "payment_orders_service_role_all" on public.payment_orders;
create policy "payment_orders_service_role_all" on public.payment_orders for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
drop policy if exists "payment_orders_select_own" on public.payment_orders;
create policy "payment_orders_select_own" on public.payment_orders for select using (auth.uid() = user_id);
drop policy if exists "payment_orders_insert_own" on public.payment_orders;
create policy "payment_orders_insert_own" on public.payment_orders for insert with check (auth.uid() = user_id);

-- Atomically mark the Payme order paid and activate the user's Premium plan.
alter table public.payment_orders
  add column if not exists perform_time bigint;

drop function if exists public.activate_premium_from_payme(text, integer);

create function public.activate_premium_from_payme(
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
  set plan = 'premium', monthly_limit = 1500,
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


-- Persist Payme's creation timestamp so repeated CreateTransaction callbacks are idempotent.
alter table public.payment_orders
  add column if not exists provider_create_time bigint;
