-- 154 · Las fichas de cliente 2 que hizo n8n, para verlas en Actividad.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ (pedido del usuario, 2026-12-28)
--
-- Desde la 152 la ficha de cliente 2 la arma la plataforma y se ve en Actividad. Las de antes las hizo el n8n de Walter y
-- viven en `public.aria_cc_icp_oferta`: con n8n y welcome.ariaia.com apagados no quedaría dónde abrirlas.
--
-- Esa tabla es de `postgres`, con RLS y sin políticas: sólo su dueño la lee. La misma salida de la 131: dos funciones
-- `security definer` que leen sólo la ficha, su nombre y su fecha —ni el correo, ni el teléfono, ni la contraseña del
-- portal—, y sólo para la organización PRINCIPAL en su propia sesión. No se copian: el Research las sigue leyendo de ahí.
--
-- No sale la de quien ya tiene la suya de la plataforma (mismo correo): vale la nueva.
--
-- ── EL PASO A MANO (producción, con OK, después de migrar) ───────────────────────
-- Como en la 131, las migraciones no pueden cambiar el dueño. Como `postgres`:
--
--   alter function agentes._fichas_de_cliente_2_de_n8n(uuid) owner to postgres;
--   alter function agentes._ficha_de_cliente_2_de_n8n(uuid, uuid) owner to postgres;
--
-- Sin ese paso devuelven vacío, y el panel muestra sólo las de la plataforma.
-- ═════════════════════════════════════════════════════════════════════════════

create or replace function agentes._fichas_de_cliente_2_de_n8n(p_org uuid)
returns table (id uuid, nombre text, negocio text, hecha_el timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
begin
  -- La organización es la de la sesión, y es la principal: nadie más tuvo fichas de ese flujo.
  if nullif(btrim(current_setting('app.org_id', true)), '') is distinct from p_org::text
     or not exists (select 1 from identidad.organizaciones o where o.id = p_org and o.es_principal) then
    return;
  end if;
  return query execute
    $q$select a.id, nullif(btrim(a.name), ''), nullif(btrim(a.company_name), ''), coalesce(a.created_at, a.creado_el)
         from public.aria_cc_icp_oferta a
        where upper(btrim(a.form_completo)) = 'SI' and a.html is not null and btrim(a.html) <> ''
          and (a.org_id is null or a.org_id = $1)
          and not exists (select 1 from negocio.onboardings n
                            join negocio.contactos k on k.org_id = n.org_id and k.id = n.contacto_id
                           where n.org_id = $1 and n.enviado_el is not null
                             and lower(btrim(k.email)) = lower(btrim(a.email)))
        order by 4 desc nulls last, 1 limit 100$q$
    using p_org;
exception when undefined_table or undefined_column or insufficient_privilege or datatype_mismatch then
  -- La tabla es de otro flujo y puede cambiar o irse: sin ella, Actividad muestra sólo lo de la plataforma.
  return;
end $$;
comment on function agentes._fichas_de_cliente_2_de_n8n(uuid) is
  'Las fichas de cliente 2 que hizo n8n (154): id, nombre, negocio y fecha. security definer: su dueño tiene que ser postgres (paso a mano). Sólo para la principal en su sesión.';

create or replace function agentes._ficha_de_cliente_2_de_n8n(p_org uuid, p_id uuid) returns text
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
declare
  v_html text;
begin
  -- La organización es la de la sesión, y es la principal: nadie más tuvo fichas de ese flujo.
  if nullif(btrim(current_setting('app.org_id', true)), '') is distinct from p_org::text
     or not exists (select 1 from identidad.organizaciones o where o.id = p_org and o.es_principal) then
    return null;
  end if;
  execute
    $q$select a.html from public.aria_cc_icp_oferta a
        where a.id = $2 and upper(btrim(a.form_completo)) = 'SI' and btrim(a.html) <> ''
          and (a.org_id is null or a.org_id = $1)$q$
    into v_html using p_org, p_id;
  return v_html;
exception when undefined_table or undefined_column or insufficient_privilege or datatype_mismatch then
  return null;
end $$;
comment on function agentes._ficha_de_cliente_2_de_n8n(uuid, uuid) is
  'El HTML de una ficha de cliente 2 que hizo n8n (154). security definer: su dueño tiene que ser postgres (paso a mano). Sólo para la principal en su sesión.';

revoke all on function agentes._fichas_de_cliente_2_de_n8n(uuid), agentes._ficha_de_cliente_2_de_n8n(uuid, uuid) from public;
grant execute on function agentes._fichas_de_cliente_2_de_n8n(uuid), agentes._ficha_de_cliente_2_de_n8n(uuid, uuid) to app_inquilino;
