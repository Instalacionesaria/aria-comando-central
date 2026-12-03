-- 134 · El cuadrante sólo en los inputs: fuera la columna del Triage de la tabla de respuestas.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ (pedido del usuario del 2026-12-03)
--
-- Desde la 132 el Triage está retirado y el cuadrante vigente vive en negocio.inputs_de_los_agentes
-- (cuadrante_de_clasificacion, que sigue al campo contact.cuadrante_de_clasificacion de GHL). La columna
-- triage_cuadrante_de_clasificacion de negocio.respuestas_de_los_agentes quedó sólo con historia (49 leads, revisados el
-- 2026-12-03: 46 iguales en los inputs, 1 que GHL cambió después y 2 que el usuario vuelve a poner en GHL). Se borra,
-- con lo que sólo servía para escribirla:
--   · la vista negocio.respuestas_por_lead, que la nombra (se recrea sin ella);
--   · la sección respuestas_de_los_agentes del expediente, que la mostraba (queda sólo la procedencia);
--   · agentes.registrar_cuadrante y la fila del catálogo de salidas (el Triage ya no tenía salida vigente).
-- Las claves triage_cuadrante_de_clasificacion que quedan dentro de procedencia son historia de qué corrida escribió qué;
-- no se tocan (el migrador no ve filas). Reaplicable.
-- ═════════════════════════════════════════════════════════════════════════════

-- ─── 1 · La vista que la nombra, la función que la escribía y su fila del catálogo ──

drop view if exists negocio.respuestas_por_lead;
drop function if exists agentes.registrar_cuadrante(uuid, text, text);
delete from catalogo.salidas_de_los_agentes where clave = 'triage_cuadrante_de_clasificacion';

-- ─── 2 · El expediente, sin la columna ───────────────────────────────────────────
-- La sección respuestas_de_los_agentes queda con la procedencia (qué dejó cada agente y cuándo). El resto, igual que
-- en la 132 (create or replace: mismas columnas, mismo orden).
create or replace view negocio.expediente_del_lead with (security_invoker = true) as
  select k.org_id, k.cuenta_id, k.id as contacto_id, k.ghl_contact_id,
    jsonb_strip_nulls(jsonb_build_object('nombre', k.nombre, 'empresa', k.empresa, 'etapa', k.etapa_estandar, 'salida', k.salida,
      'cuadrante_del_crm', k.cuadrante, 'canal_de_entrada', k.canal_de_entrada, 'fuente', k.fuente_estandar, 'pais', k.pais,
      'alta_en_el_crm', k.alta_en_el_crm, 'no_contactar', k.no_contactar_desde is not null)) as identidad,
    nullif(agentes._respuestas(k.org_id, k.cuenta_id, k.id), '{}'::jsonb) as formulario,
    (select jsonb_object_agg(e.tipo, e.n) from (select ev.tipo, count(*) as n from negocio.eventos ev
       where ev.org_id = k.org_id and ev.cuenta_id = k.cuenta_id and ev.contacto_id = k.id
         and ev.fuente not in ('ghl_managed_agents', 'comando_central') group by ev.tipo) e) as comportamiento,
    nullif(agentes._atribucion(k.org_id, k.cuenta_id, k.id), '{}'::jsonb) as atribucion,
    (select jsonb_build_object('total', count(*), 'recortado', count(*) > 50,
              'ultimos', (select jsonb_agg(jsonb_build_object('el', m2.enviado_el, 'canal', coalesce(m2.canal_estandar::text, m2.canal),
                                 'autor', m2.autor, 'texto', left(m2.cuerpo, 1000)) order by m2.enviado_el)
                            from (select * from negocio.mensajes m3 where m3.org_id = k.org_id and m3.cuenta_id = k.cuenta_id
                                     and m3.contacto_id = k.id order by m3.enviado_el desc limit 50) m2))
       from negocio.mensajes m where m.org_id = k.org_id and m.cuenta_id = k.cuenta_id and m.contacto_id = k.id
     having count(*) > 0) as conversacion,
    (select jsonb_agg(jsonb_build_object('cita_id', ci.id, 'inicio_el', ci.inicio_el, 'tipo', ci.tipo, 'estado', ci.estado_ghl,
              'asistio', ci.asistio, 'cuadrante_al_agendar', ci.cuadrante_al_agendar) order by ci.inicio_el)
       from negocio.citas ci where ci.org_id = k.org_id and ci.cuenta_id = k.cuenta_id and ci.contacto_id = k.id) as agenda,
    (select jsonb_agg(jsonb_build_object('llamada_id', l.id, 'tipo', l.tipo, 'inicio_el', l.inicio_el,
              'duracion_segundos', l.duracion_segundos, 'resumen', l.resumen,
              'transcripcion', (select left(t.texto, 4000) from negocio.transcripciones t where t.org_id = l.org_id
                                   and t.cuenta_id = l.cuenta_id and t.llamada_id = l.id order by t.creada_el desc limit 1),
              'transcripcion_recortada', (select length(t.texto) > 4000 from negocio.transcripciones t where t.org_id = l.org_id
                                   and t.cuenta_id = l.cuenta_id and t.llamada_id = l.id order by t.creada_el desc limit 1))
              order by l.inicio_el)
       from negocio.llamadas l where l.org_id = k.org_id and l.cuenta_id = k.cuenta_id and l.contacto_id = k.id) as llamadas,
    agentes._o(jsonb_build_object(
      'clasificaciones', (select jsonb_agg(jsonb_build_object('cuadrante', c.cuadrante, 'origen', c.origen, 'el', c.clasificado_el)
                             order by c.clasificado_el)
                            from negocio.clasificaciones c where c.org_id = k.org_id and c.cuenta_id = k.cuenta_id and c.contacto_id = k.id)))
      as triaje,
    agentes._o(jsonb_build_object(
      'confirmados', (select jsonb_agg(jsonb_build_object('id', r.id, 'salida', r.salida, 'monto_usd', r.monto_usd, 'el', r.creado_el)
                         order by r.creado_el)
                        from negocio.resultados r where r.org_id = k.org_id and r.cuenta_id = k.cuenta_id and r.contacto_id = k.id)))
      as resultado,
    (select jsonb_agg(jsonb_build_object('fuente', 'publica:' || p.id, 'tipo', p.tipo, 'url', p.url, 'extracto', left(p.extracto, 1000),
              'observada_el', p.observada_el) order by p.observada_el)
       from negocio.fuentes_publicas p where p.org_id = k.org_id and p.cuenta_id = k.cuenta_id and p.contacto_id = k.id
         and not exists (select 1 from negocio.corridas_de_agente cx where cx.org_id = p.org_id and cx.cuenta_id = p.cuenta_id
                      and cx.id = p.corrida_id and cx.estado in ('fallida', 'reemplazada', 'cancelada')))
      as evidencia_publica,
    (select jsonb_agg(jsonb_build_object('corrida_id', c.id, 'agente', c.agente, 'estado', c.estado, 'modo', c.modo, 'motivo', c.motivo,
              'identificado_por', c.identificado_por, 'abierta_el', c.abierta_el, 'terminada_el', c.terminada_el) order by c.abierta_el)
       from negocio.corridas_de_agente c where c.org_id = k.org_id and c.cuenta_id = k.cuenta_id and c.contacto_id = k.id) as corridas,
    -- 118: qué dejó cada agente en respuestas_de_los_agentes y cuándo, sin el HTML (se lee con agentes.leer_respuesta).
    -- 134: sin la columna del Triage; el cuadrante está en la sección inputs.
    (select jsonb_strip_nulls(jsonb_build_object('procedencia', r.procedencia))
       from negocio.respuestas_de_los_agentes r
      where r.org_id = k.org_id and r.cuenta_id = k.cuenta_id and r.contacto_id = k.id) as respuestas_de_los_agentes,
    -- 132: lo que el lead respondió, en columnas (con los nulos: así se ve qué falta).
    (select to_jsonb(i) - 'org_id' - 'cuenta_id' - 'contacto_id'
       from negocio.inputs_de_los_agentes i
      where i.org_id = k.org_id and i.cuenta_id = k.cuenta_id and i.contacto_id = k.id) as inputs
  from negocio.contactos k;
