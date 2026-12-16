-- 140 · La hora de la cita sale del calendario de GoHighLevel.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ (análisis del nivel 2, tanda E, 2026-12-16)
--
-- `inputs_de_los_agentes.cita_el` salía del TEXTO que el workflow escribe en los campos del contacto («jueves, 17 de
-- diciembre de 2026 14:00»), leído SIEMPRE como hora de Lima. Para un cliente de México o de España la hora quedaba
-- corrida, sin error. Decisión del usuario (2026-12-16): la hora es la que marca el calendario de GoHighLevel, porque
-- las páginas de agendamiento de los clientes también serán calendarios de GHL.
--
-- Desde ahora:
--   · `cita_el` sale de la cita de GHL (`negocio.citas.inicio_el`, que trae el calendario con su desfase exacto): la
--     última no cancelada ni dada de baja del lead. Cualquier calendario de la subcuenta cuenta (decisión del usuario).
--     El texto queda de respaldo, leído en la zona de la CUENTA y no en la de Lima.
--   · `cita_zona` es la zona de la cuenta: la ficha muestra la hora en ella (la que ve el closer en GHL).
--   · `cita_zona_del_lead` es la que el lead eligió en el widget de reserva (`calendar.selectedTimezone` del webhook):
--     si es otra, la ficha la agrega al lado.
--   · La cita llega en segundos: cuando el aviso del CRM trae `calendar.appointmentId`, el servidor la lee en GHL por
--     su id y la guarda con el MISMO escritor del barrido (`lib/negocio/citas.ts`). Un disparador en `negocio.citas`
--     pasa la hora a los inputs del lead.
-- ═════════════════════════════════════════════════════════════════════════════

-- ─── 1 · Las columnas ──────────────────────────────────────────────────────────
alter table negocio.citas add column if not exists zona_del_lead text check (char_length(zona_del_lead) <= 64);
comment on column negocio.citas.zona_del_lead is
  'La zona que el lead eligió en el widget de reserva (calendar.selectedTimezone del webhook de la cita, 140). Nula si no vino.';

alter table negocio.inputs_de_los_agentes add column if not exists cita_zona text;
alter table negocio.inputs_de_los_agentes add column if not exists cita_zona_del_lead text;
comment on column negocio.inputs_de_los_agentes.cita_zona is
  'La zona de la cuenta (identidad.cuentas.zona_horaria): la ficha muestra cita_el en ella (140).';
comment on column negocio.inputs_de_los_agentes.cita_zona_del_lead is
  'La zona que el lead eligió al agendar, si vino con la cita de GHL (140). Si es distinta de cita_zona, la ficha la agrega.';
comment on column negocio.inputs_de_los_agentes.cita_el is
  'La fecha y hora de la cita (140): la de GHL (negocio.citas) si la hay; si no, la del texto del workflow, en la zona de la cuenta.';

grant insert (cita_zona, cita_zona_del_lead), update (cita_zona, cita_zona_del_lead)
  on negocio.inputs_de_los_agentes to app_inquilino, agente_mcp;

-- ─── 2 · La cita del lead en GHL ──────────────────────────────────────────────────
create or replace function negocio._la_cita_del_lead(p_org uuid, p_cuenta uuid, p_contacto uuid)
returns table (inicio_el timestamptz, zona_del_lead text)
language sql stable security invoker set search_path = pg_catalog, negocio, pg_temp
as $$
  select c.inicio_el, c.zona_del_lead
    from negocio.citas c
   where c.org_id = p_org and c.cuenta_id = p_cuenta and c.contacto_id = p_contacto
     and c.inicio_el is not null and c.baja_en_el_crm is null
     and lower(coalesce(c.estado_ghl, '')) not in ('cancelled', 'canceled', 'cancelada')
   order by coalesce(c.reservada_el, c.creado_el) desc, c.creado_el desc
   limit 1
$$;
comment on function negocio._la_cita_del_lead(uuid, uuid, uuid) is
  'La cita del lead en GHL que vale para los agentes (140): la última reservada, sin cancelar ni dar de baja.';
revoke all on function negocio._la_cita_del_lead(uuid, uuid, uuid) from public;
grant execute on function negocio._la_cita_del_lead(uuid, uuid, uuid) to app_inquilino, agente_mcp;

-- ─── 3 · El texto, en la zona de la cuenta ────────────────────────────────────────
-- La de 4 argumentos se borra: con la nueva de 5 (la zona con valor por omisión), una llamada con 4 sería ambigua.
drop function if exists negocio._fecha_de_la_cita(text, text, text, timestamptz);
create or replace function negocio._fecha_de_la_cita(p_fecha text, p_dia text default null, p_hora text default null,
  p_referencia timestamptz default null, p_zona text default 'America/Lima') returns timestamptz
