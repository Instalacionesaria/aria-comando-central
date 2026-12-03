-- 132 · Los inputs de los agentes: lo que el lead respondió, en columnas, al lado de lo que dejan los agentes.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ (reunión del 2026-12-03)
--
-- El flujo principal cambió:
--   · El managed agent Triage se elimina. El cuadrante lo pone un workflow de GHL («calificador») en el custom field
--     contact.cuadrante_de_clasificacion, y una automatización lo manda a la base (el aviso contacto.actualizado relee
--     el contacto entero) ANTES de ofrecer agendar.
--   · Lo que el lead respondió queda en columnas, en negocio.inputs_de_los_agentes: una fila por lead, complementaria de
--     negocio.respuestas_de_los_agentes. Las 10 preguntas del formulario, las 5 del setter de DM, el cuadrante y los
--     campos de la cita (que el workflow de la cita escribe en el contacto). Siempre el último valor: la historia ya
--     está en negocio.respuestas_del_lead.
--   · El Sales Assistant es el primer agente (único disparo: la cita agendada). Lee todo de la base, nunca de GHL, y
--     corre con lo que haya: sólo no corre si no tiene nada del formulario, del setter ni del cuadrante.
--   · El agendamiento pasa a la tabla nueva: se quitan sales_assistant_estado_del_agendamiento,
--     sales_assistant_fecha_del_agendamiento y agentes.registrar_agendamiento (127).
--
-- La tabla la llena un disparador sobre negocio.contactos (como los de la 106): el id del campo de GHL → su fieldKey
-- (negocio.campos_del_crm) → la columna (catalogo.campos_de_los_inputs). Los clientes del snapshot tienen los mismos
-- fieldKeys, así que el catálogo sirve para todos.
--
-- El relleno de los contactos que ya están NO va acá: la migración corre como migrador, que con la RLS forzada no ve
-- filas. Se corre aparte como postgres (ver el final). Reaplicable.
-- ═════════════════════════════════════════════════════════════════════════════

-- ─── 1 · El catálogo: qué campo del CRM va a qué columna ─────────────────────────

create table if not exists catalogo.campos_de_los_inputs (
  columna        text primary key check (columna ~ '^(formulario|setter|cita)_[a-z0-9_]{1,55}$'),
  clave_del_crm  text not null unique check (clave_del_crm !~ '^contact\.' and length(clave_del_crm) between 1 and 200),
  grupo          text not null check (grupo in ('formulario', 'setter', 'cita')),
  orden          smallint not null unique,
  nombre         text not null,
  vigente        boolean not null default true
);
comment on table catalogo.campos_de_los_inputs is
  'Qué custom field de GHL (su fieldKey, sin «contact.») va a qué columna de negocio.inputs_de_los_agentes (132). Formulario y setter cuentan para que el Sales Assistant corra; la cita no.';

insert into catalogo.campos_de_los_inputs (columna, clave_del_crm, grupo, orden, nombre) values
  ('formulario_tipo_de_negocio', 'qu_tipo_de_negocio_tienes', 'formulario', 1, '¿Qué tipo de negocio tienes?'),
  ('formulario_a_quien_ayuda', 'a_qu_clientes_ayudas_y_qu_resultado_les_entregas', 'formulario', 2, '¿A qué clientes ayudas y qué resultado les entregas?'),
  ('formulario_clientes_activos', 'cuntos_clientes_activos_tienes', 'formulario', 3, '¿Cuántos clientes activos tienes?'),
  ('formulario_ticket_promedio', 'cunto_te_paga_al_mes_en_promedio_cada_cliente', 'formulario', 4, '¿Cuánto te paga al mes, en promedio, cada cliente?'),
  ('formulario_freno_principal', 'qu_est_frenando_el_crecimiento_de_tu_agencia_hoy', 'formulario', 5, '¿Qué está frenando el crecimiento de tu agencia hoy?'),
  ('formulario_ejemplo_real', 'elige_el_problema_que_ms_te_pesa_y_cuntanos_un_ejemplo_real_de_los_ltimos_3_meses', 'formulario', 6, 'El problema que más le pesa y un ejemplo real de los últimos 3 meses'),
  ('formulario_meta_a_6_meses', 'a_cunto_quieres_llevar_tu_facturacin_mensual_en_los_prximos_6_meses', 'formulario', 7, '¿A cuánto quieres llevar tu facturación mensual en los próximos 6 meses?'),
  ('formulario_inversion_mayor_a_2000', 'si_encajamos_y_tenemos_cupos_tienes_un_monto_mayor_a_2000_para_invertir_en_tu_negocio', 'formulario', 8, '¿Tienes un monto mayor a $2,000 para invertir en tu negocio?'),
  ('formulario_confirmacion_por_whatsapp', 'te_escribiremos_por_whatsapp_para_confirmar_tu_llamada_si_no_respondes_liberamos_el_horario_para_otra_agencia_nos_confirmars', 'formulario', 9, '¿Confirmará la llamada por WhatsApp?'),
  ('formulario_instagram_o_web', 'instagram_de_tu_agencia_tuagencia', 'formulario', 10, '¿Cuál es el Instagram o la web de tu agencia?'),
  ('setter_tipo_de_negocio', 'tipo_de_negocio', 'setter', 11, 'Tipo de negocio (setter de DM)'),
  ('setter_cuanto_paga_el_cliente', 'cuanto_paga_el_cliente', 'setter', 12, 'Cuánto paga el cliente (setter de DM)'),
  ('setter_clientes_activos', 'clientes_activos', 'setter', 13, 'Clientes activos (setter de DM)'),
  ('setter_nombre_completo', 'nombre_completo_ia', 'setter', 14, 'Nombre completo (setter de DM)'),
  ('setter_sondeo_de_inversion', 'sondeo_de_inversion', 'setter', 15, 'Sondeo de inversión (setter de DM)'),
  ('cita_fecha_de_reunion', 'fecha_de_reunion', 'cita', 16, 'Fecha de la reunión'),
  ('cita_hora_de_reunion', 'hora_de_reunion', 'cita', 17, 'Hora de la reunión'),
  ('cita_dia_de_reunion', 'dia_de_reunion', 'cita', 18, 'Día de la reunión'),
  ('cita_dia_de_la_semana', 'dia_de_la_semana', 'cita', 19, 'Día de la semana'),
  ('cita_link_del_meet', 'link_del_meets', 'cita', 20, 'Link del Meet'),
  ('cita_link_reagenda', '_link_reagenda', 'cita', 21, 'Link para reagendar'),
  ('cita_fuente_de_lead', 'fuente_de_lead', 'cita', 22, 'Fuente del lead'),
  ('cita_respuesta_del_video_precall', 'respuesta_del_video_precall', 'cita', 23, 'Respuesta del video precall'),
  ('cita_video_precall', '_video_precall', 'cita', 24, 'Video precall (cuánto vio)')
on conflict do nothing;
grant select on catalogo.campos_de_los_inputs to app_inquilino, agente_mcp;

-- ─── 2 · La tabla ────────────────────────────────────────────────────────────────

