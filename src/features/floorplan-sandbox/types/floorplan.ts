export interface Point2D {
  x: number;
  y: number;
}

export type RoomType =
  | 'salon'
  | 'cocina'
  | 'bano'
  | 'dormitorio'
  | 'pasillo'
  | 'local'
  | 'nave'
  | 'cuadro'
  | 'otro';

export type RoutingMode = 'ceiling' | 'floor';

export interface FloorLevel {
  id: string;
  name: string;
  elevationOrder: number;
  defaultCeilingHeightCm: number;
  falseCeilingHeightCm?: number;
  routingMode?: RoutingMode;
}

export interface Room2D {
  id: string;
  name: string;
  floorId: string;
  roomType: RoomType;
  /** Vértices del polígono de la estancia en centímetros exactos (cm). */
  polygon: Point2D[];
  ceilingHeightCm: number;
  wallThicknessCm: number;
  hasFalseCeiling?: boolean;
  falseCeilingHeightCm?: number;
  color: string;
}

export type OpeningKind = 'door' | 'passage' | 'window' | 'pillar' | 'downspout';

export type DoorSwing =
  | 'inward-left'
  | 'inward-right'
  | 'outward-left'
  | 'outward-right'
  | 'sliding';

export interface Opening2D {
  id: string;
  floorId: string;
  roomId?: string;
  kind: OpeningKind;
  wallIndex?: number;
  distanceFromCornerCm?: number;
  x: number;
  y: number;
  widthCm: number;
  depthCm?: number;
  heightCm: number;
  sillHeightCm?: number;
  doorSwing?: DoorSwing;
  label?: string;
}

export type MepTrade = 'electricidad' | 'fontaneria' | 'climatizacion';

export type SwitchRockerFunction =
  | 'interruptor'
  | 'conmutador'
  | 'cruzamiento'
  | 'pulsador';

export type MepElementType =
  // Electricidad
  | 'cgmp'
  | 'socket_1'
  | 'socket_2'
  | 'socket_3'
  | 'socket_4'
  | 'switch_1'
  | 'switch_2'
  | 'double_mixed'
  | 'commutator'
  | 'pushbutton'
  | 'light_point'
  | 'led_strip'
  | 'junction_box'
  // Fontanería
  | 'water_af_acs'
  | 'water_af_only'
  | 'drain_pvc'
  | 'wc_drain'
  | 'bidet_drain'
  | 'siphon_box'
  | 'main_drain_downspout'
  | 'shutoff_valve'
  | 'boiler_heater'
  | 'manifold'
  | 'bathtub_shower'
  // Climatización
  | 'split_indoor'
  | 'outdoor_unit'
  | 'radiator'
  | 'thermostat';

export type MepMountTarget = 'wall' | 'ceiling' | 'floor';

export type DrainMount = 'floor' | 'wall';

export type DrainDiameterMm = 32 | 40 | 50 | 110;

export interface MepElement2D {
  id: string;
  floorId: string;
  roomId?: string;
  trade: MepTrade;
  type: MepElementType;
  mount: MepMountTarget;
  wallIndex?: number;
  distanceFromCornerCm?: number;
  heightFromFloorCm: number;
  x: number;
  y: number;
  lengthCm?: number;
  widthCm?: number;
  ip44?: boolean;
  rocker1Type?: SwitchRockerFunction;
  rocker2Type?: SwitchRockerFunction;
  drainMount?: DrainMount;
  drainDiameterMm?: DrainDiameterMm;
  label?: string;
}

export interface BackgroundUnderlay {
  id: string;
  floorId: string;
  dataUrl: string;
  fileName: string;
  naturalWidthPx: number;
  naturalHeightPx: number;
  pixelsPerCm: number;
  opacity: number;
  offsetXCm: number;
  offsetYCm: number;
  locked?: boolean;
}

export interface LayerVisibility {
  dimensions: boolean;
  openings: boolean;
  electricidad: boolean;
  fontaneria: boolean;
  climatizacion: boolean;
  underlay: boolean;
  grid: boolean;
  routingElectricidad: boolean;
  routingFontaneria: boolean;
  routingClima: boolean;
  wetZones: boolean;
  lidarMesh: boolean;
}

export type SnapSizeCm = 0 | 1 | 5 | 10 | 25 | 50 | 100;

export type SnapMode = SnapSizeCm;

export type ViewportMode = '2d' | '3d' | 'split' | 'elevations';

