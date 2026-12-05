/**
 * Glossary of Spanish financial (REA) and tax (AEAT) concepts in plain installer language.
 * Used both in AdminModal ("Guía de Conceptos") and contextual help popovers in Step 3.
 */

export type FinancialConceptKey =
  | 'coste_directo'
  | 'costes_indirectos'
  | 'gastos_generales'
  | 'beneficio_industrial'
  | 'descuento_comercial_vs_proveedor'
  | 'regla_aeat_40'
  | 'isp_0'
  | 'imprevistos_escenarios';

export interface FinancialConceptEntry {
  key: FinancialConceptKey;
  title: string;
  shortBadge: string;
  plainSummary: string;
  formulaOrRule: string;
  practicalExample: string;
  whereConfigured: string;
}

export const FINANCIAL_CONCEPTS_GLOSSARY: FinancialConceptEntry[] = [
  {
    key: 'coste_directo',
    title: 'Coste Directo (CD): Materiales, Mano de Obra y Equipos',
    shortBadge: 'CD',
    plainSummary:
      'Es lo que te cuesta ejecutar físicamente la obra antes de sumar gastos de empresa o beneficios. Se compone de tus materiales a precio neto de compra, las horas reales de tus operarios y la maquinaria o alquileres específicos de esa obra.',
    formulaOrRule:
      'CD = Materiales (neto compra + merma) + Mano de Obra (horas × coste/h empresa) + Equipos / Maquinaria.',
    practicalExample:
      'Si gastas 1.200 € netos en cable/mecanismos y 800 € en horas de oficial, tu Coste Directo es 2.000 €. Nunca es precio de venta al cliente.',
    whereConfigured:
      'Paso 2 (Mediciones) y Admin -> Catálogo y Tarifas.',
  },
  {
    key: 'costes_indirectos',
    title: 'Costes Indirectos de Obra (CI %)',
    shortBadge: 'CI %',
    plainSummary:
      'Son gastos reales de la obra que no se miden metro a metro en cada enchufe o tubería: desplazamientos y combustible de furgonetas, pequeño material consumible (tacos, bridas, cinta), herramienta menor, EPIs y tiempo de replanteo técnico.',
    formulaOrRule:
      'CI (€) = Coste Directo (CD) × % CI. La suma CD + CI forma el Coste de Ejecución Material.',
    practicalExample:
      'Con CD = 2.000 € y CI = 5%, sumas 100 € y tu Coste de Ejecución Material pasa a ser 2.100 €.',
    whereConfigured:
      'Paso 3 (Escalera Financiera REA). Valor habitual en España: 3% a 6%.',
  },
  {
    key: 'gastos_generales',
    title: 'Gastos Generales de Estructura (GG %)',
    shortBadge: 'GG %',
    plainSummary:
      'Lo que cuesta mantener abierta la empresa aunque un día no haya obra: alquiler o nave, seguros de responsabilidad civil, gestoría, software, teléfono, cuotas de autónomos/estructura de oficina y prevención de riesgos.',
    formulaOrRule:
      'GG (€) = (CD + CI) × % GG. En España la referencia de obra técnica suele situarse entre el 8% y el 13%.',
    practicalExample:
      'Sobre 2.100 € de Ejecución Material con GG = 13%, imputas 273 € para cubrir los costes fijos de tu empresa.',
    whereConfigured:
      'Paso 3 (Escalera Financiera REA).',
  },
  {
    key: 'beneficio_industrial',
    title: 'Beneficio Industrial / Margen Objetivo (BI %)',
    shortBadge: 'BI %',
    plainSummary:
      'Es la ganancia neta real que buscas obtener para tu empresa una vez pagados materiales, mano de obra, indirectos y estructura. Es el colchón que remunera el riesgo de la obra y permite crecer.',
    formulaOrRule:
      'BI (€) = (CD + CI) × % BI. Subtotal Venta = (CD + CI) + GG + BI.',
    practicalExample:
      'Si marcas BI = 10% sobre 2.100 € de Ejecución Material, tu beneficio objetivo antes de descuentos comerciales es 210 €.',
    whereConfigured:
      'Paso 3 (Escalera Financiera REA).',
  },
  {
    key: 'descuento_comercial_vs_proveedor',
    title: 'Descuento Comercial Global (Cliente) vs. Descuento de Proveedor',
    shortBadge: 'Dtos.',
    plainSummary:
      'No los mezcles nunca: el Descuento de Proveedor (ej. 40% en Saltoki o Sonepar) reduce TU coste neto de compra y mejora tu margen interno; el Descuento Comercial Global (ej. 5% en el Paso 3) es una rebaja sobre el precio final de venta que ve el cliente y sale directamente de tu beneficio.',
    formulaOrRule:
      'Compra: Neto = PVP Proveedor × (1 − Dto. Proveedor). Venta: Base Imponible = Subtotal Venta × (1 − Dto. Comercial).',
    practicalExample:
      'Si aplicas un 10% de descuento comercial al cliente cuando tu BI era del 6%, terminarás perdiendo dinero aunque tu proveedor te haga buen descuento.',
    whereConfigured:
      'Dto. Proveedor en Admin -> Catálogo; Dto. Comercial al cliente en Paso 3.',
  },
  {
    key: 'regla_aeat_40',
    title: 'Regla AEAT del 40% (IVA Reducido 10% vs. General 21%)',
    shortBadge: 'IVA 10%',
    plainSummary:
      'Hacienda (Art. 91.Uno.2.10º Ley 37/1992) permite facturar al 10% en reformas de vivienda SOLO si se cumplen 3 cosas a la vez: 1) el cliente es particular o Comunidad de Propietarios, 2) la vivienda tiene más de 2 años, y 3) el coste de los materiales que tú aportas no supera el 40% de la Base Imponible.',
    formulaOrRule:
      'Ratio Materiales = Coste Materiales Aportados / Base Imponible <= 40,00% (salvo que el cliente compre y aporte los materiales directamente).',
    practicalExample:
      'En una Base Imponible de 3.000 €, tus materiales aportados pueden costar como máximo 1.200 €. Si cuestan 1.350 € (45%), la AEAT obliga a facturar al 21%.',
    whereConfigured:
      'Paso 3 (Evaluador Fiscal AEAT).',
  },
  {
    key: 'isp_0',
    title: 'Inversión del Sujeto Pasivo (ISP — IVA 0%)',
    shortBadge: 'ISP 0%',
    plainSummary:
      'Se aplica cuando trabajas como subcontratista o instalador para un contratista principal, promotor o empresario en obras de construcción o rehabilitación de edificaciones (Art. 84.Uno.2º.f LIVA). Tú facturas sin IVA (0%) y quien ingresa el IVA en Hacienda es el destinatario empresario.',
    formulaOrRule:
      'IVA = 0% + mención legal obligatoria en presupuesto/factura y declaración escrita firmada por el contratista o promotor.',
    practicalExample:
      'Haces la instalación eléctrica de una obra nueva subcontratado por una constructora: emites al 0% ISP indicando el Art. 84.Uno.2º.f LIVA.',
    whereConfigured:
      'Paso 3 (Selector de Régimen Fiscal) y cláusula automática en el PDF Cliente.',
  },
];

