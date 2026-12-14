import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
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
  Box,
} from 'lucide-react';
import type {
  Estimate,
  Chapter,
  LineItem,
  Discipline,
  BreakdownComponent,
  EconomicResource,
  ParametricAssembly,
  MeasurementWorkspaceMode,
} from '../../types/domain';
import type { FloorplanProject } from '../../features/floorplan-sandbox/types/floorplan';
import { formatCurrency } from '../../lib/math/money';
import { recalculateEstimateFinancials } from '../../lib/math/pricing-ladder';
import {
  appendChapterToEstimate,
  DEFAULT_CHAPTER_NAMES,
} from '../../lib/chapters/chapter-helpers';
import {
  BUILTIN_ASSEMBLIES,
  expandParametricAssembly,
} from '../../lib/math/assembly-expansion';
import {
  applyAdminCostsToLineItems,
  toggleEstimateLaborOnlyMode,
} from '../../lib/catalog/base-catalog';
import { LocalMaterialRepository } from '../../services/storage/local-repository';
import {
  LocalAdminSettingsService,
  type AdminSettings,
} from '../../services/storage/admin-settings';
import { getBuildingLocations } from '../../lib/configurator/building-structure';
import {
  hasStandaloneSandboxDraft,
  loadStandaloneSandboxDraft,
  syncBuildingLevelsToFloorplan,
} from '../../lib/integrations/floorplan-level-sync';
import {
  syncFloorplanToEstimate,
  type FloorplanSyncMode,
} from '../../lib/integrations/floorplan-to-estimate-bridge';
import { TariffImporterModal } from '../modals/TariffImporterModal';
import {
  ImportMeasurementDocModal,
  type ImportMeasurementApplyPayload,
} from '../modals/ImportMeasurementDocModal';
import { NormativaAssistantsModal, type NormativaMode } from '../modals/NormativaAssistantsModal';
import { RoomConfiguratorModal } from '../modals/RoomConfiguratorModal';
import { PlanBlueprintAnalyzerModal } from '../modals/PlanBlueprintAnalyzerModal';
import { CloneUnitsModal } from '../modals/CloneUnitsModal';
import { MachineryMeansModal } from '../modals/MachineryMeansModal';
import { CgmpSelectorModal } from '../modals/CgmpSelectorModal';
import { FloorplanErrorBoundary } from '../common/FloorplanErrorBoundary';
import { VoiceDictationButton } from '../common/VoiceDictationButton';

const FloorplanSandboxApp = lazy(
  () => import('../../features/floorplan-sandbox/FloorplanSandboxApp')
);

interface Step2Props {
  estimate: Estimate;
  onUpdateEstimate: (updater: (prev: Estimate) => Estimate) => void;
  onNextStep: () => void;
  onPrevStep: () => void;
  adminSettingsRefreshKey?: number;
}

const materialRepo = new LocalMaterialRepository();
const adminSettingsService = new LocalAdminSettingsService();

