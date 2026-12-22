-- ═════════════════════════════════════════════════════════════════════════════
-- 148 · LAS FICHAS SIN LA MARCA DE ARIA (2026-12-22)
--
-- Decisión del usuario del 2026-12-22, después de la prueba real de nivel 2: el nombre y el título de arriba («Comando
-- Central · ARIA IA Accelerator», «ARIA IA · Accelerator») salen de las fichas para TODOS, también para ARIA, y no se
-- cambian por el nombre de la empresa. Y la ficha de una empresa que no es ARIA nunca nombra a ARIA ni su oferta.
--
--   · agentes._sin_la_marca: lo que el agente copia de la plantilla de su skill (la marca de arriba y el «Preparado por
--     ARIA IA» del pie) se limpia al guardar. No depende de que cada empresa tenga la skill nueva. De paso, el enlace
--     del formulario del Brief queda ESCRITO (la dirección a la vista): la ficha se manda en PDF, y ahí tiene que poder
--     copiarse.
--   · agentes._nombra_a_aria: para una organización que no es la principal, guardar_respuesta y guardar_secciones
--     rechazan el contenido que nombre a ARIA IA, Comando Central o el Accelerator, y le dicen al agente qué poner. Mira
--     sólo lo que manda ESTE agente (no la ficha anterior que incluye). ARIA sigue nombrando su oferta. En el Research y el
--     Estratega (por secciones) sólo cuenta la marca: ahí «Accelerator» a secas puede ser el programa de un competidor.
--   · los títulos y las plantillas de la base (Brief, Research y Estratega), sin ARIA; y el enlace del Brief con forma de
--     dirección y no de botón, que con el texto largo no entraba.
--
-- La envoltura de las fichas del lead (1 y 2) NO cambia: guardar_respuesta reconoce la ficha 1 por ella al incluirla en la
-- 2, y tocarla dejaría sin ficha 1 a las que ya están guardadas. Las fichas ya guardadas no cambian.
-- ═════════════════════════════════════════════════════════════════════════════

-- ─── 1 · La limpieza ────────────────────────────────────────────────────────────
create or replace function agentes._sin_la_marca(p_html text) returns text
language sql immutable security invoker set search_path = pg_catalog, pg_temp
as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(p_html,
    -- La marca de la ficha del lead: queda la esfera, sin texto.
    '(<div class="brand">)[[:space:]]*(<span class="mini-orb">[[:space:]]*</span>)?[^<]*(?:<small>[^<]*</small>)?[[:space:]]*(</div>)', '\1\2\3', 'g'),
    -- La de la ficha de cliente.
    '(<span class="marca">)[^<]*(?:<small>[^<]*</small>)?[[:space:]]*(</span>)', '\1\2', 'g'),
    -- El pie de la ficha de cliente.
    'Preparado por ARIA IA para ti', 'Preparado para ti', 'g'),
    -- El enlace del formulario del Brief: el texto es la dirección.
    '(<p class="enlace">[^<]*<a href=")(https://[^"<>]+)("[^>]*>)[^<]*(</a>)', '\1\2\3\2\4', 'g')
$$;
comment on function agentes._sin_la_marca(text) is
  'El contenido de una ficha sin el nombre ni el título de ARIA arriba y en el pie, y con el enlace del formulario del Brief escrito (148). Idempotente.';

create or replace function agentes._nombra_a_aria(p_org uuid, p_contenido text, p_solo_la_marca boolean default false) returns jsonb
language plpgsql stable security invoker set search_path = pg_catalog, identidad, pg_temp
as $$
declare
  v_principal boolean;
  v_texto     text;
  v_palabras  text;
begin
  select o.es_principal into v_principal from identidad.organizaciones o where o.id = p_org;
  -- Sin poder leer la organización no se bloquea a nadie: la limpieza de arriba ya corrió.
  if coalesce(v_principal, true) then
    return '[]'::jsonb;
  end if;
  -- Lo que se lee: sin etiquetas ni comentarios (una clase o un enlace no son texto).
  v_texto := regexp_replace(regexp_replace(coalesce(p_contenido, ''), '<!--.*?-->', ' ', 'g'), '<[^>]*>', ' ', 'g');
  select string_agg(distinct '«' || m[1] || '»', ', ') into v_palabras
    from regexp_matches(v_texto, case when p_solo_la_marca
      then '\m(ARIA[[:space:]]+IA|Comando[[:space:]]+Central|ARIA[[:space:]]+Accelerator)\M'
      else '\m(ARIA[[:space:]]+IA|Comando[[:space:]]+Central|(?:ARIA[[:space:]]+)?Accelerator)\M' end, 'gi') m;
  if v_palabras is null then
    return '[]'::jsonb;
  end if;
  return jsonb_build_array(format(
    'la ficha nombra %s, y esta empresa no es ARIA: escribe «la oferta», «el servicio» o «el equipo» en su lugar (no hace falta el nombre de la empresa)', v_palabras));