create table if not exists negocio.inputs_de_los_agentes (
  org_id                               uuid not null references identidad.organizaciones (id),
  cuenta_id                            uuid not null,
  contacto_id                          uuid not null,
  -- El formulario inicial (meta y landing)
  formulario_tipo_de_negocio           text check (length(formulario_tipo_de_negocio) <= 4000),
  formulario_a_quien_ayuda             text check (length(formulario_a_quien_ayuda) <= 4000),
  formulario_clientes_activos          text check (length(formulario_clientes_activos) <= 4000),
  formulario_ticket_promedio           text check (length(formulario_ticket_promedio) <= 4000),
  formulario_freno_principal           text check (length(formulario_freno_principal) <= 4000),
  formulario_ejemplo_real              text check (length(formulario_ejemplo_real) <= 4000),
  formulario_meta_a_6_meses            text check (length(formulario_meta_a_6_meses) <= 4000),
  formulario_inversion_mayor_a_2000    text check (length(formulario_inversion_mayor_a_2000) <= 4000),
  formulario_confirmacion_por_whatsapp text check (length(formulario_confirmacion_por_whatsapp) <= 4000),
  formulario_instagram_o_web           text check (length(formulario_instagram_o_web) <= 4000),
  -- El setter de DM (IG)
  setter_tipo_de_negocio               text check (length(setter_tipo_de_negocio) <= 4000),
  setter_cuanto_paga_el_cliente        text check (length(setter_cuanto_paga_el_cliente) <= 4000),
  setter_clientes_activos              text check (length(setter_clientes_activos) <= 4000),
  setter_nombre_completo               text check (length(setter_nombre_completo) <= 4000),
  setter_sondeo_de_inversion           text check (length(setter_sondeo_de_inversion) <= 4000),
  -- La calificación (la pone el workflow de GHL; es contactos.cuadrante)
  cuadrante_de_clasificacion           catalogo.clave references catalogo.cuadrantes (clave),
  -- La cita (la escribe el workflow de la cita en el contacto)
  cita_fecha_de_reunion                text check (length(cita_fecha_de_reunion) <= 4000),
  cita_hora_de_reunion                 text check (length(cita_hora_de_reunion) <= 4000),
  cita_dia_de_reunion                  text check (length(cita_dia_de_reunion) <= 4000),
  cita_dia_de_la_semana                text check (length(cita_dia_de_la_semana) <= 4000),
  cita_link_del_meet                   text check (length(cita_link_del_meet) <= 4000),
  cita_link_reagenda                   text check (length(cita_link_reagenda) <= 4000),
  cita_fuente_de_lead                  text check (length(cita_fuente_de_lead) <= 4000),
  cita_respuesta_del_video_precall     text check (length(cita_respuesta_del_video_precall) <= 4000),
  cita_video_precall                   text check (length(cita_video_precall) <= 4000),
  cita_el                              timestamptz,
  creado_el                            timestamptz not null default now(),
  actualizado_el                       timestamptz not null default now(),
  primary key (org_id, cuenta_id, contacto_id),
  foreign key (org_id, cuenta_id) references identidad.cuentas (org_id, id),
  constraint inputs_misma_cuenta_que_el_contacto
    foreign key (org_id, cuenta_id, contacto_id) references negocio.contactos (org_id, cuenta_id, id) on delete cascade
);
comment on table negocio.inputs_de_los_agentes is
  'Lo que el lead respondió, en columnas (132): el formulario, el setter de DM, el cuadrante y la cita. Una fila por lead, complementaria de negocio.respuestas_de_los_agentes. La llena sola un disparador de negocio.contactos con el último valor de cada campo del CRM (catalogo.campos_de_los_inputs); la historia está en negocio.respuestas_del_lead. El expediente la expone como la sección inputs.';
comment on column negocio.inputs_de_los_agentes.cuadrante_de_clasificacion is
  'El cuadrante vigente del lead (contactos.cuadrante), que pone el workflow calificador de GHL en contact.cuadrante_de_clasificacion.';
comment on column negocio.inputs_de_los_agentes.cita_el is
  'La fecha y la hora de la cita, leídas de cita_fecha_de_reunion (o del día y la hora sueltos) en hora de Lima. Nula si el texto no se pudo leer.';
select negocio.aplicar_aislamiento_de_cuenta('negocio.inputs_de_los_agentes', true);
-- La escribe sólo el disparador (corre como el inquilino, dentro de la sincronización) y el relleno: insertar y
-- actualizar las columnas de los inputs; borrar, nadie (se va con el contacto). agente_mcp recibe lo mismo que el
-- inquilino porque en producción postgres (que salta la RLS pero no es superusuario) escribe con lo que hereda de él: es
-- el camino del relleno, como en la 128. Ninguna herramienta del ARIA MCP escribe acá.
revoke insert, update, delete, truncate on negocio.inputs_de_los_agentes from app_inquilino, agente_mcp;
grant select on negocio.inputs_de_los_agentes to app_inquilino, agente_mcp;
grant insert (org_id, cuenta_id, contacto_id,
              formulario_tipo_de_negocio, formulario_a_quien_ayuda, formulario_clientes_activos, formulario_ticket_promedio,
              formulario_freno_principal, formulario_ejemplo_real, formulario_meta_a_6_meses, formulario_inversion_mayor_a_2000,
              formulario_confirmacion_por_whatsapp, formulario_instagram_o_web,
              setter_tipo_de_negocio, setter_cuanto_paga_el_cliente, setter_clientes_activos, setter_nombre_completo,
              setter_sondeo_de_inversion, cuadrante_de_clasificacion,
              cita_fecha_de_reunion, cita_hora_de_reunion, cita_dia_de_reunion, cita_dia_de_la_semana, cita_link_del_meet,
              cita_link_reagenda, cita_fuente_de_lead, cita_respuesta_del_video_precall, cita_video_precall, cita_el)
  on negocio.inputs_de_los_agentes to app_inquilino, agente_mcp;
grant update (formulario_tipo_de_negocio, formulario_a_quien_ayuda, formulario_clientes_activos, formulario_ticket_promedio,
              formulario_freno_principal, formulario_ejemplo_real, formulario_meta_a_6_meses, formulario_inversion_mayor_a_2000,
              formulario_confirmacion_por_whatsapp, formulario_instagram_o_web,
              setter_tipo_de_negocio, setter_cuanto_paga_el_cliente, setter_clientes_activos, setter_nombre_completo,
              setter_sondeo_de_inversion, cuadrante_de_clasificacion,
              cita_fecha_de_reunion, cita_hora_de_reunion, cita_dia_de_reunion, cita_dia_de_la_semana, cita_link_del_meet,
              cita_link_reagenda, cita_fuente_de_lead, cita_respuesta_del_video_precall, cita_video_precall, cita_el,
              actualizado_el)
  on negocio.inputs_de_los_agentes to app_inquilino, agente_mcp;

-- ─── 3 · La fecha de la cita, del texto del workflow ─────────────────────────────
-- Lo que escribe el workflow de GHL: «miércoles, 9 de septiembre de 2026 15:00» o «miércoles, sep. 2, 9:00 AM (-05)».
-- Acepta el mes antes o después del día, abreviado (sep, set, sept), am/pm, ISO (con su Z o ±hh:mm) y dd/mm/aaaa. Sin
-- año, el más cercano a la referencia. Sin zona, la hora es de Lima. Lo que no se puede leer es null: nunca rompe la sincronización.

create or replace function negocio._mes_de_la_cita(p text) returns integer
language sql immutable security invoker set search_path = pg_catalog, pg_temp
as $$
  select case
    when p ~ '^(ene|jan)' then 1 when p ~ '^feb' then 2 when p ~ '^mar' then 3 when p ~ '^(abr|apr)' then 4
    when p ~ '^may' then 5 when p ~ '^jun' then 6 when p ~ '^jul' then 7 when p ~ '^(ago|aug)' then 8
    when p ~ '^(sep|set)' then 9 when p ~ '^oct' then 10 when p ~ '^nov' then 11 when p ~ '^(dic|dec)' then 12
  end
$$;

create or replace function negocio._fecha_de_la_cita(p_fecha text, p_dia text default null, p_hora text default null,
  p_referencia timestamptz default null) returns timestamptz
language plpgsql stable security invoker set search_path = pg_catalog, pg_temp
as $$
declare
  v_ref    timestamptz := coalesce(p_referencia, now());
  v_fuente text;
  v_t      text;
  v_m      text[];
  v_dia    integer;
  v_mes    integer;
  v_anio   integer;
  v_resto  text;
  v_h      integer;
  v_mi     integer;
  v_mer    text;
  v_zona   text;
  v_cand   timestamptz;
  v_mejor  timestamptz;
  v_anios  integer[];
  a        integer;
