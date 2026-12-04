# Plan de Implementación Formal: RIBAX Presupuestos e Instalaciones (V1 MVP)
**Documento:** `docs/plans/v1-mvp-plan.md`  
**Estado:** Pendiente de Aprobación  
**Arquitectura:** REA (Resources - Events - Agents) + Doble Capa Normativa (Determinista + Gemini File Search)  
**Stack:** React 19 + Vite 8 + TypeScript + Tailwind CSS (Tokens Semánticos) + Firebase v12 (desacoplado en V1) + `@google/genai` + `decimal.js` + `jspdf`/`jspdf-autotable`

---

## 1. Resumen Ejecutivo y Leyes de Blindaje

Este plan define la hoja de ruta para la construcción del MVP de **RIBAX Presupuestos e Instalaciones**, una aplicación web especializada en instaladores de electricidad, fontanería y climatización en España. El desarrollo sigue un enfoque **TDD (Test-Driven Development)**, diseño y accesibilidad profesional (`impeccable` + `accessibility`), y división en **6 hitos cortos** que permiten verificar visualmente los avances en el navegador (`npm run dev`) al terminar cada fase.

### Leyes Innegociables del Sistema (Shield Rules)
1. **Aritmética Exacta (`decimal.js`):** Ninguna operación financiera (precios, márgenes, IVA, acumulados) usará números en coma flotante nativos de JavaScript.
2. **Regla Legal AEAT (IVA 10% vs 21%):** Verificación automática e inmediata mediante `costeMateriales.lte(baseImponible.times(0.40))`. Si se supera el 40%, se muestra advertencia pedagógica con botón de resolución en un clic, sin bloquear el guardado.
3. **Generación 100% Client-Side de 3 PDFs:** Motor de exportación en navegador (`jspdf` + `jspdf-autotable`) con perfiles diferenciados: Comercial (Cliente), Estudio Interno (Costes/Márgenes) y Hoja de Obra (Taller/Operarios, sin precios).
4. **Seguridad e Integración Gemini sin Fallos:** Claves API protegidas vía `.env.local` y configuración del usuario; si no hay clave o faltan PDFs en `docs/normativa/`, la Capa 1 determinista opera al 100% y la Capa 2 muestra un estado guiado elegante sin errores en consola ni datos falsos (*zero mock data*).
5. **Persistencia Desacoplada:** Repositorio en IndexedDB/LocalStorage con exportación/importación JSON de seguridad, respetando los contratos de dominio REA para enchufar Firebase Firestore en la V2 sin tocar la lógica de negocio.

---

## 2. Mapa de Hitos de Desarrollo (Milestones)

```
[Hito 1: Motor Matemático REA & TDD] 
   └── Tests 100% verde: decimal.js, escalera CD/CI/GG/BI, regla AEAT 40%, kits y fórmulas REBT/CTE
[Hito 2: Shell, Navegación & Paso 1: Agentes y Obra]
   └── Visual en Chrome: App con modo claro/oscuro, Stepper 5 pasos y formulario de Cliente/Instalador
[Hito 3: Paso 2: Mediciones, Capítulos, Kits Paramétricos & Tarifas]
   └── Visual en Chrome: Catálogo, importador CSV/Excel, asistente de cable/tubería y kits dinámicos
[Hito 4: Paso 3: Escalera de Precios, Márgenes & Regla AEAT del 40%]
   └── Visual en Chrome: Resumen financiero en tiempo real, selector de IVA y alerta 1-clic de Hacienda
[Hito 5: Paso 4: Panel de Auditoría Híbrido (Local + Asistente Gemini BOE)]
   └── Visual en Chrome: Semáforo de coherencia de partidas y panel de consulta normativa con citas
[Hito 6: Paso 5: Los 3 PDFs en Cliente & Verificación Final de Calidad]
   └── Visual en Chrome: Descarga de los 3 PDFs, auditoría de accesibilidad/seguridad y build con 0 fallos
```

---

## 3. Detalle de los 6 Hitos de Ejecución

