import type { Discipline, Estimate, LineItem } from '../../types/domain';
import { roundMoney, toDecimal } from '../math/money';
import { recalculateEstimateFinancials } from '../math/pricing-ladder';

export interface BaseCatalogComponent {
  resourceId: string;
  code: string;
  name: string;
  unit: string;
  discipline: Discipline;
  category: string;
  baseMarketPrice: number;
  notes?: string;
}

export interface SupplierCompany {
  id: string;
  name: string;
}

export interface SupplierQuoteEntry {
  pvpPrice: number;
  discountPercent: number;
  netCost: number;
}

/**
 * Matrix indexed by [resourceId][supplierId]
 */
export type SupplierPriceMatrix = Record<string, Record<string, SupplierQuoteEntry>>;

/**
 * Selected supplier ID per resourceId ('base' or undefined means market base price)
 */
export type ActiveSupplierSelections = Record<string, string>;

export interface BaseMarketOverrideEntry {
  pvp?: number;
  discountPct?: number;
}

export type BaseMarketOverridesMap = Record<string, BaseMarketOverrideEntry>;

export interface MaterialOverrideEntry {
  id: string;
  resourceId: string;
  name: string;
  pvpPrice: number;
  discountPercent: number;
  netCost: number;
}

export interface LaborRateEntry {
  id: string;
  role: string;
  hourlyRate: number;
  rateWithMaterials?: number;
  rateLaborOnly?: number;
}

export interface CatalogAdminContext {
  laborRates?: LaborRateEntry[];
  materialOverrides?: MaterialOverrideEntry[];
  suppliers?: SupplierCompany[];
  supplierPriceMatrix?: SupplierPriceMatrix;
  activeSupplierSelections?: ActiveSupplierSelections;
  baseMarketOverrides?: BaseMarketOverridesMap;
}

export const DEFAULT_LABOR_WITH_MATERIALS_BY_ID: Record<
  'lr-elec' | 'lr-font' | 'lr-frig' | 'lr-ayud',
  number
> = {
  'lr-elec': 28.0,
  'lr-font': 27.5,
  'lr-frig': 32.0,
  'lr-ayud': 22.0,
};

export const DEFAULT_LABOR_ONLY_BY_ID: Record<
  'lr-elec' | 'lr-font' | 'lr-frig' | 'lr-ayud',
  number
> = {
  'lr-elec': 37.0,
  'lr-font': 36.0,
  'lr-frig': 42.0,
  'lr-ayud': 28.0,
};

/**
 * Consolidated catalog of standard base components used across RIBAX
 * (room-generator.ts + assembly-expansion.ts) with Spain market base prices.
 */
