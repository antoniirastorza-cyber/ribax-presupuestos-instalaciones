import { useState, useMemo, useEffect } from 'react';
import {
  X,
  Home,
  Building2,
  Factory,
  Zap,
  Droplet,
  Flame,
  Plus,
  Minus,
  CheckCircle2,
  Sliders,
  ShieldAlert,
  Sparkles,
  MapPin,
  Ruler,
  Info,
  Lightbulb,
  Box,
} from 'lucide-react';
import type { Discipline, LineItem, MechanismGama } from '../../types/domain';
import {
  ROOM_PRESETS,
  type RoomProfile,
  type RoomPreset,
  type WiringMode,
  type PowerCableSection,
  calculateSwitchingMechanisms,
  generateRoomLineItems,
  calculateHvacCapacity,
  estimateCableMeters,
  estimatePipeMeters,
  getDefaultPresetForDiscipline,
  recommendLightingByArea,
} from '../../lib/configurator/room-generator';
import type { BuildingLocation } from '../../lib/configurator/building-structure';
import {
  LocalAdminSettingsService,
  type AdminSettings,
} from '../../services/storage/admin-settings';
import { applyAdminCostsToLineItems } from '../../lib/catalog/base-catalog';
import { formatCurrency } from '../../lib/math/money';
import { VoiceDictationButton } from '../common/VoiceDictationButton';

interface RoomConfiguratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  chapterId: string;
  chapterDiscipline: Discipline;
  chapterName: string;
  chapterCode: string;
  locations?: BuildingLocation[];
  laborOnlyMode?: boolean;
  onAddItems: (chapterId: string, items: LineItem[]) => void;
}

const adminService = new LocalAdminSettingsService();

