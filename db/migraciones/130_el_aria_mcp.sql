-- El ARIA MCP (Paso 1, 2026-12-02): el servidor de autorización propio, las conexiones y la herramienta que le
-- faltaba al Triage.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- QUÉ ES
--
-- Los managed agents de GoHighLevel dejan el Supabase MCP (que entra como `postgres`, salta la RLS y acepta SQL libre)
-- y se conectan al ARIA MCP: `https://app.ariaia.com/api/mcp`. La persona aprueba la conexión con su usuario de
-- Comando Central (OAuth 2.1 con PKCE) y elige la subcuenta; desde ahí cada llamada del agente corre como
-- `app_inquilino` con el ámbito de ESA cuenta (`lib/mcp/`).
--
--   1 · `identidad.clientes_de_oauth`        quién pide tokens (GoHighLevel, por registro dinámico o a mano)
--   2 · `identidad.pedidos_de_autorizacion`  un pedido de autorización y su código de un solo uso
--   3 · `identidad.conexiones_del_mcp`       una subcuenta conectada: la persona, la organización y la cuenta
--   4 · `identidad.tokens_del_mcp`           los tokens de acceso y de refresco, guardados por su huella
--   5 · `identidad.llamadas_del_mcp`         el registro de cada llamada, SIN los argumentos (llevan datos personales)
--   6 · `agentes.consultar_cuadrante`        lo que el Triage leía con un `select` directo sobre la vista
--
-- Las cinco tablas son de identidad: sólo las lee y escribe `app_identidad`, con la RLS forzada, como las conexiones
-- de Meta (la `101`). Ningún secreto se guarda en claro: los tokens y los códigos, por su SHA-256 (son 32 bytes al
-- azar, sin diccionario que probar, como las sesiones).
-- ═════════════════════════════════════════════════════════════════════════════

-- ─── 1 · Los clientes de OAuth ────────────────────────────────────────────────────
create table if not exists identidad.clientes_de_oauth (
  client_id       text primary key check (client_id ~ '^[A-Za-z0-9_-]{8,100}$'),
  nombre          text not null check (char_length(nombre) between 1 and 200),
  redirect_uris   text[] not null check (cardinality(redirect_uris) between 1 and 10),
  origen          text not null check (origen in ('dcr', 'manual')),
  secreto_hash    text check (secreto_hash ~ '^[0-9a-f]{64}$'),
  creado_el       timestamptz not null default now(),
  ultimo_uso_el   timestamptz
);
comment on table identidad.clientes_de_oauth is
  'Quién pide tokens al servidor de autorización del ARIA MCP (130): GoHighLevel por registro dinámico (dcr) o uno cargado a mano. secreto_hash nulo = cliente público (PKCE obligatorio).';
comment on column identidad.clientes_de_oauth.nombre is 'El nombre que dice el cliente. NO verificado: la pantalla de aprobación lo muestra como tal.';
comment on column identidad.clientes_de_oauth.redirect_uris is 'Las direcciones de retorno exactas. El servidor además exige que estén en la lista de dominios permitidos.';

-- ─── 2 · Los pedidos de autorización ──────────────────────────────────────────────
create table if not exists identidad.pedidos_de_autorizacion (
  id                uuid primary key default gen_random_uuid(),
  client_id         text not null references identidad.clientes_de_oauth (client_id) on delete cascade,
  redirect_uri      text not null check (char_length(redirect_uri) <= 2000),
  state             text check (char_length(state) <= 2000),
  code_challenge    text not null check (code_challenge ~ '^[A-Za-z0-9_-]{43,128}$'),
  resource          text check (char_length(resource) <= 2000),
  scope             text check (char_length(scope) <= 500),
  creado_el         timestamptz not null default now(),
  vence_el          timestamptz not null,
  -- Lo que se llena al aprobar:
  usuario_id        uuid references identidad.usuarios (id) on delete cascade,
  org_id            uuid references identidad.organizaciones (id) on delete cascade,
  cuenta_id         uuid,
  codigo_hash       text unique check (codigo_hash ~ '^[0-9a-f]{64}$'),
  codigo_vence_el   timestamptz,
  usado_el          timestamptz,
  foreign key (org_id, cuenta_id) references identidad.cuentas (org_id, id) on delete cascade,
  check ((codigo_hash is null) = (usuario_id is null) and (codigo_hash is null) = (cuenta_id is null))
);
comment on table identidad.pedidos_de_autorizacion is
  'Un pedido de autorización del ARIA MCP (130): nace al llegar a /api/oauth/autorizar (vence en 10 minutos) y, cuando la persona aprueba en /conectar, recibe la persona, la cuenta y el código de un solo uso (60 segundos), guardado por su huella.';

-- ─── 3 · Las conexiones ───────────────────────────────────────────────────────────
create table if not exists identidad.conexiones_del_mcp (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references identidad.organizaciones (id) on delete cascade,
  cuenta_id           uuid not null,
  usuario_id          uuid not null references identidad.usuarios (id) on delete cascade,
  client_id           text not null references identidad.clientes_de_oauth (client_id) on delete cascade,
  por_la_plataforma   boolean not null default false,
  creada_el           timestamptz not null default now(),
  ultimo_uso_el       timestamptz,
  revocada_el         timestamptz,
  revocada_por        uuid references identidad.usuarios (id) on delete set null,
  motivo              text check (char_length(motivo) <= 300),
  unique (org_id, id),
  foreign key (org_id, cuenta_id) references identidad.cuentas (org_id, id) on delete cascade
);
create index if not exists conexiones_del_mcp_por_cuenta on identidad.conexiones_del_mcp (org_id, cuenta_id) where revocada_el is null;
comment on table identidad.conexiones_del_mcp is
  'Una subcuenta de GoHighLevel conectada al ARIA MCP (130): la persona que aprobó, la organización y la cuenta. Cada llamada del agente corre con el ámbito de ESA cuenta, y se comprueba que la persona siga activa y con acceso.';