language plpgsql stable security invoker set search_path = pg_catalog, pg_temp
as $$
declare
  v_ref    timestamptz := coalesce(p_referencia, now());
  -- La zona de la cuenta (140). Una que Postgres no conoce cae en Lima: nunca rompe la sincronización.
  v_local  text := case when exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_zona)
                        then p_zona else 'America/Lima' end;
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
    -- Una zona escrita, como «(-05)» o «(-05:00)»; si no, la de la cuenta.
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
                    else array[extract(year from v_ref at time zone v_local)::integer - 1,
                               extract(year from v_ref at time zone v_local)::integer,
                               extract(year from v_ref at time zone v_local)::integer + 1] end;
    v_mejor := null;
    foreach a in array v_anios loop
      -- Un día que el mes no tiene (31 de febrero) no es una fecha: sin excepciones, que en un disparador cuestan.
      continue when a < 1900 or a > 2200
                 or v_dia > extract(day from (make_date(a, v_mes, 1) + interval '1 month - 1 day'))::integer;
      if v_zona is not null then
        v_cand := format('%s-%s-%s %s:%s:00%s', a, lpad(v_mes::text, 2, '0'), lpad(v_dia::text, 2, '0'),
                         lpad(v_h::text, 2, '0'), lpad(v_mi::text, 2, '0'), v_zona)::timestamptz;
      else
        v_cand := make_timestamp(a, v_mes, v_dia, v_h, v_mi, 0) at time zone v_local;
      end if;
      if v_mejor is null or abs(extract(epoch from v_cand - v_ref)) < abs(extract(epoch from v_mejor - v_ref)) then
        v_mejor := v_cand;
      end if;
    end loop;
    return v_mejor;
  end loop;
  return null;
end $$;
comment on function negocio._fecha_de_la_cita(text, text, text, timestamptz, text) is
  'La fecha y la hora de la cita, del texto que escribe el workflow de GHL (132; 140: sin zona escrita, la de la cuenta). Null si no se puede leer.';
revoke all on function negocio._fecha_de_la_cita(text, text, text, timestamptz, text) from public;
grant execute on function negocio._fecha_de_la_cita(text, text, text, timestamptz, text) to app_inquilino, agente_mcp;

-- ─── 4 · Los inputs, con la cita de GHL primero ───────────────────────────────────
create or replace function negocio._guardar_los_inputs(p_org uuid, p_cuenta uuid, p_contacto uuid, p_campos jsonb,
  p_cuadrante text, p_referencia timestamptz default null) returns boolean
language plpgsql security invoker set search_path = pg_catalog, negocio, catalogo, pg_temp
as $$
declare
  v_valores jsonb;
  r         negocio.inputs_de_los_agentes;
  v_previa  negocio.inputs_de_los_agentes;
  v_cols    text;
  v_excl    text;
  v_actual  text;
  v_nueva   text;
  v_n       integer;
  v_zona    text;
  v_ghl     record;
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
  -- La zona de la cuenta (140): en ella se lee el texto y en ella se muestra la hora.
  -- Sólo si quien escribe la ve: el sincronizador (app_inquilino) y postgres sí; el agente del MCP no, y no escribe acá.
  if pg_catalog.has_table_privilege('identidad.cuentas', 'select') then
    select c.zona_horaria into v_zona from identidad.cuentas c where c.org_id = p_org and c.id = p_cuenta;
  end if;
  -- `UTC` no es una zona elegida: es «nadie la cargó» (`lib/negocio/zonas.ts`). Ahí, y sin zona, la de siempre: Lima.
  r.cita_zona := case when v_zona is null or v_zona = 'UTC' then 'America/Lima' else v_zona end;
  -- LA CITA DE GHL PRIMERO (140): la hora exacta del calendario, con su desfase. El texto del workflow, sólo si no hay.
  select g.inicio_el, g.zona_del_lead into v_ghl from negocio._la_cita_del_lead(p_org, p_cuenta, p_contacto) g;
  if v_ghl.inicio_el is not null then
    r.cita_el := v_ghl.inicio_el;
    r.cita_zona_del_lead := v_ghl.zona_del_lead;
  -- La fecha del texto se lee una vez: si el texto no cambió, queda la que se leyó cuando llegó.
  elsif v_previa.contacto_id is not null and v_previa.cita_el is not null
     and (v_previa.cita_fecha_de_reunion, v_previa.cita_dia_de_reunion, v_previa.cita_hora_de_reunion)
         is not distinct from (r.cita_fecha_de_reunion, r.cita_dia_de_reunion, r.cita_hora_de_reunion) then
    r.cita_el := v_previa.cita_el;
    r.cita_zona_del_lead := v_previa.cita_zona_del_lead;
  else
    r.cita_el := negocio._fecha_de_la_cita(r.cita_fecha_de_reunion, r.cita_dia_de_reunion, r.cita_hora_de_reunion,
                                            p_referencia, r.cita_zona);
  end if;

  -- Sin nada y sin fila: no se crea una fila vacía. Con fila, se vacía (siempre vale el último valor).
  if v_valores = '{}'::jsonb and r.cuadrante_de_clasificacion is null and v_previa.contacto_id is null then
    return false;
  end if;

  select string_agg(quote_ident(m.columna), ', ' order by m.orden),
         string_agg('excluded.' || quote_ident(m.columna), ', ' order by m.orden),
         string_agg('i.' || quote_ident(m.columna), ', ' order by m.orden),
         string_agg('x.' || quote_ident(m.columna), ', ' order by m.orden)
    into v_cols, v_excl, v_actual, v_nueva
    from catalogo.campos_de_los_inputs m where m.vigente;
  execute format(
    'insert into negocio.inputs_de_los_agentes as i (org_id, cuenta_id, contacto_id, %1$s, cuadrante_de_clasificacion, cita_el, cita_zona, cita_zona_del_lead)'
    ' select x.org_id, x.cuenta_id, x.contacto_id, %4$s, x.cuadrante_de_clasificacion, x.cita_el, x.cita_zona, x.cita_zona_del_lead'
    '   from jsonb_populate_record(null::negocio.inputs_de_los_agentes, $1) x'
    ' on conflict (org_id, cuenta_id, contacto_id) do update'
    '   set (%1$s, cuadrante_de_clasificacion, cita_el, cita_zona, cita_zona_del_lead, actualizado_el)'
    '     = (%2$s, excluded.cuadrante_de_clasificacion, excluded.cita_el, excluded.cita_zona, excluded.cita_zona_del_lead, now())'
    ' where (%3$s, i.cuadrante_de_clasificacion, i.cita_el, i.cita_zona, i.cita_zona_del_lead)'
    '   is distinct from (%2$s, excluded.cuadrante_de_clasificacion, excluded.cita_el, excluded.cita_zona, excluded.cita_zona_del_lead)',
    v_cols, v_excl, v_actual, v_nueva)
  using to_jsonb(r);
  get diagnostics v_n = row_count;
  return v_n > 0;