### HITO 1: Motor Matemático REA, Cálculos Deterministas y Tests Unitarios (TDD)
> **Objetivo:** Construir y blindar mediante tests automatizados todas las funciones matemáticas, financieras y normativas antes de escribir una sola línea de interfaz de usuario.

* **Tareas a ejecutar:**
  1. Instalar y configurar `vitest` como entorno de pruebas rápidas integrado con Vite.
  2. Implementar `src/lib/math/money.ts`: Funciones puras con `decimal.js` para suma, multiplicación, redondeo bancario a céntimos y cálculo de ratios.
  3. Implementar `src/lib/math/pricing-ladder.ts`: Motor de escalera de precios español:
     - Coste Directo: $CD = \sum \text{Materiales} \times (1 - \text{dto}) \times k_m + \sum \text{Mano de Obra} \times \text{precio/h} + \sum \text{Medios Auxiliares}$.
     - Costes Indirectos ($CI$ en %), Gastos Generales ($GG = 13\%$), Beneficio Industrial ($BI = 6\%$).
     - Precio de Venta Unitario y Totales de Presupuesto.
  4. Implementar `src/lib/math/aeat-iva.ts`: Comprobación exacta de la regla del 40% para el tipo reducido de IVA (10%):
     $$\text{EsReducidoValido} = \text{costeMaterialesAportados} \le 0.40 \times \text{BaseImponible}$$
  5. Implementar `src/data/normativa/rebt-calc.ts`: Cálculo determinista de caída de tensión monofásica y trifásica ($e = \frac{2 \cdot L \cdot P}{\gamma \cdot S \cdot V}$) según REBT ITC-BT-19, recomendando la sección mínima comercial normalizada (1.5, 2.5, 4, 6, 10, 16 mm²).
  6. Implementar `src/data/normativa/cte-hs4-calc.ts`: Cálculo de caudal simultáneo por método de factores según CTE DB-HS 4 y sugerencia de diámetro interior de tubería.
  7. Implementar `src/services/storage/contracts.ts` y repositorio base en IndexedDB/LocalStorage para entidades REA (Recursos, Eventos, Agentes).
* **Batería de Pruebas TDD (`npm run test`):**
  - Test de no-deriva en céntimos (cálculos con 0.1 + 0.2 sin fallos de coma flotante).
  - Test de la regla AEAT del 40% (caso borderline 39.99% válido, 40.01% supera límite).
  - Test de caída de tensión REBT (línea de 30 metros a 16A con sección 2.5 mm² vs 4 mm²).
  - Test de expansión paramétrica de kit (modificación de metros recalcula automáticamente cable, tubo y horas).
* **Criterio de Validación del Hito:** `npm run test` finaliza con 100% de tests aprobados.

---

### HITO 2: Shell de Aplicación, Navegación y Paso 1 (Datos de Obra & Agentes REA)
> **Objetivo:** Disponer del contenedor visual de la aplicación, control de tema claro/oscuro y el Paso 1 para dar de alta clientes, empresa instaladora y parámetros de la obra.

* **Tareas a ejecutar:**
  1. Diseñar el layout principal (`AppShell`) con cabecera corporativa, selector de tema (claro/oscuro persistente) e indicador de estado de guardado.
  2. Implementar el componente accesible `Stepper` con los 5 pasos del presupuesto:
     - 1. Obra y Cliente $\to$ 2. Mediciones y Capítulos $\to$ 3. Márgenes e IVA $\to$ 4. Auditoría $\to$ 5. Emisión de PDFs.
  3. Crear los tipos de dominio REA en `src/types/domain.ts`:
     - `Agent`: Cliente (NIF, nombre, dirección, email, teléfono) e Instalador (Empresa, CIF, n.º carné instalador, datos fiscales).
     - `Project`: Identificador único, referencia de obra, emplazamiento, fechas clave.
  4. Implementar la vista del **Paso 1 (`Step1ProjectAgents.tsx`)**:
     - Formulario accesible con validación de NIF/CIF español básico y obligatoriedad de campos.
     - Sincronización reactiva con el repositorio local (autoguardado al escribir).
     - Botón "Siguiente: Mediciones y Capítulos".