export function RoomConfiguratorModal({
  isOpen,
  onClose,
  chapterId,
  chapterDiscipline,
  chapterName,
  chapterCode,
  locations = [],
  laborOnlyMode = false,
  onAddItems,
}: RoomConfiguratorModalProps) {
  const [generalDisciplineTab, setGeneralDisciplineTab] = useState<
    'electricidad' | 'fontaneria' | 'climatizacion'
  >('electricidad');
  const effectiveDiscipline: 'electricidad' | 'fontaneria' | 'climatizacion' =
    chapterDiscipline === 'general' ? generalDisciplineTab : chapterDiscipline;

  const initialPreset = getDefaultPresetForDiscipline(
    chapterDiscipline === 'general' ? 'electricidad' : chapterDiscipline,
    ROOM_PRESETS
  );
  const initialTotalCableM = initialPreset.defaultElectrical.metersCableRun;
  const initialC1CableM = Math.round(initialTotalCableM * 0.35);

  const [profile, setProfile] = useState<RoomProfile>(initialPreset.profile);
  const [allPresets, setAllPresets] = useState<RoomPreset[]>(ROOM_PRESETS);
  const [adminSettingsCache, setAdminSettingsCache] = useState<AdminSettings | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState<string>(initialPreset.id);
  const [selectedLocationId, setSelectedLocationId] = useState<string>(locations[0]?.id || '');
  const [zoneName, setZoneName] = useState(initialPreset.name);
  const [isWetZone, setIsWetZone] = useState(initialPreset.isWetZone);

  // Electrical configuration state
  const [simpleSockets, setSimpleSockets] = useState(
    initialPreset.defaultElectrical.simpleSockets
  );
  const [simpleSocketsIp44, setSimpleSocketsIp44] = useState(initialPreset.isWetZone);
  const [doubleSockets, setDoubleSockets] = useState(
    initialPreset.defaultElectrical.doubleSockets
  );
  const [doubleSocketsIp44, setDoubleSocketsIp44] = useState(initialPreset.isWetZone);
  const [tripleSockets, setTripleSockets] = useState(0);
  const [tripleSocketsIp44, setTripleSocketsIp44] = useState(initialPreset.isWetZone);
  const [quadSockets, setQuadSockets] = useState(0);
  const [quadSocketsIp44, setQuadSocketsIp44] = useState(initialPreset.isWetZone);
  const [lightPoints, setLightPoints] = useState(
    initialPreset.defaultElectrical.lightPoints
  );
  const [switchesPerLightPoint, setSwitchesPerLightPoint] = useState(
    initialPreset.defaultElectrical.switchesPerLightPoint
  ); // 1 = simple, 2 = conmutado, 3 = cruzamiento
  const [isStaircaseTimer, setIsStaircaseTimer] = useState(
    initialPreset.id === 'com-escalera'
  );
  const [doubleSwitches, setDoubleSwitches] = useState(0);
  const [extraSwitches, setExtraSwitches] = useState(0);
  const [lightingCableMeters, setLightingCableMeters] = useState(initialC1CableM);
  const [powerCableMeters, setPowerCableMeters] = useState(
    Math.max(0, initialTotalCableM - initialC1CableM)
  );
  const [powerCableSection, setPowerCableSection] = useState<PowerCableSection>('2.5');
  const [wiringMode, setWiringMode] = useState<WiringMode>('tubo_unipolar');
  const [junctionBoxes, setJunctionBoxes] = useState(1);
  const [downlightsLed, setDownlightsLed] = useState(0);
  const [ceilingLamps, setCeilingLamps] = useState(0);
  const [linearLedFixtures, setLinearLedFixtures] = useState(0);
  const [indirectLedStripMeters, setIndirectLedStripMeters] = useState(0);
  const [mechanismGama, setMechanismGama] = useState<MechanismGama>('media');

  // Plumbing configuration state
  const [waterPointsColdHot, setWaterPointsColdHot] = useState(
    initialPreset.defaultPlumbing.waterPointsColdHot
  );
  const [waterPointsColdOnly, setWaterPointsColdOnly] = useState(
    initialPreset.defaultPlumbing.waterPointsColdOnly ?? 0
  );
  const [drainPoints, setDrainPoints] = useState(
    initialPreset.defaultPlumbing.drainPoints
  );
  const [stopValves, setStopValves] = useState(initialPreset.defaultPlumbing.stopValves);
  const [metersPipeRun, setMetersPipeRun] = useState(
    initialPreset.defaultPlumbing.metersPipeRun
  );
  const [waterHeaterType, setWaterHeaterType] = useState<
    'ninguno' | 'termo_electrico' | 'aerotermia_acs' | 'caldera_gas'
  >('ninguno');

  // HVAC configuration state
  const [splitUnits, setSplitUnits] = useState(initialPreset.defaultHvac.splitUnits);
  const [metersRefrigerantLine, setMetersRefrigerantLine] = useState(
    initialPreset.defaultHvac.metersRefrigerantLine
  );
  const [grillesCount, setGrillesCount] = useState(initialPreset.defaultHvac.grillesCount);
  const [areaM2, setAreaM2] = useState<number>(20);
  const [heightM, setHeightM] = useState<number>(2.5);
  const [hvacEquipmentType, setHvacEquipmentType] = useState<
    'split' | 'multisplit' | 'conductos' | 'aerotermia' | 'caldera_gas'
  >('split');

  // Room dimension inputs (for cable/pipe geometry estimation)
  const [roomLengthM, setRoomLengthM] = useState<number>(0);
  const [roomWidthM, setRoomWidthM] = useState<number>(0);
  const [roomHeightM, setRoomHeightM] = useState<number>(2.5);

  // Plumbing pipe run type
  const [pipeRunType, setPipeRunType] = useState<'solo_af' | 'af_acs' | 'ramales'>('af_acs');

  const hvacCapacity = useMemo(
    () => calculateHvacCapacity(areaM2, heightM),
    [areaM2, heightM]
  );

  // Suggested cable/pipe meters and lighting recommendation based on room geometry
  const suggestedCableMeters = useMemo(() => {
    if (roomLengthM <= 0 || roomWidthM <= 0) return 0;
    return estimateCableMeters({
      lengthM: roomLengthM,
      widthM: roomWidthM,
      heightM: roomHeightM,
      totalPoints:
        simpleSockets +
        doubleSockets +
        tripleSockets +
        quadSockets +
        lightPoints +
        doubleSwitches +
        extraSwitches,
    });
  }, [
    roomLengthM,
    roomWidthM,
    roomHeightM,
    simpleSockets,
    doubleSockets,
    tripleSockets,
    quadSockets,
    lightPoints,
    doubleSwitches,
    extraSwitches,
  ]);

  const lightingRecommendation = useMemo(() => {
    if (roomLengthM <= 0 || roomWidthM <= 0) return null;
    return recommendLightingByArea(roomLengthM * roomWidthM, zoneName);
  }, [roomLengthM, roomWidthM, zoneName]);

  const suggestedPipeMeters = useMemo(() => {
    if (roomLengthM <= 0 || roomWidthM <= 0) return 0;
    return estimatePipeMeters({
      lengthM: roomLengthM,
      widthM: roomWidthM,
      heightM: roomHeightM,
      waterPoints: waterPointsColdHot + waterPointsColdOnly,
    });
  }, [roomLengthM, roomWidthM, roomHeightM, waterPointsColdHot, waterPointsColdOnly]);

  // Load presets and Admin catalog/labor rates when modal opens
  useEffect(() => {
    async function loadPresets() {
      try {
        const [list, adminS] = await Promise.all([
          adminService.getAllPresets(),
          adminService.getAdminSettings(),
        ]);
        setAllPresets(list);
        setAdminSettingsCache(adminS);
      } catch (err) {
        console.warn('Error loading custom presets:', err);
      }
    }
    if (isOpen) {
      loadPresets();
    }
  }, [isOpen]);

  const effectiveLocationId = selectedLocationId || locations[0]?.id || '';

  // Filter presets for current profile tab
  const filteredPresets = useMemo(
    () => allPresets.filter((p) => p.profile === profile),
    [allPresets, profile]
  );

  // Handle Preset selection
  const handleSelectPreset = (preset: RoomPreset) => {
    setSelectedPresetId(preset.id);
    setZoneName(preset.name);
    setIsWetZone(preset.isWetZone);

    // Apply electrical defaults
    setSimpleSockets(preset.defaultElectrical.simpleSockets);
    setSimpleSocketsIp44(preset.isWetZone);
    setDoubleSockets(preset.defaultElectrical.doubleSockets);
    setDoubleSocketsIp44(preset.isWetZone);
    setTripleSockets(0);
    setTripleSocketsIp44(preset.isWetZone);
    setQuadSockets(0);
    setQuadSocketsIp44(preset.isWetZone);
    setLightPoints(preset.defaultElectrical.lightPoints);
    setSwitchesPerLightPoint(preset.defaultElectrical.switchesPerLightPoint);
    setIsStaircaseTimer(preset.id === 'com-escalera');
    setDoubleSwitches(0);
    setExtraSwitches(0);
    const totalM = preset.defaultElectrical.metersCableRun;
    const c1M = Math.round(totalM * 0.35);
    setLightingCableMeters(c1M);
    setPowerCableMeters(Math.max(0, totalM - c1M));
    setJunctionBoxes(1);
    setDownlightsLed(0);
    setCeilingLamps(0);
    setLinearLedFixtures(0);
    setIndirectLedStripMeters(0);

    // Apply plumbing defaults
    setWaterPointsColdHot(preset.defaultPlumbing.waterPointsColdHot);
    setWaterPointsColdOnly(preset.defaultPlumbing.waterPointsColdOnly ?? 0);
    setDrainPoints(preset.defaultPlumbing.drainPoints);
    setStopValves(preset.defaultPlumbing.stopValves);
    setMetersPipeRun(preset.defaultPlumbing.metersPipeRun);

    // Apply HVAC defaults
    setSplitUnits(preset.defaultHvac.splitUnits);
    setMetersRefrigerantLine(preset.defaultHvac.metersRefrigerantLine);
    setGrillesCount(preset.defaultHvac.grillesCount);
  };

  // Dynamic switching explanation
  const switchingInfo = useMemo(
    () => calculateSwitchingMechanisms(switchesPerLightPoint, isStaircaseTimer),
    [switchesPerLightPoint, isStaircaseTimer]
  );

  const activeLocation = useMemo(
    () => locations.find((l) => l.id === effectiveLocationId),
    [locations, effectiveLocationId]
  );

  // Generate preview of items
  const generatedItems = useMemo(() => {
    const rawItems = generateRoomLineItems({
      discipline: effectiveDiscipline,
      zoneName: zoneName.trim() || 'Estancia',
      isWetZone,
      prefixCode: chapterCode,
      electrical: {
        simpleSockets,
        simpleSocketsIp44: simpleSocketsIp44 || isWetZone,
        doubleSockets,
        doubleSocketsIp44: doubleSocketsIp44 || isWetZone,
        tripleSockets,
        tripleSocketsIp44: tripleSocketsIp44 || isWetZone,
        quadSockets,
        quadSocketsIp44: quadSocketsIp44 || isWetZone,
        lightPoints,
        switchesPerLightPoint,
        isStaircaseTimer,
        doubleSwitches,
        extraSwitches,
        metersCableRun: lightingCableMeters + powerCableMeters,
        lightingCableMeters,
        powerCableMeters,
        powerCableSection,
        wiringMode,
        junctionBoxes,
        luminaires: {
          downlightsLed,
          ceilingLamps,
          linearLedFixtures,
          indirectLedStripMeters,
        },
        mechanismGama,
      },
      plumbing: {
        waterPointsColdHot,
        waterPointsColdOnly,
        drainPoints,
        stopValves,
        metersPipeRun,
        waterHeaterType,
        pipeRunType,
      },
      hvac: {
        splitUnits,
        metersRefrigerantLine,
        grillesCount,
        areaM2,
        heightM,
        hvacEquipmentType,
      },
    });

    const itemsWithLocation = activeLocation
      ? (() => {
          const isSingleFlat =
            activeLocation.path === 'Vivienda' ||
            activeLocation.path === 'General / Única' ||
            activeLocation.levelName === 'Vivienda';

          return rawItems.map((item) => ({
            ...item,
            levelId: activeLocation.levelId,
            levelName: activeLocation.levelName,
            unitId: activeLocation.unitId,
            unitName: activeLocation.unitName,
            locationPath: isSingleFlat
              ? item.zone || 'Vivienda'
              : `${activeLocation.path} › ${item.zone || 'Estancia'}`,
          }));
        })()
      : rawItems;

    return adminSettingsCache
      ? applyAdminCostsToLineItems(itemsWithLocation, adminSettingsCache, {
          laborOnlyMode,
        }).items
      : itemsWithLocation;
  }, [
    effectiveDiscipline,
    zoneName,
    isWetZone,
    chapterCode,
    simpleSockets,
    simpleSocketsIp44,
    doubleSockets,
    doubleSocketsIp44,
    tripleSockets,
    tripleSocketsIp44,
    quadSockets,
    quadSocketsIp44,
    lightPoints,
    switchesPerLightPoint,
    isStaircaseTimer,
    doubleSwitches,
    extraSwitches,
    lightingCableMeters,
    powerCableMeters,
    powerCableSection,
    wiringMode,
    junctionBoxes,
    downlightsLed,
    ceilingLamps,
    linearLedFixtures,
    indirectLedStripMeters,
    waterPointsColdHot,
    waterPointsColdOnly,
    drainPoints,
    stopValves,
    metersPipeRun,
    splitUnits,
    metersRefrigerantLine,
    grillesCount,
    mechanismGama,
    waterHeaterType,
    pipeRunType,
    areaM2,
    heightM,
    hvacEquipmentType,
    activeLocation,
    adminSettingsCache,
    laborOnlyMode,
  ]);

  const previewTotalDirectCost = useMemo(() => {
    return generatedItems.reduce((sum, it) => sum + it.totalCost, 0);
  }, [generatedItems]);

  const handleConfirm = () => {
    if (generatedItems.length === 0) return;
    onAddItems(chapterId, generatedItems);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-4xl bg-card border border-border rounded-2xl shadow-2xl overflow-hidden my-6 max-h-[92vh] flex flex-col animate-in fade-in zoom-in-95">
        {/* Cabecera del Modal */}
        <div className="p-5 border-b border-border bg-muted/30 flex items-start justify-between gap-4 shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                <Sparkles className="w-4 h-4" />
              </div>
              <h2 className="text-lg font-bold">Configurador Rápido de Estancia / Local</h2>
              <span className="text-xs px-2.5 py-0.5 rounded-full font-semibold bg-primary/10 text-primary border border-primary/20">
                {chapterName}
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Selecciona el perfil, activa la estancia con un clic y ajusta los contadores. RIBAX deducirá la aparamenta y conmutación REBT/CTE al instante.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Cuerpo del Modal con Scroll */}
        <div className="p-5 overflow-y-auto space-y-6 flex-1">
          {/* SELECTOR DE GREMIO PARA CAPÍTULOS MANUALES / GENERALES */}
          {chapterDiscipline === 'general' && (
            <div className="p-3.5 bg-primary/5 border border-primary/20 rounded-xl space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-primary block">
                Gremio a configurar dentro de este capítulo general:
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'electricidad', label: 'Electricidad (REBT)' },
                    { id: 'fontaneria', label: 'Fontanería (CTE)' },
                    { id: 'climatizacion', label: 'Climatización (RITE)' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setGeneralDisciplineTab(tab.id);
                      handleSelectPreset(getDefaultPresetForDiscipline(tab.id, allPresets));
                    }}
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-all ${
                      generalDisciplineTab === tab.id
                        ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                        : 'border-border bg-card hover:bg-muted text-foreground'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* SELECTOR DE UBICACIÓN EN EL INMUEBLE (solo si hay más de 1 planta o unidad) */}
          {locations.length > 1 && (
            <div className="p-4 bg-primary/5 border border-primary/20 rounded-xl space-y-2">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-primary" />
                <label className="text-xs font-bold uppercase tracking-wider text-primary">
                  Ubicación en el Inmueble (Planta / Vivienda / Dependencia):
                </label>
              </div>
              <select
                value={effectiveLocationId}
                onChange={(e) => setSelectedLocationId(e.target.value)}
                className="w-full px-3 py-2 text-xs sm:text-sm rounded-lg border border-border bg-background text-foreground font-medium focus:outline-none focus:ring-2 focus:ring-primary"
              >
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    📍 {loc.path}{loc.kind === 'common_area' ? ' (Zona Común)' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* 1. SELECTOR DE PERFIL DE OBRA Y NOTA DE MEZCLA LIBRE */}
          <div className="space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                1. Categoría de Presets Rápidos
              </label>
              <span className="text-[11px] text-primary/80 italic">
                * Puedes mezclar libremente estancias de vivienda, comunidad e industrial en el mismo presupuesto
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setProfile('vivienda');
                  const first = allPresets.find((p) => p.profile === 'vivienda');
                  if (first) handleSelectPreset(first);
                }}
                className={`flex items-center justify-center gap-2 p-3 rounded-xl border text-xs sm:text-sm font-semibold transition-all ${
                  profile === 'vivienda'
                    ? 'border-primary bg-primary/10 text-primary shadow-xs'
                    : 'border-border bg-card hover:bg-muted text-foreground'
                }`}
              >
                <Home className="w-4 h-4" />
                <span>Vivienda / Residencial</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setProfile('comunidad');
                  const first = allPresets.find((p) => p.profile === 'comunidad');
                  if (first) handleSelectPreset(first);
                }}
                className={`flex items-center justify-center gap-2 p-3 rounded-xl border text-xs sm:text-sm font-semibold transition-all ${
                  profile === 'comunidad'
                    ? 'border-primary bg-primary/10 text-primary shadow-xs'
                    : 'border-border bg-card hover:bg-muted text-foreground'
                }`}
              >
                <Building2 className="w-4 h-4" />
                <span>Comunidad / Edificio</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setProfile('industrial');
                  const first = allPresets.find((p) => p.profile === 'industrial');
                  if (first) handleSelectPreset(first);
                }}
                className={`flex items-center justify-center gap-2 p-3 rounded-xl border text-xs sm:text-sm font-semibold transition-all ${
                  profile === 'industrial'
                    ? 'border-primary bg-primary/10 text-primary shadow-xs'
                    : 'border-border bg-card hover:bg-muted text-foreground'
                }`}
              >
                <Factory className="w-4 h-4" />
                <span>Industrial / Terciario</span>
              </button>
            </div>
          </div>

          {/* 2. PRESETS RÁPIDOS DE ESTANCIA EN 1 CLIC */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              2. Presets de Estancia en 1 Clic
            </label>
            <div className="flex flex-wrap gap-2">
              {filteredPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                    selectedPresetId === preset.id
                      ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                      : 'border-border bg-card hover:bg-muted text-foreground'
                  }`}
                >
                  {preset.name}
                  {preset.isWetZone && ' 💧 IP44'}
                </button>
              ))}
            </div>
          </div>

          {/* 3. NOMBRE DE LA ESTANCIA & ZONA HÚMEDA */}
          <div className="p-4 bg-muted/20 border border-border rounded-xl grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
            <div className="md:col-span-8 space-y-1">
              <label className="text-xs font-semibold">Nombre de la Estancia / Sala:</label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={zoneName}
                  onChange={(e) => setZoneName(e.target.value)}
                  placeholder="Ej. Dormitorio Matrimonio, Baño 1, Nave Taller..."
                  className="w-full px-3 py-1.5 text-sm rounded-lg border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary"
                />
                <VoiceDictationButton
                  onTranscript={(text) => setZoneName(text)}
                  title="Dictar nombre de la estancia"
                />
              </div>
            </div>

            <div className="md:col-span-4 flex items-center justify-start md:justify-end gap-2 pt-2 md:pt-4">
              <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={isWetZone}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIsWetZone(checked);
                    if (checked) {
                      setSimpleSocketsIp44(true);
                      setDoubleSocketsIp44(true);
                      setTripleSocketsIp44(true);
                      setQuadSocketsIp44(true);
                    }
                  }}
                  className="rounded border-border text-primary focus:ring-primary w-4 h-4"
                />
                <span className="flex items-center gap-1">
                  <ShieldAlert className={`w-3.5 h-3.5 ${isWetZone ? 'text-amber-500' : 'text-muted-foreground'}`} />
                  Zona Húmeda / IP44
                </span>
              </label>
            </div>
          </div>

          {/* 3b. MEDIDAS DE LA ESTANCIA (Largo, Ancho, Altura) - OPCIONALES */}
          <div className="p-4 bg-muted/10 border border-border rounded-xl space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Ruler className="w-4 h-4 text-primary" />
                <span className="text-xs font-bold">Medidas de la Estancia (opcional):</span>
              </div>
              {roomLengthM > 0 && roomWidthM > 0 && (
                <span className="text-[11px] font-mono text-primary bg-primary/10 px-2 py-0.5 rounded border border-primary/20">
                  {(roomLengthM * roomWidthM).toFixed(1)} m² • Perímetro: {(2 * (roomLengthM + roomWidthM)).toFixed(1)} m
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-muted-foreground block mb-1">Largo (m):</label>
                <input
                  type="number"
                  min="0"
                  max="50"
                  step="0.1"
                  value={roomLengthM || ''}
                  onChange={(e) => setRoomLengthM(Math.max(0, parseFloat(e.target.value) || 0))}
                  placeholder="0"
                  className="w-full px-2.5 py-1.5 text-xs font-mono font-bold rounded-lg border border-border bg-background text-right focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-muted-foreground block mb-1">Ancho (m):</label>
                <input
                  type="number"
                  min="0"
                  max="50"
                  step="0.1"
                  value={roomWidthM || ''}
                  onChange={(e) => setRoomWidthM(Math.max(0, parseFloat(e.target.value) || 0))}
                  placeholder="0"
                  className="w-full px-2.5 py-1.5 text-xs font-mono font-bold rounded-lg border border-border bg-background text-right focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-muted-foreground block mb-1">Altura (m):</label>
                <input
                  type="number"
                  min="1.5"
                  max="8"
                  step="0.1"
                  value={roomHeightM}
                  onChange={(e) => setRoomHeightM(Math.max(1.5, parseFloat(e.target.value) || 2.5))}
                  className="w-full px-2.5 py-1.5 text-xs font-mono font-bold rounded-lg border border-border bg-background text-right focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            </div>

            {(suggestedCableMeters > 0 ||
              suggestedPipeMeters > 0 ||
              (effectiveDiscipline === 'electricidad' && lightingRecommendation)) && (
              <div className="p-2.5 rounded-lg bg-primary/5 border border-primary/15 space-y-2">
                <div className="flex items-start gap-1.5">
                  <Info className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                  <span className="text-[11px] text-muted-foreground">
                    {effectiveDiscipline === 'electricidad' && lightingRecommendation
                      ? `${lightingRecommendation.note} Cable estimado: perímetro + subidas verticales + holgura.`
                      : 'Estimación orientativa basada en perímetro + subidas verticales (puntos × altura × 0.7) + holgura (puntos × 0.5m).'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 text-xs">
                  {effectiveDiscipline === 'electricidad' && lightingRecommendation && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setLightPoints(lightingRecommendation.recommendedMainPoints)
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-primary/30 bg-primary/10 text-primary font-semibold hover:bg-primary/20 transition-colors"
                      >
                        <Lightbulb className="w-3 h-3" />
                        Aplicar {lightingRecommendation.recommendedMainPoints} pto(s) luz
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDownlightsLed(lightingRecommendation.recommendedDownlights)
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-primary/30 bg-card text-foreground font-semibold hover:bg-muted transition-colors"
                      >
                        <Lightbulb className="w-3 h-3 text-amber-500" />
                        Aplicar {lightingRecommendation.recommendedDownlights} downlights LED
                      </button>
                    </>
                  )}
                  {suggestedCableMeters > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const c1 = Math.round(suggestedCableMeters * 0.35);
                        setLightingCableMeters(c1);
                        setPowerCableMeters(Math.max(0, suggestedCableMeters - c1));
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400 font-semibold hover:bg-amber-500/20 transition-colors"
                    >
                      <Zap className="w-3 h-3" />
                      Aplicar ~{suggestedCableMeters} m cable (C1+C2)
                    </button>
                  )}
                  {suggestedPipeMeters > 0 && (waterPointsColdHot > 0 || waterPointsColdOnly > 0) && (
                    <button
                      type="button"
                      onClick={() => setMetersPipeRun(suggestedPipeMeters)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-400 font-semibold hover:bg-sky-500/20 transition-colors"
                    >
                      <Droplet className="w-3 h-3" />
                      Aplicar ~{suggestedPipeMeters} m tubo
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 4. CONTADORES SEGÚN GREMIO */}
          {effectiveDiscipline === 'electricidad' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">
                <Zap className="w-4 h-4" />
                <span>Dotación Eléctrica REBT</span>
              </div>

              {/* Enchufes Múltiples (1, 2, 3, 4 tomas) + Puntos de Luz */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {/* Enchufes Simples (1 toma) */}
                <div className="p-3.5 rounded-xl border border-border bg-card space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">Simples (1 toma)</span>
                    <label className="text-[10px] flex items-center gap-1 text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={simpleSocketsIp44 || isWetZone}
                        disabled={isWetZone}
                        onChange={(e) => setSimpleSocketsIp44(e.target.checked)}
                        className="rounded w-3 h-3"
                      />
                      IP44
                    </label>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setSimpleSockets(Math.max(0, simpleSockets - 1))}
                      className="w-8 h-8 rounded-lg border border-border bg-muted/50 hover:bg-muted flex items-center justify-center"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono text-xl font-bold">{simpleSockets}</span>
                    <button
                      type="button"
                      onClick={() => setSimpleSockets(simpleSockets + 1)}
                      className="w-8 h-8 rounded-lg border border-border bg-muted/50 hover:bg-muted flex items-center justify-center"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Enchufes Dobles (2 tomas) */}
                <div className="p-3.5 rounded-xl border border-border bg-card space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">Dobles (2 tomas)</span>
                    <label className="text-[10px] flex items-center gap-1 text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={doubleSocketsIp44 || isWetZone}
                        disabled={isWetZone}
                        onChange={(e) => setDoubleSocketsIp44(e.target.checked)}
                        className="rounded w-3 h-3"
                      />
                      IP44
                    </label>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setDoubleSockets(Math.max(0, doubleSockets - 1))}
                      className="w-8 h-8 rounded-lg border border-border bg-muted/50 hover:bg-muted flex items-center justify-center"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono text-xl font-bold">{doubleSockets}</span>
                    <button
                      type="button"
                      onClick={() => setDoubleSockets(doubleSockets + 1)}
                      className="w-8 h-8 rounded-lg border border-border bg-muted/50 hover:bg-muted flex items-center justify-center"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Enchufes Triples (3 tomas) */}
                <div className="p-3.5 rounded-xl border border-border bg-card space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">Triples (3 tomas)</span>
                    <label className="text-[10px] flex items-center gap-1 text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={tripleSocketsIp44 || isWetZone}
                        disabled={isWetZone}
                        onChange={(e) => setTripleSocketsIp44(e.target.checked)}
                        className="rounded w-3 h-3"
                      />
                      IP44
                    </label>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setTripleSockets(Math.max(0, tripleSockets - 1))}
                      className="w-8 h-8 rounded-lg border border-border bg-muted/50 hover:bg-muted flex items-center justify-center"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono text-xl font-bold">{tripleSockets}</span>
                    <button
                      type="button"
                      onClick={() => setTripleSockets(tripleSockets + 1)}
                      className="w-8 h-8 rounded-lg border border-border bg-muted/50 hover:bg-muted flex items-center justify-center"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Enchufes Cuádruples (4 tomas) */}
                <div className="p-3.5 rounded-xl border border-border bg-card space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">Cuádruples (4)</span>
                    <label className="text-[10px] flex items-center gap-1 text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={quadSocketsIp44 || isWetZone}
                        disabled={isWetZone}
                        onChange={(e) => setQuadSocketsIp44(e.target.checked)}
                        className="rounded w-3 h-3"
                      />
                      IP44
                    </label>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setQuadSockets(Math.max(0, quadSockets - 1))}
                      className="w-8 h-8 rounded-lg border border-border bg-muted/50 hover:bg-muted flex items-center justify-center"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono text-xl font-bold">{quadSockets}</span>
                    <button
                      type="button"
                      onClick={() => setQuadSockets(quadSockets + 1)}
                      className="w-8 h-8 rounded-lg border border-border bg-muted/50 hover:bg-muted flex items-center justify-center"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Puntos de Luz */}
                <div className="p-3.5 rounded-xl border border-border bg-card space-y-3">
                  <span className="text-xs font-semibold block">Puntos de Luz</span>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setLightPoints(Math.max(0, lightPoints - 1))}
                      className="w-8 h-8 rounded-lg border border-border bg-muted/50 hover:bg-muted flex items-center justify-center"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono text-xl font-bold">{lightPoints}</span>
                    <button
                      type="button"
                      onClick={() => setLightPoints(lightPoints + 1)}
                      className="w-8 h-8 rounded-lg border border-border bg-muted/50 hover:bg-muted flex items-center justify-center"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* CABLEADO POR SECCIONES (C1 1,5mm² / C2 2,5-6mm²), TENDIDO Y CAJAS DE REGISTRO */}
              <div className="p-4 rounded-xl border border-border bg-muted/15 space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-amber-500" />
                    Secciones de Cableado (REBT ITC-BT-19 / 25) y Cajas de Registro
                  </span>

                  <div className="inline-flex rounded-lg border border-border p-0.5 bg-card text-[11px]">
                    <button
                      type="button"
                      onClick={() => setWiringMode('tubo_unipolar')}
                      className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                        wiringMode === 'tubo_unipolar'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Tubo + 3 hilos (F+N+TT)
                    </button>
                    <button
                      type="button"
                      onClick={() => setWiringMode('manguera_multipolar')}
                      className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                        wiringMode === 'manguera_multipolar'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Manguera multipolar (3G)
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* Circuito Alumbrado C1 (1,5 mm²) */}
                  <div className="p-3 rounded-lg border border-border bg-card space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold">Alumbrado C1</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 font-bold">
                        {wiringMode === 'tubo_unipolar' ? '3×1,5 mm² · M16' : '3G1,5 mm²'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setLightingCableMeters(Math.max(0, lightingCableMeters - 2))}
                        className="w-7 h-7 rounded border border-border bg-muted/50 hover:bg-muted flex items-center justify-center"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={lightingCableMeters}
                          onChange={(e) =>
                            setLightingCableMeters(Math.max(0, parseFloat(e.target.value) || 0))
                          }
                          aria-label="Metros de cable alumbrado C1"
                          className="w-14 px-1.5 py-0.5 text-center font-mono text-sm font-bold rounded border border-border bg-background"
                        />
                        <span className="text-xs font-mono text-muted-foreground">m</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setLightingCableMeters(lightingCableMeters + 2)}
                        className="w-7 h-7 rounded border border-border bg-muted/50 hover:bg-muted flex items-center justify-center"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Circuito Fuerza / Tomas C2 (2,5 / 4 / 6 mm²) */}
                  <div className="p-3 rounded-lg border border-border bg-card space-y-2">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold">Fuerza / Tomas C2</span>
                      <select
                        value={powerCableSection}
                        onChange={(e) =>
                          setPowerCableSection(e.target.value as PowerCableSection)
                        }
                        aria-label="Sección circuito de fuerza"
                        className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border border-border bg-background"
                      >
                        <option value="2.5">
                          {wiringMode === 'tubo_unipolar' ? '3×2,5 mm² (M20)' : '3G2,5 mm²'}
                        </option>
                        <option value="4">
                          {wiringMode === 'tubo_unipolar' ? '3×4 mm² (M25)' : '3G4 mm²'}
                        </option>
                        <option value="6">
                          {wiringMode === 'tubo_unipolar' ? '3×6 mm² (M25)' : '3G6 mm²'}
                        </option>
                      </select>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setPowerCableMeters(Math.max(0, powerCableMeters - 2))}
                        className="w-7 h-7 rounded border border-border bg-muted/50 hover:bg-muted flex items-center justify-center"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={powerCableMeters}
                          onChange={(e) =>
                            setPowerCableMeters(Math.max(0, parseFloat(e.target.value) || 0))
                          }
                          aria-label="Metros de cable fuerza C2"
                          className="w-14 px-1.5 py-0.5 text-center font-mono text-sm font-bold rounded border border-border bg-background"
                        />
                        <span className="text-xs font-mono text-muted-foreground">m</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPowerCableMeters(powerCableMeters + 2)}
                        className="w-7 h-7 rounded border border-border bg-muted/50 hover:bg-muted flex items-center justify-center"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Cajas de Registro y Regletas */}
                  <div className="p-3 rounded-lg border border-border bg-card space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold flex items-center gap-1">
                        <Box className="w-3.5 h-3.5 text-primary" />
                        Cajas registro + regletas
                      </span>
                      <span className="text-[10px] text-muted-foreground">100/160mm</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setJunctionBoxes(Math.max(0, junctionBoxes - 1))}
                        className="w-7 h-7 rounded border border-border bg-muted/50 hover:bg-muted flex items-center justify-center"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="font-mono text-base font-bold">{junctionBoxes} ud</span>
                      <button
                        type="button"
                        onClick={() => setJunctionBoxes(junctionBoxes + 1)}
                        className="w-7 h-7 rounded border border-border bg-muted/50 hover:bg-muted flex items-center justify-center"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* LUMINARIAS REALES OPCIONALES (DIRECTA E INDIRECTA LED) */}
              <div className="p-3.5 rounded-xl border border-border bg-card space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
                    Luminarias / Aparatos de Iluminación (opcional si las aporta el instalador):
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    Directa (ud) e Indirecta (m tira LED + perfil + driver)
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    {
                      label: 'Downlights LED',
                      sub: 'Empotrables 12-18W',
                      val: downlightsLed,
                      set: setDownlightsLed,
                      suffix: '',
                    },
                    {
                      label: 'Plafones / Lámparas',
                      sub: 'Techo superficie 24W',
                      val: ceilingLamps,
                      set: setCeilingLamps,
                      suffix: '',
                    },
                    {
                      label: 'Pantallas / Tubos LED',
                      sub: 'Lineal IP65 120cm',
                      val: linearLedFixtures,
                      set: setLinearLedFixtures,
                      suffix: '',
                    },
                    {
                      label: 'Tira LED Indirecta',
                      sub: 'Incluye perfil + driver',
                      val: indirectLedStripMeters,
                      set: setIndirectLedStripMeters,
                      suffix: 'm',
                    },
                  ].map((lum) => (
                    <div
                      key={lum.label}
                      className="p-2.5 rounded-lg border border-border bg-muted/20 space-y-1.5"
                    >
                      <span className="text-xs font-semibold block truncate">{lum.label}</span>
                      <span className="text-[10px] text-muted-foreground block truncate">
                        {lum.sub}
                      </span>
                      <div className="flex items-center justify-between gap-1 pt-0.5">
                        <button
                          type="button"
                          onClick={() => lum.set(Math.max(0, lum.val - 1))}
                          className="w-7 h-7 rounded border border-border bg-card hover:bg-muted flex items-center justify-center"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="font-mono text-sm font-bold">
                          {lum.val}
                          {lum.suffix ? ` ${lum.suffix}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => lum.set(lum.val + 1)}
                          className="w-7 h-7 rounded border border-border bg-card hover:bg-muted flex items-center justify-center"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* LÓGICA DE CONMUTACIÓN DE PUNTOS DE LUZ */}
              <div className="p-4 rounded-xl border border-primary/20 bg-primary/5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-primary" />
                    <span className="text-xs font-bold">Mecanismos de mando por cada punto de luz:</span>
                  </div>
                  <span className="text-xs font-semibold text-primary font-mono">
                    {switchingInfo.formulaDescription}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {[
                    { val: 1, label: '1 Simple', desc: 'Interruptor 10A' },
                    { val: 2, label: '2 Conmutados', desc: '2 conmutadores' },
                    { val: 3, label: '3 Cruzamiento', desc: '2 conmut. + 1 cruz.' },
                    { val: 4, label: '4 Cruzamiento', desc: '2 conmut. + 2 cruz.' },
                  ].map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => {
                        setIsStaircaseTimer(false);
                        setSwitchesPerLightPoint(opt.val);
                      }}
                      className={`p-2 rounded-lg border text-left transition-all ${
                        !isStaircaseTimer && switchesPerLightPoint === opt.val
                          ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                          : 'border-border bg-card hover:bg-muted text-foreground'
                      }`}
                    >
                      <span className="text-xs font-bold block">{opt.label}</span>
                      <span className="text-[10px] opacity-80 block">{opt.desc}</span>
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={() => {
                      setIsStaircaseTimer(true);
                      setSwitchesPerLightPoint(4);
                    }}
                    className={`p-2 rounded-lg border text-left transition-all ${
                      isStaircaseTimer
                        ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                        : 'border-border bg-card hover:bg-muted text-foreground'
                    }`}
                  >
                    <span className="text-xs font-bold block">Minutero</span>
                    <span className="text-[10px] opacity-80 block">Pulsadores + Relé</span>
                  </button>
                </div>
              </div>

              {/* MECANISMOS ADICIONALES / MIXTOS EN LA ESTANCIA */}
              <div className="p-3.5 rounded-xl border border-border bg-card space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <span className="text-xs font-bold text-foreground">
                    Mecanismos adicionales / mixtos en la estancia:
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    Dobles, mandos independientes, timbre o apliques extra
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Interruptor Doble (2 teclas) */}
                  <div className="p-3 rounded-lg border border-border bg-muted/20 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-xs font-semibold block">Interruptor Doble (2 teclas)</span>
                      <span className="text-[10px] text-muted-foreground block">
                        Dos mandos o funciones en un punto
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setDoubleSwitches(Math.max(0, doubleSwitches - 1))}
                        className="w-7 h-7 rounded-lg border border-border bg-card hover:bg-muted flex items-center justify-center"
                        aria-label="Restar interruptor doble"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-mono text-base font-bold w-6 text-center">{doubleSwitches}</span>
                      <button
                        type="button"
                        onClick={() => setDoubleSwitches(doubleSwitches + 1)}
                        className="w-7 h-7 rounded-lg border border-border bg-card hover:bg-muted flex items-center justify-center"
                        aria-label="Sumar interruptor doble"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Mando / Interruptor extra */}
                  <div className="p-3 rounded-lg border border-border bg-muted/20 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-xs font-semibold block">
                        Mando / Interruptor extra
                      </span>
                      <span className="text-[10px] text-muted-foreground block">
                        Escalera, timbre, aplique o auxiliar
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExtraSwitches(Math.max(0, extraSwitches - 1))}
                        className="w-7 h-7 rounded-lg border border-border bg-card hover:bg-muted flex items-center justify-center"
                        aria-label="Restar mando extra"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-mono text-base font-bold w-6 text-center">{extraSwitches}</span>
                      <button
                        type="button"
                        onClick={() => setExtraSwitches(extraSwitches + 1)}
                        className="w-7 h-7 rounded-lg border border-border bg-card hover:bg-muted flex items-center justify-center"
                        aria-label="Sumar mando extra"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* SELECTOR DE GAMA DE MECANISMOS */}
              <div className="p-3.5 rounded-xl border border-border bg-card space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <span className="text-xs font-bold flex items-center gap-1.5 text-foreground">
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    Gama de Mecanismos y Acabados:
                  </span>
                  <span className="text-[11px] text-muted-foreground font-medium">
                    {mechanismGama === 'baja' && 'Serie básica / blanca (Solera / Simon 27)'}
                    {mechanismGama === 'media' && 'Serie estándar contrastada (Simon 82 / Schneider / Niessen)'}
                    {mechanismGama === 'alta' && 'Alta gama / diseño (Simon 100 / Jung / Metálico)'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { id: 'baja', label: 'Gama Básica', desc: 'Económica / Blanca' },
                    { id: 'media', label: 'Gama Media', desc: 'Estándar / Calidad' },
                    { id: 'alta', label: 'Gama Alta', desc: 'Diseño / Premium' },
                  ].map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setMechanismGama(g.id as MechanismGama)}
                      className={`p-2 rounded-lg border text-left transition-all ${
                        mechanismGama === g.id
                          ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                          : 'border-border bg-muted/20 hover:bg-muted text-foreground'
                      }`}
                    >
                      <span className="text-xs font-bold block">{g.label}</span>
                      <span className="text-[10px] opacity-80 block">{g.desc}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {effectiveDiscipline === 'fontaneria' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-bold text-sky-600 dark:text-sky-400 uppercase tracking-wider">
                <Droplet className="w-4 h-4" />
                <span>Dotación Fontanería CTE DB-HS 4/5</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="p-3.5 rounded-xl border border-border bg-card space-y-3">
                  <span className="text-xs font-semibold block">Tomas Agua Fría/Caliente</span>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setWaterPointsColdHot(Math.max(0, waterPointsColdHot - 1))}
                      className="w-8 h-8 rounded-lg border border-border bg-muted flex items-center justify-center"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono text-xl font-bold">{waterPointsColdHot}</span>
                    <button
                      type="button"
                      onClick={() => setWaterPointsColdHot(waterPointsColdHot + 1)}
                      className="w-8 h-8 rounded-lg border border-border bg-muted flex items-center justify-center"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-border bg-card space-y-3">
                  <div>
                    <span className="text-xs font-semibold block">Tomas Solo Agua Fría</span>
                    <span className="text-[10px] text-muted-foreground block">Lavadora, lavavajillas, inodoro...</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setWaterPointsColdOnly(Math.max(0, waterPointsColdOnly - 1))}
                      className="w-8 h-8 rounded-lg border border-border bg-muted flex items-center justify-center"
                      aria-label="Restar toma solo agua fría"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono text-xl font-bold">{waterPointsColdOnly}</span>
                    <button
                      type="button"
                      onClick={() => setWaterPointsColdOnly(waterPointsColdOnly + 1)}
                      className="w-8 h-8 rounded-lg border border-border bg-muted flex items-center justify-center"
                      aria-label="Sumar toma solo agua fría"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-border bg-card space-y-3">
                  <span className="text-xs font-semibold block">Puntos de Desagüe PVC</span>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setDrainPoints(Math.max(0, drainPoints - 1))}
                      className="w-8 h-8 rounded-lg border border-border bg-muted flex items-center justify-center"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono text-xl font-bold">{drainPoints}</span>
                    <button
                      type="button"
                      onClick={() => setDrainPoints(drainPoints + 1)}
                      className="w-8 h-8 rounded-lg border border-border bg-muted flex items-center justify-center"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-border bg-card space-y-3">
                  <span className="text-xs font-semibold block">Llaves Corte Estancia</span>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setStopValves(Math.max(0, stopValves - 1))}
                      className="w-8 h-8 rounded-lg border border-border bg-muted flex items-center justify-center"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono text-xl font-bold">{stopValves}</span>
                    <button
                      type="button"
                      onClick={() => setStopValves(stopValves + 1)}
                      className="w-8 h-8 rounded-lg border border-border bg-muted flex items-center justify-center"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-border bg-card space-y-3">
                  <span className="text-xs font-semibold block">Metros Tubo Multicapa</span>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setMetersPipeRun(Math.max(0, metersPipeRun - 2))}
                      className="w-8 h-8 rounded-lg border border-border bg-muted flex items-center justify-center"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono text-xl font-bold">{metersPipeRun} m</span>
                    <button
                      type="button"
                      onClick={() => setMetersPipeRun(metersPipeRun + 2)}
                      className="w-8 h-8 rounded-lg border border-border bg-muted flex items-center justify-center"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* SELECTOR DE CALDERA / TERMO / ACS */}
              <div className="p-3.5 rounded-xl border border-border bg-card space-y-2">
                <span className="text-xs font-bold block text-foreground">
                  Producción de ACS y Calefacción en esta zona / estancia:
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { id: 'ninguno', label: 'Ninguno', desc: 'Solo tomas de agua' },
                    { id: 'termo_electrico', label: 'Termo Eléctrico', desc: '80-100L vitrificado' },
                    { id: 'aerotermia_acs', label: 'Aerotermia ACS', desc: 'Bomba de calor 150-200L' },
                    { id: 'caldera_gas', label: 'Caldera Gas', desc: 'Condensación mural' },
                  ].map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => setWaterHeaterType(w.id as any)}
                      className={`p-2 rounded-lg border text-left transition-all ${
                        waterHeaterType === w.id
                          ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-400 font-semibold shadow-xs'
                          : 'border-border bg-muted/20 hover:bg-muted text-foreground'
                      }`}
                    >
                      <span className="text-xs font-bold block">{w.label}</span>
                      <span className="text-[10px] opacity-80 block">{w.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* SELECTOR DE TIPO DE TIRADA DE TUBERÍA */}
              <div className="p-3.5 rounded-xl border border-sky-500/20 bg-sky-500/5 space-y-2">
                <span className="text-xs font-bold block text-foreground">
                  Tipo de Tirada de Tubería:
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { id: 'solo_af', label: 'Solo Agua Fría', desc: '1 línea (ej. alimentación a caldera)' },
                    { id: 'af_acs', label: 'Agua Fría + ACS', desc: '2 líneas paralelas (AF + ACS)' },
                    { id: 'ramales', label: 'Ramales', desc: 'Desde caldera / colector' },
                  ].map((rt) => (
                    <button
                      key={rt.id}
                      type="button"
                      onClick={() => setPipeRunType(rt.id as 'solo_af' | 'af_acs' | 'ramales')}
                      className={`p-2 rounded-lg border text-left transition-all ${
                        pipeRunType === rt.id
                          ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-400 font-semibold shadow-xs'
                          : 'border-border bg-card hover:bg-muted text-foreground'
                      }`}
                    >
                      <span className="text-xs font-bold block">{rt.label}</span>
                      <span className="text-[10px] opacity-80 block">{rt.desc}</span>
                    </button>
                  ))}
                </div>
                {pipeRunType === 'af_acs' && metersPipeRun > 0 && (
                  <p className="text-[11px] text-sky-600 dark:text-sky-400 font-medium">
                    ℹ️ Se contabilizarán {metersPipeRun} m × 2 = {metersPipeRun * 2} m totales (AF + ACS en paralelo).
                  </p>
                )}
              </div>
            </div>
          )}

          {effectiveDiscipline === 'climatizacion' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">
                <Flame className="w-4 h-4" />
                <span>Dotación Climatización RITE</span>
              </div>

              {/* CAMPOS RÁPIDOS DE DIMENSIONES: SUPERFICIE (m²), ALTURA (m) Y POTENCIA ORIENTATIVA */}
              <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-xs font-bold text-foreground">
                    Dimensiones de la Estancia y Cálculo Térmico RITE:
                  </span>
                  <span className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                    {hvacCapacity.label}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="text-[11px] font-semibold text-muted-foreground block mb-1">
                      Superficie estancia (m²):
                    </label>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min="1"
                        max="500"
                        step="1"
                        value={areaM2}
                        onChange={(e) => setAreaM2(Math.max(1, parseFloat(e.target.value) || 1))}
                        className="w-full px-2.5 py-1.5 text-xs font-mono font-bold rounded-lg border border-border bg-background text-right"
                      />
                      <span className="text-xs font-mono text-muted-foreground">m²</span>
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-muted-foreground block mb-1">
                      Altura libre (m):
                    </label>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min="1.5"
                        max="8"
                        step="0.1"
                        value={heightM}
                        onChange={(e) => setHeightM(Math.max(1.5, parseFloat(e.target.value) || 2.5))}
                        className="w-full px-2.5 py-1.5 text-xs font-mono font-bold rounded-lg border border-border bg-background text-right"
                      />
                      <span className="text-xs font-mono text-muted-foreground">m</span>
                    </div>
                  </div>

                  <div className="p-2 rounded-lg bg-background border border-border flex items-center justify-between text-xs">
                    <span className="text-muted-foreground text-[11px]">Volumen:</span>
                    <span className="font-mono font-bold text-foreground">{hvacCapacity.volumeM3} m³</span>
                  </div>
                </div>
              </div>

              {/* TIPO DE EQUIPO / SISTEMA DE CLIMATIZACIÓN */}
              <div className="p-3.5 rounded-xl border border-border bg-card space-y-2">
                <span className="text-xs font-bold block text-foreground">
                  Tipo de Sistema / Equipo a instalar:
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { id: 'split', label: 'Split 1x1', desc: 'Unidad int. + ext.' },
                    { id: 'conductos', label: 'Conductos', desc: 'Red fibra Climaver' },
                    { id: 'aerotermia', label: 'Aerotermia', desc: 'Bomba de calor' },
                    { id: 'caldera_gas', label: 'Caldera Gas', desc: 'Calefacción mural' },
                  ].map((eq) => (
                    <button
                      key={eq.id}
                      type="button"
                      onClick={() => setHvacEquipmentType(eq.id as any)}
                      className={`p-2 rounded-lg border text-left transition-all ${
                        hvacEquipmentType === eq.id
                          ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold shadow-xs'
                          : 'border-border bg-muted/20 hover:bg-muted text-foreground'
                      }`}
                    >
                      <span className="text-xs font-bold block">{eq.label}</span>
                      <span className="text-[10px] opacity-80 block">{eq.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-3.5 rounded-xl border border-border bg-card space-y-3">
                  <span className="text-xs font-semibold block">Unidades Split / Equipos</span>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setSplitUnits(Math.max(0, splitUnits - 1))}
                      className="w-8 h-8 rounded-lg border border-border bg-muted flex items-center justify-center"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono text-xl font-bold">{splitUnits}</span>
                    <button
                      type="button"
                      onClick={() => setSplitUnits(splitUnits + 1)}
                      className="w-8 h-8 rounded-lg border border-border bg-muted flex items-center justify-center"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-border bg-card space-y-3">
                  <span className="text-xs font-semibold block">Metros Línea Frigorífica</span>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setMetersRefrigerantLine(Math.max(0, metersRefrigerantLine - 2))}
                      className="w-8 h-8 rounded-lg border border-border bg-muted flex items-center justify-center"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono text-xl font-bold">{metersRefrigerantLine} m</span>
                    <button
                      type="button"
                      onClick={() => setMetersRefrigerantLine(metersRefrigerantLine + 2)}
                      className="w-8 h-8 rounded-lg border border-border bg-muted flex items-center justify-center"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-border bg-card space-y-3">
                  <span className="text-xs font-semibold block">Rejillas Ventilación/Difusión</span>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setGrillesCount(Math.max(0, grillesCount - 1))}
                      className="w-8 h-8 rounded-lg border border-border bg-muted flex items-center justify-center"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono text-xl font-bold">{grillesCount}</span>
                    <button
                      type="button"
                      onClick={() => setGrillesCount(grillesCount + 1)}
                      className="w-8 h-8 rounded-lg border border-border bg-muted flex items-center justify-center"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 5. RESUMEN DE PARTIDAS A GENERAR */}
          <div className="p-4 bg-muted/30 border border-border rounded-xl space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold">
                Partidas técnicas a generar para {activeLocation ? activeLocation.path + ' › ' : ''}{zoneName}:
              </span>
              <span className="text-xs font-mono font-bold text-primary">
                {generatedItems.length} partidas • Subtotal CD: {formatCurrency(previewTotalDirectCost)}
              </span>
            </div>
            <div className="space-y-1.5 max-h-36 overflow-y-auto">
              {generatedItems.map((item, idx) => (
                <div key={idx} className="text-xs flex items-center justify-between p-1.5 rounded bg-card border border-border">
                  <div className="flex items-center gap-2 truncate">
                    <span className="font-mono text-[10px] bg-muted px-1 rounded">{item.code}</span>
                    <span className="font-medium truncate">{item.name}</span>
                    {item.locationPath && (
                      <span className="text-[10px] text-muted-foreground truncate">({item.locationPath})</span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono text-[11px]">
                    <span className="text-muted-foreground">{item.quantity} {item.unit}</span>
                    <span className="font-bold text-primary">{formatCurrency(item.totalCost)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Pie del Modal */}
        <div className="p-4 border-t border-border bg-muted/20 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-muted-foreground text-center sm:text-left">
            Ubicación asignada:{' '}
            <span className="font-semibold text-foreground">
              📍 {activeLocation ? activeLocation.path + ' › ' : ''}{zoneName}
            </span>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-initial px-4 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={generatedItems.length === 0}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 transition-opacity disabled:opacity-50 shadow-xs"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Añadir {generatedItems.length} partidas al capítulo</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
