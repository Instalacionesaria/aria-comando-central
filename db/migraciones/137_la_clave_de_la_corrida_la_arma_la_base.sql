-- 137 · La clave de la corrida la arma la base cuando el agente no la manda.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ (prueba de los agentes del ARIA MCP, 2026-12-15)
--
-- El disparo «Appointment booked» de GHL le trae al agente el contacto, el título y la fecha de la cita, pero NO el id
-- de la cita. El Sales Assistant armaba su clave con ese id (sales_assistant:[contacto]:[id de la cita]): el agente de
-- hoy lo buscaba en GHL por su cuenta, y el del ARIA MCP, siguiendo sus instrucciones al pie de la letra, se detenía.
-- El id no le sirve a la ficha: sólo evita fichas repetidas si GHL dispara dos veces la misma cita.
--
-- Desde ahora la clave es opcional en agentes.abrir_corrida. Si no viene, la arma la base:
--
--   · en un disparo (identificado_por = workflow): [agente]:[contacto]:[día de Lima], la misma que ya mandaban el
--     Research y el Estratega; el Sales Assistant, [agente]:[contacto]:cita:[fecha de la cita en UTC], con la fecha que
--     el webhook de la cita deja en negocio.inputs_de_los_agentes en segundos (cita_el). Un disparo repetido de la misma
--     cita da la misma clave («reutilizada»); si la cita se reagenda, la fecha cambia y sale ficha nueva. Sin cita en
--     los inputs todavía, la del día;
--   · en el chat (correo o persona): [agente]:[contacto]:chat:[ahora], una corrida nueva cada vez.
--
-- El agente que manda su clave sigue igual (los de hoy, con el MCP de Supabase, no cambian). La respuesta trae la
-- clave usada (clave_de_idempotencia). Lo demás de la función es el cuerpo de la 132, tal cual.
--
-- Reaplicable.
-- ═════════════════════════════════════════════════════════════════════════════

create or replace function agentes.abrir_corrida(
  p_agente               text,
  p_location_id          text,
  p_ghl_contact_id       text,
  p_clave_de_idempotencia text default null,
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
  v_clave      text := nullif(btrim(p_clave_de_idempotencia), '');
  v_cita_el    timestamptz;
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
  if v_clave is null and p_ghl_contact_id is null then
    raise exception using errcode = '22023', message = 'agentes: falta la clave de idempotencia o el contacto (sale del disparador)';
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

  -- 137: sin clave, la arma la base. En un disparo, una por lead y por día (la que ya mandaban el Research y el
  -- Estratega); el Sales Assistant, una por cita: la fecha de la cita, que el webhook de la cita deja en los inputs en
  -- segundos (el id de la cita no llega en el disparo de GHL). Sin cita todavía, la del día. En el chat, una nueva cada vez.
  if v_clave is null then
    if coalesce(p_identificado_por, 'workflow') = 'workflow' then
      if p_agente = 'sales_assistant' and v_contacto.id is not null then
        select i.cita_el into v_cita_el from negocio.inputs_de_los_agentes i
         where i.org_id = v_org and i.cuenta_id = v_cuenta and i.contacto_id = v_contacto.id;
      end if;
      v_clave := p_agente || ':' || p_ghl_contact_id || ':' || coalesce(
        'cita:' || to_char(v_cita_el at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"'),
        to_char(now() at time zone 'America/Lima', 'YYYY-MM-DD'));
    else
      v_clave := p_agente || ':' || p_ghl_contact_id || ':chat:'
        || to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"');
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
  perform pg_advisory_xact_lock(hashtextextended('corrida:' || v_trab_cta || ':' || p_agente || ':' || v_clave, 0));
  -- La idempotencia: la misma clave devuelve la misma corrida.
  select * into v_existente from negocio.corridas_de_agente
   where org_id = v_trab_org and cuenta_id = v_trab_cta and agente = p_agente and clave_de_idempotencia = v_clave;
  if found and ((v_existente.contacto_id is not null and v_existente.contacto_id is distinct from v_contacto.id)
                 or (v_agente.cuenta_de_trabajo in ('vendedor', 'contacto')
                     and v_existente.ghl_contact_id is distinct from p_ghl_contact_id)) then
    raise exception using errcode = '42501', message = 'agentes: esa clave de idempotencia ya es de una corrida de otro lead';
  end if;
  if found then
    return jsonb_build_object('ok', true, 'corrida_id', v_existente.id, 'reutilizada', true, 'estado', v_existente.estado, 'clave_de_idempotencia', v_clave,
      'org_id', v_existente.org_id, 'cuenta_id', v_existente.cuenta_id, 'contacto_id', v_existente.contacto_id,
      'cita_id', v_existente.cita_id, 'llamada_id', v_existente.llamada_id);
  end if;

  v_sujeto := case
    when v_agente.cuenta_de_trabajo = 'contacto'
      then 'contacto:' || v_contacto.id || coalesce(':' || coalesce(p_sujeto ->> 'paso', p_sujeto ->> 'etapa', p_sujeto ->> 'pieza'), '')
    when v_agente.sujeto = 'llamada' and v_llamada is not null then 'llamada:' || v_llamada
    when v_agente.sujeto = 'cita' and v_cita is not null then 'cita:' || (p_sujeto ->> 'ghl_evento_id')
    else 'contacto:' || coalesce(p_ghl_contact_id, v_clave)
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
    p_disparador, v_clave, v_motivo, p_entrada, md5(p_entrada::text),
    p_sesion_externa_id, p_version_del_agente, p_version_de_la_skill, p_modelo, coalesce(p_identificado_por, 'workflow'));

  return jsonb_build_object('ok', true, 'corrida_id', v_id, 'reutilizada', false, 'estado', 'abierta', 'motivo', v_motivo, 'clave_de_idempotencia', v_clave,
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

comment on function agentes.abrir_corrida(text, text, text, text, jsonb, text, jsonb, text, text, text, text, text, text) is
  'Abre (o devuelve, por idempotencia) la corrida de un agente sobre un lead. La clave es opcional desde la 137: sin ella, la arma la base ([agente]:[contacto]:[día de Lima]; el Sales Assistant, :cita:[fecha de la cita]; en el chat, :chat:[ahora]).';
