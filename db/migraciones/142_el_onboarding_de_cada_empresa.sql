-- 142 · El onboarding del comprador, de cada empresa, sin welcome ni n8n.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ (tanda F del nivel 2, 2026-12-17)
--
-- Para ARIA, el comprador llena welcome.ariaia.com: esa app escribe la fila de la tabla de Walter (de donde su n8n arma
-- la ficha de cliente 2) y manda las respuestas a los campos brief_*, nicho_*, mercado_*, oferta_tipo y ltv_minimo del
-- contacto en GHL. Todo eso es de ARIA: un cliente de nivel 2 no tiene ni la app ni el n8n.
--
-- Decisión del usuario: cada empresa tiene su propia página de onboarding en la plataforma
-- (`app.ariaia.com/onboarding/[token]`, `app/onboarding`), con las mismas preguntas. Al enviarla, la plataforma escribe
-- los mismos campos del contacto en la subcuenta de ESA empresa (vienen en el snapshot), AGREGA `research-iniciar`, y
-- guarda acá las respuestas y la ficha armada. El Research la lee con la herramienta de siempre.
--
-- ARIA no cambia: sin fila acá, `leer_ficha_de_cliente_2` sigue leyendo la tabla de Walter.
-- ═════════════════════════════════════════════════════════════════════════════

-- ─── 1 · La tabla ─────────────────────────────────────────────────────────────────
create table if not exists negocio.onboardings (
  org_id        uuid not null references identidad.organizaciones (id),
  cuenta_id     uuid not null,
  contacto_id   uuid not null,
  -- Lo que el comprador respondió, por clave del formulario ({clave: valor}). El borrador también vive acá.
  respuestas    jsonb not null default '{}'::jsonb check (jsonb_typeof(respuestas) = 'object' and octet_length(respuestas::text) <= 200000),
  -- La ficha de cliente 2: las respuestas con sus preguntas, en HTML, armada al enviar (`lib/onboarding/ficha.ts`).
  ficha_html    text check (ficha_html is null or octet_length(ficha_html) between 1 and 4194304),
  borrador_el   timestamptz,
  enviado_el    timestamptz,
  -- Qué pasó al escribir en GHL: los campos escritos, los que no casaron con una opción, y la etiqueta.
  en_ghl        jsonb not null default '{}'::jsonb check (jsonb_typeof(en_ghl) = 'object'),
  en_ghl_el     timestamptz,
  creado_el     timestamptz not null default now(),
  actualizado_el timestamptz not null default now(),
  primary key (org_id, cuenta_id, contacto_id),
  foreign key (org_id, cuenta_id) references identidad.cuentas (org_id, id),
  constraint onboardings_misma_cuenta_que_el_contacto
    foreign key (org_id, cuenta_id, contacto_id) references negocio.contactos (org_id, cuenta_id, id) on delete cascade,
  check ((enviado_el is null) = (ficha_html is null))
);
comment on table negocio.onboardings is
  'El onboarding del comprador de una empresa (142): lo que respondió en app.ariaia.com/onboarding/[token], la ficha de cliente 2 armada con eso, y lo que se escribió en GHL. Una fila por lead. ARIA usa welcome.ariaia.com y no escribe acá.';

select negocio.aplicar_aislamiento_de_cuenta('negocio.onboardings', true);

-- La página la escribe como inquilino, con el ámbito de la cuenta del token. El agente del MCP sólo lee (por la función).
revoke insert, update, delete, truncate on negocio.onboardings from app_inquilino, agente_mcp;
grant select on negocio.onboardings to app_inquilino, agente_mcp;
grant insert (org_id, cuenta_id, contacto_id, respuestas, ficha_html, borrador_el, enviado_el, en_ghl, en_ghl_el)
  on negocio.onboardings to app_inquilino;
grant update (respuestas, ficha_html, borrador_el, enviado_el, en_ghl, en_ghl_el, actualizado_el)
  on negocio.onboardings to app_inquilino;

-- ─── 2 · El Research lee el onboarding primero ─────────────────────────────────────
-- Copia de la 131 con un solo cambio: antes de buscar en la tabla de Walter, mira si el lead llenó el onboarding de su
-- empresa. Si sí, ésa es su ficha de cliente 2. Si no, todo sigue como en la 131, con sus mismos motivos: ARIA no
-- cambia. La tabla de Walter ya filtra por organización (`_ficha_de_cliente_2`), así que otra empresa no ve filas de ARIA.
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

  -- 142: el onboarding de la empresa, si el lead lo envió.
  select o.ficha_html, o.enviado_el into v_html, v_el from negocio.onboardings o
   where o.org_id = v.org_id and o.cuenta_id = v.cuenta_id and o.contacto_id = v.contacto_id and o.enviado_el is not null;
  if v_html is not null then
    if v.estado = 'abierta' then
      perform agentes._anotar_lectura(v, jsonb_build_object('ficha_de_cliente_2', left(v_html, 60000)));
    end if;
    return jsonb_build_object('ok', true, 'valor', v_html, 'encontrada_el', v_el, 'bytes', octet_length(v_html), 'fuente', 'onboarding');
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
comment on function agentes.leer_ficha_de_cliente_2(uuid) is
  'La ficha de cliente 2 del lead de una corrida (131; 142: primero el onboarding de su empresa, después la tabla de Walter).';
