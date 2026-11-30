-- 127 · El agendamiento del lead: su estado y su fecha, antes de la ficha 1 del Sales Assistant.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ (pedido del usuario del 2026-11-30)
--
-- Antes de armar la ficha del lead, el Sales Assistant revisa en el calendario de GHL (los de diagnóstico de ARIA) que
-- el lead tenga una cita vigente, y deja en la tabla de respuestas, antes de la ficha:
--
--   · sales_assistant_estado_del_agendamiento: agendado, reagendado, cancelado o sin_cita;
--   · sales_assistant_fecha_del_agendamiento: la fecha y la hora de la cita.
--
-- Lo registra con agentes.registrar_agendamiento(corrida, estado, fecha, id de la cita, id del calendario). La base:
--   · pasa «agendado» a «reagendado» sola cuando ya había una fecha distinta para ese lead;
--   · con cancelado o sin_cita, cierra la corrida sin ficha (no sigue);
--   · y guardar_respuesta no acepta la ficha 1 si la cita no quedó agendada o reagendada en ESA misma corrida.
-- La fecha va también en la ficha (la escribe el agente); el estado, no.
--
-- El usuario decidió que la cita salga del calendario de GHL (lo busca el agente), no de negocio.citas, aunque la
-- sincronización ya trae esos calendarios. Reaplicable.
-- ═════════════════════════════════════════════════════════════════════════════

-- ─── 1 · Las dos columnas ────────────────────────────────────────────────────────

alter table negocio.respuestas_de_los_agentes add column if not exists sales_assistant_estado_del_agendamiento text;
alter table negocio.respuestas_de_los_agentes add column if not exists sales_assistant_fecha_del_agendamiento timestamptz;
alter table negocio.respuestas_de_los_agentes drop constraint if exists respuestas_el_estado_del_agendamiento;
alter table negocio.respuestas_de_los_agentes add constraint respuestas_el_estado_del_agendamiento check (
  sales_assistant_estado_del_agendamiento is null
  or sales_assistant_estado_del_agendamiento in ('agendado', 'reagendado', 'cancelado', 'sin_cita'));
comment on column negocio.respuestas_de_los_agentes.sales_assistant_estado_del_agendamiento is
  'Antes de la ficha 1 (127): agendado, reagendado (la fecha cambió), cancelado o sin_cita, según el calendario de GHL que revisó el Sales Assistant. Con cancelado o sin_cita no hay ficha.';
comment on column negocio.respuestas_de_los_agentes.sales_assistant_fecha_del_agendamiento is
  'La fecha y la hora de la cita del lead (127), del calendario de GHL. Nula si no tiene cita.';
grant update (sales_assistant_estado_del_agendamiento, sales_assistant_fecha_del_agendamiento)
  on negocio.respuestas_de_los_agentes to app_inquilino, agente_mcp;

-- ─── 2 · El catálogo: un tipo «dato» y las dos filas antes de la ficha 1 ─────────

alter table catalogo.salidas_de_los_agentes drop constraint if exists salidas_de_los_agentes_tipo_check;
alter table catalogo.salidas_de_los_agentes add constraint salidas_de_los_agentes_tipo_check
  check (tipo in ('cuadrante', 'html', 'dato'));

-- El orden es único: se corre todo dos lugares desde la ficha 1 (en dos pasos, para no chocar a mitad de camino).
do $$
begin
  if not exists (select 1 from catalogo.salidas_de_los_agentes where clave = 'sales_assistant_estado_del_agendamiento') then
    update catalogo.salidas_de_los_agentes set orden = -orden where orden >= 2;
    update catalogo.salidas_de_los_agentes set orden = -orden + 2 where orden < 0;
    insert into catalogo.salidas_de_los_agentes (clave, agente, orden, tipo, nombre, descripcion) values
      ('sales_assistant_estado_del_agendamiento', 'sales_assistant', 2, 'dato', 'Estado del agendamiento',
       'Antes de la ficha 1: agendado, reagendado, cancelado o sin_cita, del calendario de GHL. Lo registra agentes.registrar_agendamiento (127).'),
      ('sales_assistant_fecha_del_agendamiento', 'sales_assistant', 3, 'dato', 'Fecha del agendamiento',
       'La fecha y la hora de la cita del lead, del calendario de GHL. Lo registra agentes.registrar_agendamiento (127).');
  end if;
end $$;

