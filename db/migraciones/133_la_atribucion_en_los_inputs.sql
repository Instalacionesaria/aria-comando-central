-- 133 · La atribución en los inputs de los agentes: de qué campaña, conjunto y anuncio vino el lead.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ (pedido del usuario del 2026-12-03)
--
-- La tabla de la 132 suma la sección de atribución del documento del flujo: los custom fields que el workflow de GHL
-- escribe en el contacto (contact.last_utm_*, last_campaign_id, last_ad_id, meta_lead_id, igsid…). El Sales Assistant
-- muestra en la ficha de qué anuncio vino el lead (atribucion_utm_content_anuncio, p. ej. «agendamiento - yaping»).
--
-- La atribución NO cuenta para que el Sales Assistant corra (agentes._tiene_inputs sigue mirando sólo el formulario, el
-- setter y el cuadrante): casi todo lead trae una fuente, y eso no es algo que respondió.
--
-- _guardar_los_inputs pasa a armar su lista de columnas desde el catálogo: una columna nueva del catálogo ya no obliga a
-- recrearla. El relleno de lo que ya está va aparte, como en la 132 (ver el final). Reaplicable.
-- ═════════════════════════════════════════════════════════════════════════════

-- ─── 1 · El catálogo acepta el grupo atribución ──────────────────────────────────

alter table catalogo.campos_de_los_inputs drop constraint if exists campos_de_los_inputs_columna_check;
alter table catalogo.campos_de_los_inputs add constraint campos_de_los_inputs_columna_check
  check (columna ~ '^(formulario|setter|cita|atribucion)_[a-z0-9_]{1,55}$');
alter table catalogo.campos_de_los_inputs drop constraint if exists campos_de_los_inputs_grupo_check;
alter table catalogo.campos_de_los_inputs add constraint campos_de_los_inputs_grupo_check
  check (grupo in ('formulario', 'setter', 'cita', 'atribucion'));

insert into catalogo.campos_de_los_inputs (columna, clave_del_crm, grupo, orden, nombre) values
  ('atribucion_utm_source', 'last_utm_source', 'atribucion', 25, 'Last UTM Source (la fuente)'),
  ('atribucion_utm_campaign', 'last_utm_campaign', 'atribucion', 26, 'Last UTM Campaign (la campaña)'),
  ('atribucion_utm_medium_adset', 'last_utm_medium_adset', 'atribucion', 27, 'Last UTM Medium (el conjunto de anuncios)'),
  ('atribucion_utm_content_anuncio', 'last_utm_content_anuncio', 'atribucion', 28, 'Last UTM Content (el anuncio)'),
  ('atribucion_utm_medium_id', 'last_utm_medium_id', 'atribucion', 29, 'Last UTM Medium (el id)'),
  ('atribucion_campaign_id', 'last_campaign_id', 'atribucion', 30, 'Last Campaign ID'),
  ('atribucion_ad_id', 'last_ad_id', 'atribucion', 31, 'Last Ad ID'),
  ('atribucion_click_id', 'last_click_id', 'atribucion', 32, 'Last FB ClickId'),
  ('atribucion_landing_url', 'last_landing_url', 'atribucion', 33, 'Last Landing URL'),
  ('atribucion_meta_lead_id', 'meta_lead_id', 'atribucion', 34, 'Meta Lead ID'),
  ('atribucion_igsid', 'igsid', 'atribucion', 35, 'IGSID (el id del lead en Instagram)'),
  ('atribucion_video_url', 'video_url', 'atribucion', 36, 'Video URL')
on conflict do nothing;
comment on table catalogo.campos_de_los_inputs is
  'Qué custom field de GHL (su fieldKey, sin «contact.») va a qué columna de negocio.inputs_de_los_agentes (132; 133 con la atribución). Formulario y setter cuentan para que el Sales Assistant corra; la cita y la atribución no.';

-- ─── 2 · Las columnas ────────────────────────────────────────────────────────────

alter table negocio.inputs_de_los_agentes
  add column if not exists atribucion_utm_source text check (length(atribucion_utm_source) <= 4000),
  add column if not exists atribucion_utm_campaign text check (length(atribucion_utm_campaign) <= 4000),
  add column if not exists atribucion_utm_medium_adset text check (length(atribucion_utm_medium_adset) <= 4000),
  add column if not exists atribucion_utm_content_anuncio text check (length(atribucion_utm_content_anuncio) <= 4000),
  add column if not exists atribucion_utm_medium_id text check (length(atribucion_utm_medium_id) <= 4000),
  add column if not exists atribucion_campaign_id text check (length(atribucion_campaign_id) <= 4000),
  add column if not exists atribucion_ad_id text check (length(atribucion_ad_id) <= 4000),
  add column if not exists atribucion_click_id text check (length(atribucion_click_id) <= 4000),
  add column if not exists atribucion_landing_url text check (length(atribucion_landing_url) <= 4000),
  add column if not exists atribucion_meta_lead_id text check (length(atribucion_meta_lead_id) <= 4000),
  add column if not exists atribucion_igsid text check (length(atribucion_igsid) <= 4000),
  add column if not exists atribucion_video_url text check (length(atribucion_video_url) <= 4000);