export const BASE_COMPONENTS_CATALOG: BaseCatalogComponent[] = [
  // ── ELECTRICIDAD ──────────────────────────────────────────────────────────
  {
    resourceId: 'res-cable-h07z1',
    code: 'MAT-EL-01',
    name: 'Conductores H07Z1-K (F+N+TT) libre de halógenos',
    unit: 'm',
    discipline: 'electricidad',
    category: 'Cableado y Canalización',
    baseMarketPrice: 1.56,
    notes: 'Terna de 3 conductores (0,52 €/m × 3)',
  },
  {
    resourceId: 'res-cable-15',
    code: 'MAT-EL-02',
    name: 'Cable H07Z1-K 1,5 mm² (unipolar)',
    unit: 'm',
    discipline: 'electricidad',
    category: 'Cableado y Canalización',
    baseMarketPrice: 0.45,
  },
  {
    resourceId: 'res-tubo-m20',
    code: 'MAT-EL-03',
    name: 'Tubo corrugado M20 no propagador de la llama',
    unit: 'm',
    discipline: 'electricidad',
    category: 'Cableado y Canalización',
    baseMarketPrice: 0.65,
  },
  {
    resourceId: 'res-tubo-20',
    code: 'MAT-EL-04',
    name: 'Tubo corrugado M20 libre de halógenos (Kit)',
    unit: 'm',
    discipline: 'electricidad',
    category: 'Cableado y Canalización',
    baseMarketPrice: 0.6,
  },
  {
    resourceId: 'res-enchufe-std-baja',
    code: 'MAT-EL-05',
    name: 'Base enchufe simple 16A 250V (Gama Básica)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 4.8,
  },
  {
    resourceId: 'res-enchufe-std-media',
    code: 'MAT-EL-06',
    name: 'Base enchufe simple 16A 250V (Gama Media)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 7.2,
  },
  {
    resourceId: 'res-enchufe-std-alta',
    code: 'MAT-EL-07',
    name: 'Base enchufe simple 16A 250V (Gama Alta)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 16.5,
  },
  {
    resourceId: 'res-enchufe-ip44-baja',
    code: 'MAT-EL-08',
    name: 'Base enchufe estanca IP44 (Gama Básica)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 9.8,
  },
  {
    resourceId: 'res-enchufe-ip44-media',
    code: 'MAT-EL-09',
    name: 'Base enchufe estanca IP44 (Gama Media)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 12.5,
  },
  {
    resourceId: 'res-enchufe-ip44-alta',
    code: 'MAT-EL-10',
    name: 'Base enchufe estanca IP44 (Gama Alta)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 22.0,
  },
  {
    resourceId: 'res-enchufe2-std-baja',
    code: 'MAT-EL-11',
    name: 'Base doble enchufe 16A (Gama Básica)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 9.5,
  },
  {
    resourceId: 'res-enchufe2-std-media',
    code: 'MAT-EL-12',
    name: 'Base doble enchufe 16A (Gama Media)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 13.8,
  },
  {
    resourceId: 'res-enchufe2-std-alta',
    code: 'MAT-EL-13',
    name: 'Base doble enchufe 16A (Gama Alta)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 29.5,
  },
  {
    resourceId: 'res-enchufe2-ip44-media',
    code: 'MAT-EL-14',
    name: 'Base doble enchufe IP44 monobloc (Gama Media)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 22.0,
  },
  {
    resourceId: 'res-mec-conmutador',
    code: 'MAT-EL-15',
    name: 'Mecanismo conmutador 10AX 250V con marco',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 6.5,
  },
  {
    resourceId: 'res-mec-doble-media',
    code: 'MAT-EL-16',
    name: 'Interruptor doble 2 teclas 10AX (Gama Media)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 8.8,
  },
  {
    resourceId: 'res-mec-extra-media',
    code: 'MAT-EL-17',
    name: 'Interruptor / pulsador adicional 10AX (Gama Media)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 6.5,
  },
  // Enchufes Triples (3 tomas) y Cuádruples (4 tomas)
  {
    resourceId: 'res-enchufe3-std-baja',
    code: 'MAT-EL-18',
    name: 'Base triple enchufe 16A con marco triple (Gama Básica)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 14.5,
  },
  {
    resourceId: 'res-enchufe3-std-media',
    code: 'MAT-EL-19',
    name: 'Base triple enchufe 16A con marco triple (Gama Media)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 21.0,
  },
  {
    resourceId: 'res-enchufe3-std-alta',
    code: 'MAT-EL-20',
    name: 'Base triple enchufe 16A con marco triple (Gama Alta)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 44.0,
  },
  {
    resourceId: 'res-enchufe3-ip44-media',
    code: 'MAT-EL-21',
    name: 'Base triple enchufe IP44 estanca (Gama Media)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 33.5,
  },
  {
    resourceId: 'res-enchufe4-std-baja',
    code: 'MAT-EL-22',
    name: 'Base cuádruple enchufe 16A con marco cuádruple (Gama Básica)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 19.5,
  },
  {
    resourceId: 'res-enchufe4-std-media',
    code: 'MAT-EL-23',
    name: 'Base cuádruple enchufe 16A con marco cuádruple (Gama Media)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 28.5,
  },
  {
    resourceId: 'res-enchufe4-std-alta',
    code: 'MAT-EL-24',
    name: 'Base cuádruple enchufe 16A con marco cuádruple (Gama Alta)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 59.0,
  },
  {
    resourceId: 'res-enchufe4-ip44-media',
    code: 'MAT-EL-25',
    name: 'Base cuádruple enchufe IP44 estanca (Gama Media)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 45.0,
  },
  // Secciones explícitas de cableado unipolar, manguera multipolar y tubos
  {
    resourceId: 'res-cable-25',
    code: 'MAT-EL-26',
    name: 'Cable unipolar H07Z1-K 2,5 mm² libre de halógenos',
    unit: 'm',
    discipline: 'electricidad',
    category: 'Cableado y Canalización',
    baseMarketPrice: 0.65,
  },
  {
    resourceId: 'res-cable-40',
    code: 'MAT-EL-27',
    name: 'Cable unipolar H07Z1-K 4 mm² libre de halógenos',
    unit: 'm',
    discipline: 'electricidad',
    category: 'Cableado y Canalización',
    baseMarketPrice: 1.05,
  },
  {
    resourceId: 'res-cable-60',
    code: 'MAT-EL-28',
    name: 'Cable unipolar H07Z1-K 6 mm² libre de halógenos',
    unit: 'm',
    discipline: 'electricidad',
    category: 'Cableado y Canalización',
    baseMarketPrice: 1.55,
  },
  {
    resourceId: 'res-tubo-m16',
    code: 'MAT-EL-29',
    name: 'Tubo corrugado M16 libre de halógenos (Alumbrado C1)',
    unit: 'm',
    discipline: 'electricidad',
    category: 'Cableado y Canalización',
    baseMarketPrice: 0.48,
  },
  {
    resourceId: 'res-tubo-m25',
    code: 'MAT-EL-30',
    name: 'Tubo corrugado M25 libre de halógenos (4-6 mm²)',
    unit: 'm',
    discipline: 'electricidad',
    category: 'Cableado y Canalización',
    baseMarketPrice: 0.92,
  },
  {
    resourceId: 'res-manguera-3g15',
    code: 'MAT-EL-31',
    name: 'Manguera multipolar RZ1-K / H07Z1-K 3G1,5 mm²',
    unit: 'm',
    discipline: 'electricidad',
    category: 'Cableado y Canalización',
    baseMarketPrice: 1.48,
  },
  {
    resourceId: 'res-manguera-3g25',
    code: 'MAT-EL-32',
    name: 'Manguera multipolar RZ1-K / H07Z1-K 3G2,5 mm²',
    unit: 'm',
    discipline: 'electricidad',
    category: 'Cableado y Canalización',
    baseMarketPrice: 2.15,
  },
  {
    resourceId: 'res-manguera-3g4',
    code: 'MAT-EL-33',
    name: 'Manguera multipolar RZ1-K / H07Z1-K 3G4 mm²',
    unit: 'm',
    discipline: 'electricidad',
    category: 'Cableado y Canalización',
    baseMarketPrice: 3.45,
  },
  {
    resourceId: 'res-manguera-3g6',
    code: 'MAT-EL-34',
    name: 'Manguera multipolar RZ1-K / H07Z1-K 3G6 mm²',
    unit: 'm',
    discipline: 'electricidad',
    category: 'Cableado y Canalización',
    baseMarketPrice: 5.1,
  },
  // Cajas de registro y regletas
  {
    resourceId: 'res-caja-reg-100',
    code: 'MAT-EL-35',
    name: 'Caja de registro/derivación empotrable 100×100×45 mm',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Cajas y Conexionado',
    baseMarketPrice: 2.9,
  },
  {
    resourceId: 'res-caja-reg-160',
    code: 'MAT-EL-36',
    name: 'Caja de registro/derivación empotrable 160×100×50 mm',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Cajas y Conexionado',
    baseMarketPrice: 4.6,
  },
  {
    resourceId: 'res-regleta-conex',
    code: 'MAT-EL-37',
    name: 'Regleta / borna de conexión rápida 2,5-6 mm²',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Cajas y Conexionado',
    baseMarketPrice: 0.75,
  },
  // Luminarias directas e indirectas
  {
    resourceId: 'res-lum-downlight',
    code: 'MAT-EL-38',
    name: 'Downlight LED empotrable 12-18W 4000K con driver',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Iluminación LED',
    baseMarketPrice: 14.5,
  },
  {
    resourceId: 'res-lum-plafon',
    code: 'MAT-EL-39',
    name: 'Plafón / Lámpara de techo LED 24W',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Iluminación LED',
    baseMarketPrice: 26.0,
  },
  {
    resourceId: 'res-lum-pantalla',
    code: 'MAT-EL-40',
    name: 'Pantalla / Tubo LED lineal estanca IP65 120cm',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Iluminación LED',
    baseMarketPrice: 29.0,
  },
  {
    resourceId: 'res-tira-led',
    code: 'MAT-EL-41',
    name: 'Tira LED COB/SMD 24V alta eficiencia',
    unit: 'm',
    discipline: 'electricidad',
    category: 'Iluminación LED',
    baseMarketPrice: 7.5,
  },
  {
    resourceId: 'res-perfil-led-alu',
    code: 'MAT-EL-42',
    name: 'Perfil de aluminio anodizado con difusor opal para tira LED',
    unit: 'm',
    discipline: 'electricidad',
    category: 'Iluminación LED',
    baseMarketPrice: 6.2,
  },
  {
    resourceId: 'res-driver-led',
    code: 'MAT-EL-43',
    name: 'Fuente de alimentación / Driver LED 24V 100W',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Iluminación LED',
    baseMarketPrice: 24.0,
  },
  // Cuadros Generales CGMP
  {
    resourceId: 'res-cgmp-basica',
    code: 'MAT-EL-44',
    name: 'Envolvente y aparamenta CGMP Electrificación Básica (5 circuitos)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Cuadros de Protección',
    baseMarketPrice: 165.0,
  },
  {
    resourceId: 'res-cgmp-elevada',
    code: 'MAT-EL-45',
    name: 'Envolvente y aparamenta CGMP Electrificación Elevada (8-12 circuitos)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Cuadros de Protección',
    baseMarketPrice: 285.0,
  },
  {
    resourceId: 'res-cgmp-industrial',
    code: 'MAT-EL-46',
    name: 'Cuadro General CGMP Local / Nave / Trifásico',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Cuadros de Protección',
    baseMarketPrice: 460.0,
  },
  // Mecanismos adicionales (Simple, Cruzamiento, Pulsador, Doble mixto) y Protecciones individuales CGMP
  {
    resourceId: 'res-mec-simple',
    code: 'MAT-EL-47',
    name: 'Interruptor simple 10AX 250V con marco (Gama Media)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 5.8,
  },
  {
    resourceId: 'res-mec-cruzamiento',
    code: 'MAT-EL-48',
    name: 'Mecanismo de cruzamiento 10AX 250V con marco (Gama Media)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 9.2,
  },
  {
    resourceId: 'res-mec-pulsador',
    code: 'MAT-EL-49',
    name: 'Pulsador timbre / alumbrado 10AX 250V con marco (Gama Media)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 6.4,
  },
  {
    resourceId: 'res-mec-doble-mixto',
    code: 'MAT-EL-50',
    name: 'Mecanismo doble mixto (interruptor + enchufe / doble conmutador)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Mecanismos Eléctricos',
    baseMarketPrice: 14.5,
  },
  {
    resourceId: 'res-cgmp-iga',
    code: 'MAT-EL-51',
    name: 'Interruptor General Automático IGA 2P 40A curva C (6 kA)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Cuadros de Protección',
    baseMarketPrice: 26.5,
  },
  {
    resourceId: 'res-cgmp-id',
    code: 'MAT-EL-52',
    name: 'Interruptor Diferencial ID 2P 40A 30 mA Clase A superinmunizado',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Cuadros de Protección',
    baseMarketPrice: 38.0,
  },
  {
    resourceId: 'res-cgmp-pia',
    code: 'MAT-EL-53',
    name: 'Pequeño Interruptor Automático PIA 1P+N (10A / 16A / 20A / 25A)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Cuadros de Protección',
    baseMarketPrice: 9.8,
  },
  {
    resourceId: 'res-cgmp-sobretensiones',
    code: 'MAT-EL-54',
    name: 'Protector sobretensiones permanentes + transitorias (IGA + SPD)',
    unit: 'ud',
    discipline: 'electricidad',
    category: 'Cuadros de Protección',
    baseMarketPrice: 89.0,
  },

  // ── FONTANERÍA Y ACS ──────────────────────────────────────────────────────
  {
    resourceId: 'res-pipe-multi',
    code: 'MAT-FO-01',
    name: 'Tubo multicapa aislado Ø20 mm',
    unit: 'm',
    discipline: 'fontaneria',
    category: 'Tubería y Distribución',
    baseMarketPrice: 4.8,
  },
  {
    resourceId: 'res-tubo-multi-20',
    code: 'MAT-FO-02',
    name: 'Tubo multicapa aislado Ø20 mm (Kit tirada)',
    unit: 'm',
    discipline: 'fontaneria',
    category: 'Tubería y Distribución',
    baseMarketPrice: 2.4,
  },
  {
    resourceId: 'res-font-pt',
    code: 'MAT-FO-03',
    name: 'Codo terminal con placa (toma AF+ACS)',
    unit: 'ud',
    discipline: 'fontaneria',
    category: 'Accesorios y Valvulería',
    baseMarketPrice: 12.25,
    notes: 'Precio por cada codo (una toma AF+ACS lleva 2 codos)',
  },
  {
    resourceId: 'res-font-pt-af',
    code: 'MAT-FO-04',
    name: 'Codo terminal con placa (toma Solo AF)',
    unit: 'ud',
    discipline: 'fontaneria',
    category: 'Accesorios y Valvulería',
    baseMarketPrice: 12.25,
  },
  {
    resourceId: 'res-codo-prensado',
    code: 'MAT-FO-05',
    name: 'Accesorios prensar multicapa (codos / tés)',
    unit: 'ud',
    discipline: 'fontaneria',
    category: 'Accesorios y Valvulería',
    baseMarketPrice: 3.2,
  },
  {
    resourceId: 'res-drain-pvc',
    code: 'MAT-FO-06',
    name: 'Tubo y piezas PVC evacuación Ø40-50 mm',
    unit: 'ud',
    discipline: 'fontaneria',
    category: 'Evacuación CTE HS 5',
    baseMarketPrice: 14.0,
  },
  {
    resourceId: 'res-valve-esfera',
    code: 'MAT-FO-07',
    name: 'Llave de corte de esfera 1/2" con placa',
    unit: 'ud',
    discipline: 'fontaneria',
    category: 'Accesorios y Valvulería',
    baseMarketPrice: 18.5,
  },
  {
    resourceId: 'res-termo_electrico',
    code: 'MAT-FO-08',
    name: 'Termo eléctrico mural 80-100L vitrificado',
    unit: 'ud',
    discipline: 'fontaneria',
    category: 'Producción ACS',
    baseMarketPrice: 210.0,
  },
  {
    resourceId: 'res-aerotermia_acs',
    code: 'MAT-FO-09',
    name: 'Bomba de calor Aerotermia ACS 150-200L',
    unit: 'ud',
    discipline: 'fontaneria',
    category: 'Producción ACS',
    baseMarketPrice: 1450.0,
  },
  {
    resourceId: 'res-caldera_gas',
    code: 'MAT-FO-10',
    name: 'Caldera mural mixta de condensación a gas',
    unit: 'ud',
    discipline: 'fontaneria',
    category: 'Producción ACS',
    baseMarketPrice: 980.0,
  },
  {
    resourceId: 'res-fijacion-font',
    code: 'MAT-FO-11',
    name: 'Fijación tubería (grapa/abrazadera con taco, tornillo y brida)',
    unit: 'ud',
    discipline: 'fontaneria',
    category: 'Fijaciones y Soportería',
    baseMarketPrice: 0.85,
  },
  {
    resourceId: 'res-fijacion-pvc',
    code: 'MAT-FO-12',
    name: 'Abrazadera PVC Ø40-50mm con taco y tornillo',
    unit: 'ud',
    discipline: 'fontaneria',
    category: 'Fijaciones y Soportería',
    baseMarketPrice: 1.35,
  },
  // Tubería multicapa Ø16/Ø25, colectores, valvulería y evacuación PVC Ø32/40/50/110 + sifones
  {
    resourceId: 'res-tubo-multi-16',
    code: 'MAT-FO-13',
    name: 'Tubo multicapa aislado Ø16 mm (ramales AF / ACS)',
    unit: 'm',
    discipline: 'fontaneria',
    category: 'Tubería y Distribución',
    baseMarketPrice: 2.15,
  },
  {
    resourceId: 'res-tubo-multi-25',
    code: 'MAT-FO-14',
    name: 'Tubo multicapa aislado Ø25 mm (montantes y distribución general)',
    unit: 'm',
    discipline: 'fontaneria',
    category: 'Tubería y Distribución',
    baseMarketPrice: 3.9,
  },
  {
    resourceId: 'res-colector-font',
    code: 'MAT-FO-15',
    name: 'Colector distribuidor latón AF/ACS 4-6 salidas con válvulas',
    unit: 'ud',
    discipline: 'fontaneria',
    category: 'Tubería y Distribución',
    baseMarketPrice: 68.0,
  },
  {
    resourceId: 'res-valvula-escuadra',
    code: 'MAT-FO-16',
    name: 'Llave de escuadra cromada 1/2" × 3/8" con filtro integrado',
    unit: 'ud',
    discipline: 'fontaneria',
    category: 'Accesorios y Valvulería',
    baseMarketPrice: 7.8,
  },
  {
    resourceId: 'res-valvula-reductora',
    code: 'MAT-FO-17',
    name: 'Válvula reductora de presión 3/4" con manómetro y retención',
    unit: 'ud',
    discipline: 'fontaneria',
    category: 'Accesorios y Valvulería',
    baseMarketPrice: 44.0,
  },
  {
    resourceId: 'res-pvc-32',
    code: 'MAT-FO-18',
    name: 'Tubo evacuación PVC serie B Ø32 mm (lavabos / bidés)',
    unit: 'm',
    discipline: 'fontaneria',
    category: 'Evacuación CTE HS 5',
    baseMarketPrice: 2.4,
  },
  {
    resourceId: 'res-pvc-40',
    code: 'MAT-FO-19',
    name: 'Tubo evacuación PVC serie B Ø40 mm (duchas / fregaderos)',
    unit: 'm',
    discipline: 'fontaneria',
    category: 'Evacuación CTE HS 5',
    baseMarketPrice: 2.95,
  },
  {
    resourceId: 'res-pvc-50',
    code: 'MAT-FO-20',
    name: 'Tubo evacuación PVC serie B Ø50 mm (derivaciones y colectores)',
    unit: 'm',
    discipline: 'fontaneria',
    category: 'Evacuación CTE HS 5',
    baseMarketPrice: 3.6,
  },
  {
    resourceId: 'res-pvc-110-bajante',
    code: 'MAT-FO-21',
    name: 'Bajante / Colector evacuación PVC insonorizado Ø110 mm',
    unit: 'm',
    discipline: 'fontaneria',
    category: 'Evacuación CTE HS 5',
    baseMarketPrice: 12.8,
  },
  {
    resourceId: 'res-bote-sifonico',
    code: 'MAT-FO-22',
    name: 'Bote sifónico PVC empotrable Ø110 mm con tapa cromada',
    unit: 'ud',
    discipline: 'fontaneria',
    category: 'Evacuación CTE HS 5',
    baseMarketPrice: 16.5,
  },
  {
    resourceId: 'res-sifon-sanitario',
    code: 'MAT-FO-23',
    name: 'Sifón individual botella / extensible para lavabo o fregadero',
    unit: 'ud',
    discipline: 'fontaneria',
    category: 'Evacuación CTE HS 5',
    baseMarketPrice: 11.5,
  },

  // ── CLIMATIZACIÓN / RITE ──────────────────────────────────────────────────
  {
    resourceId: 'res-copper-refrig',
    code: 'MAT-CL-01',
    name: 'Bitubo cobre frigorífico aislado 1/4"-3/8"',
    unit: 'm',
    discipline: 'climatizacion',
    category: 'Líneas Frigoríficas',
    baseMarketPrice: 9.8,
  },
  {
    resourceId: 'res-tubo-cobre-clima',
    code: 'MAT-CL-02',
    name: 'Línea bitubo cobre aislado 1/4"-3/8" (Kit)',
    unit: 'm',
    discipline: 'climatizacion',
    category: 'Líneas Frigoríficas',
    baseMarketPrice: 8.5,
  },
  {
    resourceId: 'res-split-pack',
    code: 'MAT-CL-03',
    name: 'Soportes escuadra, silentblocks y material montaje Split',
    unit: 'ud',
    discipline: 'climatizacion',
    category: 'Equipos y Soportes',
    baseMarketPrice: 145.0,
  },
  {
    resourceId: 'res-soporte-clima',
    code: 'MAT-CL-04',
    name: 'Juego de soportes escuadra con silentblocks (Kit)',
    unit: 'ud',
    discipline: 'climatizacion',
    category: 'Equipos y Soportes',
    baseMarketPrice: 24.0,
  },
  {
    resourceId: 'res-conductos-climaver',
    code: 'MAT-CL-05',
    name: 'Paneles fibra mineral Climaver y fijaciones',
    unit: 'ud',
    discipline: 'climatizacion',
    category: 'Conductos y Difusión',
    baseMarketPrice: 420.0,
  },
  {
    resourceId: 'res-grille-alu',
    code: 'MAT-CL-06',
    name: 'Rejilla de aluminio con regulación de caudal',
    unit: 'ud',
    discipline: 'climatizacion',
    category: 'Conductos y Difusión',
    baseMarketPrice: 32.0,
  },
  {
    resourceId: 'res-fijacion-clima',
    code: 'MAT-CL-07',
    name: 'Abrazadera isofónica / bridas + taco y tornillo (clima)',
    unit: 'ud',
    discipline: 'climatizacion',
    category: 'Fijaciones y Soportería',
    baseMarketPrice: 1.45,
  },
  // Equipos Split, Conductos, Aerotermia, Calderas, Radiadores, Termostatos, Conductos Chapa y Drenaje
  {
    resourceId: 'res-clima-split-pared',
    code: 'MAT-CL-08',
    name: 'Equipo Split pared Inverter 1×1 (2,5–3,5 kW / 3.000 fg/h)',
    unit: 'ud',
    discipline: 'climatizacion',
    category: 'Equipos de Climatización',
    baseMarketPrice: 485.0,
  },
  {
    resourceId: 'res-clima-unidad-exterior',
    code: 'MAT-CL-09',
    name: 'Unidad exterior Multisplit / VRV Inverter (5–8 kW)',
    unit: 'ud',
    discipline: 'climatizacion',
    category: 'Equipos de Climatización',
    baseMarketPrice: 1180.0,
  },
  {
    resourceId: 'res-clima-maquina-conductos',
    code: 'MAT-CL-10',
    name: 'Máquina de conductos Inverter baja silueta (5–7 kW)',
    unit: 'ud',
    discipline: 'climatizacion',
    category: 'Equipos de Climatización',
    baseMarketPrice: 1350.0,
  },
  {
    resourceId: 'res-clima-aerotermia',
    code: 'MAT-CL-11',
    name: 'Bomba de calor Aerotermia Aire-Agua Bibloc/Monobloc (8–10 kW)',
    unit: 'ud',
    discipline: 'climatizacion',
    category: 'Equipos de Climatización',
    baseMarketPrice: 3650.0,
  },
  {
    resourceId: 'res-clima-caldera-condensacion',
    code: 'MAT-CL-12',
    name: 'Caldera mural de condensación calefacción + ACS (24–28 kW)',
    unit: 'ud',
    discipline: 'climatizacion',
    category: 'Calefacción y Calderas',
    baseMarketPrice: 1120.0,
  },
  {
    resourceId: 'res-clima-radiador',
    code: 'MAT-CL-13',
    name: 'Radiador aluminio inyectado 6-8 elementos con llave y detentor',
    unit: 'ud',
    discipline: 'climatizacion',
    category: 'Calefacción y Calderas',
    baseMarketPrice: 115.0,
  },
  {
    resourceId: 'res-clima-termostato',
    code: 'MAT-CL-14',
    name: 'Termostato / Cronotermostato digital programable WiFi',
    unit: 'ud',
    discipline: 'climatizacion',
    category: 'Control y Regulación',
    baseMarketPrice: 78.0,
  },
  {
    resourceId: 'res-clima-linea-frigo-12',
    code: 'MAT-CL-15',
    name: 'Línea frigorífica bitubo cobre aislado 1/4"-1/2" (equipos 5-7 kW)',
    unit: 'm',
    discipline: 'climatizacion',
    category: 'Líneas Frigoríficas',
    baseMarketPrice: 13.4,
  },
  {
    resourceId: 'res-clima-conducto-chapa',
    code: 'MAT-CL-16',
    name: 'Conducto chapa galvanizada rectangular/circular aislado',
    unit: 'm²',
    discipline: 'climatizacion',
    category: 'Conductos y Difusión',
    baseMarketPrice: 34.0,
  },
  {
    resourceId: 'res-clima-drenaje-condensados',
    code: 'MAT-CL-17',
    name: 'Red drenaje condensados PVC/flexible Ø20-32 mm con sifón seco',
    unit: 'm',
    discipline: 'climatizacion',
    category: 'Drenaje y Auxiliares',
    baseMarketPrice: 3.2,
  },

  // ── MAQUINARIA Y MEDIOS AUXILIARES (EQUIPOS / OTROS) ──────────────────────
  {
    resourceId: 'res-maq-corona',
    code: 'MAQ-01',
    name: 'Alquiler perforadora con corona de diamante',
    unit: 'jornada',
    discipline: 'general',
    category: 'Maquinaria y Medios',
    baseMarketPrice: 95.0,
  },
  {
    resourceId: 'res-maq-rozadora',
    code: 'MAQ-02',
    name: 'Rozadora industrial con aspirador de polvo',
    unit: 'jornada',
    discipline: 'general',
    category: 'Maquinaria y Medios',
    baseMarketPrice: 65.0,
  },
  {
    resourceId: 'res-maq-andamio',
    code: 'MAQ-03',
    name: 'Andamio móvil / plataforma elevadora',
    unit: 'jornada',
    discipline: 'general',
    category: 'Maquinaria y Medios',
    baseMarketPrice: 85.0,
  },
  {
    resourceId: 'res-maq-contenedor',
    code: 'MAQ-04',
    name: 'Contenedor de escombros y gestión de residuos (RCD)',
    unit: 'ud',
    discipline: 'general',
    category: 'Maquinaria y Medios',
    baseMarketPrice: 185.0,
  },
  {
    resourceId: 'res-maq-vacio',
    code: 'MAQ-05',
    name: 'Equipo de vacío, manómetros y recuperadora de gases',
    unit: 'jornada',
    discipline: 'general',
    category: 'Maquinaria y Medios',
    baseMarketPrice: 55.0,
  },
];