* **Prueba Visual en Chrome (`npm run dev`):**
  - Abrir `http://localhost:5173`.
  - Probar el botón de alternancia modo claro/oscuro: los tokens semánticos cambian fluidamente de color sin contrastes rotos.
  - Rellenar datos de un cliente y de la obra, recargar la página en el navegador y comprobar que los datos permanecen intactos gracias al autoguardado local.

---

### HITO 3: Paso 2 (Mediciones, Capítulos y Kits Paramétricos) + Importador de Tarifas
> **Objetivo:** Permitir estructurar el presupuesto en capítulos (Electricidad, Fontanería, Climatización), importar tarifas externas de distribuidores e insertar kits paramétricos inteligentes.

* **Tareas a ejecutar:**
  1. Implementar la vista del **Paso 2 (`Step2ScopeWorksheet.tsx`)**:
     - Estructura en acordeón accesible por capítulos (`Capítulo` $\to$ `Partidas`).
     - Selector de tipo de instalación (Electricidad, Fontanería, Climatización, Otros).
  2. Implementar el catálogo de **Kits Paramétricos Predefinidos**:
     - *Kit Electricidad:* "Punto de luz conmutado" (Parámetros: número de mecanismos, metros de tirada $\to$ calcula metros de tubo corrugado M20, cables H07Z1-K 1.5mm², cajas de mecanismo y horas de oficial).
     - *Kit Fontanería:* "Tirada de agua fría y ACS en multicapa" (Parámetros: metros de tubo, diámetro $\to$ calcula tubo multicapa con aislamiento, codos, grapas y mano de obra).
     - *Kit Clima:* "Instalación de unidad Split / Fancoil" (Parámetros: potencia frigorífica, metros de línea frigorífica $\to$ calcula soportes antivibratorios, tubería de cobre aislada, cable de interconexión y horas).
  3. Integrar los **Asistentes Deterministas en Partida**:
     - Botón *"Calcular sección REBT"*: abre un micro-asistente emergente que calcula la sección óptima según longitud y potencia prevista.
     - Botón *"Calcular caudal/diámetro CTE"*: sugiere el diámetro mínimo interior para abastecer los aparatos previstos.
  4. Implementar el **Importador de Tarifas CSV/Excel** (`TariffImporterModal.tsx`):
     - Lector drag & drop de archivos CSV/Excel con previsualización y mapeo de columnas (Referencia, Descripción, Marca, PVP, Descuento habitual).
     - Guardado en la base de datos local de materiales para autocompletar partidas.
* **Prueba Visual en Chrome (`npm run dev`):**
  - Entrar al Paso 2, añadir el capítulo "Electricidad" e insertar un "Punto de luz conmutado".
  - Modificar los metros de 5 a 15 y ver cómo las cantidades de cable, tubo y tiempo de instalación se actualizan en vivo.
  - Usar el asistente de caída de tensión para comprobar cómo recomienda pasar de 1.5 a 2.5 mm² si aumentamos la distancia.
  - Cargar un CSV de ejemplo de material y buscar un artículo con autocompletado en el buscador de recursos.

---

### HITO 4: Paso 3 (Escalera de Precios, Márgenes y Comprobación AEAT IVA 10%)
> **Objetivo:** Brindar control total de los costes directos, indirectos, gastos generales, beneficio industrial y asegurar el cumplimiento estricto del régimen de IVA en España.

