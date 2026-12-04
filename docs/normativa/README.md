# Repositorio de Normativa Técnica Española - RIBAX Presupuestos

Este directorio almacena los documentos normativos y reglamentos oficiales publicados en el Boletín Oficial del Estado (BOE) para instalaciones en edificación en España.

## Estructura de Documentación Oficial

- `RITE/`: Reglamento de Instalaciones Térmicas en los Edificios (Real Decreto 1027/2007 y actualizaciones posteriores). Contiene los documentos y guías técnicas para climatización, ventilación, calefacción y agua caliente sanitaria (ACS).
- `REBT/`: Reglamento Electrotécnico para Baja Tensión (Real Decreto 842/2002 e Instrucciones Técnicas Complementarias ITC-BT). Contiene las especificaciones técnicas para instalaciones eléctricas de baja tensión.
- `CTE/`: Código Técnico de la Edificación (Real Decreto 314/2006). Contiene los Documentos Básicos aplicables a instalaciones: DB-HE (Ahorro de energía), DB-HS (Salubridad: suministro de agua HS4, evacuación de aguas HS5, ventilación HS3) y DB-SI (Seguridad contra incendios).

## Estrategia de Indexación e Inteligencia Normativa

- **Capa Determinista (`src/data/normativa/`)**: Los cálculos obligatorios, comprobaciones numéricas, secciones de cable, diámetros de tubería, caídas de tensión y caudales mínimos se implementan en código TypeScript y tablas deterministas validadas con tests unitarios.
- **Capa Semántica y Auditoría con Gemini File Search**: En entorno de producción, los PDFs oficiales del BOE ubicados en estas carpetas son indexados a través de **Gemini File Search** utilizando la SDK oficial `@google/genai`. Esto permite formular consultas complejas, auditorías normativas y justificaciones técnicas con citas exactas a los artículos del BOE, de manera segura mediante autenticación por API Key / Service Account, sin requerir cookies de navegador ni sesiones de navegación web.