-- ─── 3 · La vista, con las dos columnas antes de la ficha 1 ──────────────────────

drop view if exists negocio.respuestas_por_lead;
create view negocio.respuestas_por_lead with (security_invoker = true) as
  select r.org_id, r.cuenta_id, r.contacto_id, k.ghl_contact_id, k.nombre, k.email,
         r.triage_cuadrante_de_clasificacion, r.sales_assistant_estado_del_agendamiento, r.sales_assistant_fecha_del_agendamiento,
         r.sales_assistant_ficha_de_lead_1,
         r.sales_coach_ficha_de_lead_2,
         r.brief_ficha_de_cliente_1,
         r.research_market_research,
         r.estratega_oferta,
         r.procedencia, r.creado_el, r.actualizado_el
    from negocio.respuestas_de_los_agentes r
    join negocio.contactos k on k.org_id = r.org_id and k.cuenta_id = r.cuenta_id and k.id = r.contacto_id;
comment on view negocio.respuestas_por_lead is
  'Una fila por lead con lo que dejó cada managed agent, en el orden del flujo (118; 124 con Research y Estratega). Para agregar una salida, recrearla con la columna nueva al lado de la de su agente.';
revoke all on negocio.respuestas_por_lead from public, app_inquilino;
grant select on negocio.respuestas_por_lead to app_inquilino, agente_mcp;

-- ─── 4 · _escribir_respuesta con el tipo de la columna, y registrar_agendamiento ──

create or replace function agentes._escribir_respuesta(p_corrida negocio.corridas_de_agente, p_columna text,
  p_valor text, p_extra jsonb) returns integer
language plpgsql security invoker set search_path = pg_catalog, negocio, catalogo, pg_temp
as $$
declare
  v_version integer;
  v_tipo    text;
begin
  if not exists (select 1 from catalogo.salidas_de_los_agentes s where s.clave = p_columna and s.agente = p_corrida.agente) then
    raise exception using errcode = '42501', message = format('agentes: «%s» no es una columna del agente %s', p_columna, p_corrida.agente);
  end if;
  -- 127: el tipo de la columna (texto, o la fecha del agendamiento).
  select format_type(a.atttypid, a.atttypmod) into v_tipo from pg_attribute a
   where a.attrelid = 'negocio.respuestas_de_los_agentes'::regclass and a.attname = p_columna and not a.attisdropped;
  insert into negocio.respuestas_de_los_agentes (org_id, cuenta_id, contacto_id)
  values (p_corrida.org_id, p_corrida.cuenta_id, p_corrida.contacto_id)
  on conflict do nothing;
  select coalesce((r.procedencia -> p_columna ->> 'version')::integer, 0) + 1 into v_version
    from negocio.respuestas_de_los_agentes r
   where r.org_id = p_corrida.org_id and r.cuenta_id = p_corrida.cuenta_id and r.contacto_id = p_corrida.contacto_id
     for update;
  execute format(
    'update negocio.respuestas_de_los_agentes set %I = $1::%s, procedencia = procedencia || jsonb_build_object($2::text, $3::jsonb),'
    ' actualizado_el = now() where org_id = $4 and cuenta_id = $5 and contacto_id = $6', p_columna, v_tipo)
  using p_valor, p_columna,
        jsonb_build_object('corrida_id', p_corrida.id, 'agente', p_corrida.agente, 'guardado_el', now(),
                           'version', v_version, 'bytes', octet_length(p_valor)) || coalesce(p_extra, '{}'::jsonb),
        p_corrida.org_id, p_corrida.cuenta_id, p_corrida.contacto_id;
  perform agentes._evento(p_corrida, 'respuesta_de_agente_guardada',
    jsonb_build_object('columna', p_columna, 'version', v_version, 'corrida_id', p_corrida.id), p_sufijo => p_columna);
  return v_version;
end $$;


-- La cita del lead, tal como la vio el Sales Assistant en el calendario de GHL. Escribe el estado y la fecha (texto con su
-- zona horaria); «agendado» con una fecha distinta de la que había pasa a «reagendado». Con cancelado o sin_cita cierra
-- la corrida sin ficha.
-- (Una primera versión, nunca subida, recibía la fecha como timestamptz: se borra esa firma si existe.)
drop function if exists agentes.registrar_agendamiento(uuid, text, timestamptz, text, text);
create or replace function agentes.registrar_agendamiento(p_corrida uuid, p_estado text, p_fecha text default null,
  p_ghl_cita_id text default null, p_ghl_calendario_id text default null)