* **Tareas a ejecutar:**
  1. Implementar la vista del **Paso 3 (`Step3PricingMargins.tsx`)**:
     - Desglose visual de la escalera financiera (Coste Materiales, Coste Mano de Obra, Costes Indirectos, Gastos Generales, Beneficio Industrial).
     - Sliders y campos numéricos para ajustar porcentajes (CI habitual 4-8%, GG estándar 13%, BI estándar 6%).
  2. Implementar el **Selector de IVA y Motor de la Regla AEAT del 40%**:
     - Selector: `IVA General (21%)` vs `IVA Reducido (10% - Reformas de Vivienda Particular)`.
     - Si se selecciona el 10%, el sistema evalúa en tiempo real:
       $$\% \text{ Materiales sobre Base Imponible} = \frac{\text{Coste Materiales}}{\text{Base Imponible}} \times 100$$
  3. Implementar el **Banner de Advertencia de la AEAT**:
     - Si el porcentaje supera el 40%, se muestra un banner de advertencia (color ámbar semántico) con explicación jurídica simple: *"El coste de los materiales aportados por la empresa supera el 40% del importe total de la obra. La AEAT exige tributar al 21% salvo que los materiales sean aportados directamente por el cliente."*
     - Botones de acción directa dentro del banner:
       - `[Cambiar a IVA 21%]` (cambia el selector con 1 clic).
       - `[Marcar material aportado por cliente]` (ajusta el coste de material considerado a 0 € y conserva el 10%).
     - **No bloqueante:** Permite continuar si el instalador desea mantener el presupuesto bajo su responsabilidad comercial.
* **Prueba Visual en Chrome (`npm run dev`):**
  - Navegar al Paso 3, cambiar el IVA a 10%.
  - Observar cómo al añadir partidas con material caro que superen el 40% de la base imponible, salta de inmediato la alerta ámbar de Hacienda.
  - Pulsar en "Cambiar a IVA 21%" y verificar que el banner desaparece y los totales se recalculan instantáneamente con exactitud a céntimos.

---

### HITO 5: Paso 4 (Panel de Auditoría Híbrido: Reglas Locales + Gemini File Search)
> **Objetivo:** Detectar anomalías en el presupuesto mediante reglas locales automatizadas y proporcionar asistencia normativa oficial con la IA de Google Gen AI.

* **Tareas a ejecutar:**
  1. Implementar el motor de auditoría local determinista (`src/services/audit/local-rules.ts`):
     - Regla `partidas_sin_precio`: Alerta si hay unidades con coste o precio 0 €.
     - Regla `margen_peligroso`: Alerta si el margen bruto final es menor al 10% o negativo.
     - Regla `seccion_critica`: Alerta si se especificó una sección inferior al mínimo reglamentario del REBT (ej. 1.5 mm² en tomas de corriente generales).
     - Regla `aeat_incoherencia`: Recuerda el estado de la regla del 40% de materiales.
  2. Implementar la vista del **Paso 4 (`Step4AuditReview.tsx`)**:
     - Semáforo de salud del presupuesto: Lista de advertencias (amarillo) y errores críticos (rojo) con enlaces directos para corregirlos.
  3. Implementar el servicio seguro de **Gemini (`src/services/ai/gemini-service.ts`)**:
     - Lectura desacoplada de la API Key: busca en `import.meta.env.VITE_GEMINI_API_KEY` (`.env.local`) o en la clave introducida por el usuario en configuración local (cero credenciales en código).
     - **Manejo de estado guiado:** Si no hay API Key o no hay documentos del BOE indexados, muestra una tarjeta explicativa y elegante indicando cómo configurarlo, sin emitir errores en consola.
     - **Consulta Normativa Asistida:** Caja de texto para formular preguntas del tipo *"¿Qué requisitos exige el RITE para el aislamiento de conductos en cubierta exterior?"* o *"Generar justificación técnica de la instalación eléctrica según ITC-BT-25"*, mostrando la respuesta con artículos y citas normativas oficiales.
* **Prueba Visual en Chrome (`npm run dev`):**
  - Entrar al Paso 4 con una partida a precio 0 y comprobar que la auditoría local la marca en rojo.
  - Corregir el precio y ver cómo el semáforo pasa a verde.
  - Abrir la pestaña del asistente Gemini: si no hay clave configurada, comprobar que muestra la tarjeta informativa limpia; con clave introducida, formular una duda técnica y recibir la respuesta con mención a la normativa.

---

### HITO 6: Paso 5 (Generación y Descarga de los 3 PDFs Client-Side) & Verificación Final
> **Objetivo:** Generar de forma 100% autónoma en el navegador los 3 perfiles en PDF profesional, auditar la seguridad y accesibilidad, y certificar que la build compila con 0 errores.

