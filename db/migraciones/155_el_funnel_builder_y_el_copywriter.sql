-- 155 · Dos agentes más después del Estratega: el Funnel Builder y el Copywriter.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ (pedido del usuario, 2026-12-28)
--
-- El Estratega dejaba la oferta y ahí terminaba la cadena. Ahora sigue sola, en orden:
--   · el Funnel Builder deja lo que una persona instala en GoHighLevel: el formulario de calificación, el prompt del agente
--     de chat, el del agente de voz y el de la landing;
--   · el Copywriter escribe el guion del VSL y los anuncios.
-- Con el modelo de siempre: una columna por agente, por secciones y en tandas, como el Research y el Estratega. No vuelven los
-- entregables ni sus funciones (113 y 114, borradas en la 124), aunque los documentos del equipo los nombren.
--
-- SIN APROBACIÓN (decisión del usuario): corren seguidos. La plataforma pone la etiqueta del que sigue cuando el anterior
-- guarda (`lib/mcp/pedidos.ts`); ningún agente la pone.
--
-- LOS PEDIDOS. Cada arranque de estos dos agentes es una fila de `negocio.pedidos_a_los_agentes`: el que deja la cadena
-- (`siguiente`) y los que hace una persona desde Comando Central (`cambios` en algunas secciones, o `anuncios_nuevos`). De
-- la fila salen la clave de la corrida (así una etiqueta repetida no corre dos veces, y dos pedidos el mismo día sí), y lo que
-- se le dice al agente. En un pedido de una persona la corrida nace con las secciones vigentes ya puestas, con la forma de una
-- tanda en curso (125): el agente manda sólo la que cambia y las demás no se pierden.
--
-- El Funnel Builder lleva plantilla (sus piezas son fijas y obligatorias). El Copywriter no: cada ronda de anuncios suma una
-- sección (`anuncios_2`, `anuncios_3`…), y con plantilla la base rechazaría una que no esté en ella. Qué secciones no pueden
-- faltarle lo mira el servidor.
-- ═════════════════════════════════════════════════════════════════════════════

-- ─── 1 · Los agentes ─────────────────────────────────────────────────────────────

update catalogo.agentes
   set disparadores = '{estrategia_lista}', requiere_aprobacion = false, sujeto = 'contacto', cuenta_de_trabajo = 'contacto', vigente = true
 where clave = 'funnel_builder';

insert into catalogo.agentes (clave, nombre, departamento, sujeto, cuenta_de_trabajo, objetivo, disparadores, requiere_aprobacion, orden) values
  ('copywriter', 'Copywriter', 'marketing', 'contacto', 'contacto',
   'Que el cliente tenga el guion de su video de ventas y sus anuncios, con las palabras de su mercado.', '{embudo_listo}', false, 8)
on conflict (clave) do nothing;

-- ─── 2 · Sus salidas ─────────────────────────────────────────────────────────────

-- El estilo es el de la estrategia: son del mismo expediente. Se le suma sólo el recuadro de los prompts.
insert into catalogo.salidas_de_los_agentes (clave, agente, orden, tipo, nombre, descripcion, por_secciones, envoltura, plantilla, secciones_obligatorias)
select 'funnel_builder_embudo', 'funnel_builder', 9, 'html', 'Embudo',
       'Lo que se instala en GoHighLevel: el formulario de calificación, los prompts de los agentes de chat y de voz y el de la landing. El agente lo guarda por secciones (155).',
       true,
       replace(regexp_replace(e.envoltura, '<title>[^<]*</title>', '<title>Embudo</title>'), '</style>', x.css || '</style>'),
       $pla$<header class="top"><div class="top-in"><div class="brand"><b>Embudo</b></div>
<nav class="tabs"><a href="#resumen">Resumen</a><a href="#formulario">Formulario</a><a href="#agente_chat">Agente de chat</a><a href="#agente_voz">Agente de voz</a><a href="#landing">Landing</a></nav>
</div></header>
<main>
<section id="resumen" class="pestana">
{{seccion:resumen}}
</section>
<section id="formulario" class="pestana">
{{seccion:formulario}}
</section>
<section id="agente_chat" class="pestana">
{{seccion:agente_chat}}
</section>
<section id="agente_voz" class="pestana">
{{seccion:agente_voz}}
</section>
<section id="landing" class="pestana">
{{seccion:landing}}
{{seccion:landing_2}}
</section>
</main>$pla$,
       '{resumen,formulario,agente_chat,agente_voz,landing}'
  from catalogo.salidas_de_los_agentes e,
       (select E'pre.copiar{white-space:pre-wrap;overflow-wrap:anywhere;margin:12px 0 20px;padding:16px 18px;border:1px solid var(--line-strong);border-radius:12px;background:var(--bg-alt);font-family:var(--mono);font-size:13px;line-height:1.6}\npre.copiar+pre.copiar{margin-top:-8px}\n' as css) x
 where e.clave = 'estratega_oferta'