begin
  foreach v_fuente in array array[p_fecha, p_dia] loop
    continue when nullif(btrim(coalesce(v_fuente, '')), '') is null;
    v_t := lower(translate(btrim(v_fuente), 'ÁÉÍÓÚÜáéíóúü', 'AEIOUUaeiouu'));
    v_t := regexp_replace(v_t, '\m(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\M', ' ', 'g');
    v_dia := null; v_mes := null; v_anio := null; v_resto := null;
    v_m := regexp_match(v_t, '([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(.*)$');
    if v_m is not null then
      v_anio := v_m[1]::integer; v_mes := v_m[2]::integer; v_dia := v_m[3]::integer; v_resto := v_m[4];
    else
      v_m := regexp_match(v_t, '([0-9]{1,2})/([0-9]{1,2})/([0-9]{4})(.*)$');
      if v_m is not null then
        v_dia := v_m[1]::integer; v_mes := v_m[2]::integer; v_anio := v_m[3]::integer; v_resto := v_m[4];
      else
        -- El día antes del mes: «9 de septiembre de 2026 15:00».
        v_m := regexp_match(v_t,
          '(^|[^0-9:])([0-9]{1,2})[[:space:]]+(de[[:space:]]+)?([a-z]{3,10})\.?([[:space:]]*,?[[:space:]]*(de|del)?[[:space:]]*([0-9]{4}))?(.*)$');
        if v_m is not null and negocio._mes_de_la_cita(v_m[4]) is not null then
          v_dia := v_m[2]::integer; v_mes := negocio._mes_de_la_cita(v_m[4]); v_anio := v_m[7]::integer; v_resto := v_m[8];
        else
          -- El mes antes del día: «sep. 2, 9:00 AM (-05)».
          v_m := regexp_match(v_t,
            '([a-z]{3,10})\.?[[:space:]]+([0-9]{1,2})(?![0-9:])([[:space:]]*,?[[:space:]]*(de|del)?[[:space:]]*([0-9]{4}))?(.*)$');
          if v_m is not null and negocio._mes_de_la_cita(v_m[1]) is not null then
            v_dia := v_m[2]::integer; v_mes := negocio._mes_de_la_cita(v_m[1]); v_anio := v_m[5]::integer; v_resto := v_m[6];
          end if;
        end if;
      end if;
    end if;
    continue when v_dia is null or v_mes is null;

    -- La hora: en lo que sigue a la fecha; si no está, la hora suelta.
    v_m := regexp_match(coalesce(v_resto, ''),
      '([0-9]{1,2})[[:space:]]*[:h][[:space:]]*([0-9]{2})[[:space:]]*((a\.?[[:space:]]*m|p\.?[[:space:]]*m)\.?(?![a-z]))?');
    if v_m is null then
      v_m := regexp_match(lower(coalesce(p_hora, '')),
        '([0-9]{1,2})[[:space:]]*[:h][[:space:]]*([0-9]{2})[[:space:]]*((a\.?[[:space:]]*m|p\.?[[:space:]]*m)\.?(?![a-z]))?');
    end if;
    -- Sin hora no se inventa la medianoche.
    if v_m is null then
      return null;
    end if;
    v_h := v_m[1]::integer; v_mi := v_m[2]::integer; v_mer := left(coalesce(v_m[3], ''), 1);
    if v_mer = 'p' and v_h < 12 then v_h := v_h + 12; end if;
    if v_mer = 'a' and v_h = 12 then v_h := 0; end if;
    if v_h > 23 or v_mi > 59 or v_dia < 1 or v_dia > 31 or v_mes < 1 or v_mes > 12 then
      return null;
    end if;
    -- Una zona escrita, como «(-05)» o «(-05:00)»; si no, Lima.
    v_m := regexp_match(coalesce(v_resto, ''), '\(([+-])([0-9]{1,2})(:?([0-9]{2}))?\)');
    v_zona := case when v_m is not null and v_m[2]::integer <= 14 and coalesce(v_m[4], '00')::integer <= 59
                then v_m[1] || lpad(v_m[2], 2, '0') || ':' || coalesce(v_m[4], '00') end;
    -- O la de un ISO, pegada a la hora: «…T20:00:00.000Z» o «…T15:00:00-03:00».
    if v_zona is null then
      v_m := regexp_match(coalesce(v_resto, ''), '[0-9]{2}(\.[0-9]+)?(z|([+-])([0-9]{2}):?([0-9]{2}))[[:space:]]*$');
      if v_m is not null and (v_m[2] = 'z' or (v_m[4]::integer <= 14 and v_m[5]::integer <= 59)) then
        v_zona := case when v_m[2] = 'z' then '+00:00' else v_m[3] || v_m[4] || ':' || v_m[5] end;
      end if;
    end if;

    v_anios := case when v_anio is not null then array[v_anio]
                    else array[extract(year from v_ref at time zone 'America/Lima')::integer - 1,
                               extract(year from v_ref at time zone 'America/Lima')::integer,
                               extract(year from v_ref at time zone 'America/Lima')::integer + 1] end;
    v_mejor := null;
    foreach a in array v_anios loop
      -- Un día que el mes no tiene (31 de febrero) no es una fecha: sin excepciones, que en un disparador cuestan.
      continue when a < 1900 or a > 2200
                 or v_dia > extract(day from (make_date(a, v_mes, 1) + interval '1 month - 1 day'))::integer;
      if v_zona is not null then
        v_cand := format('%s-%s-%s %s:%s:00%s', a, lpad(v_mes::text, 2, '0'), lpad(v_dia::text, 2, '0'),
                         lpad(v_h::text, 2, '0'), lpad(v_mi::text, 2, '0'), v_zona)::timestamptz;
      else
        v_cand := make_timestamp(a, v_mes, v_dia, v_h, v_mi, 0) at time zone 'America/Lima';
      end if;
      if v_mejor is null or abs(extract(epoch from v_cand - v_ref)) < abs(extract(epoch from v_mejor - v_ref)) then
        v_mejor := v_cand;
      end if;
    end loop;
    return v_mejor;
  end loop;
  return null;
end $$;
comment on function negocio._fecha_de_la_cita(text, text, text, timestamptz) is
  'La fecha y la hora de la cita, del texto que escribe el workflow de GHL (132): fecha de la reunión, o el día y la hora sueltos. Sin zona, hora de Lima; sin año, el más cercano a la referencia. Null si no se puede leer.';

-- ─── 4 · El cálculo de un lead, y el recálculo ───────────────────────────────────

create or replace function negocio._guardar_los_inputs(p_org uuid, p_cuenta uuid, p_contacto uuid, p_campos jsonb,
  p_cuadrante text, p_referencia timestamptz default null) returns boolean
language plpgsql security invoker set search_path = pg_catalog, negocio, catalogo, pg_temp
as $$
declare
  v_valores jsonb;
  r         negocio.inputs_de_los_agentes;
  v_previa  negocio.inputs_de_los_agentes;
  v_n       integer;