end $$;
comment on function agentes._nombra_a_aria(uuid, text, boolean) is
  'Los errores de una ficha que nombra a ARIA o su oferta en una organización que no es la principal; vacío para ARIA (148).';

-- ─── 2 · guardar_respuesta: la de la 132, con la limpieza y el control ──────────────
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
  -- 148: el nombre y el título de ARIA no van en ninguna ficha, y el enlace del formulario va escrito.
  p_html := agentes._sin_la_marca(p_html);
  v_html := p_html;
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
  -- 148: la ficha de una empresa que no es ARIA no nombra a ARIA ni su oferta. Mira sólo lo que manda el agente.
  v_err := agentes._nombra_a_aria(v.org_id, v_contenido);
  if jsonb_array_length(v_err) > 0 then
    return agentes._rechazar(v, v_err);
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
        -- 148: una ficha 1 guardada antes todavía trae la marca arriba.
        v_cuerpo_prev := agentes._sin_la_marca(substr(v_previa, length(v_env_prev) + 2, length(v_previa) - length(v_env_prev) - 16));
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

-- ─── 3 · guardar_secciones: la última (Research y Estratega), con el control ─────────
create or replace function agentes.guardar_secciones(p_corrida uuid, p_secciones jsonb, p_columna text default null,
  p_terminar boolean default true)
returns jsonb
language plpgsql security invoker set search_path = pg_catalog, negocio, catalogo, pg_temp
as $$
declare
  v           negocio.corridas_de_agente := agentes._corrida(p_corrida, true);
  v_columna   text := agentes._salida_del_agente(v, 'html', nullif(btrim(p_columna), ''));
  v_terminar  boolean := coalesce(p_terminar, true);
  v_plantilla text;
  v_envoltura text;
  v_oblig     text[];
  v_err       jsonb := '[]'::jsonb;
  v_previas   jsonb := '[]'::jsonb;
  v_tandas    integer := 0;
  v_nuevos    text[] := '{}';
  v_nuevas    jsonb := '{}'::jsonb;
  v_ids       text[] := '{}';
  v_mapa      jsonb := '{}'::jsonb;
  v_lista     jsonb := '[]'::jsonb;
  v_marcas    text[] := '{}';
  v_faltan    text[] := '{}';
  v_partes    text[];
  v_cuerpo    text := '';
  v_doc       text;
  v_version   integer;
  v_id        text;
  v_html      text;
  e           record;
  i           integer;