end $$;
comment on function negocio._guardar_los_inputs(uuid, uuid, uuid, jsonb, text, timestamptz) is
  'Escribe la fila de negocio.inputs_de_los_agentes de un lead con el último valor de cada campo (132; 133: las columnas salen de catalogo.campos_de_los_inputs; 140: la cita sale de GHL y la zona de la cuenta). Sólo escribe si algo cambió; no crea filas vacías. Devuelve si escribió.';

-- ─── 5 · Cuando la cita llega o cambia en GHL, los inputs del lead la toman ────────
create or replace function negocio.la_cita_pasa_a_los_inputs() returns trigger
language plpgsql security invoker set search_path = pg_catalog, negocio, pg_temp
as $$
declare
  v_ghl record;
begin
  if new.contacto_id is null then
    return null;
  end if;
  select g.inicio_el, g.zona_del_lead into v_ghl from negocio._la_cita_del_lead(new.org_id, new.cuenta_id, new.contacto_id) g;
  -- Sólo una fila que ya existe: la cita sola no es un input (132, `_tiene_inputs`). Si los inputs llegan después,
  -- `_guardar_los_inputs` la toma de `negocio.citas` al escribirlos.
  update negocio.inputs_de_los_agentes i
     set cita_el = coalesce(v_ghl.inicio_el, i.cita_el),
         cita_zona_del_lead = case when v_ghl.inicio_el is not null then v_ghl.zona_del_lead else i.cita_zona_del_lead end,
         actualizado_el = now()
   where i.org_id = new.org_id and i.cuenta_id = new.cuenta_id and i.contacto_id = new.contacto_id
     and v_ghl.inicio_el is not null
     and (i.cita_el, i.cita_zona_del_lead) is distinct from (v_ghl.inicio_el, v_ghl.zona_del_lead);
  return null;
end $$;
comment on function negocio.la_cita_pasa_a_los_inputs() is
  'Disparador de negocio.citas (140): la hora de la cita de GHL pasa a los inputs del lead, si ya tiene fila.';

drop trigger if exists citas_pasan_a_los_inputs on negocio.citas;
create trigger citas_pasan_a_los_inputs
  after insert or update of inicio_el, estado_ghl, baja_en_el_crm, zona_del_lead on negocio.citas
  for each row execute function negocio.la_cita_pasa_a_los_inputs();

-- ─── 6 · El relleno (se corre aparte, no en la migración) ──────────────────────────
-- Como en la 132 y la 133: el migrador no ve filas. Después de migrar, con postgres por la Management API:
--
--   select negocio.recalcular_los_inputs();