/**
 * Calculates net cost = PVP * (1 - discount% / 100) using strict Decimal.js precision.
 */
export function calculateSupplierNetCost(
  pvpPrice: number,
  discountPercent: number
): number {
  const pvp = toDecimal(pvpPrice);
  if (pvp.lessThanOrEqualTo(0)) return 0;

  const dto = toDecimal(discountPercent);
  const clampedDto = dto.lessThan(0)
    ? toDecimal(0)
    : dto.greaterThan(100)
    ? toDecimal(100)
    : dto;

  const multiplier = toDecimal(1).minus(clampedDto.dividedBy(100));
  return roundMoney(pvp.times(multiplier));
}

export interface BestSupplierResult {
  supplierId: string;
  supplierName: string;
  quote: SupplierQuoteEntry;
}

/**
 * Finds the supplier offering the lowest valid netCost (> 0) for a given component.
 */
export function findBestSupplierForComponent(
  resourceId: string,
  suppliers: SupplierCompany[],
  matrix: SupplierPriceMatrix
): BestSupplierResult | null {
  const row = matrix[resourceId];
  if (!row || suppliers.length === 0) return null;

  let best: BestSupplierResult | null = null;
  for (const sup of suppliers) {
    const quote = row[sup.id];
    if (!quote || quote.pvpPrice <= 0) continue;
    const netCost = calculateSupplierNetCost(quote.pvpPrice, quote.discountPercent);
    if (
      best === null ||
      toDecimal(netCost).lessThan(toDecimal(best.quote.netCost))
    ) {
      best = {
        supplierId: sup.id,
        supplierName: sup.name,
        quote: {
          ...quote,
          netCost,
        },
      };
    }
  }
  return best;
}

