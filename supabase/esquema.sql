-- Base de datos de FITNESS (Supabase). Un entrenador y sus clientes.
-- Regla general: cada cliente solo ve lo suyo; el entrenador ve a todos sus clientes.
-- Cada documento lo escribe una sola persona: "cliente_datos" el cliente, "cliente_plan" el entrenador.

-- ---------- Tablas ----------
create table public.perfiles (
  id uuid primary key references auth.users(id) on delete cascade,
  rol text not null check (rol in ('c','t')),
  nombre text not null default ''
);
create unique index un_solo_entrenador on public.perfiles (rol) where rol = 't';

-- Código de un solo uso para crear la cuenta del entrenador.
create table public.invitacion_entrenador (
  codigo text primary key,
  usado boolean not null default false
);

create function public.codigo_nuevo() returns text
language sql volatile set search_path = '' as $$
  select upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
$$;

create table public.clientes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  nombre text not null check (length(nombre) between 1 and 60),
  objetivo text not null default '' check (length(objetivo) <= 60),
  plan text not null default 'Plan mensual' check (length(plan) between 1 and 40),
  monto numeric(10,2) not null default 0 check (monto >= 0 and monto < 100000),
  vence date not null default current_date,
  metodo text not null default '' check (length(metodo) <= 20),
  activo boolean not null default true,
  codigo text unique default public.codigo_nuevo(),
  creado timestamptz not null default now()
);

create table public.cliente_datos (
  cliente_id uuid primary key references public.clientes(id) on delete cascade,
  datos jsonb not null default '{}'::jsonb check (length(datos::text) < 3000000),
  version integer not null default 0
);
create table public.cliente_plan (
  cliente_id uuid primary key references public.clientes(id) on delete cascade,
  plan jsonb not null default '{}'::jsonb check (length(plan::text) < 200000),
  version integer not null default 0
);

create table public.ajustes (
  id integer primary key default 1 check (id = 1),
  cfg jsonb not null default '{}'::jsonb check (length(cfg::text) < 20000),
  privado jsonb not null default '{}'::jsonb check (length(privado::text) < 500000)
);
insert into public.ajustes default values;

create table public.reservas (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  dia date not null,
  hora text not null check (hora ~ '^[0-2][0-9]:00$'),
  es_virtual boolean not null default false,
  unique (dia, hora)
);
create index on public.reservas (cliente_id);

create table public.mensajes (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  de text not null check (de in ('c','t')),
  texto text not null check (length(texto) between 1 and 2000),
  creado timestamptz not null default now()
);
create index on public.mensajes (cliente_id, creado);

create table public.avisos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  para text not null check (para in ('c','t')),
  titulo text not null check (length(titulo) <= 140),
  texto text not null default '' check (length(texto) <= 300),
  tipo text not null default 'info' check (length(tipo) <= 12),
  leido boolean not null default false,
  creado timestamptz not null default now()
);
create index on public.avisos (cliente_id, para, creado desc);

create table public.comprobantes (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  estado text not null default 'pendiente' check (estado in ('pendiente','confirmado','rechazado')),
  metodo text not null check (length(metodo) <= 20),
  archivo text not null default '' check (length(archivo) <= 60),
  img text not null default '' check (length(img) < 600000),
  creado timestamptz not null default now()
);
create unique index un_comprobante_pendiente on public.comprobantes (cliente_id) where estado = 'pendiente';

create table public.pagos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  monto numeric(10,2) not null check (monto >= 0),
  metodo text not null default '' check (length(metodo) <= 20),
  dia date not null default current_date
);
create index on public.pagos (dia);
create index on public.pagos (cliente_id);

-- ---------- Quién es quién ----------
create function public.es_entrenador() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.perfiles where id = (select auth.uid()) and rol = 't')
$$;
create function public.mi_cliente() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.clientes where user_id = (select auth.uid()) and activo
$$;

-- ---------- Alta de cuentas: solo con código ----------
create function public.al_crear_usuario() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  cod text := upper(regexp_replace(coalesce(new.raw_user_meta_data->>'codigo', ''), '[^A-Za-z0-9]', '', 'g'));
  cli public.clientes;