on conflict (clave) do nothing;

insert into catalogo.salidas_de_los_agentes (clave, agente, orden, tipo, nombre, descripcion, por_secciones, envoltura)
select 'copywriter_guion_y_anuncios', 'copywriter', 10, 'html', 'Guion y anuncios',
       'El guion del VSL y los anuncios, una sección por ronda. El agente lo guarda por secciones (155).',
       true,
       replace(regexp_replace(e.envoltura, '<title>[^<]*</title>', '<title>Guion y anuncios</title>'), '</style>',
         E'body{max-width:1080px;margin:0 auto;padding:24px 20px 80px}\nbody>section{padding:32px 0;border-bottom:1px solid var(--line)}\n</style>')
  from catalogo.salidas_de_los_agentes e
 where e.clave = 'funnel_builder_embudo'
on conflict (clave) do nothing;

do $$
begin
  -- Un `insert … select` sin su origen no falla: no inserta nada.
  if (select count(*) from catalogo.salidas_de_los_agentes where clave in ('funnel_builder_embudo', 'copywriter_guion_y_anuncios') and envoltura is not null) <> 2 then
    raise exception '155: faltó la salida de alguno de los dos agentes';
  end if;
end $$;

-- ─── 3 · Las columnas ────────────────────────────────────────────────────────────

alter table negocio.respuestas_de_los_agentes
  add column if not exists funnel_builder_embudo text check (funnel_builder_embudo is null
                                                              or octet_length(funnel_builder_embudo) between 1 and 1048576),
  add column if not exists copywriter_guion_y_anuncios text check (copywriter_guion_y_anuncios is null
                                                                    or octet_length(copywriter_guion_y_anuncios) between 1 and 1048576);
comment on column negocio.respuestas_de_los_agentes.funnel_builder_embudo is
  '7 · Funnel Builder: lo que se instala en GoHighLevel (155). Lo arma agentes.guardar_secciones.';
comment on column negocio.respuestas_de_los_agentes.copywriter_guion_y_anuncios is
  '8 · Copywriter: el guion del VSL y los anuncios (155). Lo arma agentes.guardar_secciones.';

alter table negocio.respuestas_de_los_agentes drop constraint if exists respuestas_el_html_sin_contenido_activo;
alter table negocio.respuestas_de_los_agentes add constraint respuestas_el_html_sin_contenido_activo check (
  (sales_assistant_ficha_de_lead_1 is null or agentes._reglas_del_html(sales_assistant_ficha_de_lead_1) = '[]'::jsonb)
  and (sales_coach_ficha_de_lead_2 is null or agentes._reglas_del_html(sales_coach_ficha_de_lead_2) = '[]'::jsonb)
  and (brief_ficha_de_cliente_1 is null or agentes._reglas_del_html(brief_ficha_de_cliente_1) = '[]'::jsonb)
  and (research_market_research is null or agentes._reglas_del_html(research_market_research) = '[]'::jsonb)
  and (estratega_oferta is null or agentes._reglas_del_html(estratega_oferta) = '[]'::jsonb)
  and (funnel_builder_embudo is null or agentes._reglas_del_html(funnel_builder_embudo) = '[]'::jsonb)
  and (copywriter_guion_y_anuncios is null or agentes._reglas_del_html(copywriter_guion_y_anuncios) = '[]'::jsonb));

grant update (funnel_builder_embudo, copywriter_guion_y_anuncios) on negocio.respuestas_de_los_agentes to app_inquilino, agente_mcp;

