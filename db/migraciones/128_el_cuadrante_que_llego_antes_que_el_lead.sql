-- 128 · El cuadrante que llegó antes que el lead: la base lo copia sola cuando el lead llega.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ (pedido del usuario del 2026-12-01)
--
-- El Triage se dispara al enviarse el formulario y califica en menos de un minuto; el lead llega a Supabase entre 1 y
-- 10 minutos después (la sincronización corre cada 10). Entonces el Triage escribe el cuadrante en el campo del CRM
-- (y lo deja en negocio.acciones_externas con registrar_accion_externa), pero registrar_cuadrante lo rechaza («el lead
-- todavía no está en la base») y la corrida termina fallida: la columna triage_cuadrante_de_clasificacion queda vacía.
-- Medido el 2026-12-01: las 4 pruebas del día y 26 corridas desde el 2026-11-21.
--
-- Desde la 128, cuando el lead entra a negocio.contactos, el mismo disparador que le vincula las corridas
-- (negocio.vincular_lo_del_agente, 110/111/115/119) llama a agentes._recuperar_el_cuadrante: toma la ÚLTIMA corrida
-- FALLIDA del Triage de ese lead que dejó un cuadrante válido en el campo del CRM, lo escribe en la columna (con la
-- razón, si el agente la mandó en la acción, y la marca recuperado_al_llegar_el_lead) y pasa esa corrida a «lista».
--
-- Reglas:
--   · nunca pisa un cuadrante ya guardado (si la columna tiene valor, no hace nada);
--   · sólo corridas fallidas: una abierta todavía puede guardar sola, y una cancelada o reemplazada no vale;
--   · el valor tiene que ser uno de los cuadrantes vigentes (prioriza, valida, financia, descarta);
--   · si algo falla, el lead entra igual: el error queda como aviso y la sincronización no se rompe.
--
-- Corre con el rol que inserta el contacto (app_inquilino dentro de conOrganizacion, en la sincronización y en el aviso
-- del CRM), con su RLS. Los leads que ya llegaron antes de la 128 se recuperan aparte, llamando a la misma función
-- (ver el final). Reaplicable.
-- ═════════════════════════════════════════════════════════════════════════════

-- ─── 1 · La recuperación ─────────────────────────────────────────────────────────

create or replace function agentes._recuperar_el_cuadrante(p_org uuid, p_cuenta uuid, p_contacto uuid)
returns jsonb
language plpgsql security invoker set search_path = pg_catalog, negocio, catalogo, pg_temp
as $$
declare
  v         negocio.corridas_de_agente;
  v_columna text;
  v_valor   text;
  v_razon   text;
  v_version integer;
begin
  select c.* into v
    from negocio.corridas_de_agente c
   where c.org_id = p_org and c.cuenta_id = p_cuenta and c.contacto_id = p_contacto
     and c.estado = 'fallida'
     and exists (select 1 from catalogo.salidas_de_los_agentes s where s.agente = c.agente and s.tipo = 'cuadrante' and s.vigente)
     and exists (select 1 from negocio.acciones_externas a
                  where a.org_id = c.org_id and a.cuenta_id = c.cuenta_id and a.corrida_id = c.id and a.tipo = 'campo_del_crm'
                    and lower(btrim(a.contenido ->> 'valor')) in (select q.clave from catalogo.cuadrantes q where q.vigente))
   order by c.abierta_el desc
   limit 1;
  if not found then
    return jsonb_build_object('recuperado', false, 'motivo', 'sin corrida fallida del Triage con un cuadrante en el CRM');
  end if;

  v_columna := agentes._salida_del_agente(v, 'cuadrante', null);
  if v_columna is null or v_columna = 'varias' then
    return jsonb_build_object('recuperado', false, 'motivo', 'el agente no tiene una sola columna de cuadrante');
  end if;

  -- Nunca pisa lo que ya está guardado.
  if exists (select 1 from negocio.respuestas_de_los_agentes r
              where r.org_id = p_org and r.cuenta_id = p_cuenta and r.contacto_id = p_contacto
                and r.triage_cuadrante_de_clasificacion is not null) then
    return jsonb_build_object('recuperado', false, 'motivo', 'el lead ya tiene su cuadrante guardado');
  end if;

  -- La última acción con un cuadrante válido de esa corrida.
  select lower(btrim(a.contenido ->> 'valor')), nullif(btrim(a.contenido ->> 'razon'), '')
    into v_valor, v_razon
    from negocio.acciones_externas a
   where a.org_id = v.org_id and a.cuenta_id = v.cuenta_id and a.corrida_id = v.id and a.tipo = 'campo_del_crm'
     and lower(btrim(a.contenido ->> 'valor')) in (select q.clave from catalogo.cuadrantes q where q.vigente)
   order by a.registrada_el desc
   limit 1;

  v_razon := left(coalesce(v_razon,
    'El Triage calificó antes de que el lead llegara a la base; se tomó el cuadrante que escribió en el CRM (la razón quedó en GHL).'), 2000);
  v_version := agentes._escribir_respuesta(v, v_columna, v_valor,
    jsonb_build_object('razon', v_razon, 'recuperado_al_llegar_el_lead', true));

  update negocio.corridas_de_agente
     set estado = 'lista', errores = null,
         salida = jsonb_build_object('columna', v_columna, 'version', v_version, 'cuadrante', v_valor, 'razon', v_razon,
                                     'recuperado_al_llegar_el_lead', true, 'error_original', ultimo_error)
   where org_id = v.org_id and cuenta_id = v.cuenta_id and id = v.id and estado = 'fallida';

  return jsonb_build_object('recuperado', true, 'corrida_id', v.id, 'columna', v_columna, 'cuadrante', v_valor,
    'version', v_version);
end $$;
comment on function agentes._recuperar_el_cuadrante(uuid, uuid, uuid) is
  'El cuadrante que el Triage escribió en el CRM antes de que el lead llegara a la base (128): lo copia a la columna del Triage desde la última corrida fallida con un cuadrante válido, sin pisar uno guardado, y pasa esa corrida a lista. La llama el disparador que vincula las corridas cuando el lead llega.';

-- ─── 2 · El disparador: vincula y, si hace falta, recupera ──────────────────────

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
    -- 128: el cuadrante que el Triage escribió en el CRM antes de que el lead llegara. Si falla, el lead entra igual.
    begin
      perform agentes._recuperar_el_cuadrante(new.org_id, new.cuenta_id, new.id);
    exception when others then
      raise warning 'agentes: no se pudo recuperar el cuadrante del lead % (%): %', new.id, sqlstate, sqlerrm;
    end;
  end if;
  return null;
end $$;

-- ─── 3 · Permisos ────────────────────────────────────────────────────────────────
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

-- ─── 4 · Los leads que ya llegaron (se corre aparte, no en la migración) ────────
-- La migración corre como migrador, que con la RLS forzada no ve filas. Los leads que llegaron antes de la 128 con su
-- Triage fallido se recuperan con un rol que sí las ve (postgres, por la Management API):
--
--   select k.org_id, k.id, agentes._recuperar_el_cuadrante(k.org_id, k.cuenta_id, k.id)
--     from negocio.contactos k
--    where exists (select 1 from negocio.corridas_de_agente c
--                   where c.org_id = k.org_id and c.cuenta_id = k.cuenta_id and c.contacto_id = k.id
--                     and c.agente = 'triage' and c.estado = 'fallida');
