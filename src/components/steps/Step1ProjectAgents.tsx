import { useState } from 'react';
import {
  Building2,
  User,
  HardHat,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  Plus,
  Minus,
  Trash2,
  Layers,
  Lock,
  Settings,
  Star,
} from 'lucide-react';
import type {
  Estimate,
  Discipline,
  InstallerAgent,
  PropertyType,
  BuildingLevel,
  BuildingUnit,
} from '../../types/domain';
import { validateSpanishTaxId } from '../../lib/validation/spanish-tax-id';
import { cn } from '../../lib/utils';
import { DictationInput } from '../ui/SmartInputs';
import { NumericInput } from '../ui/SmartInputs';
import {
  createDefaultBuildingStructure,
  getSpanishLevelName,
  generateSpanishUnitNames,
} from '../../lib/configurator/building-structure';

interface Step1Props {
  estimate: Estimate;
  onUpdateEstimate: (updater: (prev: Estimate) => Estimate) => void;
  onSaveInstallerAsDefault?: () => void;
  onNextStep: () => void;
  isAdminUnlocked?: boolean;
  isInstallerLocked?: boolean;
  installerCompanies?: InstallerAgent[];
  defaultInstallerCompanyId?: string | null;
  onOpenAdminCompanies?: () => void;
}

export function Step1ProjectAgents({
  estimate,
  onUpdateEstimate,
  onNextStep,
  isAdminUnlocked = false,
  isInstallerLocked = false,
  installerCompanies = [],
  defaultInstallerCompanyId = null,
  onOpenAdminCompanies,
}: Step1Props) {
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const clientTaxValidation = validateSpanishTaxId(estimate.client.nifCif);
  const installerTaxValidation = validateSpanishTaxId(estimate.installer.cif);

  // Field update handlers
  const updateProject = (field: string, value: unknown) => {
    onUpdateEstimate((prev) => ({
      ...prev,
      project: {
        ...prev.project,
        [field]: value,
        updatedAt: new Date().toISOString(),
      },
    }));
    if (formErrors[field]) {
      setFormErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const updateClient = (field: string, value: string) => {
    onUpdateEstimate((prev) => ({
      ...prev,
      client: {
        ...prev.client,
        [field]: value,
      },
    }));
    if (formErrors[field]) {
      setFormErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleSelectInstallerCompany = (companyId: string) => {
    if (isInstallerLocked && !isAdminUnlocked) return;
    const selected = installerCompanies.find((c) => c.id === companyId);
    if (!selected) return;
    onUpdateEstimate((prev) => ({
      ...prev,
      installer: {
        ...selected,
        specialties: [...(selected.specialties || [])],
      },
    }));
  };

  // Building structure handlers
  const structure =
    estimate.project.buildingStructure ||
    createDefaultBuildingStructure('single_flat');

  const handlePropertyTypeChange = (type: PropertyType) => {
    const newStructure = createDefaultBuildingStructure(type);
    updateProject('buildingStructure', newStructure);
  };

  const handleToggleBasement = (hasBasement: boolean) => {
    updateProject('buildingStructure', {
      ...structure,
      hasBasementGarage: hasBasement,
    });
  };

  const handleToggleCommonAreas = (hasCommon: boolean) => {
    updateProject('buildingStructure', {
      ...structure,
      hasCommonAreas: hasCommon,
      commonAreaName: hasCommon
        ? structure.commonAreaName || 'Zonas Comunes (Portal, Escalera, Contadores)'
        : undefined,
    });
  };

  const handleAddLevel = () => {
    const currentCount = structure.levels.length;
    const isIndustrial = structure.propertyType === 'commercial_industrial';
    const isHouse = structure.propertyType === 'house';
    const newLevelIndex = currentCount;
    const newLevelName =
      isHouse && newLevelIndex === 2
        ? 'Planta 2ª / Buhardilla'
        : getSpanishLevelName(newLevelIndex);
    const unitNames = isHouse
      ? [newLevelName]
      : generateSpanishUnitNames(
          newLevelIndex,
          2,
          isIndustrial ? 'room' : 'dwelling'
        );

    const newLevel: BuildingLevel = {
      id: `lvl-${Date.now()}`,
      name: newLevelName,
      orderIndex: newLevelIndex,
      units: unitNames.map((n, i) => ({
        id: `u-${Date.now()}-${i}`,
        name: n,
        kind: isIndustrial ? 'commercial' : 'dwelling',
      })),
    };

    updateProject('buildingStructure', {
      ...structure,
      levels: [...structure.levels, newLevel],
    });
  };

  const handleRemoveLevel = (levelId: string) => {
    if (structure.levels.length <= 1) return;
    updateProject('buildingStructure', {
      ...structure,
      levels: structure.levels.filter((l) => l.id !== levelId),
    });
  };

  const handleUpdateLevelName = (levelId: string, name: string) => {
    updateProject('buildingStructure', {
      ...structure,
      levels: structure.levels.map((l) => (l.id === levelId ? { ...l, name } : l)),
    });
  };

  const handleUpdateUnitCount = (levelId: string, delta: number) => {
    const lvlIndex = structure.levels.findIndex((l) => l.id === levelId);
    if (lvlIndex < 0) return;
    const lvl = structure.levels[lvlIndex];
    const newCount = Math.max(1, lvl.units.length + delta);
    const isCommercial =
      lvl.orderIndex === 0 &&
      structure.propertyType === 'building' &&
      lvl.units[0]?.kind === 'commercial';
    const isRoom = structure.propertyType === 'commercial_industrial';
    const unitNames = generateSpanishUnitNames(
      lvl.orderIndex,
      newCount,
      isRoom ? 'room' : isCommercial ? 'commercial' : 'dwelling'
    );

    const newUnits = unitNames.map((name, i) => ({
      id: lvl.units[i]?.id || `u-${Date.now()}-${i}`,
      name: lvl.units[i]?.name || name,
      kind: (isCommercial || isRoom ? 'commercial' : 'dwelling') as 'commercial' | 'dwelling',
    }));

    updateProject('buildingStructure', {
      ...structure,
      levels: structure.levels.map((l) => (l.id === levelId ? { ...l, units: newUnits } : l)),
    });
  };

  const handleToggleGroundFloorUsage = (useCommercial: boolean) => {
    const pbIndex = structure.levels.findIndex((l) => l.orderIndex === 0);
    if (pbIndex < 0) return;
    const pb = structure.levels[pbIndex];
    const unitNames = generateSpanishUnitNames(
      0,
      pb.units.length,
      useCommercial ? 'commercial' : 'dwelling'
    );
    const newUnits: BuildingUnit[] = unitNames.map((name, i) => ({
      id: pb.units[i]?.id || `u-pb-${Date.now()}-${i}`,
      name,
      kind: useCommercial ? 'commercial' : 'dwelling',
    }));

    updateProject('buildingStructure', {
      ...structure,
      levels: structure.levels.map((l, i) => (i === pbIndex ? { ...l, units: newUnits } : l)),
    });
  };

  const handleUpdateUnitName = (levelId: string, unitId: string, name: string) => {
    updateProject('buildingStructure', {
      ...structure,
      levels: structure.levels.map((l) => {
        if (l.id !== levelId) return l;
        return {
          ...l,
          units: l.units.map((u) => (u.id === unitId ? { ...u, name } : u)),
        };
      }),
    });
  };

  const validateAndProceed = () => {
    const errors: Record<string, string> = {};

    if (!estimate.project.title.trim()) {
      errors.projectTitle = 'El título de la obra o descripción es obligatorio';
    }
    if (!estimate.client.name.trim()) {
      errors.clientName = 'El nombre o razón social del cliente es obligatorio';
    }
    if (!estimate.client.nifCif.trim()) {
      errors.clientNif = 'El NIF/CIF del cliente es obligatorio';
    } else if (!clientTaxValidation.isValid) {
      errors.clientNif = clientTaxValidation.errorMessage || 'NIF/CIF inválido';
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      window.scrollTo({ top: 150, behavior: 'smooth' });
      return;
    }

    setFormErrors({});
    onNextStep();
  };

  return (
    <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 space-y-8">
      {/* Introduction Banner */}
      <div className="bg-card text-card-foreground border border-border rounded-xl p-5 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Building2 className="w-5 h-5 text-primary" />
            Paso 1: Datos de Obra y Agentes REA
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Configura el inmueble, la estructura de plantas y viviendas, el cliente y la empresa instaladora autorizada.
          </p>
        </div>
        <button
          type="button"
          onClick={validateAndProceed}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:opacity-90 transition-opacity focus:outline-none focus:ring-2 focus:ring-ring shrink-0 shadow-xs"
        >
          <span>Siguiente: Mediciones</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* REJILLA LÓGICA DE LECTURA 1 -> 2 -> 3 */}
      <div className="space-y-8">
        {/* ── BLOQUE 1 (ANCHO COMPLETO): DATOS DE LA OBRA Y ESTRUCTURA DEL INMUEBLE ── */}
        <section className="bg-card border border-border rounded-xl p-6 shadow-xs space-y-6">
          <div className="flex items-center justify-between pb-3 border-b border-border">
            <div className="flex items-center gap-2">
              <HardHat className="w-5 h-5 text-primary" />
              <h2 className="text-base font-bold">1. Datos de la Obra y Estructura del Inmueble</h2>
            </div>
            <span className="text-xs text-muted-foreground font-mono">
              Ref: {estimate.project.referenceNumber}
            </span>
          </div>

          {/* Fila 1: Referencia, Validez y Título */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
            <div className="sm:col-span-4">
              <label htmlFor="projectRef" className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                N.º Referencia Presupuesto *
              </label>
              <DictationInput
                id="projectRef"
                value={estimate.project.referenceNumber}
                onChange={(val) => updateProject('referenceNumber', val)}
                placeholder="ej. PRE-2026-001"
              />
            </div>

            <div className="sm:col-span-3">
              <label htmlFor="validDays" className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                Validez de la Oferta
              </label>
              <NumericInput
                id="validDays"
                mode="integer"
                min={1}
                max={120}
                value={estimate.project.validUntilDays}
                onChange={(val) => updateProject('validUntilDays', val || 30)}
                suffix="días"
              />
            </div>

            <div className="sm:col-span-5">
              <label htmlFor="projectTitle" className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                Título del Proyecto / Reforma *
              </label>
              <DictationInput
                id="projectTitle"
                value={estimate.project.title}
                onChange={(val) => updateProject('title', val)}
                placeholder="ej. Reforma eléctrica, fontanería y climatización vivienda"
                className={formErrors.projectTitle ? 'border-destructive ring-1 ring-destructive' : ''}
              />
              {formErrors.projectTitle && (
                <p className="text-xs text-destructive mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" />
                  {formErrors.projectTitle}
                </p>
              )}
            </div>

            {/* Dirección, Ciudad y Código Postal */}
            <div className="sm:col-span-6">
              <label htmlFor="siteAddress" className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                Dirección del Emplazamiento
              </label>
              <DictationInput
                id="siteAddress"
                value={estimate.project.siteAddress}
                onChange={(val) => updateProject('siteAddress', val)}
                placeholder="ej. Calle Alcalá 120"
              />
            </div>

            <div className="sm:col-span-4">
              <label htmlFor="siteCity" className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                Ciudad / Municipio
              </label>
              <DictationInput
                id="siteCity"
                value={estimate.project.city}
                onChange={(val) => updateProject('city', val)}
                placeholder="Madrid"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="sitePostal" className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                Cód. Postal
              </label>
              <NumericInput
                id="sitePostal"
                mode="tel"
                value={parseInt(estimate.project.postalCode, 10) || 0}
                onChange={(val) => updateProject('postalCode', val ? String(val) : '')}
                placeholder="28009"
              />
            </div>
          </div>

          {/* CONFIGURADOR DE ESTRUCTURA DEL INMUEBLE */}
          <div className="p-4 sm:p-5 rounded-xl border border-primary/20 bg-primary/5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-primary/10">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-primary" />
                <h3 className="text-sm font-bold">Estructura del Inmueble (Plantas y Unidades en España)</h3>
              </div>
              <span className="text-xs text-muted-foreground">
                Permite organizar partidas por <span className="font-semibold text-foreground">Planta</span> y <span className="font-semibold text-foreground">Vivienda/Local</span>
              </span>
            </div>

            {/* Selector de Tipo de Inmueble */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Tipo de Inmueble:
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {[
                  { id: 'single_flat', label: 'Piso Simple', desc: '1 sola planta' },
                  { id: 'duplex', label: 'Dúplex', desc: '2 plantas (Inf/Sup)' },
                  { id: 'house', label: 'Casa / Chalet', desc: 'Unifamiliar' },
                  { id: 'building', label: 'Bloque / Edificio', desc: 'PB + Plantas 1ª, 2ª...' },
                  { id: 'commercial_industrial', label: 'Local / Nave', desc: 'Terciario / Taller' },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handlePropertyTypeChange(item.id as PropertyType)}
                    className={cn(
                      'p-2.5 rounded-lg border text-left transition-all',
                      structure.propertyType === item.id
                        ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                        : 'bg-card text-foreground border-border hover:bg-muted'
                    )}
                  >
                    <span className="text-xs font-bold block">{item.label}</span>
                    <span className="text-[10px] opacity-80 block">{item.desc}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Opciones Adicionales: Sótano/Garaje y Zonas Comunes */}
            <div className="flex flex-wrap items-center gap-6 pt-1 text-xs">
              <label className="flex items-center gap-2 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={structure.hasBasementGarage}
                  onChange={(e) => handleToggleBasement(e.target.checked)}
                  className="rounded text-primary focus:ring-primary w-4 h-4"
                />
                <span>Incluir Sótano / Garaje</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={structure.hasCommonAreas}
                  onChange={(e) => handleToggleCommonAreas(e.target.checked)}
                  className="rounded text-primary focus:ring-primary w-4 h-4"
                />
                <span>Incluir Zonas Comunes (Portal, Escalera, Contadores)</span>
              </label>
            </div>

            {/* Listado de Plantas y Unidades según tipología */}
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground">
                  {structure.propertyType === 'single_flat' && 'Distribución de la Vivienda (Planta Única):'}
                  {structure.propertyType === 'duplex' && `Plantas del Dúplex (${structure.levels.length} niveles):`}
                  {structure.propertyType === 'house' && `Plantas de la Casa / Chalet (${structure.levels.length} niveles):`}
                  {structure.propertyType === 'building' && `Plantas y viviendas del Edificio (${structure.levels.length} plantas):`}
                  {structure.propertyType === 'commercial_industrial' && `Plantas y dependencias de la Nave / Local (${structure.levels.length} niveles):`}
                </span>

                {/* Botón Añadir Planta (solo para casa, edificio y nave) */}
                {(structure.propertyType === 'house' ||
                  structure.propertyType === 'building' ||
                  structure.propertyType === 'commercial_industrial') && (
                  <button
                    type="button"
                    onClick={handleAddLevel}
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-xs rounded-lg border border-primary/30 bg-primary/10 text-primary font-semibold hover:bg-primary/20 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Añadir Planta</span>
                  </button>
                )}
              </div>

              {/* Mensaje explicativo por tipología */}
              {structure.propertyType === 'single_flat' && (
                <div className="p-3 rounded-lg border border-primary/20 bg-primary/5 text-xs text-muted-foreground flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
                  <span>
                    <strong>Vivienda única en una sola planta:</strong> La obra corresponde a una sola vivienda. Las partidas e instalaciones se organizan directamente por sus estancias (Salón, Cocina, Baños, Dormitorios...).
                  </span>
                </div>
              )}

              {structure.propertyType === 'duplex' && (
                <div className="p-3 rounded-lg border border-primary/20 bg-primary/5 text-xs text-muted-foreground flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
                  <span>
                    <strong>Vivienda Dúplex en dos plantas:</strong> La obra abarca ambas plantas de la misma vivienda. Cada planta agrupa sus estancias interiores (ej. Planta Inferior para Zona de Día; Planta Superior para Zona de Noche).
                  </span>
                </div>
              )}

              {structure.propertyType === 'house' && (
                <div className="p-3 rounded-lg border border-primary/20 bg-primary/5 text-xs text-muted-foreground flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
                  <span>
                    <strong>Casa Unifamiliar / Chalet:</strong> Cada planta representa un nivel de la vivienda (Planta Baja, 1ª, 2ª o buhardilla) y agrupa sus estancias correspondientes.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {structure.levels.map((lvl) => {
                  const isPB = lvl.orderIndex === 0;
                  const isCommercialInPB = isPB && lvl.units[0]?.kind === 'commercial';
                  const showUnitCounter =
                    structure.propertyType === 'building' ||
                    structure.propertyType === 'commercial_industrial';

                  return (
                    <div
                      key={lvl.id}
                      className="p-3 rounded-lg border border-border bg-card shadow-2xs space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-1">
                          <span className="text-xs font-mono font-bold text-primary bg-primary/10 px-1.5 py-0.5 rounded">
                            Nivel {lvl.orderIndex}
                          </span>
                          <input
                            type="text"
                            value={lvl.name}
                            onChange={(e) => handleUpdateLevelName(lvl.id, e.target.value)}
                            className="text-xs font-bold bg-transparent border-b border-transparent hover:border-border focus:border-primary focus:outline-none px-1 flex-1"
                          />
                        </div>
                        {structure.levels.length > 1 &&
                          (structure.propertyType === 'house' ||
                            structure.propertyType === 'building' ||
                            structure.propertyType === 'commercial_industrial') && (
                            <button
                              type="button"
                              onClick={() => handleRemoveLevel(lvl.id)}
                              className="p-1 rounded text-muted-foreground hover:text-destructive"
                              title="Eliminar esta planta"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                      </div>

                      {/* Selector específico de uso en Planta Baja para Bloque/Edificio */}
                      {structure.propertyType === 'building' && isPB && (
                        <div className="flex items-center justify-between pt-1 border-t border-border/50 text-xs">
                          <span className="text-muted-foreground text-[11px]">Uso en Planta Baja:</span>
                          <div className="inline-flex rounded-md border border-border p-0.5 bg-muted/30">
                            <button
                              type="button"
                              onClick={() => handleToggleGroundFloorUsage(true)}
                              className={cn(
                                'px-2 py-0.5 rounded text-[10px] font-semibold transition-colors',
                                isCommercialInPB
                                  ? 'bg-primary text-primary-foreground shadow-2xs'
                                  : 'text-muted-foreground hover:text-foreground'
                              )}
                            >
                              Locales
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleGroundFloorUsage(false)}
                              className={cn(
                                'px-2 py-0.5 rounded text-[10px] font-semibold transition-colors',
                                !isCommercialInPB
                                  ? 'bg-primary text-primary-foreground shadow-2xs'
                                  : 'text-muted-foreground hover:text-foreground'
                              )}
                            >
                              Viviendas (Bajos)
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Selector de número de unidades (solo para Edificio o Terciario/Industrial) */}
                      {showUnitCounter && (
                        <div className="flex items-center justify-between pt-1 border-t border-border/50 text-xs">
                          <span className="text-muted-foreground text-[11px]">
                            {structure.propertyType === 'commercial_industrial'
                              ? 'Dependencias / salas en este nivel:'
                              : isPB && isCommercialInPB
                              ? 'Locales en planta baja:'
                              : 'Viviendas en esta planta:'}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleUpdateUnitCount(lvl.id, -1)}
                              disabled={lvl.units.length <= 1}
                              className="w-6 h-6 rounded border border-border flex items-center justify-center hover:bg-muted disabled:opacity-40"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="font-mono font-bold px-1">{lvl.units.length}</span>
                            <button
                              type="button"
                              onClick={() => handleUpdateUnitCount(lvl.id, 1)}
                              className="w-6 h-6 rounded border border-border flex items-center justify-center hover:bg-muted"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Chips editables de las unidades (solo si tiene unidades múltiples configurables) */}
                      {showUnitCounter && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {lvl.units.map((unit) => (
                            <div
                              key={unit.id}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-muted/40 text-[11px]"
                            >
                              <input
                                type="text"
                                value={unit.name}
                                onChange={(e) => handleUpdateUnitName(lvl.id, unit.id, e.target.value)}
                                className={cn(
                                  'bg-transparent text-center font-medium focus:outline-none',
                                  structure.propertyType === 'commercial_industrial'
                                    ? 'w-28 text-left px-1 font-sans'
                                    : 'w-14 font-mono font-bold'
                                )}
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* ── BLOQUES 2 Y 3: DOS COLUMNAS EQUILIBRADAS (CLIENTE Y EMPRESA) ── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* BLOQUE 2: DATOS DEL CLIENTE */}
          <section className="bg-card border border-border rounded-xl p-6 shadow-xs space-y-5">
            <div className="flex items-center gap-2 pb-3 border-b border-border">
              <User className="w-5 h-5 text-primary" />
              <h2 className="text-base font-bold">2. Datos del Cliente (Promotor / Propietario)</h2>
            </div>

            <div className="space-y-4">
              <div>
                <label htmlFor="clientName" className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Nombre Completo o Razón Social *
                </label>
                <DictationInput
                  id="clientName"
                  value={estimate.client.name}
                  onChange={(val) => updateClient('name', val)}
                  placeholder="ej. Juan Gómez Pérez o Comunidad Propietarios Calle Mayor 12"
                  className={formErrors.clientName ? 'border-destructive ring-1 ring-destructive' : ''}
                />
                {formErrors.clientName && (
                  <p className="text-xs text-destructive mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" />
                    {formErrors.clientName}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="clientNif" className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      NIF / CIF / NIE *
                    </label>
                    {estimate.client.nifCif && (
                      <span
                        className={cn(
                          'text-[11px] font-medium flex items-center gap-1',
                          clientTaxValidation.isValid
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-destructive'
                        )}
                      >
                        {clientTaxValidation.isValid ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" />
                            {clientTaxValidation.type} Válido
                          </>
                        ) : (
                          <>
                            <AlertCircle className="w-3 h-3" />
                            Inválido
                          </>
                        )}
                      </span>
                    )}
                  </div>
                  <input
                    id="clientNif"
                    type="text"
                    value={estimate.client.nifCif}
                    onChange={(e) => updateClient('nifCif', e.target.value.toUpperCase())}
                    placeholder="ej. 12345678Z o B12345674"
                    className={cn(
                      'w-full px-3.5 py-2 rounded-lg border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-ring font-mono uppercase',
                      formErrors.clientNif || (estimate.client.nifCif && !clientTaxValidation.isValid)
                        ? 'border-destructive ring-1 ring-destructive'
                        : clientTaxValidation.isValid
                        ? 'border-emerald-500/50'
                        : 'border-border'
                    )}
                  />
                  {(formErrors.clientNif || (estimate.client.nifCif && !clientTaxValidation.isValid)) && (
                    <p className="text-xs text-destructive mt-1">
                      {formErrors.clientNif || clientTaxValidation.errorMessage}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="clientPhone" className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Teléfono de Contacto
                  </label>
                  <DictationInput
                    id="clientPhone"
                    value={estimate.client.phone}
                    onChange={(val) => updateClient('phone', val)}
                    placeholder="600 11 22 33"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="clientEmail" className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Correo Electrónico
                </label>
                <input
                  id="clientEmail"
                  type="email"
                  value={estimate.client.email}
                  onChange={(e) => updateClient('email', e.target.value)}
                  placeholder="cliente@ejemplo.es"
                  className="w-full px-3.5 py-2 rounded-lg border border-border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              <div>
                <label htmlFor="clientAddress" className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Dirección Fiscal del Cliente
                </label>
                <DictationInput
                  id="clientAddress"
                  value={estimate.client.address}
                  onChange={(val) => updateClient('address', val)}
                  placeholder="Dirección para facturación"
                />
              </div>
            </div>
          </section>

          {/* BLOQUE 3: EMPRESA INSTALADORA AUTORIZADA (SELECCIÓN CENTRALIZADA EN ADMIN) */}
          <section className="bg-card border border-border rounded-xl p-6 shadow-xs space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
              <div className="flex items-center gap-2">
                <Building2 className="w-5 h-5 text-primary" />
                <h2 className="text-base font-bold">3. Empresa Instaladora Autorizada</h2>
              </div>
              {onOpenAdminCompanies && (
                <button
                  type="button"
                  onClick={onOpenAdminCompanies}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>Gestionar en Admin</span>
                </button>
              )}
            </div>

            {isInstallerLocked && !isAdminUnlocked && (
              <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400 text-xs flex items-center gap-2">
                <Lock className="w-4 h-4 shrink-0" />
                <span>Selección de empresa bloqueada por el Administrador.</span>
              </div>
            )}

            {/* Desplegable selector de empresa instaladora */}
            {installerCompanies.length > 0 && (
              <div>
                <label
                  htmlFor="installer-company-select"
                  className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5"
                >
                  Seleccionar Empresa Instaladora
                </label>
                <select
                  id="installer-company-select"
                  disabled={isInstallerLocked && !isAdminUnlocked}
                  value={
                    installerCompanies.some((c) => c.id === estimate.installer.id)
                      ? estimate.installer.id
                      : '__current__'
                  }
                  onChange={(e) => handleSelectInstallerCompany(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-border bg-background text-foreground text-sm font-medium focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
                >
                  {!installerCompanies.some(
                    (c) => c.id === estimate.installer.id
                  ) && (
                    <option value="__current__" disabled>
                      {estimate.installer.companyName
                        ? `${estimate.installer.companyName} (del expediente actual)`
                        : 'Selecciona una empresa...'}
                    </option>
                  )}
                  {installerCompanies.map((company) => {
                    const isDef =
                      company.id === defaultInstallerCompanyId ||
                      (!defaultInstallerCompanyId &&
                        installerCompanies[0]?.id === company.id);
                    return (
                      <option key={company.id} value={company.id}>
                        {isDef ? '★ ' : ''}
                        {company.companyName} — {company.cif || 'Sin CIF'}
                        {isDef ? ' (Principal)' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            {/* Tarjeta resumen limpia de la empresa activa */}
            {estimate.installer.companyName ? (
              <div className="p-4 rounded-xl border border-border bg-muted/20 space-y-4">
                <div className="flex items-start gap-4">
                  <div className="w-24 h-14 rounded-lg border border-border bg-card flex items-center justify-center overflow-hidden shrink-0">
                    {estimate.installer.logoDataUrl ? (
                      <img
                        src={estimate.installer.logoDataUrl}
                        alt={`Logo de ${estimate.installer.companyName}`}
                        className="max-w-full max-h-full object-contain p-1"
                      />
                    ) : (
                      <Building2 className="w-6 h-6 text-muted-foreground/60" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-foreground truncate">
                        {estimate.installer.companyName}
                      </h3>
                      {(estimate.installer.id === defaultInstallerCompanyId ||
                        (installerCompanies.length === 1 &&
                          installerCompanies[0]?.id === estimate.installer.id)) && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-primary/10 text-primary border border-primary/20">
                          <Star className="w-2.5 h-2.5 fill-current" />
                          Principal
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="font-mono">
                        CIF: <strong className="text-foreground">{estimate.installer.cif || '-'}</strong>
                      </span>
                      {estimate.installer.cif && (
                        <span
                          className={cn(
                            'text-[11px] font-semibold inline-flex items-center gap-1',
                            installerTaxValidation.isValid
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-destructive'
                          )}
                        >
                          {installerTaxValidation.isValid ? (
                            <>
                              <CheckCircle2 className="w-3 h-3" />
                              CIF Válido
                            </>
                          ) : (
                            <>
                              <AlertCircle className="w-3 h-3" />
                              CIF Inválido
                            </>
                          )}
                        </span>
                      )}
                      {estimate.installer.installerNumber && (
                        <span>
                          Carné: <strong className="text-foreground">{estimate.installer.installerNumber}</strong>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Especialidades */}
                {(estimate.installer.specialties || []).length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {estimate.installer.specialties.map((disc) => {
                      const labelMap: Record<Discipline, string> = {
                        electricidad: 'Electricidad',
                        fontaneria: 'Fontanería',
                        climatizacion: 'Climatización',
                        general: 'General',
                      };
                      return (
                        <span
                          key={disc}
                          className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-primary/10 text-primary border border-primary/20"
                        >
                          {labelMap[disc]}
                        </span>
                      );
                    })}
                  </div>
                )}

                {/* Datos de contacto y bancarios */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-border text-xs">
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                      Contacto
                    </span>
                    <span className="text-foreground">
                      {[estimate.installer.phone, estimate.installer.email]
                        .filter(Boolean)
                        .join(' · ') || 'Sin teléfono/email'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                      Domicilio Fiscal
                    </span>
                    <span className="text-foreground">
                      {[
                        estimate.installer.address,
                        estimate.installer.postalCode,
                        estimate.installer.city,
                      ]
                        .filter(Boolean)
                        .join(', ') || 'Sin dirección'}
                    </span>
                  </div>
                  {estimate.installer.bankAccount && (
                    <div className="sm:col-span-2">
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                        Cuenta Bancaria (IBAN)
                      </span>
                      <span className="font-mono text-foreground">
                        {estimate.installer.bankAccount}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-6 rounded-xl border border-dashed border-border bg-muted/10 text-center space-y-3">
                <Building2 className="w-8 h-8 text-muted-foreground mx-auto opacity-60" />
                <div className="space-y-1">
                  <p className="text-xs sm:text-sm font-semibold text-foreground">
                    No hay ninguna empresa instaladora configurada todavía
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Da de alta tus empresas (razón social, CIF, nº instalador y logo) en Administración para cargarlas en un clic.
                  </p>
                </div>
                {onOpenAdminCompanies && (
                  <button
                    type="button"
                    onClick={onOpenAdminCompanies}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>Configurar Empresa en Admin</span>
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
