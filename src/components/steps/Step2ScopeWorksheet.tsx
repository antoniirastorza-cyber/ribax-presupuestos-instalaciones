import { useState, useEffect, useMemo } from 'react';
import {
  Layers,
  Plus,
  Trash2,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  Zap,
  Droplet,
  Sliders,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  PackagePlus,
  Search,
  Home,
  Sparkles,
  Flame,
  Copy,
  MapPin,
  Eye,
  EyeOff,
  Wrench,
} from 'lucide-react';
import type {
  Estimate,
  Chapter,
  LineItem,
  Discipline,
  BreakdownComponent,
  EconomicResource,
  ParametricAssembly,
} from '../../types/domain';
import { formatCurrency } from '../../lib/math/money';
import { recalculateEstimateFinancials } from '../../lib/math/pricing-ladder';
import {
  BUILTIN_ASSEMBLIES,
  expandParametricAssembly,
} from '../../lib/math/assembly-expansion';
import { LocalMaterialRepository } from '../../services/storage/local-repository';
import { getBuildingLocations } from '../../lib/configurator/building-structure';
import { TariffImporterModal } from '../modals/TariffImporterModal';
import { NormativaAssistantsModal, type NormativaMode } from '../modals/NormativaAssistantsModal';
import { RoomConfiguratorModal } from '../modals/RoomConfiguratorModal';
import { PlanBlueprintAnalyzerModal } from '../modals/PlanBlueprintAnalyzerModal';
import { CloneUnitsModal } from '../modals/CloneUnitsModal';
import { MachineryMeansModal } from '../modals/MachineryMeansModal';
import { CgmpSelectorModal } from '../modals/CgmpSelectorModal';
import { VoiceDictationButton } from '../common/VoiceDictationButton';

interface Step2Props {
  estimate: Estimate;
  onUpdateEstimate: (updater: (prev: Estimate) => Estimate) => void;
  onNextStep: () => void;
  onPrevStep: () => void;
}

const materialRepo = new LocalMaterialRepository();