export interface EffectiveComponentResolution {
  sourceType: 'base' | 'supplier';
  supplierId: string | null;
  supplierName: string;
  pvpPrice: number;
  discountPercent: number;
  netCost: number;
}

/**
 * Resolves the effective cost for a base component from active supplier selection
 * (or falls back to Base Mercado with optional direct PVP & discount overrides).
 */
export function resolveEffectiveComponentCost(
  component: BaseCatalogComponent,
  suppliers: SupplierCompany[],
  matrix: SupplierPriceMatrix,
  activeSelections: ActiveSupplierSelections = {},
  baseMarketOverrides?: BaseMarketOverridesMap
): EffectiveComponentResolution {
  const selectedSupplierId = activeSelections[component.resourceId];
  if (selectedSupplierId && selectedSupplierId !== 'base') {
    const sup = suppliers.find((s) => s.id === selectedSupplierId);
    const quote = matrix[component.resourceId]?.[selectedSupplierId];
    if (sup && quote && quote.pvpPrice > 0) {
      const netCost = calculateSupplierNetCost(
        quote.pvpPrice,
        quote.discountPercent
      );
      return {
        sourceType: 'supplier',
        supplierId: sup.id,
        supplierName: sup.name,
        pvpPrice: roundMoney(quote.pvpPrice),
        discountPercent: roundMoney(quote.discountPercent),
        netCost,
      };
    }
  }

  const baseOverride = baseMarketOverrides?.[component.resourceId];
  const pvpPrice =
    baseOverride?.pvp !== undefined && baseOverride.pvp >= 0
      ? roundMoney(baseOverride.pvp)
      : roundMoney(component.baseMarketPrice);
  const discountPercent =
    baseOverride?.discountPct !== undefined
      ? roundMoney(Math.max(0, Math.min(95, baseOverride.discountPct)))
      : 0;
  const netCost = calculateSupplierNetCost(pvpPrice, discountPercent);

  return {
    sourceType: 'base',
    supplierId: null,
    supplierName: 'Base Mercado',
    pvpPrice,
    discountPercent,
    netCost,
  };
}