begin
  if cod = '' then raise exception 'codigo_invalido'; end if;
  update public.invitacion_entrenador set usado = true where codigo = cod and not usado;
  if found then
    insert into public.perfiles (id, rol, nombre)
    values (new.id, 't', left(coalesce(new.raw_user_meta_data->>'nombre', ''), 60));
    return new;
  end if;
  update public.clientes set user_id = new.id, codigo = null
   where codigo = cod and user_id is null and activo returning * into cli;
  if cli.id is null then raise exception 'codigo_invalido'; end if;
  insert into public.perfiles (id, rol, nombre) values (new.id, 'c', cli.nombre);
  return new;
end $$;
create trigger al_crear_usuario after insert on auth.users
  for each row execute function public.al_crear_usuario();

create function public.al_crear_cliente() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.cliente_datos (cliente_id) values (new.id);
  insert into public.cliente_plan (cliente_id) values (new.id);
  return new;
end $$;
create trigger al_crear_cliente after insert on public.clientes
  for each row execute function public.al_crear_cliente();

create function public.subir_version() returns trigger
language plpgsql set search_path = '' as $$
begin new.version := old.version + 1; return new; end $$;
create trigger subir_version before update on public.cliente_datos
  for each row execute function public.subir_version();
create trigger subir_version before update on public.cliente_plan
  for each row execute function public.subir_version();

-- ---------- Funciones que usa la app ----------
-- Horas ocupadas, sin decir por quién.
create function public.horas_ocupadas() returns table (dia date, hora text)
language sql stable security definer set search_path = '' as $$
  select r.dia, r.hora from public.reservas r
   where r.dia >= current_date - 1 and (public.es_entrenador() or public.mi_cliente() is not null)
$$;

-- Registra un pago una sola vez, alarga la membresía 30 días y cierra el comprobante.
create function public.registrar_pago(p_id uuid, p_cliente uuid, p_metodo text, p_hoy date) returns void
language plpgsql set search_path = '' as $$
declare m numeric;
begin
  if not public.es_entrenador() then raise exception 'sin_permiso'; end if;
  if abs(p_hoy - current_date) > 1 then raise exception 'fecha'; end if;
  select monto into m from public.clientes where id = p_cliente for update;
  if m is null then raise exception 'cliente'; end if;
  insert into public.pagos (id, cliente_id, monto, metodo, dia)
  values (p_id, p_cliente, m, p_metodo, p_hoy) on conflict (id) do nothing;
  if not found then return; end if;
  update public.clientes set vence = greatest(vence, p_hoy) + 30, metodo = p_metodo where id = p_cliente;
  update public.comprobantes set estado = 'confirmado' where cliente_id = p_cliente and estado = 'pendiente';
end $$;

-- ---------- Permisos ----------
alter table public.perfiles enable row level security;
alter table public.invitacion_entrenador enable row level security;
alter table public.clientes enable row level security;
alter table public.cliente_datos enable row level security;
alter table public.cliente_plan enable row level security;
alter table public.ajustes enable row level security;
alter table public.reservas enable row level security;
alter table public.mensajes enable row level security;
alter table public.avisos enable row level security;
alter table public.comprobantes enable row level security;
alter table public.pagos enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.es_entrenador(), public.mi_cliente(), public.horas_ocupadas(),
  public.registrar_pago(uuid, uuid, text, date), public.codigo_nuevo() to authenticated;

grant select on public.perfiles, public.clientes, public.cliente_datos, public.cliente_plan,
  public.reservas, public.mensajes, public.avisos, public.comprobantes, public.pagos to authenticated;