export interface FloorplanSnapshot {
  id: string;
  floorId: string;
  floorName: string;
  mode: '2d' | '3d' | 'elevation';
  label: string;
  dataUrl: string;
  createdAt: string;
}

export interface LidarMeshTransform {
  opacity: number;
  scale: number;
  rotationYDeg: number;
  offsetXCm: number;
  offsetYCm: number;
  offsetZCm: number;
}

export interface FloorplanProject {
  schemaVersion: 1;
  id: string;
  name: string;
  updatedAt: string;
  activeFloorId: string;
  contingencyPercent?: number;
  floors: FloorLevel[];
  rooms: Room2D[];
  openings: Opening2D[];
  mepElements: MepElement2D[];
  underlays: Record<string, BackgroundUnderlay | undefined>;
  snapshots?: FloorplanSnapshot[];
}

export type EditorSelection =
  | { kind: 'room'; id: string }
  | { kind: 'opening'; id: string }
  | { kind: 'mep'; id: string }
  | null;

export type EditorToolMode =
  | { kind: 'select' }
  | { kind: 'pan' }
  | { kind: 'draw-room'; roomType: RoomType; name: string }
  | { kind: 'place-opening'; openingKind: OpeningKind }
  | { kind: 'place-mep'; mepType: MepElementType }
  | { kind: 'calibrate-image' };

// ── Fase 2.2: Normativa, Volúmenes de Baño, Trazado Ortogonal y Mediciones ────

export type NormativeAlertSeverity = 'critical' | 'warning';

export interface NormativeAlert {
  id: string;
  severity: NormativeAlertSeverity;
  normativeRef: string;
  elementId?: string;
  roomId?: string;
  title: string;
  description: string;
  suggestedFix: string;
  quickAction?: {
    kind: 'enable-ip44';
    elementId: string;
  };
}

export interface Rect2D {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WetZoneVolumeBounds {
  sourceElementId: string;
  roomId?: string;
  v1Rect: Rect2D;
  v2Rect: Rect2D;
  v3Rect: Rect2D;
}

export type RouteLineKind =
  | 'elec_c1_lighting'
  | 'elec_c2_sockets'
  | 'water_af'
  | 'water_acs'
  | 'drain_pvc'
  | 'clima_refrig'
  | 'clima_heating';

export interface ComputedRouteSegment {
  id: string;
  trade: MepTrade;
  kind: RouteLineKind;
  label: string;
  points: Point2D[];
  fromZCm?: number;
  toZCm?: number;
  routeZCm?: number;
  ceilingLegStartIndex?: number;
  isUpperWallBand?: boolean;
  roomHasFalseCeiling?: boolean;
  isHorizontalWallBridge?: boolean;
  sharedVerticalChannelCm?: number;
  wallRef?: { roomId: string; wallIndex: number };
  diameterMm?: DrainDiameterMm;
  horizontalMeters: number;
  verticalMeters: number;
  netMeters: number;
  grossMeters: number;
  fromElementId?: string;
  toElementId?: string;
  usesProvisionalOrigin?: boolean;
  detourCount: number;
}

export interface QuantityTakeoffLine {
  code: string;
  trade: MepTrade;
  label: string;
  spec: string;
  unit: 'm' | 'ud';
  netQuantity: number;
  grossQuantity: number;
}

export interface FloorplanQuantityTakeoff {
  floorId: string;
  routingMode: RoutingMode;
  contingencyPercent: number;
  lines: QuantityTakeoffLine[];
  totals: {
    elecC1NetM: number;
    elecC1GrossM: number;
    elecC2NetM: number;
    elecC2GrossM: number;
    waterAfNetM: number;
    waterAfGrossM: number;
    waterAcsNetM: number;
    waterAcsGrossM: number;
    drainPvcNetM: number;
    drainPvcGrossM: number;
    drainPvcByDiameter?: {
      d32NetM: number;
      d32GrossM: number;
      d40NetM: number;
      d40GrossM: number;
      d50NetM: number;
      d50GrossM: number;
      d110NetM: number;
      d110GrossM: number;
    };
    siphonBoxesCount?: number;
    climaRefrigNetM: number;
    climaRefrigGrossM: number;
    climaHeatingNetM: number;
    climaHeatingGrossM: number;
    plumbingFixingsCount: number;
    climaFixingsCount: number;
    junctionBoxesCount: number;
    mechanismsCount: number;
    waterPointsCount: number;
    climaUnitsCount: number;
  };
}
