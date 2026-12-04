# Escudo de Dominio REA - RIBAX Presupuestos e Instalaciones
# Archivo: .agent/rules/rea-domain-shield.md

Este documento contiene las reglas de arquitectura y leyes innegociables para el desarrollo de **RIBAX Presupuestos e Instalaciones**. Cualquier propuesta, PR, refactorización o generación de código debe cumplir estrictamente con los siguientes 5 principios fundamentales:

---

## 1. Modelo REA (Resources - Events - Agents)

La arquitectura de datos y entidades debe modelarse bajo la separación estricta del estándar REA:

- **Recursos (Resources)**: Objetos económicos tangibles o intangibles con valor duradero.
  - Materiales y suministros (cables, cuadros, tuberías, válvulas, unidades de climatización).
  - Categorías de mano de obra (oficial de 1ª electricista, oficial fontanero, peón especialista).
  - Maquinaria y equipos auxiliares (andamios, herramientas de prensado, grúas, detectores de fugas).
- **Eventos (Events)**: Transacciones o sucesos temporales que modifican o planifican el flujo de recursos.
  - Presupuestos y revisiones.
  - Órdenes de compra y recepciones de material.
  - Partes diarios de trabajo e imputación de horas.
  - Certificaciones de obra y facturación por avance.
- **Agentes (Agents)**: Personas físicas o jurídicas que intervienen en los eventos.
  - Clientes (promotores, propietarios, comunidades de vecinos, constructoras).
  - Proveedores y distribuidores de material (Salvador Escoda, Rexel, Sonepar, etc.).
  - Instaladores autorizados, técnicos y jefes de obra.

> **Regla innegociable**: Ningún Evento debe mutar un Recurso directamente sin dejar rastro inmutable (event-sourcing o trazabilidad de transacciones).

---

## 2. Jerarquía de Presupuesto Obligatoria

Toda estructura de presupuesto debe responder a la jerarquía formal de la construcción e instalaciones en España:

$$\text{Presupuesto} \longrightarrow \text{Capítulo} \longrightarrow \text{Partida} \longrightarrow \text{Descompuesto}$$

1. **Capítulo**: Agrupación funcional (p. ej., "C01. Instalación de Climatización por Conductos", "C02. Cuadro General y Distribución Eléctrica").
2. **Partida**: Unidad de obra medible (código, resumen, descripción técnica, unidad de medida: m, m², m³, ud, partida alzada; cantidad y precio unitario).
3. **Descompuesto**: Detalle analítico del precio unitario compuesto por:
   - Materiales (cantidades con factor de merma / desperdicio).
   - Mano de obra (rendimiento en horas/unidad según categoría).
   - Medios auxiliares y maquinaria (% o coste directo).
   - Coeficiente de paso / Márgenes (costes indirectos de obra, gastos generales y beneficio industrial).
4. **Ensamblajes Paramétricos (Inspirados en BidWright)**:
   - Capacidad de definir fórmulas de ensamblaje (p. ej., "Instalación de fancoil: requiere fancoil + 2 válvulas de corte + tubería aislada proporcional a metros de tirada + 1 termostato + 3,5 horas de oficial 1ª").
   - La modificación de una variable de entrada actualiza automáticamente las cantidades de los recursos descompuestos.

---

## 3. Aritmética Financiera Exacta (Zero Floating-Point Drift)

- **Prohibido terminantemente**: Realizar operaciones monetarias, cálculos de márgenes, impuestos o redondeos utilizando tipos flotantes nativos de JavaScript (`number` con operadores `+`, `-`, `*`, `/`).
- **Solución obligatoria**: Utilizar siempre aritmética de precisión fija mediante la librería `decimal.js` o almacenamiento en enteros de céntimos (cents).
- **Tipos de IVA aplicables en España**:
  - **IVA General (21%)**: Aplicable por defecto en locales, obra nueva y adquisiciones de material sin mano de obra preponderante.
  - **IVA Reducido (10%)**: Aplicable en reformas y ejecuciones de obra de viviendas particulares cumpliendo los requisitos legales de la AEAT (aportación de materiales inferior al 40% del coste total de la obra).
- Los redondeos de facturas y certificaciones deben aplicar el estándar bancario / financiero (*half-up* o el estipulado en la normativa contable española) únicamente en la fase de presentación final de la línea o total, nunca en cálculos intermedios de descompuestos.

---

## 4. Normativa Técnica en Doble Capa

El rigor reglamentario se organiza en dos capas independientes y complementarias:

### Capa 1: Determinista (Cálculos y dimensionado en código)
- Ubicada en `src/data/normativa/`.
- Todos los cálculos obligatorios de diseño deben ejecutarse mediante funciones puras y tablas deterministas validadas con tests automatizados:
  - **REBT (Baja Tensión)**: Tablas de intensidades máximas admisibles (ITC-BT-19), caídas de tensión máximas permitidas (ITC-BT-14/15), secciones mínimas y calibres de protecciones magnetotérmicas/diferenciales.
  - **CTE (Código Técnico)**: Dimensionado de caudales mínimos de ventilación (DB-HS 3), suministro y retorno de agua (DB-HS 4), diámetros de evacuación (DB-HS 5) y requerimientos térmicos/ahorro (DB-HE).
  - **RITE (Instalaciones Térmicas)**: Requisitos de rendimiento estacional de bombas de calor, aislamiento térmico de tuberías y conductos, calidad del aire interior (IDA 1 a 4).

### Capa 2: Semántica y Auditoría con Gemini File Search (`@google/genai`)
- Los documentos oficiales del BOE almacenados en `docs/normativa/` (RITE, REBT, CTE) se indexan en producción con la API oficial de Google Gen AI.
- Utilizado para:
  - Responder consultas contextuales complejas de instaladores y peritos.
  - Generar memorias técnicas y justificaciones normativas citando número de artículo, anexo o ITC correspondiente.
  - Auditar presupuestos frente a requisitos normativos para alertar sobre posibles omisiones reglamentarias.
  - Operación segura mediante SDK oficial, sin web-scraping ni cookies de sesión.

---

## 5. Cero Datos Falsos (Zero Mock Data) y Tokens Semánticos Estrictos

- **Zero Mock Data en Producción**: Toda la información de tarifas, materiales, clientes y partidas proviene de bases de datos reales o importaciones legítimas del instalador (CSV, Excel o archivos FIEBDC-3 `.bc3`). Prohibido insertar datos ficticios o hardcodeados en flujos de producción.
- **Tokens Semánticos de Tailwind**: Todo el diseño debe utilizar exclusivamente la paleta de tokens semánticos definidos en `tailwind.config.js` (`bg-background`, `text-foreground`, `bg-card`, `text-card-foreground`, `border-border`, `bg-primary`, `text-primary-foreground`, `bg-muted`, etc.) para garantizar soporte nativo y consistente de modo claro y oscuro.