grant select (id, cfg, privado) on public.ajustes to authenticated;
grant insert (id, nombre, objetivo, plan, monto, vence) on public.clientes to authenticated;
grant update (nombre, objetivo, plan, monto, vence, metodo, activo) on public.clientes to authenticated;
grant update (datos) on public.cliente_datos to authenticated;
grant update (plan) on public.cliente_plan to authenticated;
grant update (cfg, privado) on public.ajustes to authenticated;
grant insert (id, cliente_id, dia, hora, es_virtual), delete on public.reservas to authenticated;
grant insert (id, cliente_id, de, texto) on public.mensajes to authenticated;
grant insert (id, cliente_id, para, titulo, texto, tipo), update (leido) on public.avisos to authenticated;
grant insert (id, cliente_id, metodo, archivo, img), update (estado), delete on public.comprobantes to authenticated;
grant insert (id, cliente_id, monto, metodo, dia) on public.pagos to authenticated;

create policy ver on public.perfiles for select to authenticated using (id = (select auth.uid()));

create policy ver on public.clientes for select to authenticated
  using ((select public.es_entrenador()) or id = (select public.mi_cliente()));
create policy crear on public.clientes for insert to authenticated with check ((select public.es_entrenador()));
create policy cambiar on public.clientes for update to authenticated
  using ((select public.es_entrenador())) with check ((select public.es_entrenador()));

create policy ver on public.cliente_datos for select to authenticated
  using ((select public.es_entrenador()) or cliente_id = (select public.mi_cliente()));
create policy cambiar on public.cliente_datos for update to authenticated
  using (cliente_id = (select public.mi_cliente())) with check (cliente_id = (select public.mi_cliente()));

create policy ver on public.cliente_plan for select to authenticated
  using ((select public.es_entrenador()) or cliente_id = (select public.mi_cliente()));
create policy cambiar on public.cliente_plan for update to authenticated
  using ((select public.es_entrenador())) with check ((select public.es_entrenador()));

-- Los datos de pago y el enlace de videollamada los leen los clientes por "datos_entrenador".
create policy ver on public.ajustes for select to authenticated using ((select public.es_entrenador()));
create policy cambiar on public.ajustes for update to authenticated
  using ((select public.es_entrenador())) with check ((select public.es_entrenador()));
create function public.datos_entrenador() returns jsonb
language sql stable security definer set search_path = '' as $$
  select cfg from public.ajustes where public.mi_cliente() is not null or public.es_entrenador()
$$;
revoke execute on function public.datos_entrenador() from public, anon;
grant execute on function public.datos_entrenador() to authenticated;

create policy ver on public.reservas for select to authenticated
  using ((select public.es_entrenador()) or cliente_id = (select public.mi_cliente()));
create policy crear on public.reservas for insert to authenticated
  with check (cliente_id = (select public.mi_cliente()) and dia between current_date - 1 and current_date + 31);
create policy borrar on public.reservas for delete to authenticated
  using ((select public.es_entrenador()) or cliente_id = (select public.mi_cliente()));

create policy ver on public.mensajes for select to authenticated
  using ((select public.es_entrenador()) or cliente_id = (select public.mi_cliente()));
create policy crear on public.mensajes for insert to authenticated
  with check ((de = 't' and (select public.es_entrenador())) or (de = 'c' and cliente_id = (select public.mi_cliente())));

create policy ver on public.avisos for select to authenticated
  using ((para = 't' and (select public.es_entrenador())) or (para = 'c' and cliente_id = (select public.mi_cliente())));
create policy crear on public.avisos for insert to authenticated
  with check ((select public.es_entrenador()) or cliente_id = (select public.mi_cliente()));
create policy leer on public.avisos for update to authenticated
  using ((para = 't' and (select public.es_entrenador())) or (para = 'c' and cliente_id = (select public.mi_cliente())));

create policy ver on public.comprobantes for select to authenticated
  using ((select public.es_entrenador()) or cliente_id = (select public.mi_cliente()));
create policy crear on public.comprobantes for insert to authenticated
  with check (cliente_id = (select public.mi_cliente()) and estado = 'pendiente');
create policy revisar on public.comprobantes for update to authenticated
  using ((select public.es_entrenador())) with check ((select public.es_entrenador()));
create policy borrar on public.comprobantes for delete to authenticated
  using (cliente_id = (select public.mi_cliente()) and estado = 'pendiente');

create policy ver on public.pagos for select to authenticated using ((select public.es_entrenador()));
create policy crear on public.pagos for insert to authenticated with check ((select public.es_entrenador()));