begin
  -- El id del campo → su fieldKey (el catálogo de la cuenta) → la columna. Vacío = null.
  select coalesce(jsonb_object_agg(x.columna, x.valor), '{}'::jsonb) into v_valores
    from (select distinct on (m.columna) m.columna, left(btrim(e.value), 4000) as valor
            from jsonb_each_text(case when jsonb_typeof(p_campos) = 'object' then p_campos else '{}'::jsonb end) e
            join negocio.campos_del_crm cc on cc.org_id = p_org and cc.cuenta_id = p_cuenta and cc.campo_id = e.key
            join catalogo.campos_de_los_inputs m
              on m.vigente and m.clave_del_crm = regexp_replace(coalesce(cc.clave, ''), '^contact\.', '')
           where nullif(btrim(e.value), '') is not null
           order by m.columna, cc.campo_id) x;
  r := jsonb_populate_record(null::negocio.inputs_de_los_agentes,
         v_valores || jsonb_build_object('org_id', p_org, 'cuenta_id', p_cuenta, 'contacto_id', p_contacto,
           'cuadrante_de_clasificacion', (select c.clave from catalogo.cuadrantes c where c.clave = lower(btrim(p_cuadrante)))));
  select * into v_previa from negocio.inputs_de_los_agentes i
   where i.org_id = p_org and i.cuenta_id = p_cuenta and i.contacto_id = p_contacto;
  -- La fecha de la cita se lee una vez: si el texto no cambió, queda la que se leyó cuando llegó. Así una cita escrita
  -- sin año no salta de año porque el contacto cambió otro campo meses después.
  if v_previa.contacto_id is not null and v_previa.cita_el is not null
     and (v_previa.cita_fecha_de_reunion, v_previa.cita_dia_de_reunion, v_previa.cita_hora_de_reunion)
         is not distinct from (r.cita_fecha_de_reunion, r.cita_dia_de_reunion, r.cita_hora_de_reunion) then
    r.cita_el := v_previa.cita_el;
  else
    r.cita_el := negocio._fecha_de_la_cita(r.cita_fecha_de_reunion, r.cita_dia_de_reunion, r.cita_hora_de_reunion, p_referencia);
  end if;

  -- Sin nada y sin fila: no se crea una fila vacía. Con fila, se vacía (siempre vale el último valor).
  if v_valores = '{}'::jsonb and r.cuadrante_de_clasificacion is null and v_previa.contacto_id is null then
    return false;
  end if;

  insert into negocio.inputs_de_los_agentes as i (org_id, cuenta_id, contacto_id,
    formulario_tipo_de_negocio, formulario_a_quien_ayuda, formulario_clientes_activos, formulario_ticket_promedio,
    formulario_freno_principal, formulario_ejemplo_real, formulario_meta_a_6_meses, formulario_inversion_mayor_a_2000,
    formulario_confirmacion_por_whatsapp, formulario_instagram_o_web,
    setter_tipo_de_negocio, setter_cuanto_paga_el_cliente, setter_clientes_activos, setter_nombre_completo,
    setter_sondeo_de_inversion, cuadrante_de_clasificacion,
    cita_fecha_de_reunion, cita_hora_de_reunion, cita_dia_de_reunion, cita_dia_de_la_semana, cita_link_del_meet,
    cita_link_reagenda, cita_fuente_de_lead, cita_respuesta_del_video_precall, cita_video_precall, cita_el)
  values (p_org, p_cuenta, p_contacto,
    r.formulario_tipo_de_negocio, r.formulario_a_quien_ayuda, r.formulario_clientes_activos, r.formulario_ticket_promedio,
    r.formulario_freno_principal, r.formulario_ejemplo_real, r.formulario_meta_a_6_meses, r.formulario_inversion_mayor_a_2000,
    r.formulario_confirmacion_por_whatsapp, r.formulario_instagram_o_web,
    r.setter_tipo_de_negocio, r.setter_cuanto_paga_el_cliente, r.setter_clientes_activos, r.setter_nombre_completo,
    r.setter_sondeo_de_inversion, r.cuadrante_de_clasificacion,
    r.cita_fecha_de_reunion, r.cita_hora_de_reunion, r.cita_dia_de_reunion, r.cita_dia_de_la_semana, r.cita_link_del_meet,
    r.cita_link_reagenda, r.cita_fuente_de_lead, r.cita_respuesta_del_video_precall, r.cita_video_precall, r.cita_el)
  on conflict (org_id, cuenta_id, contacto_id) do update set
    (formulario_tipo_de_negocio, formulario_a_quien_ayuda, formulario_clientes_activos, formulario_ticket_promedio,
     formulario_freno_principal, formulario_ejemplo_real, formulario_meta_a_6_meses, formulario_inversion_mayor_a_2000,
     formulario_confirmacion_por_whatsapp, formulario_instagram_o_web,
     setter_tipo_de_negocio, setter_cuanto_paga_el_cliente, setter_clientes_activos, setter_nombre_completo,
     setter_sondeo_de_inversion, cuadrante_de_clasificacion,
     cita_fecha_de_reunion, cita_hora_de_reunion, cita_dia_de_reunion, cita_dia_de_la_semana, cita_link_del_meet,
     cita_link_reagenda, cita_fuente_de_lead, cita_respuesta_del_video_precall, cita_video_precall, cita_el, actualizado_el)
    = (excluded.formulario_tipo_de_negocio, excluded.formulario_a_quien_ayuda, excluded.formulario_clientes_activos,
       excluded.formulario_ticket_promedio, excluded.formulario_freno_principal, excluded.formulario_ejemplo_real,
       excluded.formulario_meta_a_6_meses, excluded.formulario_inversion_mayor_a_2000,
       excluded.formulario_confirmacion_por_whatsapp, excluded.formulario_instagram_o_web,
       excluded.setter_tipo_de_negocio, excluded.setter_cuanto_paga_el_cliente, excluded.setter_clientes_activos,
       excluded.setter_nombre_completo, excluded.setter_sondeo_de_inversion, excluded.cuadrante_de_clasificacion,
       excluded.cita_fecha_de_reunion, excluded.cita_hora_de_reunion, excluded.cita_dia_de_reunion,
       excluded.cita_dia_de_la_semana, excluded.cita_link_del_meet, excluded.cita_link_reagenda,
       excluded.cita_fuente_de_lead, excluded.cita_respuesta_del_video_precall, excluded.cita_video_precall,
       excluded.cita_el, now())
  where (i.formulario_tipo_de_negocio, i.formulario_a_quien_ayuda, i.formulario_clientes_activos, i.formulario_ticket_promedio,
         i.formulario_freno_principal, i.formulario_ejemplo_real, i.formulario_meta_a_6_meses, i.formulario_inversion_mayor_a_2000,
         i.formulario_confirmacion_por_whatsapp, i.formulario_instagram_o_web,
         i.setter_tipo_de_negocio, i.setter_cuanto_paga_el_cliente, i.setter_clientes_activos, i.setter_nombre_completo,
         i.setter_sondeo_de_inversion, i.cuadrante_de_clasificacion,
         i.cita_fecha_de_reunion, i.cita_hora_de_reunion, i.cita_dia_de_reunion, i.cita_dia_de_la_semana, i.cita_link_del_meet,
         i.cita_link_reagenda, i.cita_fuente_de_lead, i.cita_respuesta_del_video_precall, i.cita_video_precall, i.cita_el)
     is distinct from
        (excluded.formulario_tipo_de_negocio, excluded.formulario_a_quien_ayuda, excluded.formulario_clientes_activos,
         excluded.formulario_ticket_promedio, excluded.formulario_freno_principal, excluded.formulario_ejemplo_real,
         excluded.formulario_meta_a_6_meses, excluded.formulario_inversion_mayor_a_2000,
         excluded.formulario_confirmacion_por_whatsapp, excluded.formulario_instagram_o_web,
         excluded.setter_tipo_de_negocio, excluded.setter_cuanto_paga_el_cliente, excluded.setter_clientes_activos,
         excluded.setter_nombre_completo, excluded.setter_sondeo_de_inversion, excluded.cuadrante_de_clasificacion,
         excluded.cita_fecha_de_reunion, excluded.cita_hora_de_reunion, excluded.cita_dia_de_reunion,
         excluded.cita_dia_de_la_semana, excluded.cita_link_del_meet, excluded.cita_link_reagenda,
         excluded.cita_fuente_de_lead, excluded.cita_respuesta_del_video_precall, excluded.cita_video_precall,
         excluded.cita_el);
  get diagnostics v_n = row_count;
  return v_n > 0;
