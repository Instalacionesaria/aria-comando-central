-- 145 · El Welcome de cada comprador: su cuenta de nivel 3 y el vínculo con el lead que la originó.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ (tanda G del nivel 2, 2026-12-18)
--
-- Decisión del usuario: el Welcome sale de la página pública con token de F1 (`/onboarding/[token]`) y pasa a la
-- plataforma, con login (`app.ariaia.com/welcome`). La primera vez que el comprador abre el enlace que le manda el Brief
-- (`/welcome/activar/[token]`, el mismo token firmado de F1) elige su contraseña y la plataforma le crea, en UNA
-- transacción:
--   · su cuenta de nivel 3, dentro de la empresa que le vendió (una cuenta propia, no la del vendedor);
--   · su usuario, limitado a esa cuenta (el cliente final de la 087);
--   · el VÍNCULO de esta tabla: esa cuenta → (la cuenta vendedora, el contacto del lead).
--
-- El vínculo es lo único que dice de qué lead es un comprador: `/welcome` lo lee desde la sesión (la persona → su cuenta
-- → esta fila) y nunca de algo que mande el navegador. Hasta hoy no existía: cruzar por correo acertaba 3 de 11.
--
-- ── LAS DOS UNICIDADES ──────────────────────────────────────────────────────────
--   · una fila por cuenta del comprador (la clave primaria): una cuenta de nivel 3 es de un solo lead;
--   · una fila por contacto: un lead se activa UNA vez. Dos activaciones simultáneas del mismo enlace chocan acá, y la
--     segunda no deja nada (su transacción entera se deshace).
--
-- ── LAS CLAVES FORÁNEAS, Y POR QUÉ TODAS CASCADEAN ─────────────────────────────
--   · la cuenta del comprador: si se borra, el vínculo ya no apunta a nada;
--   · la cuenta vendedora y el contacto (compuesta con la cuenta, como la 142): si el lead se borra, el vínculo se va con
--     él. La cuenta y el usuario del comprador quedan (con su auditoría); `/welcome` le responde que no tiene Welcome.
--     Frenar el borrado del contacto por esto haría que la baja de un lead dependa de un comprador, que no es su dueño.
--   · ninguna apunta a `organizaciones` ni a `usuarios`: no frenan el borrado de una empresa ni de una persona (las
--     cuentas ya cascadean desde la empresa), y no hacen falta en `QUE_LO_IMPIDE` (`lib/administracion/borrado.ts`).
--
-- Es la primera tabla de identidad con una clave foránea a negocio. La comprobación de la clave la hace la base con el
-- dueño de la tabla y sin RLS (así son las claves foráneas en PostgreSQL), así que `app_identidad` sigue sin ningún
-- permiso sobre `negocio.contactos`: la frontera entre los dos dominios no se mueve.
--
-- ── LOS PERMISOS ────────────────────────────────────────────────────────────────
-- Sólo identidad, como las del ARIA MCP: lo escribe la activación (`lib/welcome/activar.ts`) y lo lee la sesión. Se
-- inserta y se lee; no se edita ni se borra desde la aplicación (lo borra la cascada).
--
-- ARIA (nivel 1) no cambia: sigue con welcome.ariaia.com y el n8n de Walter, y no escribe acá.
-- ═════════════════════════════════════════════════════════════════════════════

create table if not exists identidad.compradores (
  org_id               uuid not null,
  -- La cuenta de nivel 3 del comprador, creada al activarse.
  cuenta_id            uuid not null,
  -- La cuenta de la empresa que le vendió, donde vive el lead.
  cuenta_vendedora_id  uuid not null,
  contacto_id          uuid not null,
  activado_el          timestamptz not null default now(),
  primary key (org_id, cuenta_id),
  constraint compradores_un_vinculo_por_contacto unique (org_id, contacto_id),
  constraint compradores_otra_cuenta check (cuenta_id <> cuenta_vendedora_id),
  constraint compradores_cuenta_del_comprador
    foreign key (org_id, cuenta_id) references identidad.cuentas (org_id, id) on delete cascade,
  constraint compradores_cuenta_vendedora
    foreign key (org_id, cuenta_vendedora_id) references identidad.cuentas (org_id, id) on delete cascade,
  constraint compradores_el_contacto_de_la_cuenta_vendedora
    foreign key (org_id, cuenta_vendedora_id, contacto_id) references negocio.contactos (org_id, cuenta_id, id) on delete cascade
);
create index if not exists compradores_por_cuenta_vendedora on identidad.compradores (org_id, cuenta_vendedora_id);

comment on table identidad.compradores is
  'El comprador de una empresa de nivel 2 (145): su cuenta de nivel 3, creada al activar el enlace del Brief (/welcome/activar/[token]), y el lead del que salió (la cuenta vendedora y el contacto). Una fila por cuenta y una por contacto. /welcome la lee desde la sesión. ARIA no escribe acá.';
comment on column identidad.compradores.cuenta_id is 'La cuenta de nivel 3 del comprador, dentro de la empresa que le vendió.';
comment on column identidad.compradores.cuenta_vendedora_id is 'La cuenta de la empresa donde vive el lead (la del token del enlace).';
comment on column identidad.compradores.contacto_id is 'El lead que compró. Un lead se activa una sola vez.';

alter table identidad.compradores enable row level security;
alter table identidad.compradores force row level security;
revoke all on identidad.compradores from public;
grant select, insert on identidad.compradores to app_identidad;
drop policy if exists compradores_identidad on identidad.compradores;
create policy compradores_identidad on identidad.compradores for all to app_identidad using (true) with check (true);