/**
 * Synchronizes active supplier quotes and direct Base Mercado overrides into `materialOverrides`
 * while preserving any custom non-catalog material overrides created by the user.
 */
export function syncSupplierMatrixToMaterialOverrides(
  existingOverrides: MaterialOverrideEntry[],
  suppliers: SupplierCompany[],
  matrix: SupplierPriceMatrix,
  activeSelections: ActiveSupplierSelections,
  baseMarketOverrides?: BaseMarketOverridesMap
): MaterialOverrideEntry[] {
  const catalogIds = new Set(BASE_COMPONENTS_CATALOG.map((c) => c.resourceId));
  const customOnly = existingOverrides.filter(
    (ov) => !catalogIds.has(ov.resourceId)
  );

  const catalogOverrides: MaterialOverrideEntry[] = [];
  for (const comp of BASE_COMPONENTS_CATALOG) {
    const resolved = resolveEffectiveComponentCost(
      comp,
      suppliers,
      matrix,
      activeSelections,
      baseMarketOverrides
    );
    const hasBaseEdit =
      resolved.sourceType === 'base' &&
      baseMarketOverrides?.[comp.resourceId] !== undefined &&
      (resolved.discountPercent > 0 ||
        resolved.pvpPrice !== roundMoney(comp.baseMarketPrice));

    if (resolved.sourceType === 'supplier' || hasBaseEdit) {
      catalogOverrides.push({
        id: `ov-${comp.resourceId}`,
        resourceId: comp.resourceId,
        name: comp.name,
        pvpPrice: resolved.pvpPrice,
        discountPercent: resolved.discountPercent,
        netCost: resolved.netCost,
      });
    }
  }

  return [...catalogOverrides, ...customOnly];
}

