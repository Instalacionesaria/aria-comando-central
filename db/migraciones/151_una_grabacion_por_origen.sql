-- ═════════════════════════════════════════════════════════════════════════════
-- 151 · UNA GRABACIÓN DE FATHOM POR ORIGEN (2026-12-23)
--
-- Quita la restricción de la 116 (una recepción por empresa y grabación). La reemplaza la de la 150, por origen.
--
-- VA DESPUÉS DE DESPLEGAR el código de la 150: el código anterior nombra esta restricción en su `on conflict`, y sin
-- ella el webhook de Fathom fallaría hasta que el despliegue termine.
-- ═════════════════════════════════════════════════════════════════════════════

alter table negocio.recepciones_de_fathom
  drop constraint if exists recepciones_de_fathom_una_por_grabacion;