export function Step2ScopeWorksheet({
  estimate,
  onUpdateEstimate,
  onNextStep,
  onPrevStep,
  adminSettingsRefreshKey = 0,
}: Step2Props) {
  // UI states
  const [viewMode, setViewMode] = useState<'chapters' | 'zones'>('chapters');
  const [showAmounts, setShowAmounts] = useState(true);
  const [expandedChapters, setExpandedChapters] = useState<Record<string, boolean>>({});
  const [expandedZones, setExpandedZones] = useState<Record<string, boolean>>({});
  const [isImporterOpen, setIsImporterOpen] = useState(false);
  const [isMeasurementModalOpen, setIsMeasurementModalOpen] = useState(false);
  const [customChapterModalOpen, setCustomChapterModalOpen] = useState(false);
  const [customChapterName, setCustomChapterName] = useState('');
  const [customChapterDiscipline, setCustomChapterDiscipline] =
    useState<Discipline>('general');
  const [openKitMenuChapterId, setOpenKitMenuChapterId] = useState<string | null>(null);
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
  const [floorplanSyncNotice, setFloorplanSyncNotice] = useState<string | null>(null);
  const [adminSettings, setAdminSettings] = useState<AdminSettings | undefined>(undefined);
  const [standaloneDraftAvailable, setStandaloneDraftAvailable] = useState(false);
  const [isFloorplanMaximized, setIsFloorplanMaximized] = useState(false);

  const activeWorkspaceMode: MeasurementWorkspaceMode =
    estimate.activeMeasurementMode ?? 'modeA';

  useEffect(() => {
    let active = true;
    adminSettingsService
      .getAdminSettings()
      .then((settings) => {
        if (active) setAdminSettings(settings);
      })
      .catch(() => {
        // noop
      });
    return () => {
      active = false;
    };
  }, [adminSettingsRefreshKey]);

  useEffect(() => {
    let active = true;
    hasStandaloneSandboxDraft()
      .then((hasDraft) => {
        if (active) setStandaloneDraftAvailable(hasDraft);
      })
      .catch(() => {
        // noop
      });
    return () => {
      active = false;
    };
  }, []);

  const ensureSyncedFloorplanProject = useMemo(
    () => syncBuildingLevelsToFloorplan(estimate, estimate.floorplanProject),
    [estimate]
  );

  useEffect(() => {
    if (activeWorkspaceMode !== 'modeB') return;
    if (estimate.floorplanProject === ensureSyncedFloorplanProject) return;
    onUpdateEstimate((prev) => ({
      ...prev,
      floorplanProject: syncBuildingLevelsToFloorplan(prev, prev.floorplanProject),
    }));
  }, [
    activeWorkspaceMode,
    ensureSyncedFloorplanProject,
    estimate.floorplanProject,
    onUpdateEstimate,
  ]);

  const handleSwitchWorkspaceMode = useCallback(
    (nextMode: MeasurementWorkspaceMode) => {
      if (nextMode === 'modeB') {
        onUpdateEstimate((prev) => ({
          ...prev,
          activeMeasurementMode: 'modeB',
          floorplanProject: syncBuildingLevelsToFloorplan(prev, prev.floorplanProject),
        }));
      } else {
        setIsFloorplanMaximized(false);
        onUpdateEstimate((prev) => ({
          ...prev,
          activeMeasurementMode: 'modeA',
        }));
      }
    },
    [onUpdateEstimate]
  );

  const handleFloorplanProjectChange = useCallback(
    (nextProject: FloorplanProject) => {
      onUpdateEstimate((prev) => ({
        ...prev,
        floorplanProject: nextProject,
      }));
    },
    [onUpdateEstimate]
  );

  const handleImportStandaloneDraft = useCallback(async () => {
    const draft = await loadStandaloneSandboxDraft();
    if (!draft) return;
    onUpdateEstimate((prev) => ({
      ...prev,
      floorplanProject: syncBuildingLevelsToFloorplan(prev, {
        ...draft,
        name: prev.project.title?.trim() || draft.name,
      }),
    }));
    setFloorplanSyncNotice(
      `Borrador del Sandbox local importado (${draft.rooms.length} estancias, ${draft.mepElements.length} elementos MEP). Pulsa "Volcar al Presupuesto" para generar las partidas.`
    );
  }, [onUpdateEstimate]);

  const handleSyncFloorplanToEstimate = useCallback(
    (
      projectToSync: FloorplanProject,
      mode: FloorplanSyncMode,
      openModeAAfterSync = false
    ) => {
      const syncPreview = syncFloorplanToEstimate(estimate, projectToSync, {
        mode,
        adminContext: adminSettings,
      });

      onUpdateEstimate((prev) => {
        const res = syncFloorplanToEstimate(prev, projectToSync, {
          mode,
          adminContext: adminSettings,
        });
        if (!openModeAAfterSync) {
          return res.estimate;
        }
        return {
          ...res.estimate,
          activeMeasurementMode: 'modeA',
        };
      });

      if (openModeAAfterSync) {
        setIsFloorplanMaximized(false);
        setViewMode('chapters');
        const touchedChapterIds = syncPreview.estimate.chapters.map((c) => c.id);
        if (touchedChapterIds.length > 0) {
          const expandAll: Record<string, boolean> = {};
          for (const cid of touchedChapterIds) {
            expandAll[cid] = true;
          }
          setExpandedChapters((prev) => ({ ...prev, ...expandAll }));
        }
      }

      setFloorplanSyncNotice(
        `Sincronización completada: ${syncPreview.summary.itemsGenerated} partida(s) en ${syncPreview.summary.roomsTouched} estancia(s) reales sobre ${syncPreview.summary.totalAreaM2} m² (${
          syncPreview.summary.replacedFloorplanItems > 0
            ? `${syncPreview.summary.replacedFloorplanItems} partidas del plano actualizadas`
            : 'tarifas Admin aplicadas'
        }).`
      );
    },
    [adminSettings, estimate, onUpdateEstimate]
  );

  const handleToggleBudgetLaborOnly = useCallback(
    (nextLaborOnly: boolean) => {
      onUpdateEstimate((prev) =>
        toggleEstimateLaborOnlyMode(prev, nextLaborOnly, adminSettings ?? {})
      );
      setImportNotification(
        nextLaborOnly
          ? 'Modalidad cambiada a Solo Mano de Obra: materiales fijados a 0 € y tarifas €/h de Solo Mano de Obra aplicadas desde Admin.'
          : 'Modalidad cambiada a Obra Completa (Mat. + MO): precios de material y tarifas €/h de Obra + Materiales aplicados desde Admin.'
      );
    },
    [adminSettings, onUpdateEstimate]
  );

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

  // Toggle chapter accordion (chapters default to expanded when state is undefined)
  const toggleChapter = (chapterId: string) => {
    setExpandedChapters((prev) => ({
      ...prev,
      [chapterId]: prev[chapterId] === false ? true : false,
    }));
  };

  // Toggle zone accordion
  const toggleZone = (zoneName: string) => {
    setExpandedZones((prev) => ({
      ...prev,
      [zoneName]: prev[zoneName] === undefined ? false : !prev[zoneName],
    }));
  };

  // Add Chapter (functional update avoids stale closures in rapid or initial clicks)
  const handleAddChapter = (discipline: Discipline, customName?: string) => {
    const displayName =
      (customName || '').trim() || DEFAULT_CHAPTER_NAMES[discipline] || 'Nuevo Capítulo';
    onUpdateEstimate(
      (prev) => appendChapterToEstimate(prev, { discipline, customName }).estimate
    );
    setViewMode('chapters');
    setImportNotification(`Capítulo "${displayName}" añadido correctamente.`);
  };

  const handleConfirmCustomChapter = () => {
    const trimmed = customChapterName.trim();
    if (!trimmed) return;
    handleAddChapter(customChapterDiscipline, trimmed);
    setCustomChapterModalOpen(false);
    setCustomChapterName('');
    setCustomChapterDiscipline('general');
  };

  // Delete Chapter
  const handleDeleteChapter = (chapterId: string) => {
    if (typeof window !== 'undefined' && !window.confirm('¿Seguro que deseas eliminar este capítulo y todas sus partidas?')) {
      return;
    }
    onUpdateEstimate((prev) =>
      recalculateEstimateFinancials({
        ...prev,
        chapters: prev.chapters.filter((c) => c.id !== chapterId),
      })
    );
  };

  // Add Manual Item
  const handleAddManualItem = (chapterId: string, initialZone?: string) => {
    onUpdateEstimate((prev) => {
      const targetChap = prev.chapters.find((c) => c.id === chapterId);
      if (!targetChap) return prev;

      const defaultLoc = buildingLocations[0];
      const itemNum = targetChap.items.length + 1;
      const rand = Math.random().toString(36).slice(2, 6);
      const newItem: LineItem = {
        id: `item-${Date.now()}-${rand}`,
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
        locationPath: initialZone
          ? `${defaultLoc?.path ? `${defaultLoc.path} › ` : ''}${initialZone}`
          : defaultLoc?.path,
        components: [],
      };

      const updatedChapters = prev.chapters.map((c) =>
        c.id === chapterId ? { ...c, items: [...c.items, newItem] } : c
      );
      return recalculateEstimateFinancials({
        ...prev,
        chapters: updatedChapters,
      });
    });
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
    const defaultLoc = buildingLocations[0];
    const targetAssembly = selectedAssembly;
    const targetChapterId = assemblyTargetChapterId;
    const paramsSnapshot = { ...assemblyParams };
    const qtySnapshot = assemblyQuantity;

    onUpdateEstimate((prev) => {
      const targetChap = prev.chapters.find((c) => c.id === targetChapterId);
      if (!targetChap) return prev;

      const itemNum = targetChap.items.length + 1;
      const newItem: LineItem = {
        id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        code: `${targetChap.code}.${itemNum < 10 ? '0' : ''}${itemNum}`,
        name: targetAssembly.name,
        description: `${targetAssembly.description} (Kits con parámetros: ${Object.entries(paramsSnapshot)
          .map(([k, v]) => `${k}=${v}`)
          .join(', ')})`,
        unit: 'ud',
        quantity: qtySnapshot,
        unitCost: expanded.totalUnitCost,
        unitPrice: 0,
        totalCost: 0,
        totalPrice: 0,
        discipline: targetAssembly.discipline,
        zone: '',
        levelId: defaultLoc?.levelId,
        levelName: defaultLoc?.levelName,
        unitId: defaultLoc?.unitId,
        unitName: defaultLoc?.unitName,
        locationPath: defaultLoc?.path,
        components: expanded.components,
        parametricAssemblyId: targetAssembly.id,
      };

      const finalItem = adminSettings
        ? applyAdminCostsToLineItems([newItem], adminSettings, {
            laborOnlyMode: Boolean(prev.financials.laborOnlyMode),
          }).items[0]
        : newItem;

      const updatedChapters = prev.chapters.map((c) =>
        c.id === targetChapterId ? { ...c, items: [...c.items, finalItem] } : c
      );
      return recalculateEstimateFinancials({
        ...prev,
        chapters: updatedChapters,
      });
    });

    setSelectedAssembly(null);
    setAssemblyTargetChapterId(null);
  };

  const handleDeleteItem = (chapterId: string, itemId: string) => {
    onUpdateEstimate((prev) =>
      recalculateEstimateFinancials({
        ...prev,
        chapters: prev.chapters.map((c) =>
          c.id === chapterId ? { ...c, items: c.items.filter((it) => it.id !== itemId) } : c
        ),
      })
    );
  };

  const handleUpdateItemFields = (
    chapterId: string,
    itemId: string,
    patch: Partial<LineItem>
  ) => {
    onUpdateEstimate((prev) =>
      recalculateEstimateFinancials({
        ...prev,
        chapters: prev.chapters.map((c) => {
          if (c.id !== chapterId) return c;
          return {
            ...c,
            items: c.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)),
          };
        }),
      })
    );
  };

  const handleUpdateItemField = (chapterId: string, itemId: string, field: string, value: unknown) => {
    handleUpdateItemFields(chapterId, itemId, { [field]: value } as Partial<LineItem>);
  };

  // Add material from Catalog Search to active line item
  const handleAddMaterialToItem = (resource: EconomicResource) => {
    if (!activeItemForMaterial) return;
    const { chapterId, itemId } = activeItemForMaterial;

    const newComponent: BreakdownComponent = {
      id: `comp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      resourceId: resource.id,
      resourceName: resource.name,
      kind: resource.kind,
      unit: resource.unit,
      yieldQuantity: 1,
      unitCost: resource.costPrice,
      totalCost: resource.costPrice,
    };

    onUpdateEstimate((prev) =>
      recalculateEstimateFinancials({
        ...prev,
        chapters: prev.chapters.map((c) => {
          if (c.id !== chapterId) return c;
          return {
            ...c,
            items: c.items.map((it) =>
              it.id === itemId ? { ...it, components: [...it.components, newComponent] } : it
            ),
          };
        }),
      })
    );
    setActiveItemForMaterial(null);
    setCatalogSearchTerm('');
  };

  // Delete component from breakdown
  const handleDeleteComponent = (chapterId: string, itemId: string, compId: string) => {
    onUpdateEstimate((prev) =>
      recalculateEstimateFinancials({
        ...prev,
        chapters: prev.chapters.map((c) => {
          if (c.id !== chapterId) return c;
          return {
            ...c,
            items: c.items.map((it) =>
              it.id === itemId
                ? { ...it, components: it.components.filter((comp) => comp.id !== compId) }
                : it
            ),
          };
        }),
      })
    );
  };

  // Apply REBT calculation to active line item
  const handleApplyRebtToItem = (data: { sectionMm2: number; descriptionNote: string }) => {
    if (!normativaModal?.targetItemId) return;
    const targetId = normativaModal.targetItemId;

    onUpdateEstimate((prev) =>
      recalculateEstimateFinancials({
        ...prev,
        chapters: prev.chapters.map((c) => ({
          ...c,
          items: c.items.map((it) => {
            if (it.id !== targetId) return it;
            return {
              ...it,
              normativeReference: `REBT ITC-BT-19 (${data.sectionMm2}mm²)`,
              description: `${it.description}\n[Cálculo REBT: ${data.descriptionNote}]`,
            };
          }),
        })),
      })
    );
  };

  // Apply CTE calculation to active line item
  const handleApplyCteToItem = (data: { diameterMm: number; commercialName: string; descriptionNote: string }) => {
    if (!normativaModal?.targetItemId) return;
    const targetId = normativaModal.targetItemId;

    onUpdateEstimate((prev) =>
      recalculateEstimateFinancials({
        ...prev,
        chapters: prev.chapters.map((c) => ({
          ...c,
          items: c.items.map((it) => {
            if (it.id !== targetId) return it;
            return {
              ...it,
              normativeReference: `CTE DB-HS 4 (${data.commercialName})`,
              description: `${it.description}\n[Dimensionado CTE: ${data.descriptionNote}]`,
            };
          }),
        })),
      })
    );
  };

  // Add room items from RoomConfiguratorModal
  const handleAddRoomConfiguredItems = (chapterId: string, items: LineItem[]) => {
    onUpdateEstimate((prev) =>
      recalculateEstimateFinancials({
        ...prev,
        chapters: prev.chapters.map((c) =>
          c.id === chapterId ? { ...c, items: [...c.items, ...items] } : c
        ),
      })
    );
    setImportNotification(`¡Éxito! Se han incorporado ${items.length} partidas para la estancia seleccionada.`);
  };

  // Insert Machinery / Auxiliary Means item (creates general chapter if targetChapterId === null)
  const handleInsertMachineryItem = (targetChapterId: string | null, item: LineItem) => {
    onUpdateEstimate((prev) => {
      let updatedChapters: Chapter[];
      if (targetChapterId) {
        updatedChapters = prev.chapters.map((c) =>
          c.id === targetChapterId ? { ...c, items: [...c.items, item] } : c
        );
      } else {
        const existingGeneral = prev.chapters.find((c) => c.discipline === 'general');
        if (existingGeneral) {
          updatedChapters = prev.chapters.map((c) =>
            c.id === existingGeneral.id ? { ...c, items: [...c.items, item] } : c
          );
        } else {
          const count = prev.chapters.length + 1;
          const newGeneralChapter: Chapter = {
            id: `chap-gen-${Date.now()}`,
            code: `C${count < 10 ? '0' : ''}${count}`,
            name: 'Partidas Generales y Medios Auxiliares',
            discipline: 'general',
            items: [item],
            subtotalCost: 0,
            subtotalPrice: 0,
          };
          updatedChapters = [...prev.chapters, newGeneralChapter];
        }
      }

      return recalculateEstimateFinancials({
        ...prev,
        chapters: updatedChapters,
      });
    });
    setImportNotification(
      `Maquinaria / medio auxiliar "${item.name}" añadido en Equipos / Otros.`
    );
  };

  // Insert CGMP item into electrical chapter
  const handleInsertCgmpItem = (chapterId: string, item: LineItem) => {
    onUpdateEstimate((prev) =>
      recalculateEstimateFinancials({
        ...prev,
        chapters: prev.chapters.map((c) =>
          c.id === chapterId ? { ...c, items: [...c.items, item] } : c
        ),
      })
    );
    setImportNotification(
      `Cuadro General "${item.name}" insertado (REBT ITC-BT-17).`
    );
  };

  // Import items from Blueprint Analyzer
  const handleImportBlueprintItems = (itemsByChapter: Record<string, LineItem[]>) => {
    const totalImported = Object.values(itemsByChapter).reduce(
      (sum, list) => sum + list.length,
      0
    );
    onUpdateEstimate((prev) =>
      recalculateEstimateFinancials({
        ...prev,
        chapters: prev.chapters.map((chap) => {
          const toAdd = itemsByChapter[chap.id];
          return toAdd && toAdd.length > 0
            ? { ...chap, items: [...chap.items, ...toAdd] }
            : chap;
        }),
      })
    );
    setImportNotification(`¡Éxito! Se han importado ${totalImported} partidas técnicas analizadas del plano.`);
  };

  // Import structured measurement chapters (Excel / CSV / PDF) + Labor Only mode
  const handleImportMeasurement = (payload: ImportMeasurementApplyPayload) => {
    onUpdateEstimate((prev) =>
      recalculateEstimateFinancials(
        {
          ...prev,
          chapters: payload.replaceExisting
            ? payload.chapters
            : [...prev.chapters, ...payload.chapters],
        },
        {
          clientSuppliedMaterials: payload.laborOnlyMode
            ? true
            : prev.financials.clientSuppliedMaterials,
          laborOnlyMode: payload.laborOnlyMode,
          vatType: payload.applyIsp0 ? 'isp_0' : prev.financials.vatType,
        }
      )
    );

    const expandedPatch: Record<string, boolean> = {};
    for (const ch of payload.chapters) {
      expandedPatch[ch.id] = true;
    }
    setExpandedChapters((prev) => ({ ...prev, ...expandedPatch }));
    setImportNotification(payload.summaryText);
  };

  return (
    <div
      className={
        activeWorkspaceMode === 'modeB'
          ? 'max-w-7xl mx-auto py-3 sm:py-4 px-3 sm:px-6 space-y-3 sm:space-y-4'
          : 'max-w-7xl mx-auto py-8 px-4 sm:px-6 space-y-8'
      }
    >
      {/* Barra de Acciones Superior (2 niveles responsive sin desbordamiento) */}
      <div
        className={`bg-card text-card-foreground border border-border rounded-xl shadow-xs flex flex-col ${
          activeWorkspaceMode === 'modeB' ? 'p-3 sm:p-4 gap-2.5' : 'p-5 gap-4'
        }`}
      >
        {/* Nivel 1: Título + Acciones principales */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Layers className="w-5 h-5 text-primary shrink-0" />
              <h1
                className={
                  activeWorkspaceMode === 'modeB'
                    ? 'text-base sm:text-lg font-bold truncate'
                    : 'text-lg sm:text-xl font-bold'
                }
              >
                Paso 2: Mediciones y Capítulos (FIEBDC-3)
              </h1>
            </div>
            <p
              className={
                activeWorkspaceMode === 'modeB'
                  ? 'hidden xl:block text-xs sm:text-sm text-muted-foreground mt-0.5'
                  : 'text-xs sm:text-sm text-muted-foreground mt-0.5'
              }
            >
              Estructura por capítulos o estancias, inserta kits paramétricos, importa mediciones o analiza planos con Gemini.
            </p>
          </div>

          {/* Acciones principales a la derecha */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {activeWorkspaceMode === 'modeA' && (
              <button
                type="button"
                onClick={() => setShowAmounts((prev) => !prev)}
                className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors shadow-2xs ${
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
            )}

            <button
              type="button"
              onClick={onNextStep}
              className={`inline-flex items-center gap-2 rounded-lg bg-primary text-primary-foreground text-xs sm:text-sm font-semibold hover:opacity-90 transition-opacity shadow-xs ${
                activeWorkspaceMode === 'modeB' ? 'px-3 py-1.5' : 'px-4 py-2'
              }`}
            >
              <span>Siguiente: Márgenes</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Selector de Modo de Medición (Modo A vs Modo B 2D/3D) + Modalidad Obra/Solo MO */}
        <div
          className={`${
            activeWorkspaceMode === 'modeB' ? 'pt-2.5' : 'pt-3'
          } border-t border-border/70 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 min-w-0`}
        >
          <div className="flex flex-nowrap items-center overflow-x-auto overscroll-x-contain touch-pan-x p-1 rounded-xl bg-muted/50 border border-border gap-1 max-w-full">
            <button
              type="button"
              onClick={() => handleSwitchWorkspaceMode('modeA')}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeWorkspaceMode === 'modeA'
                  ? 'bg-card text-foreground shadow-xs border border-border'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-primary" />
              <span>Modo A · Medición Rápida y Capítulos</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchWorkspaceMode('modeB')}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeWorkspaceMode === 'modeB'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              <span>Modo B · Plano 2D / 3D y Alzados</span>
              {(estimate.floorplanProject?.rooms.length ?? 0) > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                    activeWorkspaceMode === 'modeB'
                      ? 'bg-primary-foreground/20 text-primary-foreground'
                      : 'bg-primary/15 text-primary'
                  }`}
                >
                  {estimate.floorplanProject?.rooms.length} est.
                </span>
              )}
            </button>
          </div>

          <div className="flex flex-nowrap md:flex-wrap items-center overflow-x-auto overscroll-x-contain touch-pan-x gap-2.5 max-w-full">
            {/* Conmutador Completo (Mat. + MO) vs Solo Mano de Obra */}
            <div
              className="shrink-0 inline-flex p-1 rounded-xl bg-muted/50 border border-border gap-1"
              title="Conmuta automáticamente entre precios de material + €/h Obra y 0 € materiales + €/h Solo Mano de Obra"
            >
              <button
                type="button"
                onClick={() => handleToggleBudgetLaborOnly(false)}
                className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                  !estimate.financials.laborOnlyMode
                    ? 'bg-card text-foreground shadow-xs border border-border'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Completo (Mat. + MO)
              </button>
              <button
                type="button"
                onClick={() => handleToggleBudgetLaborOnly(true)}
                className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                  estimate.financials.laborOnlyMode
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Solo Mano de Obra
              </button>
            </div>

            {estimate.floorplanLastSyncedAt && (
              <span className="shrink-0 text-[11px] text-muted-foreground whitespace-nowrap">
                Último volcado plano:{' '}
                <strong className="text-foreground">
                  {new Date(estimate.floorplanLastSyncedAt).toLocaleString('es-ES')}
                </strong>
              </span>
            )}
          </div>
        </div>

        {/* Nivel 2: Herramientas auxiliares limpiamente envueltas (solo en Modo A) */}
        {activeWorkspaceMode === 'modeA' && (
          <div className="pt-3 border-t border-border/70 flex flex-wrap items-center gap-2 min-w-0">
          {/* Botón Importar Medición (Excel / PDF) */}
          <button
            type="button"
            onClick={() => setIsMeasurementModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-800 dark:text-sky-300 text-xs font-semibold transition-colors shadow-2xs"
            title="Importar medición de obra desde Excel, CSV o PDF con horas y modo Solo Mano de Obra"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            <span>Importar Medición (Excel / PDF)</span>
          </button>

          {/* Botón Importar Tarifa */}
          <button
            type="button"
            onClick={() => setIsImporterOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold transition-colors shadow-2xs"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" />
            <span>Importar Tarifa</span>
          </button>

          {/* Botón Lector de Planos Gemini */}
          <button
            type="button"
            onClick={() => setIsBlueprintModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-primary/30 bg-primary/10 hover:bg-primary/20 text-xs font-semibold text-primary transition-colors shadow-2xs"
            title="Analizar plano o esquema unifilar con IA multimodal de Gemini"
          >
            <Sparkles className="w-3.5 h-3.5 text-primary" />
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-purple-500/30 bg-purple-500/10 hover:bg-purple-500/20 text-purple-700 dark:text-purple-300 text-xs font-semibold transition-colors shadow-2xs"
            title="Añadir alquiler de maquinaria, medios auxiliares o contenedores (Equipos / Otros)"
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>+ Maquinaria / Medios</span>
          </button>

          {/* Botón Duplicar a otra Vivienda / Local (si el edificio tiene > 1 unidad) */}
          {buildingLocations.length > 1 && (
            <button
              type="button"
              onClick={() => setIsCloneModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold transition-colors shadow-2xs"
              title="Duplicar partidas de un piso o local a otra vivienda del edificio"
            >
              <Copy className="w-3.5 h-3.5 text-primary" />
              <span>
                {estimate.project.buildingStructure?.propertyType === 'commercial_industrial'
                  ? 'Duplicar a otra Dependencia'
                  : 'Duplicar a otra Vivienda / Local'}
              </span>
            </button>
          )}
          </div>
        )}
      </div>

      {/* Notificación de volcado desde Plano 2D/3D (Modo B) */}
      {floorplanSyncNotice && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs sm:text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>{floorplanSyncNotice}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {activeWorkspaceMode === 'modeB' && (
              <button
                type="button"
                onClick={() => handleSwitchWorkspaceMode('modeA')}
                className="px-3 py-1.5 rounded-lg border border-emerald-600/30 bg-card text-foreground text-xs font-semibold hover:bg-muted"
              >
                Revisar partidas en Modo A
              </button>
            )}
            <button
              type="button"
              onClick={onNextStep}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
            >
              Ir al Paso 3: Márgenes
            </button>
            <button
              type="button"
              onClick={() => setFloorplanSyncNotice(null)}
              className="text-xs hover:underline font-semibold px-1"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* MODO B: EDITOR EMBEBIDO 2D / 3D Y ALZADOS DE REPLANTEO */}
      {activeWorkspaceMode === 'modeB' && (
        <FloorplanErrorBoundary
          contextLabel="el Editor 2D/3D (Modo B)"
          onReset={() => handleSwitchWorkspaceMode('modeB')}
        >
          <Suspense
            fallback={
              <div className="h-[620px] rounded-xl border border-border bg-card flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
                <Box className="w-7 h-7 text-primary animate-pulse" />
                <span>Cargando Editor 2D / Visor 3D Rayos X y Alzados...</span>
              </div>
            }
          >
            <FloorplanSandboxApp
              embedded
              initialProject={ensureSyncedFloorplanProject}
              onProjectChange={handleFloorplanProjectChange}
              onSyncToEstimate={handleSyncFloorplanToEstimate}
              onSwitchToModeA={() => handleSwitchWorkspaceMode('modeA')}
              onProceedToStep3={onNextStep}
              hasStandaloneDraft={standaloneDraftAvailable}
              onImportStandaloneDraft={handleImportStandaloneDraft}
              lastSyncedAt={estimate.floorplanLastSyncedAt}
              isMaximized={isFloorplanMaximized}
              onToggleMaximize={() => setIsFloorplanMaximized((prev) => !prev)}
            />
          </Suspense>
        </FloorplanErrorBoundary>
      )}

      {activeWorkspaceMode === 'modeA' && (
        <>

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
            <button
              type="button"
              onClick={() => {
                setCustomChapterName('');
                setCustomChapterDiscipline('general');
                setCustomChapterModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-card hover:bg-muted text-foreground border border-border text-xs font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5 text-primary" />
              <span>+ Capítulo manual / Otros</span>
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
                <button
                  type="button"
                  onClick={() => {
                    setCustomChapterName('');
                    setCustomChapterDiscipline('general');
                    setCustomChapterModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-card hover:bg-muted text-foreground border border-border text-xs font-semibold transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 text-primary" />
                  + Capítulo manual / Otros
                </button>
              </div>
            </div>
          ) : (
            /* Lista de Capítulos */
            estimate.chapters.map((chapter) => {
              const isExpanded = expandedChapters[chapter.id] !== false;

              return (
                <div key={chapter.id} className="bg-card border border-border rounded-xl shadow-xs">
                  {/* CABECERA DE CAPÍTULO TOTALMENTE RESPONSIVE SIN COMPRESIÓN VERTICAL */}
                  <div className="p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-muted/20 border-b border-border rounded-t-xl">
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
                          onClick={() =>
                            setOpenKitMenuChapterId((curr) =>
                              curr === chapter.id ? null : chapter.id
                            )
                          }
                          aria-expanded={openKitMenuChapterId === chapter.id}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-card hover:bg-muted border border-border text-foreground text-xs font-semibold transition-colors"
                        >
                          <Sliders className="w-3.5 h-3.5 text-primary" />
                          <span>Kits Inteligentes</span>
                          <ChevronDown className="w-3 h-3 text-muted-foreground" />
                        </button>

                        {/* Dropdown de Kits */}
                        <div
                          className={`absolute left-0 md:left-auto md:right-0 top-full mt-1 w-64 p-2 bg-popover text-popover-foreground border border-border rounded-xl shadow-lg z-20 animate-in fade-in-50 ${
                            openKitMenuChapterId === chapter.id
                              ? 'block'
                              : 'hidden group-hover:block'
                          }`}
                        >
                          <div className="text-[11px] font-semibold text-muted-foreground uppercase px-2 py-1">
                            Selecciona un Kit Paramétrico
                          </div>
                          {BUILTIN_ASSEMBLIES.map((kit) => (
                            <button
                              key={kit.id}
                              type="button"
                              onClick={() => {
                                setOpenKitMenuChapterId(null);
                                handleOpenKitModal(chapter.id, kit);
                              }}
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
                                                  handleUpdateItemFields(chapter.id, item.id, {
                                                    unitId: loc.unitId,
                                                    unitName: loc.unitName,
                                                    levelId: loc.levelId,
                                                    levelName: loc.levelName,
                                                    locationPath: `${loc.path}${item.zone ? ` › ${item.zone}` : ''}`,
                                                  });
                                                } else {
                                                  handleUpdateItemFields(chapter.id, item.id, {
                                                    unitId: undefined,
                                                    unitName: undefined,
                                                    levelId: undefined,
                                                    levelName: undefined,
                                                    locationPath: undefined,
                                                  });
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

                                        {item.sourceOrigin === 'floorplan' && (
                                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/25 font-semibold">
                                            Plano 2D/3D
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
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setViewMode('chapters')}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 transition-opacity shadow-xs"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Ir a Capítulos para añadir partidas</span>
                </button>
              </div>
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
                              {item.sourceOrigin === 'floorplan' && (
                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 font-semibold">
                                  Plano 2D/3D
                                </span>
                              )}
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
        </>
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
          laborOnlyMode={Boolean(estimate.financials.laborOnlyMode)}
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
            const totalCount = Object.values(clonedByChap).reduce(
              (sum, list) => sum + list.length,
              0
            );
            onUpdateEstimate((prev) =>
              recalculateEstimateFinancials({
                ...prev,
                chapters: prev.chapters.map((chap) => {
                  const toAdd = clonedByChap[chap.id];
                  return toAdd && toAdd.length > 0
                    ? { ...chap, items: [...chap.items, ...toAdd] }
                    : chap;
                }),
              })
            );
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

      {/* MODAL IMPORTADOR DE DOCUMENTOS DE MEDICIÓN (EXCEL / CSV / PDF) */}
      <ImportMeasurementDocModal
        isOpen={isMeasurementModalOpen}
        onClose={() => setIsMeasurementModalOpen(false)}
        estimate={estimate}
        onApplyImport={handleImportMeasurement}
      />

      {/* MODAL ALTA DE CAPÍTULO MANUAL / PERSONALIZADO */}
      {customChapterModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Crear capítulo personalizado"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-xs"
        >
          <div className="w-full max-w-md bg-card border border-border rounded-xl shadow-xl p-5 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-foreground">
                  Nuevo Capítulo Manual / Personalizado
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Define cualquier capítulo a medida y asígnale un gremio principal.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomChapterModalOpen(false)}
                className="p-1 rounded text-muted-foreground hover:text-foreground"
                aria-label="Cerrar modal de capítulo manual"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="custom-chapter-name"
                  className="text-xs font-semibold text-foreground block"
                >
                  Nombre del capítulo *
                </label>
                <input
                  id="custom-chapter-name"
                  type="text"
                  value={customChapterName}
                  onChange={(e) => setCustomChapterName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && customChapterName.trim()) {
                      handleConfirmCustomChapter();
                    }
                  }}
                  placeholder="ej. Albañilería auxiliar, Gas, Domótica..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  autoFocus
                />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {['Albañilería auxiliar', 'Instalación de Gas', 'Domótica / KNX', 'Preinstalación Clima'].map(
                    (preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setCustomChapterName(preset)}
                        className="px-2 py-0.5 rounded-md border border-border bg-muted/40 hover:bg-muted text-[11px] text-muted-foreground hover:text-foreground"
                      >
                        {preset}
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="custom-chapter-discipline"
                  className="text-xs font-semibold text-foreground block"
                >
                  Disciplina / Gremio
                </label>
                <select
                  id="custom-chapter-discipline"
                  value={customChapterDiscipline}
                  onChange={(e) => setCustomChapterDiscipline(e.target.value as Discipline)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="general">General / Otros Trabajos</option>
                  <option value="electricidad">Electricidad (REBT)</option>
                  <option value="fontaneria">Fontanería y Saneamiento (CTE)</option>
                  <option value="climatizacion">Climatización / Calefacción (RITE)</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => setCustomChapterModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-border text-xs font-semibold hover:bg-muted"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!customChapterName.trim()}
                onClick={handleConfirmCustomChapter}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 disabled:opacity-50 shadow-xs"
              >
                Crear Capítulo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