const BASE_CATALOG_BY_ID = new Map<string, BaseCatalogComponent>(
  BASE_COMPONENTS_CATALOG.map((c) => [c.resourceId, c])
);

interface EffectiveMaterialResolutionEntry {
  pvpPrice: number;
  discountPercent: number;
  netCost: number;
  sourceLabel: string;
}

function buildEffectiveMaterialResolutionMap(
  ctx: CatalogAdminContext
): Map<string, EffectiveMaterialResolutionEntry> {
  const resMap = new Map<string, EffectiveMaterialResolutionEntry>();
  const suppliers = ctx.suppliers ?? [];
  const supplierNameById = new Map(suppliers.map((s) => [s.id, s.name]));
  const selections = ctx.activeSupplierSelections ?? {};
  const matrix = ctx.supplierPriceMatrix ?? {};
  const baseOverrides = ctx.baseMarketOverrides ?? {};

  for (const ov of ctx.materialOverrides ?? []) {
    if (ov.resourceId && ov.pvpPrice > 0) {
      const selectedSupId = selections[ov.resourceId];
      const supName =
        selectedSupId && selectedSupId !== 'base'
          ? supplierNameById.get(selectedSupId)
          : undefined;
      resMap.set(ov.resourceId, {
        pvpPrice: roundMoney(ov.pvpPrice),
        discountPercent: roundMoney(ov.discountPercent),
        netCost: calculateSupplierNetCost(ov.pvpPrice, ov.discountPercent),
        sourceLabel: supName || 'Base Mercado',
      });
    }
  }

  for (const comp of BASE_COMPONENTS_CATALOG) {
    const selectedId = selections[comp.resourceId];
    const hasBaseOverride = baseOverrides[comp.resourceId] !== undefined;
    if ((selectedId && selectedId !== 'base') || hasBaseOverride) {
      const resolved = resolveEffectiveComponentCost(
        comp,
        suppliers,
        matrix,
        selections,
        baseOverrides
      );
      if (resolved.sourceType === 'supplier' || hasBaseOverride) {
        resMap.set(comp.resourceId, {
          pvpPrice: resolved.pvpPrice,
          discountPercent: resolved.discountPercent,
          netCost: resolved.netCost,
          sourceLabel: resolved.supplierName || 'Base Mercado',
        });
      }
    }
  }

  return resMap;
}