export function Step2ScopeWorksheet({
  estimate,
  onUpdateEstimate,
  onNextStep,
  onPrevStep,
}: Step2Props) {
  // UI states
  const [viewMode, setViewMode] = useState<'chapters' | 'zones'>('chapters');
  const [showAmounts, setShowAmounts] = useState(true);
  const [expandedChapters, setExpandedChapters] = useState<Record<string, boolean>>({});
  const [expandedZones, setExpandedZones] = useState<Record<string, boolean>>({});
  const [isImporterOpen, setIsImporterOpen] = useState(false);
  const [isBlueprintModalOpen, setIsBlueprintModalOpen] = useState(false);
  const [isCloneModalOpen, setIsCloneModalOpen] = useState(false);
  const [machineryModalState, setMachineryModalState] = useState<{
    isOpen: boolean;
    initialChapterId?: string | null;
  }>({ isOpen: false, initialChapterId: null });
  const [cgmpModalState, setCgmpModalState] = useState<{
    isOpen: boolean;
    chapterId: string;
    chapterCode: string;
    nextItemNumber: number;
  } | null>(null);
  const [normativaModal, setNormativaModal] = useState<{
    isOpen: boolean;
    mode: NormativaMode;
    targetItemId?: string;
  } | null>(null);
  const [roomConfigModal, setRoomConfigModal] = useState<{
    isOpen: boolean;
    chapterId: string;
    chapterDiscipline: Discipline;
    chapterName: string;
    chapterCode: string;
  } | null>(null);
  const [importNotification, setImportNotification] = useState<string | null>(null);

  // Modal for inserting a Parametric Assembly Kit
  const [selectedAssembly, setSelectedAssembly] = useState<ParametricAssembly | null>(null);
  const [assemblyTargetChapterId, setAssemblyTargetChapterId] = useState<string | null>(null);
  const [assemblyParams, setAssemblyParams] = useState<Record<string, number>>({});
  const [assemblyQuantity, setAssemblyQuantity] = useState(1);

  // Modal / Search for catalog materials
  const [catalogSearchTerm, setCatalogSearchTerm] = useState('');
  const [catalogResults, setCatalogResults] = useState<EconomicResource[]>([]);
  const [activeItemForMaterial, setActiveItemForMaterial] = useState<{
    chapterId: string;
    itemId: string;
  } | null>(null);

  // Extract building locations from project structure
  const buildingLocations = useMemo(
    () => getBuildingLocations(estimate.project.buildingStructure),
    [estimate.project.buildingStructure]
  );

  // Initialize all chapters as expanded on first load
  useEffect(() => {
    if (estimate.chapters.length > 0) {
      setExpandedChapters((prev) => {
        const next = { ...prev };
        for (const c of estimate.chapters) {
          if (next[c.id] === undefined) next[c.id] = true;
        }
        return next;
      });
    }
  }, [estimate.chapters]);

  // Search materials in IndexedDB when catalog search term changes
  useEffect(() => {
    async function doSearch() {
      if (!catalogSearchTerm.trim()) {
        const all = await materialRepo.listAll();
        setCatalogResults(all.slice(0, 10));
      } else {
        const res = await materialRepo.search(catalogSearchTerm);
        setCatalogResults(res.slice(0, 10));
      }
    }
    doSearch();
  }, [catalogSearchTerm]);

  // Recompute chapter and global totals using shared Decimal recalculator
  const recalculateEstimate = (chapters: Chapter[]): Estimate => {
    return recalculateEstimateFinancials({
      ...estimate,
      chapters,
    });
  };

  // Group items by Zone for the "Ver por Estancias / Zonas" view
  const itemsByZone = useMemo(() => {
    const map = new Map<string, Array<{ item: LineItem; chapterId: string; chapterName: string }>>();
    for (const chap of estimate.chapters) {
      for (const item of chap.items) {
        const locPrefix = item.locationPath ? `${item.locationPath}` : (item.zone || '').trim();
        const zoneKey = locPrefix || 'General / Sin asignar';
        if (!map.has(zoneKey)) {
          map.set(zoneKey, []);
        }
        map.get(zoneKey)!.push({ item, chapterId: chap.id, chapterName: chap.name });
      }
    }
    return map;
  }, [estimate.chapters]);

  // Toggle chapter accordion
  const toggleChapter = (chapterId: string) => {
    setExpandedChapters((prev) => ({
      ...prev,
      [chapterId]: !prev[chapterId],
    }));
  };

  // Toggle zone accordion
  const toggleZone = (zoneName: string) => {
    setExpandedZones((prev) => ({
      ...prev,
      [zoneName]: prev[zoneName] === undefined ? false : !prev[zoneName],
    }));
  };

  // Add Chapter
  const handleAddChapter = (discipline: Discipline) => {
    const disciplineNames: Record<Discipline, string> = {
      electricidad: 'Instalación Eléctrica e Iluminación (REBT)',
      fontaneria: 'Fontanería, Evacuación y ACS (CTE DB-HS)',
      climatizacion: 'Climatización, Ventilación y Aerotermia (RITE)',
      general: 'Partidas Generales y Medios Auxiliares',
    };

    const count = estimate.chapters.length + 1;
    const newChapter: Chapter = {
      id: `chap-${Date.now()}`,
      code: `C${count < 10 ? '0' : ''}${count}`,
      name: disciplineNames[discipline] || 'Nuevo Capítulo',
      discipline,
      items: [],
      subtotalCost: 0,
      subtotalPrice: 0,
    };

    const updatedChapters = [...estimate.chapters, newChapter];
    onUpdateEstimate(() => recalculateEstimate(updatedChapters));
  };

  // Delete Chapter
  const handleDeleteChapter = (chapterId: string) => {
    if (typeof window !== 'undefined' && !window.confirm('¿Seguro que deseas eliminar este capítulo y todas sus partidas?')) {
      return;
    }
    const updatedChapters = estimate.chapters.filter((c) => c.id !== chapterId);
    onUpdateEstimate(() => recalculateEstimate(updatedChapters));
  };

  // Add Manual Item
  const handleAddManualItem = (chapterId: string, initialZone?: string) => {
    const targetChap = estimate.chapters.find((c) => c.id === chapterId);
    if (!targetChap) return;

    const defaultLoc = buildingLocations[0];
    const itemNum = targetChap.items.length + 1;
    const newItem: LineItem = {
      id: `item-${Date.now()}`,
      code: `${targetChap.code}.${itemNum < 10 ? '0' : ''}${itemNum}`,
      name: 'Nueva partida de obra',
      description: '',
      unit: 'ud',
      quantity: 1,
      unitCost: 0,
      unitPrice: 0,
      totalCost: 0,
      totalPrice: 0,
      discipline: targetChap.discipline,
      zone: initialZone || '',
      levelId: defaultLoc?.levelId,
      levelName: defaultLoc?.levelName,
      unitId: defaultLoc?.unitId,
      unitName: defaultLoc?.unitName,
      locationPath: initialZone ? `${defaultLoc?.path ? `${defaultLoc.path} › ` : ''}${initialZone}` : defaultLoc?.path,
      components: [],
    };

    const updatedChapters = estimate.chapters.map((c) =>
      c.id === chapterId ? { ...c, items: [...c.items, newItem] } : c
    );
    onUpdateEstimate(() => recalculateEstimate(updatedChapters));
  };

  // Open Parametric Kit Modal
  const handleOpenKitModal = (chapterId: string, assembly: ParametricAssembly) => {
    setSelectedAssembly(assembly);
    setAssemblyTargetChapterId(chapterId);
    const initialParams: Record<string, number> = {};
    for (const p of assembly.parameters) {
      initialParams[p.key] = p.defaultValue;
    }
    setAssemblyParams(initialParams);
    setAssemblyQuantity(1);
  };

  // Confirm insertion of Parametric Assembly Kit
  const handleConfirmInsertKit = () => {
    if (!selectedAssembly || !assemblyTargetChapterId) return;

    const expanded = expandParametricAssembly(selectedAssembly, assemblyParams);
    const targetChap = estimate.chapters.find((c) => c.id === assemblyTargetChapterId);
    if (!targetChap) return;

    const defaultLoc = buildingLocations[0];
    const itemNum = targetChap.items.length + 1;
    const newItem: LineItem = {
      id: `item-${Date.now()}`,
      code: `${targetChap.code}.${itemNum < 10 ? '0' : ''}${itemNum}`,
      name: selectedAssembly.name,
      description: `${selectedAssembly.description} (Kits con parámetros: ${Object.entries(assemblyParams)
        .map(([k, v]) => `${k}=${v}`)
        .join(', ')})`,
      unit: 'ud',
      quantity: assemblyQuantity,
      unitCost: expanded.totalUnitCost,
      unitPrice: 0,
      totalCost: 0,
      totalPrice: 0,
      discipline: selectedAssembly.discipline,
      zone: '',
      levelId: defaultLoc?.levelId,
      levelName: defaultLoc?.levelName,
      unitId: defaultLoc?.unitId,
      unitName: defaultLoc?.unitName,
      locationPath: defaultLoc?.path,
      components: expanded.components,
      parametricAssemblyId: selectedAssembly.id,
    };

    const updatedChapters = estimate.chapters.map((c) =>
      c.id === assemblyTargetChapterId ? { ...c, items: [...c.items, newItem] } : c
    );
    onUpdateEstimate(() => recalculateEstimate(updatedChapters));

    setSelectedAssembly(null);
    setAssemblyTargetChapterId(null);
  };

  const handleDeleteItem = (chapterId: string, itemId: string) => {
    const updatedChapters = estimate.chapters.map((c) =>
      c.id === chapterId ? { ...c, items: c.items.filter((it) => it.id !== itemId) } : c
    );
    onUpdateEstimate(() => recalculateEstimate(updatedChapters));
  };

  const handleUpdateItemField = (chapterId: string, itemId: string, field: string, value: unknown) => {
    const updatedChapters = estimate.chapters.map((c) => {
      if (c.id !== chapterId) return c;
      return {
        ...c,
        items: c.items.map((it) => {
          if (it.id !== itemId) return it;
          return { ...it, [field]: value };
        }),
      };
    });
    onUpdateEstimate(() => recalculateEstimate(updatedChapters));
  };

  // Add material from Catalog Search to active line item
  const handleAddMaterialToItem = (resource: EconomicResource) => {
    if (!activeItemForMaterial) return;
    const { chapterId, itemId } = activeItemForMaterial;

    const newComponent: BreakdownComponent = {
      id: `comp-${Date.now()}`,
      resourceId: resource.id,
      resourceName: resource.name,
      kind: resource.kind,
      unit: resource.unit,
      yieldQuantity: 1,
      unitCost: resource.costPrice,
      totalCost: resource.costPrice,
    };

    const updatedChapters = estimate.chapters.map((c) => {
      if (c.id !== chapterId) return c;
      return {
        ...c,
        items: c.items.map((it) => {
          if (it.id !== itemId) return it;
          return { ...it, components: [...it.components, newComponent] };
        }),
      };
    });

    onUpdateEstimate(() => recalculateEstimate(updatedChapters));
    setActiveItemForMaterial(null);
    setCatalogSearchTerm('');
  };

  // Delete component from breakdown
  const handleDeleteComponent = (chapterId: string, itemId: string, compId: string) => {
    const updatedChapters = estimate.chapters.map((c) => {
      if (c.id !== chapterId) return c;
      return {
        ...c,
        items: c.items.map((it) => {
          if (it.id !== itemId) return it;
          return { ...it, components: it.components.filter((comp) => comp.id !== compId) };
        }),
      };
    });
    onUpdateEstimate(() => recalculateEstimate(updatedChapters));
  };

  // Apply REBT calculation to active line item
  const handleApplyRebtToItem = (data: { sectionMm2: number; descriptionNote: string }) => {
    if (!normativaModal?.targetItemId) return;
    const targetId = normativaModal.targetItemId;

    const updatedChapters = estimate.chapters.map((c) => ({
      ...c,
      items: c.items.map((it) => {
        if (it.id !== targetId) return it;
        return {
          ...it,
          normativeReference: `REBT ITC-BT-19 (${data.sectionMm2}mm²)`,
          description: `${it.description}\n[Cálculo REBT: ${data.descriptionNote}]`,
        };
      }),
    }));

    onUpdateEstimate(() => recalculateEstimate(updatedChapters));
  };

  // Apply CTE calculation to active line item
  const handleApplyCteToItem = (data: { diameterMm: number; commercialName: string; descriptionNote: string }) => {
    if (!normativaModal?.targetItemId) return;
    const targetId = normativaModal.targetItemId;

    const updatedChapters = estimate.chapters.map((c) => ({
      ...c,
      items: c.items.map((it) => {
        if (it.id !== targetId) return it;
        return {
          ...it,
          normativeReference: `CTE DB-HS 4 (${data.commercialName})`,
          description: `${it.description}\n[Dimensionado CTE: ${data.descriptionNote}]`,
        };
      }),
    }));

    onUpdateEstimate(() => recalculateEstimate(updatedChapters));
  };

  // Add room items from RoomConfiguratorModal
  const handleAddRoomConfiguredItems = (chapterId: string, items: LineItem[]) => {
    const updatedChapters = estimate.chapters.map((c) => {
      if (c.id !== chapterId) return c;
      return {
        ...c,
        items: [...c.items, ...items],
      };
    });
    onUpdateEstimate(() => recalculateEstimate(updatedChapters));
    setImportNotification(`¡Éxito! Se han incorporado ${items.length} partidas para la estancia seleccionada.`);
  };

  // Insert Machinery / Auxiliary Means item (creates general chapter if targetChapterId === null)
  const handleInsertMachineryItem = (targetChapterId: string | null, item: LineItem) => {
    let updatedChapters: Chapter[];
    if (targetChapterId) {
      updatedChapters = estimate.chapters.map((c) =>
        c.id === targetChapterId ? { ...c, items: [...c.items, item] } : c
      );
    } else {
      const existingGeneral = estimate.chapters.find((c) => c.discipline === 'general');
      if (existingGeneral) {
        updatedChapters = estimate.chapters.map((c) =>
          c.id === existingGeneral.id ? { ...c, items: [...c.items, item] } : c
        );
      } else {
        const count = estimate.chapters.length + 1;
        const newGeneralChapter: Chapter = {
          id: `chap-gen-${Date.now()}`,
          code: `C${count < 10 ? '0' : ''}${count}`,
          name: 'Partidas Generales y Medios Auxiliares',
          discipline: 'general',
          items: [item],
          subtotalCost: 0,
          subtotalPrice: 0,
        };
        updatedChapters = [...estimate.chapters, newGeneralChapter];
      }
    }

    onUpdateEstimate(() => recalculateEstimate(updatedChapters));
    setImportNotification(
      `Maquinaria / medio auxiliar "${item.name}" añadido en Equipos / Otros.`
    );
  };

  // Insert CGMP item into electrical chapter
  const handleInsertCgmpItem = (chapterId: string, item: LineItem) => {
    const updatedChapters = estimate.chapters.map((c) =>
      c.id === chapterId ? { ...c, items: [...c.items, item] } : c
    );
    onUpdateEstimate(() => recalculateEstimate(updatedChapters));
    setImportNotification(
      `Cuadro General "${item.name}" insertado (REBT ITC-BT-17).`
    );
  };

  // Import items from Blueprint Analyzer
  const handleImportBlueprintItems = (itemsByChapter: Record<string, LineItem[]>) => {
    let totalImported = 0;
    const updatedChapters = estimate.chapters.map((chap) => {
      const toAdd = itemsByChapter[chap.id];
      if (toAdd && toAdd.length > 0) {
        totalImported += toAdd.length;
        return {
          ...chap,
          items: [...chap.items, ...toAdd],
        };
      }
      return chap;
    });

    onUpdateEstimate(() => recalculateEstimate(updatedChapters));
    setImportNotification(`¡Éxito! Se han importado ${totalImported} partidas técnicas analizadas del plano.`);
  };

  return (
    <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 space-y-8">
      {/* Barra de Acciones Superior */}
      <div className="bg-card text-card-foreground border border-border rounded-xl p-5 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-primary" />
            <h1 className="text-xl font-bold">Paso 2: Mediciones y Capítulos (FIEBDC-3)</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-0.5">
            Estructura por capítulos o estancias, inserta kits paramétricos, duplica a otras viviendas o analiza planos técnicos con IA de Gemini.
          </p>
        </div>

        {/* Botones de Cabecera */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Botón Duplicar a otra Vivienda / Local (si el edificio tiene > 1 unidad) */}
          {buildingLocations.length > 1 && (
            <button
              type="button"
              onClick={() => setIsCloneModalOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs sm:text-sm font-semibold transition-colors shadow-2xs"
              title="Duplicar partidas de un piso o local a otra vivienda del edificio"
            >
              <Copy className="w-4 h-4 text-primary" />
              <span>
                {estimate.project.buildingStructure?.propertyType === 'commercial_industrial'
                  ? 'Duplicar a otra Dependencia'
                  : 'Duplicar a otra Vivienda / Local'}
              </span>
            </button>
          )}

          {/* Botón Lector de Planos Gemini */}
          <button
            type="button"
            onClick={() => setIsBlueprintModalOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-primary/30 bg-primary/10 hover:bg-primary/20 text-xs sm:text-sm font-semibold text-primary transition-colors shadow-2xs"
            title="Analizar plano o esquema unifilar con IA multimodal de Gemini"
          >
            <Sparkles className="w-4 h-4 text-primary" />
            <span>Analizar Plano (IA)</span>
          </button>

          {/* Botón Maquinaria y Medios Auxiliares */}
          <button
            type="button"
            onClick={() =>
              setMachineryModalState({
                isOpen: true,
                initialChapterId: estimate.chapters[0]?.id ?? null,
              })
            }
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-purple-500/30 bg-purple-500/10 hover:bg-purple-500/20 text-purple-700 dark:text-purple-300 text-xs sm:text-sm font-semibold transition-colors shadow-2xs"
            title="Añadir alquiler de maquinaria, medios auxiliares o contenedores (Equipos / Otros)"
          >
            <Wrench className="w-4 h-4" />
            <span>+ Maquinaria / Medios</span>
          </button>

          {/* Botón Importar Tarifa */}
          <button
            type="button"
            onClick={() => setIsImporterOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs sm:text-sm font-semibold transition-colors shadow-2xs"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-500" />
            <span>Importar Tarifa</span>
          </button>

          {/* Modo Ocultar Importes / Solo Mediciones */}
          <button
            type="button"
            onClick={() => setShowAmounts((prev) => !prev)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs sm:text-sm font-semibold transition-colors shadow-2xs ${
              !showAmounts
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-400 font-bold'
                : 'border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground'
            }`}
            title={
              showAmounts
                ? 'Activar modo toma de datos / piezas en obra (ocultar importes en €)'
                : 'Mostrar importes económicos en €'
            }
          >
            {!showAmounts ? (
              <>
                <EyeOff className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <span>Modo: Solo Mediciones</span>
              </>
            ) : (
              <>
                <Eye className="w-4 h-4" />
                <span>Mostrar Importes (€)</span>
              </>
            )}
          </button>

          {/* Botón Siguiente */}
          <button
            type="button"
            onClick={onNextStep}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs sm:text-sm font-semibold hover:opacity-90 transition-opacity shadow-xs"
          >
            <span>Siguiente: Márgenes</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Alerta de notificación de importación */}
      {importNotification && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-sm flex items-center justify-between animate-in fade-in">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>{importNotification}</span>
          </div>
          <button
            type="button"
            onClick={() => setImportNotification(null)}
            className="text-xs hover:underline font-semibold"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Banner de Modo Solo Mediciones / Ocultar Importes */}
      {!showAmounts && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs sm:text-sm flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <EyeOff className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              <strong>Modo Toma de Datos / Obra activo:</strong> Los importes económicos (€) y márgenes están ocultos para centrar la medición en piezas, metros y unidades.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowAmounts(true)}
            className="text-xs underline font-semibold hover:opacity-80 shrink-0 ml-3"
          >
            Mostrar precios (€)
          </button>
        </div>
      )}

      {/* Resumen Global de Coste Directo */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="p-4 bg-card border border-border rounded-xl shadow-xs">
          <span className="text-xs text-muted-foreground block font-medium mb-1">Capítulos</span>
          <span className="text-2xl font-black font-mono">{estimate.chapters.length}</span>
        </div>
        <div className="p-4 bg-card border border-border rounded-xl shadow-xs">
          <span className="text-xs text-muted-foreground block font-medium mb-1">Partidas Totales</span>
          <span className="text-2xl font-black font-mono">
            {estimate.chapters.reduce((acc, c) => acc + c.items.length, 0)}
          </span>
        </div>
        <div className="p-4 bg-card border border-border rounded-xl shadow-xs">
          <span className="text-xs text-muted-foreground block font-medium mb-1">
            {showAmounts ? 'Coste Directo (CD)' : 'Unidades Totales'}
          </span>
          <span className="text-2xl font-black font-mono text-primary">
            {showAmounts
              ? formatCurrency(estimate.financials.directCost)
              : `${estimate.chapters.reduce((acc, c) => acc + c.items.reduce((s, it) => s + it.quantity, 0), 0)} uds`}
          </span>
        </div>
        <div className="p-4 bg-card border border-border rounded-xl shadow-xs">
          <span className="text-xs text-muted-foreground block font-medium mb-1">
            {showAmounts ? 'PVP Venta Previsto' : 'Modo Medición'}
          </span>
          <span className="text-2xl font-black font-mono">
            {showAmounts ? formatCurrency(estimate.financials.netTaxBase) : 'En Obra'}
          </span>
        </div>
      </div>

      {/* SELECTOR DE VISTA: POR CAPÍTULOS VS POR ESTANCIAS */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div className="inline-flex p-1 rounded-xl bg-muted/50 border border-border">
          <button
            type="button"
            onClick={() => setViewMode('chapters')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              viewMode === 'chapters'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-primary" />
            <span>Ver por Capítulos (Gremio)</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('zones')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              viewMode === 'zones'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Home className="w-3.5 h-3.5 text-primary" />
            <span>Ver por Estancias / Zonas ({itemsByZone.size})</span>
          </button>
        </div>

        {/* Botones para añadir nuevos capítulos rápidos */}
        {viewMode === 'chapters' && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground hidden lg:inline">Añadir capítulo:</span>
            <button
              type="button"
              onClick={() => handleAddChapter('electricidad')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 border border-amber-500/20 text-xs font-semibold transition-colors"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>+ Electricidad</span>
            </button>
            <button
              type="button"
              onClick={() => handleAddChapter('fontaneria')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-400 border border-sky-500/20 text-xs font-semibold transition-colors"
            >
              <Droplet className="w-3.5 h-3.5" />
              <span>+ Fontanería</span>
            </button>
            <button
              type="button"
              onClick={() => handleAddChapter('climatizacion')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 text-xs font-semibold transition-colors"
            >
              <Flame className="w-3.5 h-3.5" />
              <span>+ Climatización</span>
            </button>
          </div>
        )}
      </div>

      {/* VISTA 1: POR CAPÍTULOS (ESTRUCTURA DE GREMIO) */}
      {viewMode === 'chapters' && (
        <div className="space-y-6">
          {estimate.chapters.length === 0 ? (
            /* Estado Vacío Sin Capítulos (Zero Mock Data) */
            <div className="bg-card border-2 border-dashed border-border rounded-xl p-12 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mx-auto">
                <Layers className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold">Tu presupuesto no contiene capítulos todavía</h3>
                <p className="text-sm text-muted-foreground max-w-md mx-auto mt-1">
                  Comienza añadiendo un capítulo según el oficio o disciplina técnica que vas a presupuestar.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => handleAddChapter('electricidad')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 border border-amber-500/30 text-xs font-semibold transition-colors"
                >
                  <Zap className="w-3.5 h-3.5" />
                  Añadir Capítulo Electricidad (REBT)
                </button>
                <button
                  type="button"
                  onClick={() => handleAddChapter('fontaneria')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-400 border border-sky-500/30 text-xs font-semibold transition-colors"
                >
                  <Droplet className="w-3.5 h-3.5" />
                  Añadir Capítulo Fontanería (CTE)
                </button>
                <button
                  type="button"
                  onClick={() => handleAddChapter('climatizacion')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 text-xs font-semibold transition-colors"
                >
                  <PackagePlus className="w-3.5 h-3.5" />
                  Añadir Capítulo Climatización (RITE)
                </button>
              </div>
            </div>
          ) : (
            /* Lista de Capítulos */
            estimate.chapters.map((chapter) => {
              const isExpanded = expandedChapters[chapter.id] !== false;

              return (
                <div key={chapter.id} className="bg-card border border-border rounded-xl shadow-xs overflow-hidden">
                  {/* CABECERA DE CAPÍTULO TOTALMENTE RESPONSIVE SIN COMPRESIÓN VERTICAL */}
                  <div className="p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-muted/20 border-b border-border">
                    {/* Bloque Izquierdo: Icono, Código, Título y Badge */}
                    <div
                      onClick={() => toggleChapter(chapter.id)}
                      className="flex items-start sm:items-center gap-3 cursor-pointer flex-1 min-w-0"
                    >
                      <button type="button" className="text-muted-foreground hover:text-foreground mt-0.5 sm:mt-0 shrink-0">
                        {isExpanded ? <ChevronDown className="w-5 h-5" /> : <ChevronRight className="w-5 h-5" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm sm:text-base break-normal">
                            {chapter.code} • {chapter.name}
                          </span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full uppercase tracking-wider font-bold bg-primary/10 text-primary border border-primary/20 shrink-0">
                            {chapter.discipline}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {chapter.items.length} {chapter.items.length === 1 ? 'partida' : 'partidas'}
                          {showAmounts ? (
                            <>
                              {' '}• Subtotal CD:{' '}
                              <span className="font-semibold text-foreground font-mono">
                                {formatCurrency(chapter.subtotalCost)}
                              </span>
                            </>
                          ) : (
                            <>
                              {' '}• Unidades:{' '}
                              <span className="font-semibold text-foreground font-mono">
                                {chapter.items.reduce((s, it) => s + it.quantity, 0)} {chapter.discipline === 'electricidad' ? 'puntos/piezas' : 'uds'}
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                    </div>

                    {/* Barra Derecha de Botones */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-border/40">
                      {/* Botón Directo + Cuadro General (CGMP) para Electricidad */}
                      {chapter.discipline === 'electricidad' && (
                        <button
                          type="button"
                          onClick={() =>
                            setCgmpModalState({
                              isOpen: true,
                              chapterId: chapter.id,
                              chapterCode: chapter.code,
                              nextItemNumber: chapter.items.length + 1,
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 text-xs font-bold transition-colors shadow-2xs"
                          title="Insertar Cuadro General de Mando y Protección (REBT ITC-BT-17)"
                        >
                          <Zap className="w-3.5 h-3.5" />
                          <span>+ Cuadro General (CGMP)</span>
                        </button>
                      )}

                      {/* Botón Configurador de Estancia */}
                      <button
                        type="button"
                        onClick={() =>
                          setRoomConfigModal({
                            isOpen: true,
                            chapterId: chapter.id,
                            chapterDiscipline: chapter.discipline,
                            chapterName: chapter.name,
                            chapterCode: chapter.code,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-primary/30 bg-primary/10 hover:bg-primary/20 text-primary text-xs font-semibold transition-colors shadow-2xs"
                        title="Configurar estancia rápida con mecanismos y cálculos REBT/CTE"
                      >
                        <Home className="w-3.5 h-3.5" />
                        <span>Configurar Estancia</span>
                      </button>

                      {/* Botón Añadir Partida Manual */}
                      <button
                        type="button"
                        onClick={() => handleAddManualItem(chapter.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-medium transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Nueva Partida</span>
                      </button>

                      {/* Menú de Kits Paramétricos */}
                      <div className="relative group">
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-card hover:bg-muted border border-border text-foreground text-xs font-semibold transition-colors"
                        >
                          <Sliders className="w-3.5 h-3.5 text-primary" />
                          <span>Kits Inteligentes</span>
                          <ChevronDown className="w-3 h-3 text-muted-foreground" />
                        </button>

                        {/* Dropdown de Kits */}
                        <div className="absolute right-0 top-full mt-1 w-64 p-2 bg-popover text-popover-foreground border border-border rounded-xl shadow-lg hidden group-hover:block z-20 animate-in fade-in-50">
                          <div className="text-[11px] font-semibold text-muted-foreground uppercase px-2 py-1">
                            Selecciona un Kit Paramétrico
                          </div>
                          {BUILTIN_ASSEMBLIES.map((kit) => (
                            <button
                              key={kit.id}
                              type="button"
                              onClick={() => handleOpenKitModal(chapter.id, kit)}
                              className="w-full text-left p-2 rounded-lg hover:bg-muted text-xs transition-colors block"
                            >
                              <span className="font-semibold block">{kit.name}</span>
                              <span className="text-[11px] text-muted-foreground line-clamp-1">
                                {kit.description}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Botón Eliminar Capítulo */}
                      <button
                        type="button"
                        onClick={() => handleDeleteChapter(chapter.id)}
                        className="p-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg transition-colors"
                        title="Eliminar capítulo"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Lista de Partidas del Capítulo organizada por Estancias / Zonas */}
                  {isExpanded && (
                    <div className="p-4 sm:p-6 space-y-5">
                      {/* BARRA DE HERRAMIENTAS DE ESTANCIAS DENTRO DEL CAPÍTULO */}
                      <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-muted/30 border border-border/80 rounded-xl">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                            <Home className="w-3.5 h-3.5 text-primary" />
                            <span>Estancias del capítulo:</span>
                          </span>
                          {/* Listado de badges rápidos de estancias ya presentes */}
                          {(() => {
                            const distinctZones = Array.from(
                              new Set(chapter.items.map((it) => (it.zone || '').trim()).filter(Boolean))
                            );
                            if (distinctZones.length === 0) {
                              return (
                                <span className="text-[11px] text-muted-foreground italic">
                                  Sin estancias todavía
                                </span>
                              );
                            }
                            return distinctZones.map((z) => (
                              <span
                                key={z}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-card border border-border text-foreground shadow-2xs"
                              >
                                📍 {z}
                              </span>
                            ));
                          })()}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setRoomConfigModal({
                                isOpen: true,
                                chapterId: chapter.id,
                                chapterDiscipline: chapter.discipline,
                                chapterName: chapter.name,
                                chapterCode: chapter.code,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-primary/30 bg-primary/10 hover:bg-primary/20 text-primary text-xs font-semibold transition-colors"
                            title="Añadir otra estancia con asistente paramétrico"
                          >
                            <Home className="w-3.5 h-3.5" />
                            <span>+ Añadir otra Estancia</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAddManualItem(chapter.id, '')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-medium transition-colors"
                            title="Añadir partida general no asignada a una estancia específica"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>+ Partida General</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setMachineryModalState({
                                isOpen: true,
                                initialChapterId: chapter.id,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-purple-500/30 bg-purple-500/10 hover:bg-purple-500/20 text-purple-700 dark:text-purple-300 text-xs font-semibold transition-colors"
                            title="Añadir maquinaria o medio auxiliar a este capítulo"
                          >
                            <Wrench className="w-3.5 h-3.5" />
                            <span>+ Maquinaria / Medios</span>
                          </button>
                        </div>
                      </div>

                      {chapter.items.length === 0 ? (
                        <div className="p-8 border border-dashed border-border rounded-xl text-center space-y-2">
                          <p className="text-xs text-muted-foreground">
                            Capítulo vacío sin partidas todavía.
                          </p>
                          <div className="flex justify-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                setRoomConfigModal({
                                  isOpen: true,
                                  chapterId: chapter.id,
                                  chapterDiscipline: chapter.discipline,
                                  chapterName: chapter.name,
                                  chapterCode: chapter.code,
                                })
                              }
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold"
                            >
                              <Home className="w-3.5 h-3.5" />
                              Configurar Primera Estancia
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAddManualItem(chapter.id, '')}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Partida Manual
                            </button>
                          </div>
                        </div>
                      ) : (
                        /* AGRUPACIÓN POR ESTANCIA DENTRO DEL CAPÍTULO */
                        (() => {
                          const groupedInChapter = new Map<string, LineItem[]>();
                          for (const it of chapter.items) {
                            const zKey = (it.zone || '').trim() || 'General / Cuadro de Mando';
                            if (!groupedInChapter.has(zKey)) {
                              groupedInChapter.set(zKey, []);
                            }
                            groupedInChapter.get(zKey)!.push(it);
                          }

                          return Array.from(groupedInChapter.entries()).map(([roomName, roomItems]) => {
                            const roomSubtotalCost = roomItems.reduce((acc, it) => acc + it.totalCost, 0);
                            const roomUnits = roomItems.reduce((acc, it) => acc + it.quantity, 0);
                            const firstLocation = roomItems.find((it) => it.locationPath)?.locationPath;

                            return (
                              <div
                                key={roomName}
                                className="border border-border/80 rounded-xl bg-card/60 overflow-hidden shadow-2xs"
                              >
                                {/* Cabecera de la Estancia dentro del Capítulo */}
                                <div className="px-4 py-2.5 bg-muted/40 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-bold text-xs sm:text-sm text-foreground flex items-center gap-1.5">
                                      <Home className="w-3.5 h-3.5 text-primary" />
                                      <span>{roomName}</span>
                                    </span>
                                    {firstLocation && (
                                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-muted border border-border text-muted-foreground font-medium">
                                        📍 {firstLocation}
                                      </span>
                                    )}
                                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/10 text-primary font-semibold">
                                      {roomItems.length} {roomItems.length === 1 ? 'partida' : 'partidas'}
                                    </span>
                                  </div>

                                  <div className="flex items-center justify-between sm:justify-end gap-3">
                                    <div className="text-right text-xs">
                                      {showAmounts ? (
                                        <span className="font-mono font-bold text-primary">
                                          {formatCurrency(roomSubtotalCost)}
                                        </span>
                                      ) : (
                                        <span className="font-mono text-muted-foreground font-semibold">
                                          {roomUnits} {chapter.discipline === 'electricidad' ? 'piezas' : 'uds'}
                                        </span>
                                      )}
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => handleAddManualItem(chapter.id, roomName === 'General / Cuadro de Mando' ? '' : roomName)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-card hover:bg-muted border border-border text-[11px] font-semibold transition-colors shadow-2xs"
                                      title={`Añadir partida dentro de ${roomName}`}
                                    >
                                      <Plus className="w-3 h-3 text-primary" />
                                      <span>+ Partida en {roomName === 'General / Cuadro de Mando' ? 'General' : roomName}</span>
                                    </button>
                                  </div>
                                </div>

                                {/* Partidas dentro de esta estancia */}
                                <div className="p-3 sm:p-4 space-y-3">
                                  {roomItems.map((item) => (
                                    <div
                                      key={item.id}
                                      className="bg-card border border-border rounded-lg p-3 sm:p-3.5 space-y-2.5 hover:border-primary/40 transition-colors shadow-2xs"
                                    >
                                      {/* Fila Principal de Partida */}
                                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                        <div className="flex-1 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                                          {/* Código, Nombre y Dictado de Voz */}
                                          <div className="sm:col-span-7 flex items-center gap-2">
                                            <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-muted text-muted-foreground shrink-0">
                                              {item.code}
                                            </span>
                                            <input
                                              type="text"
                                              value={item.name}
                                              onChange={(e) =>
                                                handleUpdateItemField(chapter.id, item.id, 'name', e.target.value)
                                              }
                                              className="w-full font-semibold text-xs sm:text-sm bg-transparent border-b border-transparent hover:border-border focus:border-primary focus:outline-none px-1"
                                            />
                                            <VoiceDictationButton
                                              onTranscript={(text) =>
                                                handleUpdateItemField(
                                                  chapter.id,
                                                  item.id,
                                                  'name',
                                                  `${item.name} ${text}`.trim()
                                                )
                                              }
                                              title="Dictar nombre de partida"
                                            />
                                          </div>

                                          {/* Cantidad normalizada con step="any" */}
                                          <div className="sm:col-span-2 flex items-center gap-1.5">
                                            <label className="text-xs text-muted-foreground">Cant:</label>
                                            <input
                                              type="number"
                                              min="0"
                                              step="any"
                                              value={item.quantity}
                                              onChange={(e) => {
                                                const raw = e.target.value.replace(',', '.');
                                                const parsed = parseFloat(raw);
                                                handleUpdateItemField(
                                                  chapter.id,
                                                  item.id,
                                                  'quantity',
                                                  isNaN(parsed) ? 0 : parsed
                                                );
                                              }}
                                              className="w-20 px-2 py-1 text-xs rounded border border-border bg-background text-right font-mono"
                                            />
                                            <span className="text-xs text-muted-foreground font-mono">{item.unit}</span>
                                          </div>

                                          {/* Precios o Modo Solo Mediciones */}
                                          <div className="sm:col-span-3 text-right">
                                            {showAmounts ? (
                                              <>
                                                <div className="text-xs text-muted-foreground">
                                                  CD:{' '}
                                                  <span className="font-mono font-medium">
                                                    {formatCurrency(item.unitCost)}
                                                  </span>
                                                </div>
                                                <div className="text-sm font-bold text-primary font-mono">
                                                  {formatCurrency(item.totalCost)}
                                                </div>
                                              </>
                                            ) : (
                                              <div className="text-right">
                                                <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-muted text-foreground border border-border/80">
                                                  {item.quantity} {item.unit}
                                                </span>
                                              </div>
                                            )}
                                          </div>
                                        </div>

                                        {/* Botones de Acción de Partida */}
                                        <div className="flex items-center gap-1.5 shrink-0 border-t sm:border-t-0 pt-2 sm:pt-0">
                                          {/* Asistente REBT */}
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setNormativaModal({ isOpen: true, mode: 'rebt', targetItemId: item.id })
                                            }
                                            title="Calcular sección según REBT ITC-BT-19"
                                            className="p-1.5 rounded text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 border border-amber-500/20"
                                          >
                                            <Zap className="w-3.5 h-3.5" />
                                          </button>

                                          {/* Asistente CTE */}
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setNormativaModal({ isOpen: true, mode: 'cte', targetItemId: item.id })
                                            }
                                            title="Calcular caudal y diámetro según CTE DB-HS 4"
                                            className="p-1.5 rounded text-sky-600 dark:text-sky-400 hover:bg-sky-500/10 border border-sky-500/20"
                                          >
                                            <Droplet className="w-3.5 h-3.5" />
                                          </button>

                                          {/* Añadir Componente desde Catálogo */}
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setActiveItemForMaterial({ chapterId: chapter.id, itemId: item.id })
                                            }
                                            title="Añadir material desde el catálogo"
                                            className="p-1.5 rounded text-primary hover:bg-primary/10 border border-primary/20"
                                          >
                                            <Search className="w-3.5 h-3.5" />
                                          </button>

                                          {/* Eliminar Partida */}
                                          <button
                                            type="button"
                                            onClick={() => handleDeleteItem(chapter.id, item.id)}
                                            title="Eliminar partida"
                                            className="p-1.5 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      </div>

                                      {/* Segunda Fila: Ubicación Inmueble + Estancia / Zona + Descripción */}
                                      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 pt-1 border-t border-border/50 text-xs">
                                        {/* Selector de Planta / Vivienda en el Inmueble */}
                                        {buildingLocations.length > 1 && (
                                          <div className="flex items-center gap-1 bg-muted/40 px-2 py-0.5 rounded-md border border-border/60 shrink-0">
                                            <MapPin className="w-3 h-3 text-primary" />
                                            <select
                                              value={item.unitId || ''}
                                              onChange={(e) => {
                                                const loc = buildingLocations.find((l) => l.unitId === e.target.value);
                                                if (loc) {
                                                  handleUpdateItemField(chapter.id, item.id, 'unitId', loc.unitId);
                                                  handleUpdateItemField(chapter.id, item.id, 'unitName', loc.unitName);
                                                  handleUpdateItemField(chapter.id, item.id, 'levelId', loc.levelId);
                                                  handleUpdateItemField(chapter.id, item.id, 'levelName', loc.levelName);
                                                  handleUpdateItemField(
                                                    chapter.id,
                                                    item.id,
                                                    'locationPath',
                                                    `${loc.path}${item.zone ? ` › ${item.zone}` : ''}`
                                                  );
                                                } else {
                                                  handleUpdateItemField(chapter.id, item.id, 'unitId', undefined);
                                                  handleUpdateItemField(chapter.id, item.id, 'unitName', undefined);
                                                  handleUpdateItemField(chapter.id, item.id, 'levelId', undefined);
                                                  handleUpdateItemField(chapter.id, item.id, 'levelName', undefined);
                                                  handleUpdateItemField(chapter.id, item.id, 'locationPath', undefined);
                                                }
                                              }}
                                              className="text-[11px] bg-transparent font-medium focus:outline-none max-w-[140px] truncate"
                                              title="Asignar vivienda o planta a la partida"
                                            >
                                              <option value="">(Sin asignar planta)</option>
                                              {buildingLocations.map((loc) => (
                                                <option key={loc.id} value={loc.unitId}>
                                                  📍 {loc.path}
                                                </option>
                                              ))}
                                            </select>
                                          </div>
                                        )}

                                        {/* Campo de Estancia / Zona */}
                                        <div className="flex items-center gap-1 bg-muted/30 px-2 py-0.5 rounded-md border border-border/60 shrink-0">
                                          <span className="text-[10px] text-muted-foreground font-semibold">📍</span>
                                          <input
                                            type="text"
                                            placeholder="Estancia (ej. Salón)..."
                                            value={item.zone || ''}
                                            onChange={(e) =>
                                              handleUpdateItemField(chapter.id, item.id, 'zone', e.target.value)
                                            }
                                            className="w-28 text-[11px] bg-transparent focus:outline-none font-medium"
                                          />
                                          <VoiceDictationButton
                                            onTranscript={(text) =>
                                              handleUpdateItemField(chapter.id, item.id, 'zone', text)
                                            }
                                            title="Dictar nombre de estancia"
                                          />
                                        </div>

                                        {/* Referencia normativa badge */}
                                        {item.normativeReference && (
                                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 font-mono">
                                            {item.normativeReference}
                                          </span>
                                        )}

                                        {/* Descripción de la partida */}
                                        <div className="flex-1 flex items-center gap-1 w-full">
                                          <input
                                            type="text"
                                            placeholder="Descripción técnica de la partida..."
                                            value={item.description}
                                            onChange={(e) =>
                                              handleUpdateItemField(chapter.id, item.id, 'description', e.target.value)
                                            }
                                            className="w-full text-xs text-muted-foreground bg-transparent border-b border-transparent hover:border-border focus:border-primary focus:outline-none px-1"
                                          />
                                          <VoiceDictationButton
                                            onTranscript={(text) =>
                                              handleUpdateItemField(
                                                chapter.id,
                                                item.id,
                                                'description',
                                                `${item.description} ${text}`.trim()
                                              )
                                            }
                                            title="Dictar descripción técnica"
                                          />
                                        </div>
                                      </div>

                                      {/* Desglose de Componentes (Descompuesto) */}
                                      {item.components.length > 0 && (
                                        <div className="pt-2 pl-4 border-l-2 border-primary/20 space-y-1.5">
                                          <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block">
                                            Descompuesto Unitario ({item.components.length} componentes):
                                          </span>
                                          {item.components.map((comp) => (
                                            <div
                                              key={comp.id}
                                              className="flex items-center justify-between text-xs py-1 border-b border-border/40 last:border-none"
                                            >
                                              <div className="flex items-center gap-2 truncate">
                                                <span
                                                  className={`text-[9px] px-1.5 py-0.2 rounded uppercase font-semibold ${
                                                    comp.kind === 'material'
                                                      ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
                                                      : comp.kind === 'labor'
                                                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                                      : 'bg-purple-500/10 text-purple-600 dark:text-purple-400'
                                                  }`}
                                                >
                                                  {comp.kind}
                                                </span>
                                                <span className="truncate">{comp.resourceName}</span>
                                              </div>
                                              <div className="flex items-center gap-3 shrink-0 font-mono text-[11px]">
                                                {showAmounts ? (
                                                  <>
                                                    <span className="text-muted-foreground">
                                                      {comp.yieldQuantity} {comp.unit} × {formatCurrency(comp.unitCost)}
                                                    </span>
                                                    <span className="font-semibold">{formatCurrency(comp.totalCost)}</span>
                                                  </>
                                                ) : (
                                                  <span className="text-muted-foreground">
                                                    {comp.yieldQuantity} {comp.unit}
                                                  </span>
                                                )}
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    handleDeleteComponent(chapter.id, item.id, comp.id)
                                                  }
                                                  className="text-muted-foreground hover:text-destructive p-0.5"
                                                  title="Eliminar componente"
                                                >
                                                  <Trash2 className="w-3 h-3" />
                                                </button>
                                              </div>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            );
                          });
                        })()
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* VISTA 2: AGRUPADA POR ESTANCIAS / ZONAS Y UBICACIONES */}
      {viewMode === 'zones' && (
        <div className="space-y-6">
          {itemsByZone.size === 0 ? (
            <div className="bg-card border-2 border-dashed border-border rounded-xl p-12 text-center space-y-3">
              <Home className="w-10 h-10 text-primary mx-auto" />
              <h3 className="text-base font-bold">No hay estancias registradas en las partidas</h3>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Asigna el campo "Estancia" o la ubicación en las partidas, o utiliza el botón "Configurar Estancia" dentro de un capítulo para agrupar automáticamente los elementos por habitación o local.
              </p>
            </div>
          ) : (
            Array.from(itemsByZone.entries()).map(([zoneName, zoneItems]) => {
              const isZoneExpanded = expandedZones[zoneName] !== false;
              const zoneTotalCost = zoneItems.reduce((acc, it) => acc + it.item.totalCost, 0);

              return (
                <div key={zoneName} className="bg-card border border-border rounded-xl shadow-xs overflow-hidden">
                  {/* Cabecera de la Estancia / Ubicación */}
                  <div
                    onClick={() => toggleZone(zoneName)}
                    className="p-4 bg-muted/20 border-b border-border flex items-center justify-between gap-3 cursor-pointer hover:bg-muted/30 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <button type="button" className="text-muted-foreground">
                        {isZoneExpanded ? (
                          <ChevronDown className="w-5 h-5" />
                        ) : (
                          <ChevronRight className="w-5 h-5" />
                        )}
                      </button>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-base text-foreground">📍 {zoneName}</span>
                          <span className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary font-semibold">
                            {zoneItems.length} {zoneItems.length === 1 ? 'partida' : 'partidas'}
                          </span>
                        </div>
                        <span className="text-xs text-muted-foreground">
                          Gremio(s):{' '}
                          {Array.from(new Set(zoneItems.map((i) => i.item.discipline))).join(', ')}
                        </span>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="text-xs text-muted-foreground block">
                        {showAmounts ? 'Coste Directo Estancia' : 'Total Piezas/Uds'}
                      </span>
                      <span className="text-base font-bold font-mono text-primary">
                        {showAmounts
                          ? formatCurrency(zoneTotalCost)
                          : `${zoneItems.reduce((acc, it) => acc + it.item.quantity, 0)} uds`}
                      </span>
                    </div>
                  </div>

                  {/* Lista de Partidas en esta Estancia */}
                  {isZoneExpanded && (
                    <div className="p-4 space-y-3">
                      {zoneItems.map(({ item, chapterId, chapterName }) => (
                        <div
                          key={item.id}
                          className="p-3 rounded-lg border border-border bg-card flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
                        >
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-semibold px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                                {item.code}
                              </span>
                              <span className="font-semibold text-xs text-foreground">{item.name}</span>
                              <span className="text-[10px] px-2 py-0.5 rounded-full uppercase font-bold bg-primary/10 text-primary">
                                {item.discipline}
                              </span>
                              <span className="text-[10px] text-muted-foreground">({chapterName})</span>
                            </div>
                            {item.description && (
                              <p className="text-xs text-muted-foreground line-clamp-1">{item.description}</p>
                            )}
                          </div>

                          <div className="flex items-center gap-4 shrink-0 font-mono text-xs">
                            {showAmounts ? (
                              <div className="text-right">
                                <span className="text-muted-foreground block text-[11px]">
                                  {item.quantity} {item.unit} × {formatCurrency(item.unitCost)}
                                </span>
                                <span className="font-bold text-primary">{formatCurrency(item.totalCost)}</span>
                              </div>
                            ) : (
                              <div className="text-right">
                                <span className="text-xs font-bold px-2 py-0.5 rounded bg-muted text-foreground border border-border/80">
                                  {item.quantity} {item.unit}
                                </span>
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteItem(chapterId, item.id)}
                              className="text-muted-foreground hover:text-destructive p-1 rounded hover:bg-destructive/10"
                              title="Eliminar partida"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Botones de Navegación Inferiores */}
      <div className="flex items-center justify-between pt-4 border-t border-border">
        <button
          type="button"
          onClick={onPrevStep}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs sm:text-sm font-semibold transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Volver a Paso 1: Datos de Obra</span>
        </button>

        <button
          type="button"
          onClick={onNextStep}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-xs sm:text-sm font-bold hover:opacity-90 transition-opacity shadow-xs"
        >
          <span>Continuar a Paso 3: Márgenes e IVA</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* MODAL CONFIGURADOR RÁPIDO DE ESTANCIA / LOCAL */}
      {roomConfigModal && (
        <RoomConfiguratorModal
          isOpen={roomConfigModal.isOpen}
          onClose={() => setRoomConfigModal(null)}
          chapterId={roomConfigModal.chapterId}
          chapterDiscipline={roomConfigModal.chapterDiscipline}
          chapterName={roomConfigModal.chapterName}
          chapterCode={roomConfigModal.chapterCode}
          locations={buildingLocations}
          onAddItems={handleAddRoomConfiguredItems}
        />
      )}

      {/* MODAL DUPLICAR PARTIDAS A OTRA VIVIENDA / UNIDAD */}
      {isCloneModalOpen && (
        <CloneUnitsModal
          isOpen={isCloneModalOpen}
          onClose={() => setIsCloneModalOpen(false)}
          chapters={estimate.chapters}
          locations={buildingLocations}
          onCloneSuccess={(clonedByChap) => {
            let totalCount = 0;
            const updatedChapters = estimate.chapters.map((chap) => {
              const toAdd = clonedByChap[chap.id];
              if (toAdd && toAdd.length > 0) {
                totalCount += toAdd.length;
                return {
                  ...chap,
                  items: [...chap.items, ...toAdd],
                };
              }
              return chap;
            });
            onUpdateEstimate(() => recalculateEstimate(updatedChapters));
            setImportNotification(`¡Éxito! Se han duplicado ${totalCount} partidas a la nueva vivienda/unidad.`);
          }}
        />
      )}

      {/* MODAL ANALIZADOR DE PLANOS Y ESQUEMAS CON GEMINI */}
      <PlanBlueprintAnalyzerModal
        isOpen={isBlueprintModalOpen}
        onClose={() => setIsBlueprintModalOpen(false)}
        chapters={estimate.chapters}
        onImportItems={handleImportBlueprintItems}
      />

      {/* MODAL KITS PARAMÉTRICOS */}
      {selectedAssembly && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-xs">
          <div className="relative w-full max-w-lg bg-card border border-border rounded-xl shadow-xl p-6 space-y-5 animate-in fade-in zoom-in-95">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold">{selectedAssembly.name}</h3>
                <p className="text-xs text-muted-foreground mt-0.5">{selectedAssembly.description}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAssembly(null)}
                className="p-1 rounded text-muted-foreground hover:text-foreground"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold">Cantidad de Kits a instalar:</label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={assemblyQuantity}
                  onChange={(e) => setAssemblyQuantity(parseFloat(e.target.value) || 1)}
                  className="w-20 px-2 py-1 text-xs rounded border border-border bg-background text-right font-mono"
                />
              </div>

              {selectedAssembly.parameters.map((param) => (
                <div key={param.key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">{param.label}:</span>
                    <span className="font-mono text-muted-foreground">
                      {assemblyParams[param.key]} {param.unit}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={param.min ?? 1}
                    max={param.max ?? 50}
                    value={assemblyParams[param.key] ?? param.defaultValue}
                    onChange={(e) =>
                      setAssemblyParams((prev) => ({
                        ...prev,
                        [param.key]: parseFloat(e.target.value),
                      }))
                    }
                    className="w-full accent-primary cursor-pointer"
                  />
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => setSelectedAssembly(null)}
                className="px-4 py-2 rounded-lg border border-border text-xs font-semibold hover:bg-muted"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmInsertKit}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 shadow-xs"
              >
                Insertar Kit Paramétrico
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL BÚSQUEDA DE MATERIALES EN CATÁLOGO LOCAL */}
      {activeItemForMaterial && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-xs">
          <div className="relative w-full max-w-lg bg-card border border-border rounded-xl shadow-xl p-6 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold">Catálogo de Materiales y Tarifas</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Busca e incorpora un material de tu catálogo a la partida
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveItemForMaterial(null)}
                className="p-1 rounded text-muted-foreground hover:text-foreground"
              >
                ✕
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-muted-foreground" />
              <input
                type="text"
                placeholder="Buscar por nombre, código o fabricante..."
                value={catalogSearchTerm}
                onChange={(e) => setCatalogSearchTerm(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>

            <div className="max-h-60 overflow-y-auto divide-y divide-border border border-border rounded-lg">
              {catalogResults.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-4">
                  No se encontraron materiales. Puedes importar una tarifa desde el botón superior.
                </p>
              ) : (
                catalogResults.map((mat) => (
                  <button
                    key={mat.id}
                    type="button"
                    onClick={() => handleAddMaterialToItem(mat)}
                    className="w-full p-2 text-left hover:bg-muted rounded text-xs flex items-center justify-between"
                  >
                    <div>
                      <span className="font-semibold block">{mat.name}</span>
                      <span className="text-[10px] text-muted-foreground">
                        {mat.code} • {('brand' in mat && mat.brand) || 'Genérico'}
                      </span>
                    </div>
                    <span className="font-mono font-bold text-primary">
                      {formatCurrency(mat.costPrice)}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL IMPORTADOR DE TARIFAS CSV/EXCEL */}
      <TariffImporterModal
        isOpen={isImporterOpen}
        onClose={() => setIsImporterOpen(false)}
        onImportSuccess={(count) => {
          setImportNotification(
            `¡Éxito! Se han incorporado ${count} artículos a tu catálogo local de tarifas.`
          );
          materialRepo.listAll().then((all) => setCatalogResults(all.slice(0, 10)));
        }}
      />

      {/* MODAL ASISTENTES NORMATIVOS (REBT / CTE) */}
      {normativaModal && (
        <NormativaAssistantsModal
          isOpen={normativaModal.isOpen}
          mode={normativaModal.mode}
          onClose={() => setNormativaModal(null)}
          onApplyRebt={handleApplyRebtToItem}
          onApplyCte={handleApplyCteToItem}
        />
      )}

      {/* MODAL MAQUINARIA Y MEDIOS AUXILIARES */}
      <MachineryMeansModal
        isOpen={machineryModalState.isOpen}
        onClose={() =>
          setMachineryModalState({ isOpen: false, initialChapterId: null })
        }
        chapters={estimate.chapters}
        initialChapterId={machineryModalState.initialChapterId}
        onInsertMachinery={handleInsertMachineryItem}
      />

      {/* MODAL SELECTOR CUADRO GENERAL CGMP */}
      {cgmpModalState && (
        <CgmpSelectorModal
          isOpen={cgmpModalState.isOpen}
          onClose={() => setCgmpModalState(null)}
          chapterCode={cgmpModalState.chapterCode}
          nextItemNumber={cgmpModalState.nextItemNumber}
          locations={buildingLocations}
          onInsertCgmp={(item) =>
            handleInsertCgmpItem(cgmpModalState.chapterId, item)
          }
        />
      )}
    </div>
  );
}
