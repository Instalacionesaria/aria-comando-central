-- Las instrucciones y skills de los agentes viven en el ARIA MCP (Paso 2, 2026-12-07).
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ
--
-- Hasta acá las instrucciones y skills de cada managed agent se pegan en GoHighLevel, y el snapshot que se le da a un
-- cliente las lleva enteras: se pueden copiar y revender, y cambiarlas obliga a entrar al GHL de cada cliente. Desde
-- el Paso 2 el agente del snapshot es un «cascarón»: lo único que dice es «pide tus instrucciones al ARIA MCP». El
-- texto vive acá, como archivos `.md` que ARIA sube, cambia, borra y restaura desde el panel `/mcp`, sin tocar código
-- ni redesplegar.
--
--   · un DOCUMENTO es un `.md` de un agente: sus instrucciones, una skill (o, para el Paso 3, la guía de la entrevista);
--     el de ARIA (sin organización) es el BASE; uno de una organización o de una cuenta lo reemplaza para ellas;
--   · cada cambio es una VERSIÓN nueva, que nunca se edita ni se borra (historia y restaurar);
--   · cada vez que un agente pide un documento queda una ENTREGA: qué versión recibió y en qué conexión.
--
-- Tres tablas de identidad: lo lee el servidor, después de validar el token del agente o la sesión de ARIA. El inquilino no ve
-- el método de ARIA.
-- ═════════════════════════════════════════════════════════════════════════════

-- ─── 1 · Los documentos ───────────────────────────────────────────────────────────
create table if not exists identidad.documentos_de_los_agentes (
  id          uuid primary key default gen_random_uuid(),
  agente      text not null check (agente ~ '^[a-z][a-z0-9_]{1,59}$'),
  tipo        text not null check (tipo in ('instrucciones', 'skill', 'guia_de_entrevista')),
  nombre      text not null check (nombre ~ '^[a-z0-9][a-z0-9_-]{0,79}$'),
  org_id      uuid references identidad.organizaciones (id) on delete cascade,
  cuenta_id   uuid,
  borrado_el  timestamptz,
  creado_el   timestamptz not null default now(),
  foreign key (org_id, cuenta_id) references identidad.cuentas (org_id, id) on delete cascade,
  check (cuenta_id is null or org_id is not null),
  check (tipo <> 'instrucciones' or nombre = 'instrucciones')
);
create unique index if not exists documentos_de_los_agentes_uno_por_alcance
  on identidad.documentos_de_los_agentes (agente, tipo, nombre, org_id, cuenta_id) nulls not distinct;
comment on table identidad.documentos_de_los_agentes is
  'Un .md de un agente (136): sus instrucciones (nombre = instrucciones), una skill o la guía de la entrevista. Sin org_id es el base de ARIA; con org_id, el de esa organización; con cuenta_id, el de esa cuenta. Gana el más específico. borrado_el = vuelve al siguiente (la historia queda).';

-- ─── 2 · Las versiones: sólo se agregan ───────────────────────────────────────────
create table if not exists identidad.versiones_de_los_documentos (
  id                    uuid primary key default gen_random_uuid(),
  documento_id          uuid not null references identidad.documentos_de_los_agentes (id) on delete cascade,
  numero                integer not null check (numero >= 1),
  -- Un texto de Postgres no puede tener el carácter nulo: no hace falta revisarlo.
  contenido             text not null check (octet_length(contenido) between 1 and 262144),
  sha256                text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  bytes                 integer not null check (bytes >= 1),
  origen                text not null check (origen in ('subida', 'restauracion', 'ia')),
  basada_en_version_id  uuid references identidad.versiones_de_los_documentos (id),
  estado                text not null default 'publicada' check (estado in ('publicada', 'borrador')),
  nota                  text check (char_length(nota) <= 500),
  creada_por            uuid references identidad.usuarios (id) on delete set null,
  creada_el             timestamptz not null default now(),
  unique (documento_id, numero)
);
comment on table identidad.versiones_de_los_documentos is
  'Cada versión de un documento (136). Nunca se edita ni se borra: restaurar es una versión nueva con el texto de una vieja. La vigente es la publicada de número más alto. Los borradores (origen ia, Paso 3) no se entregan hasta publicarse.';