comment on column negocio.inputs_de_los_agentes.atribucion_utm_content_anuncio is
  'El nombre del anuncio del que vino el lead (contact.last_utm_content_anuncio). Puede traer la macro sin resolver «{{ad.name}}»: eso no es un anuncio.';
comment on table negocio.inputs_de_los_agentes is
  'Lo que el lead respondió, en columnas (132; 133 con la atribución): el formulario, el setter de DM, el cuadrante, la cita y de qué campaña y anuncio vino. Una fila por lead, complementaria de negocio.respuestas_de_los_agentes. La llena sola un disparador de negocio.contactos con el último valor de cada campo del CRM (catalogo.campos_de_los_inputs); la historia está en negocio.respuestas_del_lead. El expediente la expone como la sección inputs.';
-- Lo mismo que las otras columnas de los inputs: el inquilino (el disparador) y agente_mcp (el relleno como postgres).
grant insert (atribucion_utm_source, atribucion_utm_campaign, atribucion_utm_medium_adset, atribucion_utm_content_anuncio,
              atribucion_utm_medium_id, atribucion_campaign_id, atribucion_ad_id, atribucion_click_id, atribucion_landing_url,
              atribucion_meta_lead_id, atribucion_igsid, atribucion_video_url)
  on negocio.inputs_de_los_agentes to app_inquilino, agente_mcp;
grant update (atribucion_utm_source, atribucion_utm_campaign, atribucion_utm_medium_adset, atribucion_utm_content_anuncio,
              atribucion_utm_medium_id, atribucion_campaign_id, atribucion_ad_id, atribucion_click_id, atribucion_landing_url,
              atribucion_meta_lead_id, atribucion_igsid, atribucion_video_url)
  on negocio.inputs_de_los_agentes to app_inquilino, agente_mcp;

-- ─── 3 · _guardar_los_inputs, con las columnas del catálogo ──────────────────────
-- Igual que en la 132 (el último valor, no crear filas vacías, no reescribir si no cambió, la fecha de la cita leída una
-- vez), pero la lista de columnas sale de catalogo.campos_de_los_inputs (las vigentes) más el cuadrante y cita_el.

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
  -- La fecha de la cita se lee una vez: si el texto no cambió, queda la que se leyó cuando llegó.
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

  select string_agg(quote_ident(m.columna), ', ' order by m.orden),
         string_agg('excluded.' || quote_ident(m.columna), ', ' order by m.orden),
         string_agg('i.' || quote_ident(m.columna), ', ' order by m.orden),
         string_agg('x.' || quote_ident(m.columna), ', ' order by m.orden)
    into v_cols, v_excl, v_actual, v_nueva
    from catalogo.campos_de_los_inputs m where m.vigente;
  execute format(
    'insert into negocio.inputs_de_los_agentes as i (org_id, cuenta_id, contacto_id, %1$s, cuadrante_de_clasificacion, cita_el)'
    ' select x.org_id, x.cuenta_id, x.contacto_id, %4$s, x.cuadrante_de_clasificacion, x.cita_el'
    '   from jsonb_populate_record(null::negocio.inputs_de_los_agentes, $1) x'
    ' on conflict (org_id, cuenta_id, contacto_id) do update'
    '   set (%1$s, cuadrante_de_clasificacion, cita_el, actualizado_el)'
    '     = (%2$s, excluded.cuadrante_de_clasificacion, excluded.cita_el, now())'
    ' where (%3$s, i.cuadrante_de_clasificacion, i.cita_el)'
    '   is distinct from (%2$s, excluded.cuadrante_de_clasificacion, excluded.cita_el)',
    v_cols, v_excl, v_actual, v_nueva)
  using to_jsonb(r);
  get diagnostics v_n = row_count;
  return v_n > 0;
end $$;
comment on function negocio._guardar_los_inputs(uuid, uuid, uuid, jsonb, text, timestamptz) is
  'Escribe la fila de negocio.inputs_de_los_agentes de un lead con el último valor de cada campo (132; 133: las columnas salen de catalogo.campos_de_los_inputs). Sólo escribe si algo cambió; no crea filas vacías. Devuelve si escribió.';
revoke all on function negocio._guardar_los_inputs(uuid, uuid, uuid, jsonb, text, timestamptz) from public;
grant execute on function negocio._guardar_los_inputs(uuid, uuid, uuid, jsonb, text, timestamptz) to app_inquilino, agente_mcp;

-- ─── 4 · El relleno (se corre aparte, no en la migración) ──────────────────────
-- Como en la 132: el migrador no ve filas. Después de migrar, con postgres por la Management API:
--
--   select negocio.recalcular_los_inputs();