export type CanonicalLaborRoleId = 'lr-elec' | 'lr-font' | 'lr-frig' | 'lr-ayud';

function resolveCanonicalLaborId(categoryOrText: string): CanonicalLaborRoleId | null {
  const text = categoryOrText.toLowerCase();
  if (text.includes('ayud') || text.includes('peon') || text.includes('peón')) {
    return 'lr-ayud';
  }
  if (text.includes('frigor') || text.includes('clima')) {
    return 'lr-frig';
  }
  if (text.includes('font')) {
    return 'lr-font';
  }
  if (text.includes('elec')) {
    return 'lr-elec';
  }
  return null;
}

/**
 * Helper único que resuelve la tarifa €/h efectiva para una categoría profesional o disciplina,
 * conmutando automáticamente entre `Obra + Materiales` y `Solo Mano de Obra`.
 */
export function getEffectiveLaborRate(
  adminConfig: Pick<CatalogAdminContext, 'laborRates'> | undefined | null,
  categoryOrResource: string,
  laborOnlyMode = false
): number {
  const canonicalId: CanonicalLaborRoleId =
    resolveCanonicalLaborId(categoryOrResource) ??
    (categoryOrResource === 'fontaneria'
      ? 'lr-font'
      : categoryOrResource === 'climatizacion'
        ? 'lr-frig'
        : 'lr-elec');

  const row = adminConfig?.laborRates?.find((r) => r.id === canonicalId);
  if (laborOnlyMode) {
    return roundMoney(row?.rateLaborOnly ?? DEFAULT_LABOR_ONLY_BY_ID[canonicalId]);
  }
  return roundMoney(
    row?.hourlyRate ??
      row?.rateWithMaterials ??
      DEFAULT_LABOR_WITH_MATERIALS_BY_ID[canonicalId]
  );
}

function resolveLaborHourlyRate(
  resourceId: string,
  resourceName: string,
  laborRates?: LaborRateEntry[],
  laborOnlyMode = false
): number | null {
  const canonicalId = resolveCanonicalLaborId(`${resourceId} ${resourceName}`);
  if (!canonicalId) return null;
  if (!laborRates || laborRates.length === 0) {
    return laborOnlyMode
      ? DEFAULT_LABOR_ONLY_BY_ID[canonicalId]
      : DEFAULT_LABOR_WITH_MATERIALS_BY_ID[canonicalId];
  }
  return getEffectiveLaborRate({ laborRates }, canonicalId, laborOnlyMode);
}

export interface ApplyAdminCostsOptions {
  laborOnlyMode?: boolean;
  restoreBaseCatalogPrices?: boolean;
}

/**
 * Applies saved Admin net material costs (from supplier matrix / Base Mercado overrides)
 * and labor hourly rates (Obra+Mat vs Solo MO) onto LineItems without mutating inputs,
 * storing `listPrice`, `discountPct`, and `priceSource` on material components.
 */