returns jsonb
language plpgsql security invoker set search_path = pg_catalog, negocio, catalogo, pg_temp
as $$
declare
  v          negocio.corridas_de_agente := agentes._corrida(p_corrida, true);
  v_estado   text := replace(lower(btrim(coalesce(p_estado, ''))), ' ', '_');
  v_texto    text := nullif(btrim(p_fecha), '');
  v_fecha    timestamptz;
  v_err      jsonb := '[]'::jsonb;
  v_previa   timestamptz;
  v_proc     jsonb;
  v_extra    jsonb;
  v_ve       integer;
  v_sigue    boolean;
begin
  if v.agente <> 'sales_assistant' then
    return agentes._rechazar(v, jsonb_build_array(format('el agente %s no registra el agendamiento: sólo el Sales Assistant', v.agente)));
  end if;
  if v.contacto_id is null then
    return agentes._rechazar(v, jsonb_build_array('el lead todavía no está en la base: vuelve a intentarlo en unos minutos'));
  end if;
  -- La fecha, siempre con su zona: sin ella la base la leería en UTC y la cita se correría 5 horas (la hora de Lima).
  if v_texto is not null then
    if v_texto !~* '(z|[+-][0-9]{2}(:?[0-9]{2})?)$' then
      v_err := v_err || to_jsonb('fecha: va con su zona, por ejemplo 2026-12-03T15:30:00-05:00 (la hora de Lima)'::text);
    else
      begin
        v_fecha := v_texto::timestamptz;
      exception when others then
        v_err := v_err || to_jsonb(format('fecha: «%s» no es una fecha y hora (por ejemplo 2026-12-03T15:30:00-05:00)', left(v_texto, 60)));
      end;
    end if;
  end if;
  if v_estado not in ('agendado', 'reagendado', 'cancelado', 'sin_cita') then
    v_err := v_err || to_jsonb(format('estado: «%s» no es agendado, reagendado, cancelado ni sin_cita', p_estado));
  elsif v_estado in ('agendado', 'reagendado') and v_texto is null then
    v_err := v_err || to_jsonb('fecha: con una cita agendada va su fecha y hora (por ejemplo 2026-12-03T15:30:00-05:00)'::text);
  elsif v_estado = 'sin_cita' and v_texto is not null then
    v_err := v_err || to_jsonb('fecha: sin cita no lleva fecha'::text);
  end if;
  if length(coalesce(p_ghl_cita_id, '')) > 200 or length(coalesce(p_ghl_calendario_id, '')) > 200 then
    v_err := v_err || to_jsonb('los ids de la cita y del calendario, de hasta 200 caracteres'::text);
  end if;
  if jsonb_array_length(v_err) > 0 then
    return agentes._rechazar(v, v_err);
  end if;

  -- La fecha que había ANTES de esta corrida: si esta misma corrida ya registró la cita (un reintento), es la que quedó
  -- en su procedencia como fecha_anterior, no la que escribió ella misma.
  select r.sales_assistant_fecha_del_agendamiento, r.procedencia -> 'sales_assistant_estado_del_agendamiento'
    into v_previa, v_proc
    from negocio.respuestas_de_los_agentes r
   where r.org_id = v.org_id and r.cuenta_id = v.cuenta_id and r.contacto_id = v.contacto_id;
  if v_proc ->> 'corrida_id' = v.id::text then
    v_previa := (v_proc ->> 'fecha_anterior')::timestamptz;
  end if;
  -- Cancelado sin fecha: se conserva la de la cita que se canceló (así un nuevo agendamiento con otra fecha es reagendado).
  if v_estado = 'cancelado' and v_fecha is null then
    v_fecha := v_previa;
  end if;
  -- Reagendado: ya había una fecha para este lead y la nueva es otra.
  if v_estado = 'agendado' and v_previa is not null and v_previa is distinct from v_fecha then
    v_estado := 'reagendado';
  end if;

  v_extra := jsonb_strip_nulls(jsonb_build_object('estado_dado', lower(btrim(p_estado)), 'ghl_cita_id', nullif(btrim(p_ghl_cita_id), ''),
    'ghl_calendario_id', nullif(btrim(p_ghl_calendario_id), ''), 'fecha_anterior', v_previa));
  v_ve := agentes._escribir_respuesta(v, 'sales_assistant_estado_del_agendamiento', v_estado, v_extra);
  perform agentes._escribir_respuesta(v, 'sales_assistant_fecha_del_agendamiento',
    case when v_estado = 'sin_cita' then null else v_fecha::text end, v_extra);
  v_sigue := v_estado in ('agendado', 'reagendado');
  if not v_sigue then
    perform agentes._cerrar(v, jsonb_build_object('agendamiento', jsonb_build_object('estado', v_estado, 'fecha', v_fecha)
      || v_extra, 'ficha', false, 'motivo', 'sin cita vigente: no se arma la ficha'), 0, 'lista');
  end if;
  return jsonb_build_object('ok', true, 'corrida_id', v.id, 'estado', v_estado, 'fecha', case when v_estado = 'sin_cita' then null else v_fecha end,
    'version', v_ve, 'sigue', v_sigue,
    'siguiente', case when v_sigue
      then 'arma la ficha del lead (con la fecha y la hora de la cita) y guárdala con agentes.guardar_respuesta en esta misma corrida'
      else 'no hay ficha: la corrida ya quedó cerrada. No llames a nada más.' end);