export const EXTENDED_FINANCIAL_CONCEPTS: FinancialConceptEntry[] = [
  {
    key: 'imprevistos_escenarios',
    title: 'Colchón de Imprevistos de Obra (%) y Comparador de Escenarios',
    shortBadge: 'Imprevistos',
    plainSummary:
      'Es un porcentaje de seguridad sobre el Coste de Ejecución (CD + CI) para absorber desviaciones reales en obra: rozas inesperadas, tiempos muertos por falta de accesos, cambios de trazado o remates no previstos en planos. El comparador te permite comparar el Escenario Base (0%) frente al Escenario con Imprevistos y decidir cuál entregas al cliente.',
    formulaOrRule:
      'Imprevistos (€) = (CD + CI) × % Imprevistos. Ejecución Ajustada = (CD + CI) + Imprevistos; sobre ella se aplican GG% y BI%.',
    practicalExample:
      'En una subcontrata de climatización de 18.779,72 € de Coste Directo (507,56 h a 37 €/h), añadir un 6% de imprevistos cubre ~1.126,78 € de riesgo técnico antes de aplicar GG 13% y BI 6%, pudiendo emitir al cliente ambos escenarios.',
    whereConfigured:
      'Paso 3 (Escalera Financiera REA y Comparador de Escenarios) y Paso 5 (Emisión PDF).',
  },
];

export function getFinancialConcept(
  key: FinancialConceptKey
): FinancialConceptEntry {
  return (
    FINANCIAL_CONCEPTS_GLOSSARY.find((item) => item.key === key) ??
    EXTENDED_FINANCIAL_CONCEPTS.find((item) => item.key === key) ??
    FINANCIAL_CONCEPTS_GLOSSARY[0]
  );
}