comment on view negocio.expediente_del_lead is
  'El expediente de cada lead (115; 119 sin ficha, evaluación, objeciones ni seguimientos; 124 sin brief, research, kickoff, icp, categoría y oferta, precio ni embudo: esas salidas están en respuestas_de_los_agentes; 132 con la empresa y la sección inputs; 134 sin la columna del Triage): una fila por contacto y una columna jsonb por sección, con lo vigente de cada una. Una sección vacía es null; lo largo se recorta y lo dice. Sin teléfono ni correo. Se lee siempre filtrando por contacto_id.';
revoke all on negocio.expediente_del_lead from public, app_inquilino;
grant select on negocio.expediente_del_lead to app_inquilino, agente_mcp;

-- ─── 3 · La columna ──────────────────────────────────────────────────────────────

alter table negocio.respuestas_de_los_agentes drop column if exists triage_cuadrante_de_clasificacion;
comment on table negocio.respuestas_de_los_agentes is
  'Lo que deja cada managed agent (118): una fila por lead y una columna por agente, en el orden del flujo (catalogo.salidas_de_los_agentes). Escribe sólo agentes.guardar_respuesta (y guardar_secciones); la versión anterior de una columna queda en la salida de su corrida. Lo que el lead respondió, el cuadrante incluido, está al lado, en negocio.inputs_de_los_agentes (132; 134 sin la columna del Triage).';

-- ─── 4 · La vista, sin la columna ────────────────────────────────────────────────

create view negocio.respuestas_por_lead with (security_invoker = true) as
  select r.org_id, r.cuenta_id, r.contacto_id, k.ghl_contact_id, k.nombre, k.email,
         r.sales_assistant_ficha_de_lead_1,
         r.sales_coach_ficha_de_lead_2,
         r.brief_ficha_de_cliente_1,
         r.research_market_research,
         r.estratega_oferta,
         r.procedencia, r.creado_el, r.actualizado_el
    from negocio.respuestas_de_los_agentes r
    join negocio.contactos k on k.org_id = r.org_id and k.cuenta_id = r.cuenta_id and k.id = r.contacto_id;
comment on view negocio.respuestas_por_lead is
  'Una fila por lead con lo que dejó cada managed agent, en el orden del flujo (118; 124 con Research y Estratega; 132 sin el agendamiento y 134 sin el cuadrante del Triage, que están en negocio.inputs_de_los_agentes). Para agregar una salida, recrearla con la columna nueva al lado de la de su agente.';
revoke all on negocio.respuestas_por_lead from public, app_inquilino;
grant select on negocio.respuestas_por_lead to app_inquilino, agente_mcp;