end $$;

-- ─── 5 · guardar_respuesta: la ficha 1 pide la cita ──────────────────────────────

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
  -- 127: la ficha del lead sólo con la cita confirmada en ESTA corrida (agendado o reagendado). Cancelado o sin cita: no
  -- hay ficha (registrar_agendamiento ya cerró la corrida).
  if v_columna = 'sales_assistant_ficha_de_lead_1' and not exists (
       select 1 from negocio.respuestas_de_los_agentes r
        where r.org_id = v.org_id and r.cuenta_id = v.cuenta_id and r.contacto_id = v.contacto_id
          and r.procedencia -> 'sales_assistant_estado_del_agendamiento' ->> 'corrida_id' = v.id::text
          and r.sales_assistant_estado_del_agendamiento in ('agendado', 'reagendado')
          and r.sales_assistant_fecha_del_agendamiento is not null) then
    return agentes._rechazar(v, jsonb_build_array(
      'antes de la ficha, registra la cita del lead en esta misma corrida con agentes.registrar_agendamiento (sólo con agendado o reagendado hay ficha)'));
  end if;
  v_version := agentes._escribir_respuesta(v, v_columna, v_html,
    case when v_envuelta then jsonb_strip_nulls(jsonb_build_object('con_el_estilo_de_la_base', true, 'incluye', v_incluye)) end);
  perform agentes._cerrar(v, jsonb_build_object('columna', v_columna, 'version', v_version,
    'bytes', octet_length(v_html), 'con_el_estilo_de_la_base', v_envuelta, 'incluye', v_incluye, 'html', v_html), 0, 'lista');
  return jsonb_build_object('ok', true, 'corrida_id', v.id, 'columna', v_columna, 'version', v_version,
    'bytes', octet_length(v_html), 'con_el_estilo_de_la_base', v_envuelta, 'incluye', v_incluye);
end $$;

-- ─── 6 · abrir_corrida: el «siguiente» del Sales Assistant empieza por la cita ────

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
    -- Lo siguiente: cada agente lee lo suyo y guarda su columna (118 a 124; 127, la cita del Sales Assistant).
    'siguiente', case
      when exists (select 1 from catalogo.salidas_de_los_agentes s where s.agente = p_agente and s.tipo = 'cuadrante' and s.vigente)
        then format('select agentes.expediente(%L, %L) y después agentes.registrar_cuadrante(%L, <cuadrante>, <razón>)', v_id, '{identidad,formulario}', v_id)
      when p_agente = 'sales_assistant'
        then format('busca la cita del lead en el calendario de GHL y regístrala con agentes.registrar_agendamiento(%L, <agendado | cancelado | sin_cita>, <fecha y hora de la cita, con su zona>, <id de la cita>, <id del calendario>); sólo si queda agendado o reagendado: select agentes.expediente(%L) y después agentes.guardar_respuesta(%L, <html>)', v_id, v_id, v_id)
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

-- ─── 7 · Permisos ────────────────────────────────────────────────────────────────
do $$
declare
  f record;
begin
  for f in select p.oid::regprocedure as firma from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'agentes' loop
    execute format('revoke all on function %s from public', f.firma);
    execute format('grant execute on function %s to app_inquilino, agente_mcp', f.firma);
  end loop;
end $$;