end $$;
comment on function negocio._guardar_los_inputs(uuid, uuid, uuid, jsonb, text, timestamptz) is
  'Escribe la fila de negocio.inputs_de_los_agentes de un lead con el último valor de cada campo (132). Sólo escribe si algo cambió; no crea filas vacías. Devuelve si escribió.';

create or replace function negocio.registrar_los_inputs_del_lead() returns trigger
language plpgsql security invoker set search_path = pg_catalog, negocio, pg_temp
as $$
begin
  perform negocio._guardar_los_inputs(new.org_id, new.cuenta_id, new.id, new.campos_del_crm, new.cuadrante, now());
  return null;
end $$;
comment on function negocio.registrar_los_inputs_del_lead() is
  'Disparador de negocio.contactos (132): cada alta o cambio de campos_del_crm o del cuadrante reescribe la fila del lead en negocio.inputs_de_los_agentes, en la misma transacción.';
drop trigger if exists contactos_registra_los_inputs_del_alta on negocio.contactos;
create trigger contactos_registra_los_inputs_del_alta after insert on negocio.contactos
  for each row when (new.campos_del_crm <> '{}'::jsonb or new.cuadrante is not null)
  execute function negocio.registrar_los_inputs_del_lead();
drop trigger if exists contactos_registra_los_inputs on negocio.contactos;
create trigger contactos_registra_los_inputs after update of campos_del_crm, cuadrante on negocio.contactos
  for each row when (old.campos_del_crm is distinct from new.campos_del_crm or old.cuadrante is distinct from new.cuadrante)
  execute function negocio.registrar_los_inputs_del_lead();

-- Todos los leads de una cuenta (o de todas las que ve quien llama): después de releer el catálogo de campos del CRM,
-- un campo que antes no tenía fieldKey puede tenerlo ahora. Devuelve cuántas filas cambiaron.
create or replace function negocio.recalcular_los_inputs(p_cuenta uuid default null) returns integer
language plpgsql security invoker set search_path = pg_catalog, negocio, pg_temp
as $$
declare
  v_n integer := 0;
  k   record;
begin
  for k in select c.org_id, c.cuenta_id, c.id, c.campos_del_crm, c.cuadrante, c.sincronizado_el
             from negocio.contactos c
            where (p_cuenta is null or c.cuenta_id = p_cuenta)
              and (c.campos_del_crm <> '{}'::jsonb or c.cuadrante is not null
                   or exists (select 1 from negocio.inputs_de_los_agentes i
                               where i.org_id = c.org_id and i.cuenta_id = c.cuenta_id and i.contacto_id = c.id)) loop
    if negocio._guardar_los_inputs(k.org_id, k.cuenta_id, k.id, k.campos_del_crm, k.cuadrante, k.sincronizado_el) then
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;
comment on function negocio.recalcular_los_inputs(uuid) is
  'Recalcula negocio.inputs_de_los_agentes de todos los leads que ve quien llama, o de una cuenta (132). La llama la sincronización después de releer el catálogo de campos; como postgres, rellena todas las cuentas.';

revoke all on function negocio._mes_de_la_cita(text) from public;
revoke all on function negocio._fecha_de_la_cita(text, text, text, timestamptz) from public;
revoke all on function negocio._guardar_los_inputs(uuid, uuid, uuid, jsonb, text, timestamptz) from public;
revoke all on function negocio.registrar_los_inputs_del_lead() from public;
revoke all on function negocio.recalcular_los_inputs(uuid) from public;
grant execute on function negocio._mes_de_la_cita(text) to app_inquilino, agente_mcp;
grant execute on function negocio._fecha_de_la_cita(text, text, text, timestamptz) to app_inquilino, agente_mcp;
grant execute on function negocio._guardar_los_inputs(uuid, uuid, uuid, jsonb, text, timestamptz) to app_inquilino, agente_mcp;
grant execute on function negocio.registrar_los_inputs_del_lead() to app_inquilino;
grant execute on function negocio.recalcular_los_inputs(uuid) to app_inquilino, agente_mcp;

-- ─── 5 · Fuera el agendamiento de la 127 ─────────────────────────────────────────
-- La cita ahora está en los inputs (la escribe el workflow de GHL en el contacto). El orden importa: la vista nombra
-- las columnas.

drop view if exists negocio.respuestas_por_lead;
drop function if exists agentes.registrar_agendamiento(uuid, text, text, text, text);
delete from catalogo.salidas_de_los_agentes
 where clave in ('sales_assistant_estado_del_agendamiento', 'sales_assistant_fecha_del_agendamiento');
alter table negocio.respuestas_de_los_agentes drop constraint if exists respuestas_el_estado_del_agendamiento;
alter table negocio.respuestas_de_los_agentes drop column if exists sales_assistant_estado_del_agendamiento;
alter table negocio.respuestas_de_los_agentes drop column if exists sales_assistant_fecha_del_agendamiento;

create view negocio.respuestas_por_lead with (security_invoker = true) as
  select r.org_id, r.cuenta_id, r.contacto_id, k.ghl_contact_id, k.nombre, k.email,
         r.triage_cuadrante_de_clasificacion,
         r.sales_assistant_ficha_de_lead_1,
         r.sales_coach_ficha_de_lead_2,
         r.brief_ficha_de_cliente_1,
         r.research_market_research,
         r.estratega_oferta,
         r.procedencia, r.creado_el, r.actualizado_el
    from negocio.respuestas_de_los_agentes r
    join negocio.contactos k on k.org_id = r.org_id and k.cuenta_id = r.cuenta_id and k.id = r.contacto_id;
comment on view negocio.respuestas_por_lead is
  'Una fila por lead con lo que dejó cada managed agent, en el orden del flujo (118; 124 con Research y Estratega; 132 sin el agendamiento, que pasó a negocio.inputs_de_los_agentes). Para agregar una salida, recrearla con la columna nueva al lado de la de su agente.';
revoke all on negocio.respuestas_por_lead from public, app_inquilino;
grant select on negocio.respuestas_por_lead to app_inquilino, agente_mcp;

-- ─── 6 · El Triage se retira (queda su historia) ─────────────────────────────────

update catalogo.agentes set vigente = false where clave = 'triage';
update catalogo.salidas_de_los_agentes set vigente = false where clave = 'triage_cuadrante_de_clasificacion';
update catalogo.agentes set disparadores = '{cita_agendada}' where clave = 'sales_assistant';
comment on table negocio.respuestas_de_los_agentes is
  'Lo que deja cada managed agent (118): una fila por lead y una columna por agente, en el orden del flujo (catalogo.salidas_de_los_agentes). Escribe sólo agentes.guardar_respuesta (y guardar_secciones); la versión anterior de una columna queda en la salida de su corrida. Lo que el lead respondió está al lado, en negocio.inputs_de_los_agentes (132).';
comment on column negocio.respuestas_de_los_agentes.triage_cuadrante_de_clasificacion is
  'Histórica: el cuadrante que puso el Triage hasta el 2026-12-03. Desde la 132 el Triage está retirado y nadie la escribe; el vigente del lead es contactos.cuadrante (inputs_de_los_agentes.cuadrante_de_clasificacion).';

-- El disparador que vincula las corridas cuando llega el lead, sin la recuperación del cuadrante del Triage (128).
create or replace function negocio.vincular_lo_del_agente() returns trigger
language plpgsql security invoker set search_path = pg_catalog, negocio, pg_temp
as $$
declare
  v_corridas uuid[];
begin
  with c as (
    update negocio.corridas_de_agente
       set contacto_id = new.id
     where org_id = new.org_id and cuenta_id = new.cuenta_id and ghl_contact_id = new.ghl_contact_id and contacto_id is null
    returning id)
  select array_agg(id) into v_corridas from c;
  if v_corridas is not null then
    update negocio.fuentes_publicas set contacto_id = new.id
     where org_id = new.org_id and cuenta_id = new.cuenta_id and corrida_id = any (v_corridas) and contacto_id is null;
    update negocio.acciones_externas set contacto_id = new.id
     where org_id = new.org_id and cuenta_id = new.cuenta_id and corrida_id = any (v_corridas) and contacto_id is null;
  end if;
  return null;
