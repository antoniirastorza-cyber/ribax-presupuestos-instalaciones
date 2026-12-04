---
name: presupuestos-instalaciones
description: Especialista en confección, cálculo, importación y maquetación de presupuestos profesionales para instalaciones de electricidad, fontanería y climatización en España. Maneja tarifas de distribuidores (CSV/Excel), estándar FIEBDC-3 (.bc3), descomposición de costes directos/indirectos y generación de presupuestos ejecutivos en PDF.
---

# Skill: Presupuestos e Instalaciones Técnicas (España)

Esta skill proporciona las directrices y estándares técnicos para la gestión completa de presupuestos de instalaciones en edificación dentro del mercado español, integrando las particularidades de fontanería, electricidad y climatización (HVAC).

## 1. Alcance y Disciplinas

1. **Electricidad (Baja Tensión)**:
   - Cuadros de protección y maniobra (IGA, protectores de sobretensiones transitorias y permanentes, diferenciales tipo A/AC/superinmunizados, PIAs).
   - Circuitos interiores de electrificación básica y elevada (ITC-BT-25).
   - Derivaciones individuales, líneas generales de alimentación y puestas a tierra.
   - Puntos de recarga de vehículos eléctricos (ITC-BT-52) y fotovoltaica de autoconsumo.

2. **Fontanería y Saneamiento**:
   - Redes de distribución de agua fría de consumo humano (AFCH) y agua caliente sanitaria (ACS) según CTE DB-HS 4 (cobre, multicapa, polibutileno, reticulado PEX).
   - Baterías de contadores, llaves de corte y grupos de presión.
   - Redes de evacuación de aguas residuales y pluviales según CTE DB-HS 5 (PVC insonorizado, arquetas, botes sifónicos, bajantes).
   - Retornos de ACS y valvulería termostática.

3. **Climatización y Ventilación (HVAC / RITE)**:
   - Sistemas de aerotermia (bombas de calor aire-agua y aire-aire).
   - Suelo radiante/refrescante con colectores y cabezales electrotérmicos.
   - Climatización por conductos (fibra Climaver, rejillas motorizadas, sistemas de zonificación).
   - Ventilación mecánica controlada (VMC) de simple o doble flujo con recuperador de calor según CTE DB-HS 3.

---

## 2. Estructura de Costes y Descompuestos

Cada partida presupuestaria se calcula con precisión analítica estricta utilizando `decimal.js`:

### Costes Directos (CD)
- **Materiales ($M$)**: Precio unitario de compra aplicado con su factor de merma $k_m$ (típicamente entre $1.03$ y $1.08$ según tipo de material):
  $$\text{Coste Material} = \text{Cantidad} \times \text{Precio Tarifa} \times (1 - \text{Descuento Proveedor}) \times k_m$$
- **Mano de Obra ($MO$)**: Horas de rendimiento por unidad de obra multiplicadas por el coste/hora de convenio o empresa según categoría (Oficial 1ª, Ayudante, Peón).
- **Maquinaria y Medios Auxiliares ($MA$)**: Equipos específicos o un porcentaje estipulado de los costes directos (típicamente 1% a 3% de medios auxiliares).

$$\text{Coste Directo Total} = \sum M + \sum MO + \sum MA$$

### Costes Indirectos (CI) y Coeficiente de Paso
- **Costes Indirectos de Obra ($CI$)**: Personal técnico no imputable directamente, furgoneta de taller, seguros, EPIs (habitualmente 4% a 8% del CD).
- **Gastos Generales ($GG$)**: Estructura de empresa, alquiler de nave, software, licencias (habitualmente 10% a 13%).
- **Beneficio Industrial ($BI$)**: Margen empresarial deseado (habitualmente 6% a 12%).
- **Precio Unitario de Venta ($PVU$)**:
  $$PVU = (\text{CD} \times (1 + \%CI)) \times (1 + \%GG + \%BI)$$

---

## 3. Interoperabilidad con FIEBDC-3 (`.bc3`) y Tarifas

### Estándar FIEBDC-3 (.bc3)
- Soporte para lectura y exportación del formato estándar español de intercambio de bases de datos de construcción (Presto, Arquímedes, Menphis).
- Registros principales:
  - `~V`: Metadatos de cabecera y versión.
  - `~C`: Conceptos (Capítulos, Partidas, Elementales).
  - `~D`: Descomposiciones (jerarquía padre-hijo con coeficientes y rendimientos).
  - `~M`: Mediciones detalladas (líneas de medición, fórmulas de cálculo).
  - `~T`: Textos descriptivos largos y especificaciones técnicas.

### Tarifas de Distribuidores (CSV/Excel)
- Ingesta de catálogos comerciales (Rexel, Sonepar, Salvador Escoda, Saltoki, Electro Stocks, etc.).
- Mapeo de columnas: Referencia, Descripción, Marca, Familia, PVP Tarifa, % Descuento Habitual, Fecha de Vigencia.

---

## 4. Maquetación y Generación de Presupuestos en PDF

Los presupuestos para el cliente deben seguir un formato profesional y corporativo:

1. **Cabecera Formal**:
   - Datos del instalador / empresa instaladora autorizada (CIF, número de registro de instalador en industria, sello oficial).
   - Datos del cliente y ubicación exacta de la obra / reforma.
   - Código único de presupuesto, fecha de emisión, período de validez de la oferta (máximo 15 o 30 días debido a la volatilidad de metales como cobre y aluminio).
2. **Resumen Ejecutivo por Capítulos**:
   - Tabla clara con el importe neto por capítulo antes de impuestos.
3. **Mediciones y Partidas Desglosadas**:
   - Código, descripción clara comprensible para el cliente, unidad, cantidad, precio unitario e importe total.
4. **Desglose Fiscal**:
   - Base imponible total.
   - Aplicación exacta de IVA: 21% o 10% (con mención a la declaración responsable de vivienda particular en caso de IVA reducido).
   - Total presupuesto con impuestos incluidos.
5. **Condiciones Económicas y Técnicas**:
   - Forma de pago (p. ej., 40% al aceptar para acopio de materiales, 30% a mitad de ejecución, 30% al finalizar las pruebas y entrega de boletines/certificados).
   - Plazo estimado de inicio y duración de los trabajos.
   - Exclusiones expresas (obras de albañilería no descritas, tasas municipales, derechos de enganche de compañías suministradoras).
   - Cláusula de RGPD y firma de aceptación de la oferta.
