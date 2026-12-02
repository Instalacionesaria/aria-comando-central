-- La ficha de cliente 2 por el ARIA MCP (Paso 1, 2026-12-02).
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ
--
-- El Research y el Estratega de ARIA leen la ficha de cliente 2 de la tabla del onboarding de Walter
-- (`public.aria_cc_icp_oferta`, la escribe n8n) con `agentes.leer_ficha_de_cliente_2`. Esa tabla es de `postgres`,
-- con la RLS prendida y SIN políticas (medido en producción el 2026-12-02): sólo su dueño la lee. Con el Supabase MCP
-- la función corría como `postgres` y andaba; con el ARIA MCP corre como `app_inquilino` y devuelve «no se pudo leer».
--
-- La salida que NO toca la tabla de Walter: una función `security definer` cuyo dueño es `postgres`, que lee sólo lo
-- que la función de siempre leía —la ficha del correo del lead, con el Brief completo— y con la misma regla:
--   · las filas con `org_id` son de esa organización;
--   · las filas sin `org_id` (el Brief de ARIA en welcome.ariaia.com) sólo las ve la organización principal.
-- La organización sale de la corrida, que el inquilino sólo ve si es suya (RLS), y no del agente.
--
-- ── EL PASO A MANO (producción, con OK, después de migrar) ───────────────────────
-- Las migraciones corren como `migrador` y no pueden cambiar el dueño (`revisarMigraciones` rechaza `owner to`), y
-- `migrador` no lee la tabla. Así que, como `postgres`:
--
--   alter function agentes._ficha_de_cliente_2(uuid, text) owner to postgres;
--
-- Sin ese paso la función devuelve vacío (la RLS no le deja ver nada a `migrador`) y `leer_ficha_de_cliente_2`
-- responde el motivo, igual que hoy desde el inquilino: no rompe nada.
-- ═════════════════════════════════════════════════════════════════════════════

create or replace function agentes._ficha_de_cliente_2(p_org uuid, p_correo text)
returns table (html text, encontrada_el timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
declare
  v_principal boolean;
begin
  -- Si la sesión tiene su organización puesta (el ARIA MCP siempre la pone), tiene que ser la misma.
  if nullif(btrim(current_setting('app.org_id', true)), '') is not null
     and current_setting('app.org_id', true)::uuid <> p_org then
    raise exception 'la ficha de cliente 2 se lee para la organización de la sesión' using errcode = '42501';
  end if;
  if to_regclass('public.aria_cc_icp_oferta') is null or nullif(btrim(p_correo), '') is null then
    return;
  end if;
  select o.es_principal into v_principal from identidad.organizaciones o where o.id = p_org;
  return query execute
    $q$select a.html, coalesce(a.created_at, a.creado_el) from public.aria_cc_icp_oferta a
        where lower(btrim(a.email)) = $1 and upper(btrim(a.form_completo)) = 'SI'
          and a.html is not null and btrim(a.html) <> ''
          and (a.org_id = $2 or (a.org_id is null and $3))
        order by coalesce(a.created_at, a.creado_el) desc nulls last limit 1$q$
    using lower(btrim(p_correo)), p_org, coalesce(v_principal, false);
end $$;
comment on function agentes._ficha_de_cliente_2(uuid, text) is
  'La ficha de cliente 2 de la tabla de Walter para un correo y una organización (131). security definer: su dueño tiene que ser postgres (paso a mano), el único que lee esa tabla. Las filas sin org_id, sólo para la principal.';

create or replace function agentes.leer_ficha_de_cliente_2(p_corrida uuid) returns jsonb
language plpgsql security invoker set search_path = pg_catalog, negocio, catalogo, pg_temp
as $$
declare
  v        negocio.corridas_de_agente := agentes._corrida(p_corrida, false);
  v_correo text;
  v_html   text;
  v_el     timestamptz;
begin
  if v.contacto_id is null then
    return jsonb_build_object('ok', true, 'valor', null, 'motivo', 'el lead todavía no está en la base');
  end if;
  select nullif(lower(btrim(k.email)), '') into v_correo from negocio.contactos k
   where k.org_id = v.org_id and k.cuenta_id = v.cuenta_id and k.id = v.contacto_id;
  if v_correo is null then
    return jsonb_build_object('ok', true, 'valor', null,
      'motivo', 'el lead no tiene correo: la ficha de cliente 2 se busca por el correo con que llenó el Brief');
  end if;
  if to_regclass('public.aria_cc_icp_oferta') is null then
    return jsonb_build_object('ok', true, 'valor', null, 'motivo', 'no está la tabla de la ficha de cliente 2 (public.aria_cc_icp_oferta)');
  end if;
  begin
    select f.html, f.encontrada_el into v_html, v_el from agentes._ficha_de_cliente_2(v.org_id, v_correo) f;
  exception when insufficient_privilege or undefined_table or undefined_column or undefined_function
                 or datatype_mismatch or invalid_text_representation then
    -- La tabla es de otro flujo (n8n) y puede cambiar: si no se puede leer, el motivo, no un error.
    return jsonb_build_object('ok', true, 'valor', null,
      'motivo', 'no se pudo leer la ficha de cliente 2 (' || sqlstate || ': ' || left(sqlerrm, 200) || ')');
  end;
  if v_html is null then
    return jsonb_build_object('ok', true, 'valor', null,
      'motivo', 'no hay una ficha de cliente 2 con el Brief completo para el correo del lead');
  end if;
  if v.estado = 'abierta' then
    perform agentes._anotar_lectura(v, jsonb_build_object('ficha_de_cliente_2', left(v_html, 60000)));
  end if;
  return jsonb_build_object('ok', true, 'valor', v_html, 'encontrada_el', v_el, 'bytes', octet_length(v_html));
end $$;

revoke all on function agentes._ficha_de_cliente_2(uuid, text) from public;
grant execute on function agentes._ficha_de_cliente_2(uuid, text) to app_inquilino, agente_mcp;
revoke all on function agentes.leer_ficha_de_cliente_2(uuid) from public;
grant execute on function agentes.leer_ficha_de_cliente_2(uuid) to app_inquilino, agente_mcp;