* **Tareas a ejecutar:**
  1. Instalar `jspdf` y `jspdf-autotable` para generación vectorizada sin dependencias de servidor.
  2. Implementar el generador de documentos `src/services/pdf/quote-pdf-builder.ts` soportando los **3 perfiles de salida**:
     - **Perfil 1: Presupuesto Comercial (Cliente):**
       - Cabecera formal corporativa con datos del instalador y cliente.
       - Resumen ejecutivo por capítulos.
       - Desglose detallado de partidas (código, descripción, unidades, precio de venta e importe).
       - Desglose legal de impuestos (Base imponible, % IVA aplicado, importe de IVA y total con impuestos).
       - Condiciones económicas, forma de pago escalonada, validez de la oferta (30 días) y pie de página con numeración "Página X de Y".
       - *Sin mostrar costes internos de compra ni márgenes.*
     - **Perfil 2: Estudio Económico Interno (Gerencia):**
       - Muestra además el desglose analítico: Coste de materiales de compra, descuento de distribuidor, rendimiento de horas de mano de obra, costes indirectos y margen neto en euros y %.
     - **Perfil 3: Orden de Trabajo y Acopio (Operarios en Obra):**
       - Hoja técnica de taller y obra con lista consolidada de materiales a retirar de almacén (referencias, metros, unidades) y tareas a ejecutar.
       - *Con todos los precios ocultos (0 € o invisibles).*
  3. Implementar la vista del **Paso 5 (`Step5ExportComplete.tsx`)**:
     - Botones de descarga con 1 clic: `[Descargar Presupuesto Cliente]`, `[Descargar Estudio Interno]` y `[Descargar Hoja de Obra]`.
     - Botón de guardado/cierre definitivo y opción de exportar el presupuesto en archivo `.json` de respaldo.
  4. Realizar auditoría de diseño, navegación por teclado y contraste con las skills `impeccable` y `accessibility`.
  5. Ejecutar `npm run build` y certificar 0 errores de TypeScript y 0 errores de Vite.
* **Prueba Visual en Chrome (`npm run dev`):**
  - Completar un presupuesto de prueba de principio a fin a través de los 5 pasos.
  - Pulsar en los botones de descarga de PDF y abrir los 3 documentos generados:
    - Comprobar que el presupuesto comercial es impecable para entregar a un cliente.
    - Comprobar que la orden de obra no muestra dinero y sirve como lista de compra y montaje para los operarios.
    - Comprobar que los cálculos de IVA y céntimos coinciden exactamente con la pantalla.

---

## 4. Matriz de Cobertura y Verificación de Calidad

| Requisito Obligatorio | Mecanismo de Implementación | Prueba de Verificación |
|---|---|---|
| **Aritmética `decimal.js`** | Módulo `src/lib/math/money.ts` | Test unitario con operaciones complejas sin pérdida de precisión. |
| **Regla AEAT 40% (IVA 10%)** | Módulo `src/lib/math/aeat-iva.ts` | Test en Hito 1 + comprobación visual interactiva en Hito 4. |
| **3 PDFs en Navegador** | `jspdf` + `jspdf-autotable` en `src/services/pdf/` | Descarga directa de los 3 perfiles en Hito 6 sin servidor backend. |
| **Seguridad Gemini** | `src/services/ai/gemini-service.ts` con `.env.local` | Cero claves en git, y estado guiado limpio cuando no hay API key. |
| **Persistencia REA** | IndexedDB (`idb`) con fallback a LocalStorage | Recarga de página en navegador sin pérdida de datos. |
| **Tokens Semánticos** | `tailwind.config.js` y `src/index.css` | Conmutador de modo claro/oscuro en todos los componentes. |
| **Compilación Limpia** | `tsc -b && vite build` | Ejecución final con 0 errores de TypeScript y 0 de Vite. |

---

## 5. Próximo Paso
Una vez apruebes formalmente este plan escrito, procederemos a la ejecución del **HITO 1: Motor Matemático REA, Cálculos Deterministas y Tests (TDD)**.