-- Lo único que pasa:
--   · publicar un borrador: cambia el estado de borrador a publicada y NADA más;
--   · la base misma poniendo en null a quien la creó, cuando se borra a esa persona (`on delete set null`);
--   · el borrado en cascada de una organización o de una cuenta: su documento ya no existe.
create or replace function identidad.versiones_inmutables() returns trigger
language plpgsql security invoker set search_path = pg_catalog
as $$
begin
  if tg_op = 'UPDATE' and old.estado = 'borrador' and new.estado = 'publicada'
     and (to_jsonb(new) - 'estado') = (to_jsonb(old) - 'estado') then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.creada_por is not null and new.creada_por is null
     and (to_jsonb(new) - 'creada_por') = (to_jsonb(old) - 'creada_por') then
    return new;
  end if;
  if tg_op = 'DELETE' and not exists (select 1 from identidad.documentos_de_los_agentes d where d.id = old.documento_id) then
    return old;
  end if;
  raise exception 'Las versiones de un documento no se editan ni se borran: sube una nueva.' using errcode = 'P0001';
end $$;
drop trigger if exists versiones_inmutables on identidad.versiones_de_los_documentos;
create trigger versiones_inmutables before update or delete on identidad.versiones_de_los_documentos
  for each row execute function identidad.versiones_inmutables();

-- ─── 3 · Las entregas ─────────────────────────────────────────────────────────────
create table if not exists identidad.entregas_de_los_documentos (
  id             bigint generated always as identity primary key,
  conexion_id    uuid not null references identidad.conexiones_del_mcp (id) on delete cascade,
  version_id     uuid not null references identidad.versiones_de_los_documentos (id) on delete cascade,
  agente         text not null,
  parte          integer not null check (parte >= 1),
  entregada_el   timestamptz not null default now()
);
create index if not exists entregas_de_los_documentos_por_conexion on identidad.entregas_de_los_documentos (conexion_id, agente, entregada_el desc);
comment on table identidad.entregas_de_los_documentos is
  'Cada vez que un agente pidió un documento por el ARIA MCP (136): qué versión y qué parte, en qué conexión. abrir_corrida anota la versión de las instrucciones que el agente recibió.';

-- ─── Permisos: sólo identidad, con la RLS forzada ─────────────────────────────────
do $$
declare
  t text;
begin
  foreach t in array array['documentos_de_los_agentes', 'versiones_de_los_documentos', 'entregas_de_los_documentos'] loop
    execute format('alter table identidad.%I enable row level security', t);
    execute format('alter table identidad.%I force row level security', t);
    execute format('revoke all on identidad.%I from public', t);
    execute format('grant select, insert, update on identidad.%I to app_identidad', t);
    execute format('drop policy if exists %I on identidad.%I', t || '_identidad', t);
    execute format('create policy %I on identidad.%I for all to app_identidad using (true) with check (true)', t || '_identidad', t);
  end loop;
end $$;
revoke all on function identidad.versiones_inmutables() from public;

-- ─── El uso de la IA del adaptador (Paso 3) ───────────────────────────────────────
-- El adaptador reescribe con Claude los bloques adaptables de las instrucciones de un agente para un cliente. Gasta
-- la llave de ARIA y se anota en negocio.uso_de_ia como los demás: el `check` suma su clave (la 200 lo cruza con
-- AGENTES_DE_USO de lib/agentes/uso.ts).
alter table negocio.uso_de_ia drop constraint if exists uso_de_ia_agente_check;
alter table negocio.uso_de_ia add constraint uso_de_ia_agente_check check (agente in (
  'executive', 'plan', 'reunion', 'brief', 'objeciones',
  'fundaciones_generar', 'fundaciones_conversar', 'fundaciones_rellenar',
  'espia', 'auditor', 'auditor_mejora',
  'analizador_clasificar', 'analizador_analizar', 'analizador_ficha',
  'adaptador'
));
