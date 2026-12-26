-- 152 · El Welcome de los compradores de ARIA: su empresa de nivel 2 y el lead del que salió.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ (2026-12-26)
--
-- Los compradores de una empresa de nivel 2 ya tienen su Welcome en la plataforma (145): el enlace del Brief les crea una
-- cuenta de nivel 3 DENTRO de la empresa que les vendió. Los de ARIA seguían en welcome.ariaia.com, con el n8n armando su
-- ficha de cliente 2. Pedido de la jefatura: que el proceso sea el mismo, sin n8n.
--
-- La diferencia es qué nace. Quien le compra a ARIA es una EMPRESA (nivel 2): la activación le crea su propia organización
-- y a la persona, su administradora. No entra en `identidad.compradores`, que ata la cuenta del comprador y el lead a la
-- MISMA organización: acá el lead vive en ARIA y el comprador en otra.
--
-- ── LAS UNICIDADES Y LAS CLAVES ─────────────────────────────────────────────────
--   · un lead de ARIA se activa UNA vez: dos activaciones a la vez chocan acá, y la segunda no deja nada;
--   · una empresa puede tener varias (le volvió a comprar a ARIA, con otro contacto): `/welcome` abre la última, como con
--     el cliente final que compró dos veces;
--   · todas cascadean, como en la 145: si el lead se borra, la empresa queda y `/welcome` le responde que no tiene Welcome;
--     si la empresa se borra, el vínculo se va con ella (no hace falta en `QUE_LO_IMPIDE`).
--
-- Las respuestas siguen en `negocio.onboardings`, en la cuenta VENDEDORA: para ARIA, la suya. El Research las encuentra con
-- la herramienta de siempre (`leer_ficha_de_cliente_2`, 142), que mira ahí primero y después la tabla de Walter: lo que ya
-- se llenó en welcome.ariaia.com se sigue leyendo.
--
-- Sólo identidad, como la 145: la escribe la activación y la lee la sesión.
-- ═════════════════════════════════════════════════════════════════════════════

create table if not exists identidad.empresas_compradoras (
  -- La empresa de nivel 2 que nació (o se sumó) al activar.
  org_id               uuid not null references identidad.organizaciones (id) on delete cascade,
  -- Quién le vendió y dónde vive el lead: la cuenta de ARIA.
  org_vendedora_id     uuid not null,
  cuenta_vendedora_id  uuid not null,
  contacto_id          uuid not null,
  activado_el          timestamptz not null default now(),
  primary key (org_id, contacto_id),
  constraint empresas_compradoras_una_por_contacto unique (org_vendedora_id, contacto_id),
  constraint empresas_compradoras_otra_empresa check (org_id <> org_vendedora_id),
  constraint empresas_compradoras_cuenta_vendedora
    foreign key (org_vendedora_id, cuenta_vendedora_id) references identidad.cuentas (org_id, id) on delete cascade,
  constraint empresas_compradoras_el_contacto_de_la_cuenta_vendedora
    foreign key (org_vendedora_id, cuenta_vendedora_id, contacto_id) references negocio.contactos (org_id, cuenta_id, id) on delete cascade
);

comment on table identidad.empresas_compradoras is
  'La empresa de nivel 2 que le compró a ARIA (152): nace al activar el enlace del Brief (/welcome/activar/[token]) y apunta al lead del que salió. Un lead, una sola vez; una empresa que volvió a comprar tiene varias. /welcome abre la última.';
comment on column identidad.empresas_compradoras.org_id is 'La empresa del comprador.';
comment on column identidad.empresas_compradoras.contacto_id is 'El lead de ARIA que compró. Un lead se activa una sola vez.';

alter table identidad.empresas_compradoras enable row level security;
alter table identidad.empresas_compradoras force row level security;
revoke all on identidad.empresas_compradoras from public;
grant select, insert on identidad.empresas_compradoras to app_identidad;
drop policy if exists empresas_compradoras_identidad on identidad.empresas_compradoras;
create policy empresas_compradoras_identidad on identidad.empresas_compradoras for all to app_identidad using (true) with check (true);

comment on table negocio.onboardings is
  'El Welcome del comprador (142): lo que respondió en app.ariaia.com/welcome, la ficha de cliente 2 armada con eso, y lo que se escribió en GHL. Una fila por lead, en la cuenta que le vendió. Desde la 152 también los compradores de ARIA.';