comment on column identidad.conexiones_del_mcp.usuario_id is 'Quién aprobó. Si por_la_plataforma, es una persona de ARIA que conectó a nombre del cliente (y el cliente lo ve como «conectado por ARIA»).';

-- ─── 4 · Los tokens ───────────────────────────────────────────────────────────────
create table if not exists identidad.tokens_del_mcp (
  hash               text primary key check (hash ~ '^[0-9a-f]{64}$'),
  conexion_id        uuid not null references identidad.conexiones_del_mcp (id) on delete cascade,
  tipo               text not null check (tipo in ('acceso', 'refresco')),
  familia            uuid not null,
  creado_el          timestamptz not null default now(),
  vence_el           timestamptz not null,
  reemplazado_el     timestamptz
);
create index if not exists tokens_del_mcp_por_familia on identidad.tokens_del_mcp (familia);
create index if not exists tokens_del_mcp_por_conexion on identidad.tokens_del_mcp (conexion_id);
comment on table identidad.tokens_del_mcp is
  'Los tokens del ARIA MCP (130), por su SHA-256. El de refresco rota en cada uso (reemplazado_el); reusar uno ya reemplazado fuera de la gracia revoca toda la familia.';

-- ─── 5 · Las llamadas ─────────────────────────────────────────────────────────────
create table if not exists identidad.llamadas_del_mcp (
  id            bigint generated always as identity primary key,
  conexion_id   uuid not null references identidad.conexiones_del_mcp (id) on delete cascade,
  herramienta   text not null check (char_length(herramienta) <= 100),
  agente        text check (char_length(agente) <= 60),
  ok            boolean not null,
  codigo        text check (char_length(codigo) <= 10),
  ms            integer not null check (ms >= 0),
  bytes         integer not null check (bytes >= 0),
  corrida_id    uuid,
  ocurrio_el    timestamptz not null default now()
);
create index if not exists llamadas_del_mcp_por_conexion on identidad.llamadas_del_mcp (conexion_id, ocurrio_el desc);
comment on table identidad.llamadas_del_mcp is
  'Cada llamada a una herramienta del ARIA MCP (130): qué, si anduvo, cuánto tardó y pesó. SIN los argumentos ni la respuesta: llevan datos de personas.';

-- ─── Permisos de las cinco: sólo identidad ────────────────────────────────────────
do $$
declare
  t text;
begin
  foreach t in array array['clientes_de_oauth', 'pedidos_de_autorizacion', 'conexiones_del_mcp', 'tokens_del_mcp', 'llamadas_del_mcp'] loop
    execute format('alter table identidad.%I enable row level security', t);
    execute format('alter table identidad.%I force row level security', t);
    execute format('revoke all on identidad.%I from public', t);
    execute format('grant select, insert, update, delete on identidad.%I to app_identidad', t);
    execute format('drop policy if exists %I on identidad.%I', t || '_identidad', t);
    execute format('create policy %I on identidad.%I for all to app_identidad using (true) with check (true)', t || '_identidad', t);
  end loop;
end $$;

-- ─── 6 · agentes.consultar_cuadrante ──────────────────────────────────────────────
-- El Triage consultaba el cuadrante de un lead con un `select` directo sobre `negocio.respuestas_por_lead`. Por el
-- ARIA MCP no hay SQL libre: es esta función, con la RLS del inquilino. Sólo con la organización de la sesión puesta
-- (el ARIA MCP siempre la pone): sin ella, con un rol que salta la RLS, vería el lead de cualquier empresa.
create or replace function agentes.consultar_cuadrante(p_ghl_contact_id text) returns jsonb
language plpgsql stable security invoker set search_path = pg_catalog, negocio, pg_temp
as $$
declare
  v record;
begin
  if nullif(btrim(current_setting('app.org_id', true)), '') is null then
    raise exception 'consultar_cuadrante se usa desde el ARIA MCP, con la organización de la sesión' using errcode = '42501';
  end if;
  if nullif(btrim(p_ghl_contact_id), '') is null then
    raise exception 'Falta el ghl_contact_id.' using errcode = '22023';
  end if;
  select r.triage_cuadrante_de_clasificacion as cuadrante,
         r.procedencia -> 'triage_cuadrante_de_clasificacion' as procedencia
    into v
    from negocio.respuestas_por_lead r
   where r.ghl_contact_id = p_ghl_contact_id
   order by r.actualizado_el desc nulls last
   limit 1;
  if not found then
    return jsonb_build_object('ok', true, 'ghl_contact_id', p_ghl_contact_id, 'cuadrante', null,
                              'motivo', 'El lead no tiene respuestas de los agentes en esta subcuenta.');
  end if;
  return jsonb_build_object('ok', true, 'ghl_contact_id', p_ghl_contact_id, 'cuadrante', v.cuadrante,
                            'razon', v.procedencia ->> 'razon', 'guardado_el', v.procedencia ->> 'guardado_el');
end $$;
comment on function agentes.consultar_cuadrante(text) is
  'El cuadrante que el Triage guardó para un lead de la cuenta de la sesión (130). Sin corrida: es una consulta. Sólo con app.org_id puesto.';

revoke all on function agentes.consultar_cuadrante(text) from public;
grant execute on function agentes.consultar_cuadrante(text) to app_inquilino, agente_mcp;
