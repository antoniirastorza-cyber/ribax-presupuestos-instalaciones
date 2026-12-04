import { describe, it, expect } from 'vitest';
import {
  calculateSwitchingMechanisms,
  ROOM_PRESETS,
  generateRoomLineItems,
} from '../src/lib/configurator/room-generator';

describe('Configurador de Estancias y Conmutación REBT (room-generator.ts)', () => {
  describe('calculateSwitchingMechanisms (Lógica Eléctrica Automática)', () => {
    it('1 mecanismo de mando calcula interruptor simple', () => {
      const res = calculateSwitchingMechanisms(1);
      expect(res.simpleSwitches).toBe(1);
      expect(res.twoWaySwitches).toBe(0);
      expect(res.intermediateSwitches).toBe(0);
      expect(res.isStaircaseTimer).toBe(false);
      expect(res.typeDescription).toContain('simple');
    });

    it('2 mecanismos de mando calcula conmutada (2 conmutadores)', () => {
      const res = calculateSwitchingMechanisms(2);
      expect(res.simpleSwitches).toBe(0);
      expect(res.twoWaySwitches).toBe(2);
      expect(res.intermediateSwitches).toBe(0);
      expect(res.isStaircaseTimer).toBe(false);
      expect(res.typeDescription).toContain('Conmutado');
    });

    it('3 mecanismos de mando calcula cruzamiento (2 conmutadores + 1 cruzamiento)', () => {
      const res = calculateSwitchingMechanisms(3);
      expect(res.simpleSwitches).toBe(0);
      expect(res.twoWaySwitches).toBe(2);
      expect(res.intermediateSwitches).toBe(1);
      expect(res.isStaircaseTimer).toBe(false);
      expect(res.typeDescription).toContain('Cruzamiento');
      expect(res.formulaDescription).toContain('1 mecanismo(s) de cruzamiento');
    });

    it('4 mecanismos de mando calcula cruzamiento (2 conmutadores + 2 cruzamientos)', () => {
      const res = calculateSwitchingMechanisms(4);
      expect(res.simpleSwitches).toBe(0);
      expect(res.twoWaySwitches).toBe(2);
      expect(res.intermediateSwitches).toBe(2);
      expect(res.typeDescription).toContain('Cruzamiento');
      expect(res.formulaDescription).toContain('2 mecanismo(s) de cruzamiento');
    });

    it('5 mecanismos de mando calcula cruzamiento (2 conmutadores + 3 cruzamientos)', () => {
      const res = calculateSwitchingMechanisms(5);
      expect(res.simpleSwitches).toBe(0);
      expect(res.twoWaySwitches).toBe(2);
      expect(res.intermediateSwitches).toBe(3);
    });

    it('modo escalera activa minutero temporizado con pulsadores', () => {
      const res = calculateSwitchingMechanisms(4, true);
      expect(res.isStaircaseTimer).toBe(true);
      expect(res.typeDescription).toContain('Minutero temporizado');
      expect(res.formulaDescription).toContain('4 pulsadores NA');
    });
  });

  describe('ROOM_PRESETS', () => {
    it('contiene presets para los tres perfiles: vivienda, comunidad e industrial', () => {
      const profiles = new Set(ROOM_PRESETS.map((p) => p.profile));
      expect(profiles.has('vivienda')).toBe(true);
      expect(profiles.has('comunidad')).toBe(true);
      expect(profiles.has('industrial')).toBe(true);
    });

    it('marca automáticamente como zona húmeda baños y vestuarios', () => {
      const bano = ROOM_PRESETS.find((p) => p.id === 'viv-bano');
      expect(bano).toBeDefined();
      expect(bano?.isWetZone).toBe(true);

      const vestuarios = ROOM_PRESETS.find((p) => p.id === 'ind-vestuarios');
      expect(vestuarios).toBeDefined();
      expect(vestuarios?.isWetZone).toBe(true);

      const salon = ROOM_PRESETS.find((p) => p.id === 'viv-salon');
      expect(salon?.isWetZone).toBe(false);
    });
  });

  describe('generateRoomLineItems', () => {
    it('genera partidas eléctricas descompuestas con etiqueta de estancia (zone)', () => {
      const items = generateRoomLineItems({
        discipline: 'electricidad',
        zoneName: 'Dormitorio Principal',
        isWetZone: false,
        prefixCode: 'C01',
        electrical: {
          simpleSockets: 4,
          simpleSocketsIp44: false,
          doubleSockets: 1,
          doubleSocketsIp44: false,
          lightPoints: 1,
          switchesPerLightPoint: 3, // Cruzamiento
          metersCableRun: 18,
        },
      });

      expect(items.length).toBe(4); // Enchufes simples, enchufes dobles, punto de luz, línea de cable

      // Verificar que todas llevan la zona
      for (const item of items) {
        expect(item.zone).toBe('Dormitorio Principal');
        expect(item.discipline).toBe('electricidad');
        expect(item.unitCost).toBeGreaterThan(0);
        expect(item.totalCost).toBeGreaterThan(0);
        expect(item.components.length).toBeGreaterThan(0);
      }

      // El punto de luz debe mencionar el cruzamiento
      const lightItem = items.find((i) => i.name.includes('Punto de luz'));
      expect(lightItem).toBeDefined();
      expect(lightItem?.name).toContain('Cruzamiento');
      expect(lightItem?.description).toContain('2 conmutadores + 1 mecanismo(s) de cruzamiento');
    });

    it('en zona húmeda genera tomas estancas IP44 y referencia REBT ITC-BT-27', () => {
      const items = generateRoomLineItems({
        discipline: 'electricidad',
        zoneName: 'Baño Planta 1',
        isWetZone: true,
        prefixCode: 'C01',
        electrical: {
          simpleSockets: 2,
          simpleSocketsIp44: false, // Debe forzarse a IP44 por ser zona húmeda
          doubleSockets: 0,
          doubleSocketsIp44: false,
          lightPoints: 1,
          switchesPerLightPoint: 1,
          metersCableRun: 10,
        },
      });

      const socketItem = items.find((i) => i.name.includes('Toma de corriente'));
      expect(socketItem).toBeDefined();
      expect(socketItem?.name).toContain('IP44');
      expect(socketItem?.normativeReference).toContain('ITC-BT-27');
    });

    it('genera partidas de fontanería para cuartos húmedos con referencias CTE', () => {
      const items = generateRoomLineItems({
        discipline: 'fontaneria',
        zoneName: 'Cocina',
        isWetZone: false,
        prefixCode: 'C02',
        plumbing: {
          waterPointsColdHot: 3,
          drainPoints: 3,
          stopValves: 2,
          metersPipeRun: 15,
        },
      });

      expect(items.length).toBe(4);
      for (const item of items) {
        expect(item.zone).toBe('Cocina');
        expect(item.discipline).toBe('fontaneria');
        expect(item.normativeReference).toContain('CTE');
      }
    });

    it('genera partidas de climatización según RITE', () => {
      const items = generateRoomLineItems({
        discipline: 'climatizacion',
        zoneName: 'Salón',
        isWetZone: false,
        prefixCode: 'C03',
        hvac: {
          splitUnits: 1,
          metersRefrigerantLine: 6,
          grillesCount: 0,
        },
      });

      expect(items.length).toBe(2); // Split + línea frigorífica
      const splitItem = items.find((i) => i.name.includes('Split'));
      expect(splitItem).toBeDefined();
      expect(splitItem?.normativeReference).toContain('RITE');
    });
  });
});