begin
  if v_columna is null then
    return agentes._rechazar(v, jsonb_build_array(format(
      'el agente %s no guarda un documento%s: las columnas de cada agente están en catalogo.salidas_de_los_agentes',
      v.agente, coalesce(' en «' || nullif(btrim(p_columna), '') || '»', ''))));
  end if;
  if v_columna = 'varias' then
    return agentes._rechazar(v, jsonb_build_array('el agente guarda más de un documento: di cuál con p_columna'));
  end if;
  if v.contacto_id is null then
    return agentes._rechazar(v, jsonb_build_array('el lead todavía no está en la base: vuelve a intentarlo en unos minutos'));
  end if;
  select s.plantilla, s.envoltura, s.secciones_obligatorias into v_plantilla, v_envoltura, v_oblig
    from catalogo.salidas_de_los_agentes s where s.clave = v_columna;
  -- Sólo las salidas que se arman por secciones (Research y Estratega): las fichas tienen su propio armado (la 2
  -- incluye la 1) y se guardan con guardar_respuesta.
  if not exists (select 1 from catalogo.salidas_de_los_agentes s where s.clave = v_columna and s.por_secciones) then
    return agentes._rechazar(v, jsonb_build_array(format(
      'la salida «%s» no se guarda por secciones: usa agentes.guardar_respuesta', v_columna)));
  end if;
  -- Un catálogo mal armado no es culpa del agente: no le gasta intentos.
  if v_oblig is not null and exists (select 1 from unnest(v_oblig) x
       where position('{{seccion:' || x || '}}' in coalesce(v_plantilla, '')) = 0) then
    raise exception using errcode = '22023', message = format(
      'agentes: el catálogo de «%s» pide secciones que su plantilla no tiene: hay que corregir catalogo.salidas_de_los_agentes', v_columna);
  end if;

  -- 125: lo que ya mandó en las tandas anteriores de ESTA corrida (nunca de otra: está en su propia salida).
  if jsonb_typeof(v.salida) = 'object' and (v.salida ->> 'en_curso') = 'true' then
    if v.salida ->> 'columna' is distinct from v_columna then
      return agentes._rechazar(v, jsonb_build_array(format(
        'esta corrida ya tiene tandas de «%s»: termínala con esa columna', v.salida ->> 'columna')));
    end if;
    if jsonb_typeof(v.salida -> 'secciones') = 'array' then
      v_previas := v.salida -> 'secciones';
    end if;
    v_tandas := coalesce((v.salida ->> 'tandas')::integer, 0);
  end if;

  if p_secciones is null or jsonb_typeof(p_secciones) <> 'array' then
    return agentes._rechazar(v, jsonb_build_array(
      'secciones: un arreglo [{"id": "resumen", "html": "…"}, …], en el orden del documento'));
  end if;
  if jsonb_array_length(p_secciones) = 0 and not (v_terminar and jsonb_array_length(v_previas) > 0) then
    return agentes._rechazar(v, jsonb_build_array(
      'secciones: al menos una (sólo la última tanda puede ir vacía, si antes se guardaron otras)'));
  end if;
  if jsonb_array_length(p_secciones) > 40 then
    return agentes._rechazar(v, jsonb_build_array('secciones: hasta 40'));
  end if;

  -- La tanda que llega: cada sección se valida sola.
  for e in select x.valor, x.n from jsonb_array_elements(p_secciones) with ordinality as x(valor, n) loop
    if jsonb_typeof(e.valor) <> 'object' then
      v_err := v_err || to_jsonb(format('secciones[%s]: cada sección es un objeto {"id": "…", "html": "…"}', e.n));
      continue;
    end if;
    v_id := e.valor ->> 'id';
    v_html := regexp_replace(coalesce(e.valor ->> 'html', ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
    if v_id is null or v_id !~ '^[a-z][a-z0-9_]{0,59}$' then
      v_err := v_err || to_jsonb(format('secciones[%s]: el id va en minúsculas, con letras, números y guion bajo, empieza con una letra y tiene hasta 60 caracteres', e.n));
      continue;
    end if;
    if v_id = any (v_nuevos) then
      v_err := v_err || to_jsonb(format('secciones[%s]: «%s» está repetida', e.n, v_id));
      continue;
    end if;
    if v_html = '' then
      v_err := v_err || to_jsonb(format('sección «%s»: está vacía', v_id));
    elsif v_html ~* '<!doctype' or v_html ~* '<[[:space:]]*/?[[:space:]]*(html|head|body|title|style)([[:space:]>/]|$)' then
      v_err := v_err || to_jsonb(format('sección «%s»: sólo el contenido, sin <!DOCTYPE>, <html>, <head>, <body>, <title> ni <style>: el estilo lo pone la base', v_id));
    elsif position('{{seccion:' in v_html) > 0 then
      v_err := v_err || to_jsonb(format('sección «%s»: no puede traer el texto «{{seccion:» (es el marcador de la plantilla)', v_id));
    -- 148: al llegar y no al final, para que el agente sepa qué sección corregir.
    elsif jsonb_array_length(agentes._nombra_a_aria(v.org_id, v_html, true)) > 0 then
      v_err := v_err || to_jsonb(format('sección «%s»: %s', v_id, agentes._nombra_a_aria(v.org_id, v_html, true) ->> 0));
    end if;
    v_nuevos := v_nuevos || v_id;
    v_nuevas := v_nuevas || jsonb_build_object(v_id, v_html);
  end loop;

  if v_plantilla is not null then
    v_marcas := array(select m[1] from regexp_matches(v_plantilla, '\{\{seccion:([a-z][a-z0-9_]{0,59})\}\}', 'g') as m);
    v_err := v_err || coalesce((select jsonb_agg(to_jsonb(format('sección «%s»: la plantilla no la tiene (son: %s)', x, array_to_string(v_marcas, ', '))))
                                  from unnest(v_nuevos) x where not (x = any (v_marcas))), '[]'::jsonb);
  end if;
  if jsonb_array_length(v_err) > 0 then
    return agentes._rechazar(v, v_err);
  end if;

  -- Juntar: las de las tandas anteriores, cada una reemplazada en su lugar si vuelve a llegar; las nuevas, al final y
  -- en el orden recibido.
  for e in select x.valor from jsonb_array_elements(v_previas) as x(valor) loop
    v_id := e.valor ->> 'id';
    v_ids := v_ids || v_id;
    v_lista := v_lista || jsonb_build_array(case when v_id = any (v_nuevos)
                 then jsonb_build_object('id', v_id, 'html', v_nuevas ->> v_id) else e.valor end);
  end loop;
  foreach v_id in array v_nuevos loop
    if not (v_id = any (v_ids)) then
      v_ids := v_ids || v_id;
      v_lista := v_lista || jsonb_build_array(jsonb_build_object('id', v_id, 'html', v_nuevas ->> v_id));
    end if;
  end loop;
  select coalesce(jsonb_object_agg(x.valor ->> 'id', x.valor ->> 'html'), '{}'::jsonb) into v_mapa
    from jsonb_array_elements(v_lista) as x(valor);
  if coalesce(array_length(v_ids, 1), 0) > 40 then
    return agentes._rechazar(v, jsonb_build_array(format('secciones: hasta 40 entre todas las tandas (van %s)', array_length(v_ids, 1))));
  end if;
  v_faltan := array(select x from unnest(coalesce(v_oblig, '{}')) x where not (x = any (v_ids)));

  -- Una tanda que no termina: queda en la corrida, que sigue abierta. La columna no se toca.
  if not v_terminar then
    update negocio.corridas_de_agente
       set salida = jsonb_build_object('en_curso', true, 'columna', v_columna, 'tandas', v_tandas + 1, 'secciones', v_lista),
           errores = null
     where org_id = v.org_id and cuenta_id = v.cuenta_id and id = v.id and estado = 'abierta';
    if not found then
      raise exception using errcode = '55000', message = 'agentes: la corrida ya no está abierta';
    end if;
    return jsonb_build_object('ok', true, 'corrida_id', v.id, 'columna', v_columna, 'terminado', false,
      'tandas', v_tandas + 1, 'guardadas', to_jsonb(v_ids), 'faltan', to_jsonb(v_faltan),
      'siguiente', 'manda la próxima tanda con p_terminar = false, o la última sin ese argumento (o con true)');
  end if;

  -- La última: todas las obligatorias, entre esta tanda y las anteriores.
  if cardinality(v_faltan) > 0 then
    return agentes._rechazar(v, coalesce((select jsonb_agg(to_jsonb(format('falta la sección obligatoria «%s»', x)))
                                            from unnest(v_faltan) x), '[]'::jsonb));
  end if;

  -- El cuerpo, en una sola pasada: la plantilla partida en sus marcadores, con cada sección en su lugar (un marcador
  -- sin sección queda vacío). Sin plantilla, una <section> por sección en el orden en que llegaron.
  if v_plantilla is not null then
    v_partes := regexp_split_to_array(v_plantilla, '\{\{seccion:[a-z][a-z0-9_]{0,59}\}\}');
    v_cuerpo := v_partes[1];
    for i in 1 .. coalesce(array_length(v_marcas, 1), 0) loop
      v_cuerpo := v_cuerpo || coalesce(v_mapa ->> v_marcas[i], '') || v_partes[i + 1];
    end loop;
  else
    for i in 1 .. array_length(v_ids, 1) loop
      v_cuerpo := v_cuerpo || format('<section id="%s">', v_ids[i]) || E'\n' || (v_mapa ->> v_ids[i]) || E'\n</section>\n';
    end loop;
  end if;
  -- El cuerpo armado vuelve a pasar el mismo control que cada sección: una etiqueta partida entre dos secciones
  -- (`<sty` + `le>`) se rearma recién aquí.
  if v_cuerpo ~* '<!doctype' or v_cuerpo ~* '<[[:space:]]*/?[[:space:]]*(html|head|body|title|style)([[:space:]>/]|$)'
     or position('{{seccion:' in v_cuerpo) > 0 then
    return agentes._rechazar(v, jsonb_build_array(
      'el documento armado trae <!DOCTYPE>, <html>, <head>, <body>, <title>, <style> o un marcador: no partas etiquetas entre secciones'));
  end if;
  v_doc := coalesce(v_envoltura, E'<!DOCTYPE html>\n<html lang="es"><head><title>Documento</title></head><body>')
           || E'\n' || btrim(v_cuerpo, E' \n') || E'\n</body></html>';

  v_err := agentes._reglas_del_html(v_doc);
  if jsonb_array_length(v_err) > 0 then
    return agentes._rechazar(v, v_err);
  end if;
  v_version := agentes._escribir_respuesta(v, v_columna, v_doc,
    jsonb_build_object('secciones', to_jsonb(v_ids), 'con_plantilla', v_plantilla is not null, 'tandas', v_tandas + 1));
  perform agentes._cerrar(v, jsonb_build_object('columna', v_columna, 'version', v_version, 'bytes', octet_length(v_doc),
    'con_plantilla', v_plantilla is not null, 'tandas', v_tandas + 1, 'secciones', v_lista, 'html', v_doc), 0, 'lista');
  return jsonb_build_object('ok', true, 'corrida_id', v.id, 'columna', v_columna, 'terminado', true, 'version', v_version,
    'bytes', octet_length(v_doc), 'secciones', to_jsonb(v_ids), 'con_plantilla', v_plantilla is not null,
    'tandas', v_tandas + 1);
end $$;

-- ─── 4 · Los títulos y las plantillas de la base ─────────────────────────────────
update catalogo.salidas_de_los_agentes
   set envoltura = replace(replace(envoltura,
         '<title>Tu ficha de cliente · ARIA IA Accelerator</title>', '<title>Tu ficha de cliente</title>'),
         '.enlace a { display: inline-flex; align-items: center; min-height: 34px; margin-left: 6px; padding: 0 16px; border-radius: 999px; background: var(--accent); color: #FFFFFF; font-weight: 500; }',
         '.enlace a { display: block; margin-top: 8px; padding: 10px 14px; border: 1px solid var(--accent-line); border-radius: 12px; background: var(--bg); color: var(--accent); font-family: var(--mono); font-size: 11.5px; line-height: 1.6; overflow-wrap: anywhere; text-decoration: underline; }')
 where clave = 'brief_ficha_de_cliente_1';

update catalogo.salidas_de_los_agentes
   set envoltura = regexp_replace(envoltura, '<title>([^<]*?) · ARIA IA</title>', '<title>\1</title>'),
       plantilla = replace(replace(replace(replace(plantilla,
         'ARIA IA · Market research', 'Market research'),
         '<b>Estrategia</b> · ARIA IA', '<b>Estrategia</b>'),
         'Hecho por el agente Research de ARIA IA', 'Hecho'),
         'Hecho por el agente Estratega de ARIA IA', 'Hecho')
 where por_secciones and envoltura is not null and plantilla is not null;

do $$
begin
  if exists (select 1 from catalogo.salidas_de_los_agentes s
              where s.vigente
                -- Sin los comentarios del estilo: nadie los ve, y el de las fichas del lead nombra a Comando Central.
                and regexp_replace(coalesce(s.envoltura, '') || coalesce(s.plantilla, ''), '/\*.*?\*/', '', 'g')
                    ~* 'ARIA IA|Comando Central|Accelerator') then
    raise exception '148: una envoltura o una plantilla vigente todavía nombra a ARIA';
  end if;
  if not exists (select 1 from catalogo.salidas_de_los_agentes s
                  where s.clave = 'brief_ficha_de_cliente_1' and s.envoltura like '%.enlace a { display: block;%') then
    raise exception '148: el estilo del enlace del Brief no cambió';
  end if;
end $$;

-- ─── 5 · Permisos: como todas las de agentes (125) ────────────────────────────────
do $$
declare
  f record;
begin
  for f in select p.oid::regprocedure as firma from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'agentes' and p.proname in ('_sin_la_marca', '_nombra_a_aria', 'guardar_respuesta', 'guardar_secciones') loop
    execute format('revoke all on function %s from public', f.firma);
    execute format('grant execute on function %s to app_inquilino, agente_mcp', f.firma);
  end loop;
end $$;