end $$;
drop function if exists agentes._recuperar_el_cuadrante(uuid, uuid, uuid);

-- El cuadrante de un lead por el ARIA MCP: el vigente (contactos.cuadrante), ya no la columna del Triage.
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
  select k.cuadrante,
         (select max(c.clasificado_el) from negocio.clasificaciones c
           where c.org_id = k.org_id and c.cuenta_id = k.cuenta_id and c.contacto_id = k.id) as clasificado_el
    into v
    from negocio.contactos k
   where k.ghl_contact_id = p_ghl_contact_id
   order by k.sincronizado_el desc nulls last
   limit 1;
  if not found then
    return jsonb_build_object('ok', true, 'ghl_contact_id', p_ghl_contact_id, 'cuadrante', null,
                              'motivo', 'El lead no está en la base de esta subcuenta.');
  end if;
  return jsonb_build_object('ok', true, 'ghl_contact_id', p_ghl_contact_id, 'cuadrante', v.cuadrante, 'origen', 'crm',
                            'clasificado_el', v.clasificado_el);
end $$;
comment on function agentes.consultar_cuadrante(text) is
  'El cuadrante vigente de un lead de la cuenta de la sesión (130; 132: contactos.cuadrante, que pone el workflow calificador de GHL). Sin corrida: es una consulta. Sólo con app.org_id puesto.';

-- ─── 7 · El Sales Assistant: corre con lo que haya, y no sin nada ────────────────

create or replace function agentes._tiene_inputs(p_org uuid, p_cuenta uuid, p_contacto uuid) returns boolean
language sql stable security invoker set search_path = pg_catalog, negocio, catalogo, pg_temp
as $$
  select exists (
    select 1 from negocio.inputs_de_los_agentes i
     where i.org_id = p_org and i.cuenta_id = p_cuenta and i.contacto_id = p_contacto
       and (i.cuadrante_de_clasificacion is not null
            or exists (select 1 from jsonb_each(to_jsonb(i)) e
                         join catalogo.campos_de_los_inputs m on m.columna = e.key and m.grupo in ('formulario', 'setter')
                        where e.value <> 'null'::jsonb)))
$$;
comment on function agentes._tiene_inputs(uuid, uuid, uuid) is
  'Si el lead tiene algo para que el Sales Assistant trabaje (132): un campo del formulario, uno del setter o el cuadrante. Los campos de la cita no cuentan.';

create or replace function agentes.guardar_respuesta(p_corrida uuid, p_html text, p_columna text default null)
returns jsonb
language plpgsql security invoker set search_path = pg_catalog, negocio, catalogo, pg_temp
as $$
declare
  v           negocio.corridas_de_agente := agentes._corrida(p_corrida, true);
  v_columna   text := agentes._salida_del_agente(v, 'html', nullif(btrim(p_columna), ''));
  v_err       jsonb;
  v_version   integer;
  v_envoltura text;
  v_html      text := p_html;
  v_envuelta  boolean := false;
  v_contenido text;
  v_antes     text;
  v_previa    text;
  v_proc_prev jsonb;
  v_env_prev  text;
  v_cuerpo_prev text;
  v_incluye   jsonb;