drop view if exists negocio.respuestas_por_lead;
create view negocio.respuestas_por_lead with (security_invoker = true) as
  select r.org_id, r.cuenta_id, r.contacto_id, k.ghl_contact_id, k.nombre, k.email,
         r.sales_assistant_ficha_de_lead_1,
         r.sales_coach_ficha_de_lead_2,
         r.brief_ficha_de_cliente_1,
         r.research_market_research,
         r.estratega_oferta,
         r.funnel_builder_embudo,
         r.copywriter_guion_y_anuncios,
         r.procedencia, r.creado_el, r.actualizado_el
    from negocio.respuestas_de_los_agentes r
    join negocio.contactos k on k.org_id = r.org_id and k.cuenta_id = r.cuenta_id and k.id = r.contacto_id;
comment on view negocio.respuestas_por_lead is
  'Una fila por lead con lo que dejó cada managed agent, en el orden del flujo (118; 124 con Research y Estratega; 132 sin el agendamiento y 134 sin el cuadrante del Triage, que están en negocio.inputs_de_los_agentes; 155 con el Funnel Builder y el Copywriter). Para agregar una salida, recrearla con la columna nueva al lado de la de su agente.';
revoke all on negocio.respuestas_por_lead from public, app_inquilino;
grant select on negocio.respuestas_por_lead to app_inquilino, agente_mcp;

-- ─── 4 · Los pedidos ─────────────────────────────────────────────────────────────

create table if not exists negocio.pedidos_a_los_agentes (
  org_id         uuid not null references identidad.organizaciones (id),
  id             uuid not null default gen_random_uuid(),
  cuenta_id      uuid not null,
  contacto_id    uuid not null,
  agente         text not null references catalogo.agentes (clave),
  -- `siguiente`: lo deja la cadena. Los otros dos, una persona.
  tipo           text not null check (tipo in ('siguiente', 'cambios', 'anuncios_nuevos')),
  -- Qué rehacer (sólo en `cambios`).
  secciones      text[] not null default '{}' check (cardinality(secciones) <= 12),
  nota           text check (nota is null or char_length(nota) between 1 and 2000),
  pedido_por     uuid references identidad.usuarios (id) on delete set null,
  pedido_el      timestamptz not null default now(),
  -- Cuándo GoHighLevel aceptó la etiqueta que arranca al agente. Nulo: no quedó puesta.
  etiqueta_el    timestamptz,
  -- La corrida que lo tomó. Nulo: el agente todavía no arrancó.
  corrida_id     uuid,
  -- Lo reemplazó un pedido más nuevo antes de que el agente arrancara.
  reemplazado_el timestamptz,
  primary key (org_id, id),
  foreign key (org_id, cuenta_id) references identidad.cuentas (org_id, id),
  constraint pedidos_a_los_agentes_misma_cuenta_que_el_contacto
    foreign key (org_id, cuenta_id, contacto_id) references negocio.contactos (org_id, cuenta_id, id) on delete cascade,
  constraint pedidos_a_los_agentes_su_corrida
    foreign key (org_id, cuenta_id, corrida_id) references negocio.corridas_de_agente (org_id, cuenta_id, id) on delete cascade,
  check ((tipo = 'cambios') = (cardinality(secciones) > 0))
);
comment on table negocio.pedidos_a_los_agentes is
  'Cada arranque del Funnel Builder y del Copywriter (155): el que deja la cadena al terminar el agente anterior, y los cambios o anuncios nuevos que pide una persona desde Comando Central. De la fila sale la clave de la corrida.';

create index if not exists pedidos_a_los_agentes_por_contacto
  on negocio.pedidos_a_los_agentes (org_id, cuenta_id, contacto_id, agente, pedido_el desc);
-- Uno solo a la espera por lead y agente: dos clics seguidos no dejan dos.
create unique index if not exists pedidos_a_los_agentes_uno_a_la_espera
  on negocio.pedidos_a_los_agentes (org_id, cuenta_id, contacto_id, agente)
  where corrida_id is null and reemplazado_el is null;

select negocio.aplicar_aislamiento_de_cuenta('negocio.pedidos_a_los_agentes', true);

-- Los escribe la plataforma como inquilino; lo pedido no se cambia ni se borra. El agente lo recibe al abrir su corrida.
revoke all on negocio.pedidos_a_los_agentes from app_inquilino, agente_mcp;
grant select on negocio.pedidos_a_los_agentes to app_inquilino;
grant insert (org_id, cuenta_id, contacto_id, agente, tipo, secciones, nota, pedido_por) on negocio.pedidos_a_los_agentes to app_inquilino;
grant update (etiqueta_el, corrida_id, reemplazado_el) on negocio.pedidos_a_los_agentes to app_inquilino;