export function applyAdminCostsToLineItems(
  items: LineItem[],
  adminContext: CatalogAdminContext,
  options: ApplyAdminCostsOptions = {}
): {
  items: LineItem[];
  updatedCount: number;
  updatedComponentCount: number;
  averageDiscountPct: number;
} {
  const matResolutionMap = buildEffectiveMaterialResolutionMap(adminContext);
  const laborOnlyMode = Boolean(options.laborOnlyMode);
  const restoreBase = Boolean(options.restoreBaseCatalogPrices);
  let updatedCount = 0;
  let updatedComponentCount = 0;
  let discountSumDec = toDecimal(0);
  let discountedComponentCount = 0;

  const updatedItems = items.map((item) => {
    if (item.components.length === 0) return item;

    let itemChanged = false;
    let unitCostDec = toDecimal(0);

    const updatedComponents = item.components.map((comp) => {
      let nextUnitCost = comp.unitCost;
      let nextListPrice = comp.listPrice;
      let nextDiscountPct = comp.discountPct;
      let nextPriceSource = comp.priceSource;

      if (comp.kind === 'material') {
        if (laborOnlyMode) {
          if (
            comp.unitCost !== 0 ||
            comp.listPrice !== 0 ||
            comp.discountPct !== 0 ||
            comp.priceSource !== undefined
          ) {
            nextUnitCost = 0;
            nextListPrice = 0;
            nextDiscountPct = 0;
            nextPriceSource = undefined;
            itemChanged = true;
            updatedComponentCount += 1;
          }
        } else {
          const resolved = matResolutionMap.get(comp.resourceId);
          if (resolved) {
            if (
              resolved.netCost !== comp.unitCost ||
              resolved.pvpPrice !== comp.listPrice ||
              resolved.discountPercent !== comp.discountPct ||
              resolved.sourceLabel !== comp.priceSource
            ) {
              nextUnitCost = resolved.netCost;
              nextListPrice = resolved.pvpPrice;
              nextDiscountPct = resolved.discountPercent;
              nextPriceSource = resolved.sourceLabel;
              itemChanged = true;
              updatedComponentCount += 1;
            }
            if (resolved.discountPercent > 0) {
              discountSumDec = discountSumDec.plus(toDecimal(resolved.discountPercent));
              discountedComponentCount += 1;
            }
          } else if (restoreBase) {
            const baseCatalogItem = BASE_CATALOG_BY_ID.get(comp.resourceId);
            if (baseCatalogItem) {
              const basePvp = roundMoney(baseCatalogItem.baseMarketPrice);
              if (
                basePvp !== comp.unitCost ||
                basePvp !== comp.listPrice ||
                0 !== comp.discountPct ||
                'Base Mercado' !== comp.priceSource
              ) {
                nextUnitCost = basePvp;
                nextListPrice = basePvp;
                nextDiscountPct = 0;
                nextPriceSource = 'Base Mercado';
                itemChanged = true;
                updatedComponentCount += 1;
              }
            }
          }
        }
      } else if (comp.kind === 'machinery') {
        const resolved = matResolutionMap.get(comp.resourceId);
        if (
          resolved &&
          (resolved.netCost !== comp.unitCost ||
            resolved.pvpPrice !== comp.listPrice ||
            resolved.discountPercent !== comp.discountPct ||
            resolved.sourceLabel !== comp.priceSource)
        ) {
          nextUnitCost = resolved.netCost;
          nextListPrice = resolved.pvpPrice;
          nextDiscountPct = resolved.discountPercent;
          nextPriceSource = resolved.sourceLabel;
          itemChanged = true;
          updatedComponentCount += 1;
        }
      } else if (comp.kind === 'labor') {
        const rate = resolveLaborHourlyRate(
          comp.resourceId,
          comp.resourceName,
          adminContext.laborRates,
          laborOnlyMode
        );
        if (rate !== null && rate > 0 && rate !== comp.unitCost) {
          nextUnitCost = rate;
          itemChanged = true;
          updatedComponentCount += 1;
        }
      }

      const compTotalDec = toDecimal(comp.yieldQuantity).times(
        toDecimal(nextUnitCost)
      );
      unitCostDec = unitCostDec.plus(compTotalDec);

      return {
        ...comp,
        unitCost: roundMoney(nextUnitCost),
        totalCost: roundMoney(compTotalDec),
        ...(nextListPrice !== undefined ? { listPrice: roundMoney(nextListPrice) } : {}),
        ...(nextDiscountPct !== undefined ? { discountPct: roundMoney(nextDiscountPct) } : {}),
        ...(nextPriceSource !== undefined ? { priceSource: nextPriceSource } : {}),
      };
    });

    if (!itemChanged) return item;

    updatedCount += 1;
    const unitCost = roundMoney(unitCostDec);
    const totalCost = roundMoney(toDecimal(unitCost).times(toDecimal(item.quantity)));

    return {
      ...item,
      unitCost,
      totalCost,
      components: updatedComponents,
    };
  });

  const averageDiscountPct =
    discountedComponentCount > 0
      ? roundMoney(discountSumDec.dividedBy(discountedComponentCount))
      : 0;

  return {
    items: updatedItems,
    updatedCount,
    updatedComponentCount,
    averageDiscountPct,
  };
}

/**
 * Applies Admin supplier net costs and labor rates across an entire Estimate
 * and recalculates the REA financial ladder + AEAT 40% check.
 */
export function applyAdminCostsToEstimate(
  estimate: Estimate,
  adminContext: CatalogAdminContext,
  options: ApplyAdminCostsOptions = {}
): {
  estimate: Estimate;
  updatedCount: number;
  updatedComponentCount: number;
  averageDiscountPct: number;
} {
  const effectiveLaborOnly =
    options.laborOnlyMode ?? Boolean(estimate.financials.laborOnlyMode);
  let totalUpdated = 0;
  let totalUpdatedComponents = 0;
  let weightedDtoSumDec = toDecimal(0);
  let dtoWeightCount = 0;

  const nextChapters = estimate.chapters.map((chap) => {
    const res = applyAdminCostsToLineItems(chap.items, adminContext, {
      ...options,
      laborOnlyMode: effectiveLaborOnly,
    });
    totalUpdated += res.updatedCount;
    totalUpdatedComponents += res.updatedComponentCount;
    if (res.averageDiscountPct > 0 && res.updatedComponentCount > 0) {
      weightedDtoSumDec = weightedDtoSumDec.plus(
        toDecimal(res.averageDiscountPct).times(res.updatedComponentCount)
      );
      dtoWeightCount += res.updatedComponentCount;
    }
    return {
      ...chap,
      items: res.items,
    };
  });

  const recalculated = recalculateEstimateFinancials({
    ...estimate,
    chapters: nextChapters,
  });

  // Fallback average discount directly from recalculated financials if component weights matched existing discounts
  const averageDiscountPct =
    dtoWeightCount > 0
      ? roundMoney(weightedDtoSumDec.dividedBy(dtoWeightCount))
      : recalculated.financials.averageMaterialDiscountPct ?? 0;

  return {
    estimate: recalculated,
    updatedCount: totalUpdated,
    updatedComponentCount: totalUpdatedComponents,
    averageDiscountPct,
  };
}

/**
 * Alterna la modalidad del presupuesto entre `Completo (Mat. + MO)` y `Solo Mano de Obra`,
 * fijando materiales a 0 € (o restaurándolos desde Admin/Catálogo) y cambiando
 * automáticamente las tarifas €/h de los operarios.
 */
export function toggleEstimateLaborOnlyMode(
  estimate: Estimate,
  laborOnlyMode: boolean,
  adminContext: CatalogAdminContext = {}
): Estimate {
  const applied = applyAdminCostsToEstimate(estimate, adminContext, {
    laborOnlyMode,
    restoreBaseCatalogPrices: !laborOnlyMode,
  }).estimate;

  return recalculateEstimateFinancials(applied, {
    laborOnlyMode,
    clientSuppliedMaterials: laborOnlyMode,
  });
}
