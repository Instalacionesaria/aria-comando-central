-- 153 · El formulario de cliente: el lead pagó.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ (pedido del usuario, 2026-12-28)
--
-- Cuando un lead paga, el equipo llenaba un formulario de GoHighLevel y una automatización le ponía la etiqueta `compro`,
-- que arranca al Brief. Ahora lo hace la plataforma: el equipo lo llena en `/form-cliente` y el servidor escribe los
-- campos y pone la etiqueta en la subcuenta de la empresa.
--
-- Se guarda cada envío, y no sólo lo que quedó en GHL, por tres cosas:
--   · la subcuenta de una empresa todavía no tiene los campos del pago (no están en el snapshot): sin esto se perderían;
--   · el modo `test` (sólo ARIA) trae lo que en un cliente real sale de la llamada; el Brief, el Research y el Estratega
--     lo reciben al abrir su corrida (`lib/formCliente/delTest.ts`);
--   · en el `test`, al terminar el Brief la plataforma dispara al Research sola: `research_el` hace que sea una vez.
--
-- Una fila por envío, no por lead: un cliente puede volver a comprar.
-- ═════════════════════════════════════════════════════════════════════════════

create table if not exists negocio.formularios_de_cliente (
  org_id        uuid not null references identidad.organizaciones (id),
  id            uuid not null default gen_random_uuid(),
  cuenta_id     uuid not null,
  contacto_id   uuid not null,
  modo          text not null check (modo in ('original', 'test')),
  -- Lo que se respondió, por clave del formulario (`lib/formCliente/formulario.ts`).
  respuestas    jsonb not null check (jsonb_typeof(respuestas) = 'object' and octet_length(respuestas::text) <= 40000),
  -- Quién lo envió. Se suelta si se borra a la persona: el envío es del cliente.
  enviado_por   uuid references identidad.usuarios (id) on delete set null,
  enviado_el    timestamptz not null default now(),
  -- Qué pasó en GHL: los campos que no estaban en la subcuenta, y los fallos.
  en_ghl        jsonb not null default '{}'::jsonb check (jsonb_typeof(en_ghl) = 'object'),
  -- Cuándo GHL aceptó la etiqueta `compro`. Nulo: no quedó puesta, y se puede volver a enviar.
  compro_el     timestamptz,
  -- Sólo en el test: cuándo se disparó al Research al terminar el Brief.
  research_el   timestamptz,
  primary key (org_id, id),
  foreign key (org_id, cuenta_id) references identidad.cuentas (org_id, id),
  constraint formularios_de_cliente_misma_cuenta_que_el_contacto
    foreign key (org_id, cuenta_id, contacto_id) references negocio.contactos (org_id, cuenta_id, id) on delete cascade,
  check (modo = 'test' or research_el is null)
);
comment on table negocio.formularios_de_cliente is
  'El formulario que el equipo llena cuando un lead paga (153): lo respondido, quién lo envió y si quedó la etiqueta compro en GHL. Una fila por envío. El modo test es la demostración de los agentes de ARIA.';

create index if not exists formularios_de_cliente_por_contacto
  on negocio.formularios_de_cliente (org_id, cuenta_id, contacto_id, enviado_el desc);

select negocio.aplicar_aislamiento_de_cuenta('negocio.formularios_de_cliente', true);

-- Lo escribe la plataforma como inquilino. No se borra ni se cambia lo respondido. El agente no lo lee de la tabla.
revoke all on negocio.formularios_de_cliente from app_inquilino, agente_mcp;
grant select on negocio.formularios_de_cliente to app_inquilino;
grant insert (org_id, cuenta_id, contacto_id, modo, respuestas, enviado_por, enviado_el) on negocio.formularios_de_cliente to app_inquilino;
grant update (en_ghl, compro_el, research_el) on negocio.formularios_de_cliente to app_inquilino;