begin
  if v_columna is null then
    return agentes._rechazar(v, jsonb_build_array(format(
      'el agente %s no guarda una ficha%s: las columnas de cada agente están en catalogo.salidas_de_los_agentes',
      v.agente, coalesce(' en «' || nullif(btrim(p_columna), '') || '»', ''))));
  end if;
  if v_columna = 'varias' then
    return agentes._rechazar(v, jsonb_build_array('el agente guarda más de una ficha: di cuál con p_columna'));
  end if;
  if v.contacto_id is null then
    return agentes._rechazar(v, jsonb_build_array('el lead todavía no está en la base: vuelve a intentarlo en unos minutos'));
  end if;
  -- 132: la ficha del lead necesita algo del lead (formulario, setter o cuadrante). Sin nada, la corrida falla: reintentar
  -- no lo arregla.
  if v_columna = 'sales_assistant_ficha_de_lead_1' and not agentes._tiene_inputs(v.org_id, v.cuenta_id, v.contacto_id) then
    perform agentes.fallar_corrida(v.id, 'sin_inputs: el lead no tiene respuestas del formulario, del setter ni cuadrante');
    return jsonb_build_object('ok', false, 'corrida_id', v.id, 'estado', 'fallida',
      'errores', jsonb_build_array('sin_inputs: el lead no tiene respuestas del formulario, del setter ni cuadrante: no hay ficha'));
  end if;
  -- 124: una salida que se guarda por secciones (Research y Estratega) no entra entera: así nadie se saltea la plantilla.
  if exists (select 1 from catalogo.salidas_de_los_agentes s where s.clave = v_columna and s.por_secciones) then
    return agentes._rechazar(v, jsonb_build_array(format(
      'la salida «%s» se guarda por secciones: usa agentes.guardar_secciones', v_columna)));
  end if;
  -- Sin espacios ni saltos de línea en las puntas (btrim sólo quita espacios).
  v_contenido := regexp_replace(coalesce(p_html, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  if v_contenido = '' then
    return agentes._rechazar(v, agentes._reglas_del_html(''));
  end if;
  select s.envoltura, s.incluye_antes into v_envoltura, v_antes from catalogo.salidas_de_los_agentes s where s.clave = v_columna;
  if v_envoltura is not null and p_html !~* '<[[:space:]]*html([[:space:]>/]|$)' then
    if p_html ~* '<!doctype' or p_html ~* '<[[:space:]]*/?[[:space:]]*(head|body|title|style)([[:space:]>/]|$)' then
      return agentes._rechazar(v, jsonb_build_array(
        'html: manda sólo lo que va dentro de <body>, sin <!DOCTYPE>, <head>, <body>, <title> ni <style>: el estilo lo pone la base'));
    end if;
    -- La ficha que va antes (121): la del Sales Assistant, sin su envoltura, si existe y quedó envuelta por la base.
    if v_antes is not null then
      execute format('select %I, procedencia -> %L from negocio.respuestas_de_los_agentes'
                     ' where org_id = $1 and cuenta_id = $2 and contacto_id = $3', v_antes, v_antes)
         into v_previa, v_proc_prev using v.org_id, v.cuenta_id, v.contacto_id;
      select s.envoltura into v_env_prev from catalogo.salidas_de_los_agentes s where s.clave = v_antes;
      if v_previa is not null and v_env_prev is not null
         and left(v_previa, length(v_env_prev) + 1) = v_env_prev || E'\n'
         and right(v_previa, 15) = E'\n</body></html>' then
        v_cuerpo_prev := substr(v_previa, length(v_env_prev) + 2, length(v_previa) - length(v_env_prev) - 16);
        v_incluye := jsonb_build_object('columna', v_antes, 'version', (v_proc_prev ->> 'version')::integer,
                                        'corrida_id', v_proc_prev ->> 'corrida_id');
      end if;
    end if;
    v_html := v_envoltura || E'\n' || coalesce(v_cuerpo_prev || E'\n', '') || v_contenido || E'\n</body></html>';
    v_envuelta := true;
  end if;
  v_err := agentes._reglas_del_html(v_html);
  if jsonb_array_length(v_err) > 0 then
    return agentes._rechazar(v, v_err);
  end if;
  v_version := agentes._escribir_respuesta(v, v_columna, v_html,
    case when v_envuelta then jsonb_strip_nulls(jsonb_build_object('con_el_estilo_de_la_base', true, 'incluye', v_incluye)) end);
  perform agentes._cerrar(v, jsonb_build_object('columna', v_columna, 'version', v_version,
    'bytes', octet_length(v_html), 'con_el_estilo_de_la_base', v_envuelta, 'incluye', v_incluye, 'html', v_html), 0, 'lista');
  return jsonb_build_object('ok', true, 'corrida_id', v.id, 'columna', v_columna, 'version', v_version,
    'bytes', octet_length(v_html), 'con_el_estilo_de_la_base', v_envuelta, 'incluye', v_incluye);
end $$;

create or replace function agentes.abrir_corrida(
  p_agente               text,
  p_location_id          text,
  p_ghl_contact_id       text,
  p_clave_de_idempotencia text,
  p_entrada              jsonb default '{}'::jsonb,
  p_disparador           text default null,
  p_sujeto               jsonb default '{}'::jsonb,
  p_sesion_externa_id    text default null,
  p_version_del_agente   text default null,
  p_modo                 text default 'activo',
  p_version_de_la_skill  text default null,
  p_modelo               text default null,
  p_identificado_por    text default 'workflow'
) returns jsonb
language plpgsql security invoker set search_path = pg_catalog, negocio, identidad, catalogo, pg_temp
as $$
declare
  v_agente     catalogo.agentes;
  v_org        uuid;
  v_cuenta     uuid;
  v_contacto   negocio.contactos;
  v_cita       uuid;
  v_llamada    uuid;
  v_trab_org   uuid;
  v_trab_cta   uuid;
  v_sujeto     text;
  v_existente  negocio.corridas_de_agente;
  v_id         uuid := gen_random_uuid();
  v_motivo     text;
  v_sesion     text := nullif(btrim(current_setting('app.org_id', true)), '');
  v_faltantes  jsonb := '[]'::jsonb;
  v_reemplazo  uuid[];
begin
  p_sujeto := coalesce(p_sujeto, '{}'::jsonb);
  p_entrada := coalesce(p_entrada, '{}'::jsonb);
  select * into v_agente from catalogo.agentes where clave = p_agente and vigente;
  if not found then
    raise exception using errcode = '22023', message = format('agentes: «%s» no es un agente (catalogo.agentes)', p_agente);
  end if;
  -- 124: un agente sin una salida vigente (hoy, el Funnel Builder) no se abre: no tendría dónde guardar. Va antes de
  -- la vuelta por idempotencia, así tampoco se reutiliza una corrida vieja suya.
  if not exists (select 1 from catalogo.salidas_de_los_agentes s where s.agente = p_agente and s.vigente) then
    raise exception using errcode = '22023',
      message = format('agentes: el agente %s todavía no tiene salida definida (catalogo.salidas_de_los_agentes)', p_agente);
  end if;
  if jsonb_typeof(p_entrada) <> 'object' or jsonb_typeof(p_sujeto) <> 'object' then
    raise exception using errcode = '22023', message = 'agentes: la entrada y el sujeto tienen que ser objetos JSON';
  end if;
  if p_entrada ? 'fuentes' and jsonb_typeof(p_entrada -> 'fuentes') <> 'object' then
    raise exception using errcode = '22023', message = 'agentes: entrada.fuentes tiene que ser un objeto {clave_de_fuente: texto}';
  end if;
  if coalesce(btrim(p_clave_de_idempotencia), '') = '' then
    raise exception using errcode = '22023', message = 'agentes: falta la clave de idempotencia (sale del disparador)';
  end if;
  if coalesce(p_modo, 'activo') not in ('activo', 'sombra') then
    raise exception using errcode = '22023', message = 'agentes: el modo es activo o sombra';
  end if;
  if coalesce(p_identificado_por, 'workflow') not in ('workflow', 'correo', 'persona') then
    raise exception using errcode = '22023', message = 'agentes: identificado_por es workflow, correo o persona';
  end if;
  -- El modo sombra era del Triage estructurado, que se borró en la 119: hoy ningún agente lo tiene.
  if coalesce(p_modo, 'activo') = 'sombra' then
    raise exception using errcode = '22023', message = 'agentes: ningún agente corre en modo sombra (desde la 119)';
  end if;

  -- La cuenta del vendedor: la location de GHL desde donde corre el agente.
  select c.org_id, c.id into v_org, v_cuenta
    from identidad.cuentas c where c.crm = 'ghl' and c.crm_cuenta_id = p_location_id and c.estado = 'activa';
  if v_cuenta is null then
    raise exception using errcode = 'P0002',
      message = format('agentes: la location de GHL «%s» no es una cuenta activa de Comando Central', p_location_id);
  end if;

  -- El lead.
  if p_ghl_contact_id is not null then
    select * into v_contacto from negocio.contactos k where k.org_id = v_org and k.ghl_contact_id = p_ghl_contact_id;
    if found and v_contacto.cuenta_id <> v_cuenta then
      raise exception using errcode = '42501', message = 'agentes: el contacto es de otra cuenta que la location';
    end if;
    if not found then
      v_faltantes := v_faltantes || to_jsonb('contacto_en_la_base'::text);
    end if;
  end if;
  -- 132: el Sales Assistant necesita algo del lead (formulario, setter o cuadrante) en negocio.inputs_de_los_agentes.
  if p_agente = 'sales_assistant' and v_contacto.id is not null
     and not agentes._tiene_inputs(v_org, v_cuenta, v_contacto.id) then
    v_faltantes := v_faltantes || to_jsonb('inputs_del_lead'::text);
  end if;

  -- La cita y la llamada del sujeto, si vienen.
  if p_sujeto ? 'ghl_evento_id' then
    select ci.id into v_cita from negocio.citas ci
     where ci.org_id = v_org and ci.cuenta_id = v_cuenta and ci.ghl_evento_id = p_sujeto ->> 'ghl_evento_id'
       and ci.contacto_id = v_contacto.id;
    if v_cita is null then
      v_faltantes := v_faltantes || to_jsonb('cita_en_la_base'::text);
    end if;
  end if;
  if p_sujeto ? 'llamada_id' then
    select l.id into v_llamada from negocio.llamadas l
     where l.org_id = v_org and l.cuenta_id = v_cuenta and l.id = (p_sujeto ->> 'llamada_id')::uuid
       and l.contacto_id = v_contacto.id;
    if v_llamada is null then
      raise exception using errcode = 'P0002', message = 'agentes: la llamada no es de este lead';
    end if;
  end if;

  -- Todos trabajan en la cuenta de la location, sobre el lead (119: sin la rama del comprador).
  v_trab_org := v_org;
  v_trab_cta := v_cuenta;

  -- Los agentes del lead que compró o no (Brief, Research, Estratega, Funnel Builder) trabajan sobre el contacto, en la
  -- misma cuenta: su expediente. La venta, si la hubo, es sólo una referencia.
  if v_agente.cuenta_de_trabajo = 'contacto' then
    if v_contacto.id is null then
      raise exception using errcode = 'P0002',
        message = 'agentes: este agente trabaja sobre un lead que ya está en la base (identifícalo con agentes.buscar_contacto)';
    end if;
  end if;

  if v_sesion is not null and v_sesion::uuid <> v_trab_org then
    raise exception using errcode = '42501', message = 'agentes: la sesión es de otra organización que la de la corrida';
  end if;

  -- Sin carreras: dos aperturas simultáneas de la misma clave o del mismo sujeto se esperan.
  perform pg_advisory_xact_lock(hashtextextended('corrida:' || v_trab_cta || ':' || p_agente || ':' || p_clave_de_idempotencia, 0));
  -- La idempotencia: la misma clave devuelve la misma corrida.
  select * into v_existente from negocio.corridas_de_agente
   where org_id = v_trab_org and cuenta_id = v_trab_cta and agente = p_agente and clave_de_idempotencia = p_clave_de_idempotencia;
  if found and ((v_existente.contacto_id is not null and v_existente.contacto_id is distinct from v_contacto.id)
                 or (v_agente.cuenta_de_trabajo in ('vendedor', 'contacto')
                     and v_existente.ghl_contact_id is distinct from p_ghl_contact_id)) then
    raise exception using errcode = '42501', message = 'agentes: esa clave de idempotencia ya es de una corrida de otro lead';
  end if;
  if found then
    return jsonb_build_object('ok', true, 'corrida_id', v_existente.id, 'reutilizada', true, 'estado', v_existente.estado,
      'org_id', v_existente.org_id, 'cuenta_id', v_existente.cuenta_id, 'contacto_id', v_existente.contacto_id,
      'cita_id', v_existente.cita_id, 'llamada_id', v_existente.llamada_id);
  end if;

  v_sujeto := case
    when v_agente.cuenta_de_trabajo = 'contacto'
      then 'contacto:' || v_contacto.id || coalesce(':' || coalesce(p_sujeto ->> 'paso', p_sujeto ->> 'etapa', p_sujeto ->> 'pieza'), '')
    when v_agente.sujeto = 'llamada' and v_llamada is not null then 'llamada:' || v_llamada
    when v_agente.sujeto = 'cita' and v_cita is not null then 'cita:' || (p_sujeto ->> 'ghl_evento_id')
    else 'contacto:' || coalesce(p_ghl_contact_id, p_clave_de_idempotencia)
  end;

  perform pg_advisory_xact_lock(hashtextextended('sujeto:' || v_trab_cta || ':' || p_agente || ':' || v_sujeto, 0));
  v_motivo := coalesce(p_sujeto ->> 'motivo', case when exists (
      select 1 from negocio.corridas_de_agente
       where org_id = v_trab_org and cuenta_id = v_trab_cta and agente = p_agente and sujeto_clave = v_sujeto)
    then 'datos_nuevos' else 'primera_vez' end);

  -- Una sola abierta por sujeto: la anterior queda reemplazada (su salida ya no se acepta).
  with r as (
    update negocio.corridas_de_agente
       set estado = 'reemplazada', reemplazada_por = v_id
     where org_id = v_trab_org and cuenta_id = v_trab_cta and agente = p_agente and sujeto_clave = v_sujeto and estado = 'abierta'
     returning id)
  select array_agg(id) into v_reemplazo from r;

  insert into negocio.corridas_de_agente (
    org_id, cuenta_id, id, agente, modo, sujeto_clave, contacto_id, ghl_contact_id, cita_id, llamada_id,
    disparador, clave_de_idempotencia, motivo,
    entrada, entrada_huella, sesion_externa_id, version_del_agente, version_de_la_skill, modelo, identificado_por)
  values (
    v_trab_org, v_trab_cta, v_id, p_agente, coalesce(p_modo, 'activo'), left(v_sujeto, 300),
    v_contacto.id, p_ghl_contact_id, v_cita, v_llamada,
    p_disparador, p_clave_de_idempotencia, v_motivo, p_entrada, md5(p_entrada::text),
    p_sesion_externa_id, p_version_del_agente, p_version_de_la_skill, p_modelo, coalesce(p_identificado_por, 'workflow'));

  return jsonb_build_object('ok', true, 'corrida_id', v_id, 'reutilizada', false, 'estado', 'abierta', 'motivo', v_motivo,
    'org_id', v_trab_org, 'cuenta_id', v_trab_cta, 'contacto_id', v_contacto.id, 'cita_id', v_cita, 'llamada_id', v_llamada,
    'reemplazo_a', to_jsonb(v_reemplazo),
    'no_contactar', v_contacto.no_contactar_desde is not null, 'faltantes', v_faltantes,
    'identificado_por', coalesce(p_identificado_por, 'workflow'),
    -- Lo siguiente: cada agente lee lo suyo y guarda su columna (118 a 124; 132, el Sales Assistant lee los inputs).
    'siguiente', case
      when p_agente = 'sales_assistant'
        then format('select agentes.expediente(%L, %L): la sección inputs trae el formulario, el setter, el cuadrante y la cita (cita_el). Si faltantes trae inputs_del_lead, agentes.fallar_corrida(%L, <sin_inputs: motivo>); si no, arma la ficha (vuelve a leer la sección inputs antes, por la cita) y agentes.guardar_respuesta(%L, <html>)',
                    v_id, '{identidad,inputs,formulario,atribucion,conversacion,llamadas,evidencia_publica}', v_id, v_id)
      when p_agente = 'sales_coach'
        then format('select agentes.leer_llamada(%L) y después agentes.guardar_respuesta(%L, <html>)', v_id, v_id)
      when p_agente = 'research'
        then format('select agentes.leer_respuesta(%L, %L) y agentes.leer_ficha_de_cliente_2(%L); después agentes.guardar_secciones(%L, <secciones>)',
                    v_id, 'sales_coach_ficha_de_lead_2', v_id, v_id)
      when p_agente = 'estratega'
        then format('select agentes.leer_respuesta(%L, %L) (o agentes.leer_secciones); después agentes.guardar_secciones(%L, <secciones>)',
                    v_id, 'research_market_research', v_id)
      else format('select agentes.expediente(%L) y después agentes.guardar_respuesta(%L, <html>)', v_id, v_id) end);
end $$;

-- ─── 8 · El expediente, con la sección inputs ────────────────────────────────────
-- Igual que la 124, con la empresa en identidad y una columna nueva AL FINAL (create or replace sólo deja agregar ahí).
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
    (select jsonb_strip_nulls(jsonb_build_object('triage_cuadrante_de_clasificacion', r.triage_cuadrante_de_clasificacion,
              'procedencia', r.procedencia))
       from negocio.respuestas_de_los_agentes r
      where r.org_id = k.org_id and r.cuenta_id = k.cuenta_id and r.contacto_id = k.id) as respuestas_de_los_agentes,
    -- 132: lo que el lead respondió, en columnas (con los nulos: así se ve qué falta).
    (select to_jsonb(i) - 'org_id' - 'cuenta_id' - 'contacto_id'
       from negocio.inputs_de_los_agentes i
      where i.org_id = k.org_id and i.cuenta_id = k.cuenta_id and i.contacto_id = k.id) as inputs
  from negocio.contactos k;
comment on view negocio.expediente_del_lead is
  'El expediente de cada lead (115; 119 sin ficha, evaluación, objeciones ni seguimientos; 124 sin brief, research, kickoff, icp, categoría y oferta, precio ni embudo: esas salidas están en respuestas_de_los_agentes; 132 con la empresa y la sección inputs): una fila por contacto y una columna jsonb por sección, con lo vigente de cada una. Una sección vacía es null; lo largo se recorta y lo dice. Sin teléfono ni correo. Se lee siempre filtrando por contacto_id.';
revoke all on negocio.expediente_del_lead from public, app_inquilino;
grant select on negocio.expediente_del_lead to app_inquilino, agente_mcp;

-- ─── 9 · Permisos ────────────────────────────────────────────────────────────────
-- Sólo las funciones de quien migra: en producción agentes._ficha_de_cliente_2 (131) es de postgres (security definer,
-- paso a mano) y el migrador no puede tocar sus permisos; los suyos ya quedaron puestos en la 131.
do $$
declare
  f record;
begin
  for f in select p.oid::regprocedure as firma from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'agentes' and p.proowner = (select r.oid from pg_roles r where r.rolname = current_user) loop
    execute format('revoke all on function %s from public', f.firma);
    execute format('grant execute on function %s to app_inquilino, agente_mcp', f.firma);
  end loop;
end $$;

-- ─── 10 · El relleno (se corre aparte, no en la migración) ──────────────────────
-- La migración corre como migrador, que con la RLS forzada no ve filas: llamarla acá no tocaría ninguna, así que no se
-- llama. Los leads que ya están se rellenan después, con un rol que sí las ve (postgres, por la Management API: salta la
-- RLS y escribe con lo que hereda de agente_mcp):
--
--   select negocio.recalcular_los_inputs();
