import Decimal from 'decimal.js';
import { roundMoney, toDecimal } from './money';
import { calculateDirectCost } from './pricing-ladder';
import type {
  ParametricAssembly,
  BreakdownComponent,
  MaterialResource,
  LaborResource,
} from '../../types/domain';

// ── SAFE ARITHMETIC PARSER (NO eval / NO new Function) ──────────────────────

type TokenType = 'NUMBER' | 'IDENT' | '+' | '-' | '*' | '/' | '(' | ')' | 'EOF';

interface Token {
  type: TokenType;
  value: string;
}

class Lexer {
  private pos = 0;
  private input: string;

  constructor(input: string) {
    this.input = input;
  }

  nextToken(): Token {
    while (this.pos < this.input.length && /\s/.test(this.input[this.pos])) {
      this.pos++;
    }

    if (this.pos >= this.input.length) {
      return { type: 'EOF', value: '' };
    }

    const ch = this.input[this.pos];

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '(' || ch === ')') {
      this.pos++;
      return { type: ch, value: ch };
    }

    // Numbers
    if (/[0-9.]/.test(ch)) {
      let num = '';
      while (this.pos < this.input.length && /[0-9.]/.test(this.input[this.pos])) {
        num += this.input[this.pos];
        this.pos++;
      }
      return { type: 'NUMBER', value: num };
    }

    // Identifiers (variable names)
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = '';
      while (this.pos < this.input.length && /[a-zA-Z0-9_]/.test(this.input[this.pos])) {
        ident += this.input[this.pos];
        this.pos++;
      }
      return { type: 'IDENT', value: ident };
    }

    throw new Error(`Carácter no permitido en fórmula: "${ch}"`);
  }
}

class SafeParser {
  private currentToken: Token;
  private lexer: Lexer;
  private scope: Record<string, number>;

  constructor(input: string, scope: Record<string, number>) {
    this.scope = scope;
    this.lexer = new Lexer(input);
    this.currentToken = this.lexer.nextToken();
  }

  private eat(type: TokenType) {
    if (this.currentToken.type === type) {
      this.currentToken = this.lexer.nextToken();
    } else {
      throw new Error(`Sintaxis inválida en fórmula: se esperaba "${type}", se encontró "${this.currentToken.type}"`);
    }
  }

  parse(): Decimal {
    const result = this.expr();
    if (this.currentToken.type !== 'EOF') {
      throw new Error(`Tokens inesperados al final de la fórmula: "${this.currentToken.value}"`);
    }
    return result;
  }

  // expr = term (( '+' | '-' ) term)*
  private expr(): Decimal {
    let result = this.term();

    while (this.currentToken.type === '+' || this.currentToken.type === '-') {
      const op = this.currentToken.type;
      this.eat(op);
      const right = this.term();
      if (op === '+') {
        result = result.plus(right);
      } else {
        result = result.minus(right);
      }
    }

    return result;
  }

  // term = factor (( '*' | '/' ) factor)*
  private term(): Decimal {
    let result = this.factor();

    while (this.currentToken.type === '*' || this.currentToken.type === '/') {
      const op = this.currentToken.type;
      this.eat(op);
      const right = this.factor();
      if (op === '*') {
        result = result.times(right);
      } else {
        if (right.isZero()) throw new Error('División por cero en fórmula');
        result = result.dividedBy(right);
      }
    }

    return result;
  }

  // factor = ( '+' | '-' )? ( NUMBER | IDENT | '(' expr ')' )
  private factor(): Decimal {
    let sign = 1;
    if (this.currentToken.type === '+') {
      this.eat('+');
    } else if (this.currentToken.type === '-') {
      this.eat('-');
      sign = -1;
    }

    const token = this.currentToken;

    if (token.type === 'NUMBER') {
      this.eat('NUMBER');
      return toDecimal(token.value).times(sign);
    }

    if (token.type === 'IDENT') {
      this.eat('IDENT');
      if (token.value in this.scope) {
        const val = this.scope[token.value];
        return toDecimal(val).times(sign);
      }
      throw new Error(`Variable no definida en la fórmula: "${token.value}"`);
    }

    if (token.type === '(') {
      this.eat('(');
      const result = this.expr();
      this.eat(')');
      return result.times(sign);
    }

    throw new Error(`Token inesperado en expresión matemática: "${token.value || token.type}"`);
  }
}

/**
 * Safely evaluates an arithmetic expression with variables without eval()
 */
export function evaluateSafeExpression(expr: string, scope: Record<string, number>): number {
  if (!expr || !expr.trim()) return 0;
  const parser = new SafeParser(expr, scope);
  return roundMoney(parser.parse());
}

// ── EXPANSION ENGINE ────────────────────────────────────────────────────────

export interface ExpandedAssemblyResult {
  assemblyId: string;
  name: string;
  components: BreakdownComponent[];
  totalUnitCost: number;
}

/**
 * Expands a parametric assembly kit into resolved breakdown components
 */
export function expandParametricAssembly(
  assembly: ParametricAssembly,
  parameterOverrides: Record<string, number> = {}
): ExpandedAssemblyResult {
  // Build evaluation scope combining defaults and overrides
  const scope: Record<string, number> = {};
  for (const param of assembly.parameters) {
    scope[param.key] = parameterOverrides[param.key] ?? param.defaultValue;
  }

  let totalUnitCostDec = toDecimal(0);
  const components: BreakdownComponent[] = [];

  for (const rule of assembly.components) {
    const yieldQuantity = evaluateSafeExpression(rule.quantityFormula, scope);

    // Calculate unit cost based on resource kind
    let unitCost = 0;
    if (rule.resource.kind === 'material') {
      const mat = rule.resource as MaterialResource;
      unitCost = calculateDirectCost({
        tariffPrice: mat.costPrice,
        supplierDiscount: mat.supplierDiscount,
        wasteRatio: mat.wasteRatio,
      });
    } else if (rule.resource.kind === 'labor') {
      const lab = rule.resource as LaborResource;
      unitCost = lab.hourlyRate || lab.costPrice;
    } else {
      unitCost = rule.resource.costPrice;
    }

    const totalCostDec = toDecimal(yieldQuantity).times(toDecimal(unitCost));
    totalUnitCostDec = totalUnitCostDec.plus(totalCostDec);

    components.push({
      id: rule.id,
      resourceId: rule.resource.id,
      resourceName: rule.resource.name,
      kind: rule.resource.kind,
      unit: rule.resource.unit,
      yieldQuantity,
      unitCost,
      totalCost: roundMoney(totalCostDec),
    });
  }

  return {
    assemblyId: assembly.id,
    name: assembly.name,
    components,
    totalUnitCost: roundMoney(totalUnitCostDec),
  };
}

// ── BUILT-IN KITS FOR SPAIN INSTALLATIONS ────────────────────────────────────

export const BUILTIN_ASSEMBLIES: ParametricAssembly[] = [
  {
    id: 'kit-elec-punto-luz',
    code: 'ELEC-KIT-01',
    name: 'Punto de luz conmutado',
    description: 'Instalación de punto de iluminación con mecanismos conmutados y cableado libre de halógenos',
    discipline: 'electricidad',
    parameters: [
      { key: 'metrosTirada', label: 'Metros de tirada', defaultValue: 10, unit: 'm' },
      { key: 'conmutadores', label: 'Nº Conmutadores', defaultValue: 2, unit: 'ud' },
    ],
    components: [
      {
        id: 'c-cable',
        resource: {
          id: 'res-cable-15',
          code: 'MAT-ELEC-01',
          name: 'Cable H07Z1-K 1.5mm²',
          unit: 'm',
          discipline: 'electricidad',
          kind: 'material',
          costPrice: 0.45,
          supplierDiscount: 10,
          wasteRatio: 1.05,
        },
        quantityFormula: 'metrosTirada * 3',
      },
      {
        id: 'c-tubo',
        resource: {
          id: 'res-tubo-20',
          code: 'MAT-ELEC-02',
          name: 'Tubo corrugado M20 libre de halógenos',
          unit: 'm',
          discipline: 'electricidad',
          kind: 'material',
          costPrice: 0.60,
          supplierDiscount: 15,
          wasteRatio: 1.05,
        },
        quantityFormula: 'metrosTirada * 1.05',
      },
      {
        id: 'c-mecanismo',
        resource: {
          id: 'res-mec-conmutador',
          code: 'MAT-ELEC-03',
          name: 'Mecanismo conmutador 10AX 250V con marco',
          unit: 'ud',
          discipline: 'electricidad',
          kind: 'material',
          costPrice: 6.50,
          supplierDiscount: 20,
          wasteRatio: 1.0,
        },
        quantityFormula: 'conmutadores',
      },
      {
        id: 'c-mano-obra',
        resource: {
          id: 'res-mo-electricista',
          code: 'MO-ELEC-01',
          name: 'Oficial 1ª Electricista',
          unit: 'h',
          discipline: 'electricidad',
          kind: 'labor',
          costPrice: 28.0,
          categoryRole: 'oficial_1',
          hourlyRate: 28.0,
        },
        quantityFormula: '0.4 * conmutadores + metrosTirada * 0.05',
      },
    ],
  },
  {
    id: 'kit-font-linea-multicapa',
    code: 'FONT-KIT-01',
    name: 'Tirada de agua fría y ACS en multicapa',
    description: 'Instalación de línea de fontanería con tubería multicapa aislada y fijaciones',
    discipline: 'fontaneria',
    parameters: [
      { key: 'metrosTirada', label: 'Metros de tirada', defaultValue: 12, unit: 'm' },
      { key: 'tomasAgua', label: 'Nº Puntos de servicio', defaultValue: 2, unit: 'ud' },
    ],
    components: [
      {
        id: 'c-tubo-multicapa',
        resource: {
          id: 'res-tubo-multi-20',
          code: 'MAT-FONT-01',
          name: 'Tubo multicapa aislado Ø20mm',
          unit: 'm',
          discipline: 'fontaneria',
          kind: 'material',
          costPrice: 2.40,
          supplierDiscount: 15,
          wasteRatio: 1.08,
        },
        quantityFormula: 'metrosTirada * 2', // Fría + Caliente
      },
      {
        id: 'c-accesorios',
        resource: {
          id: 'res-codo-prensado',
          code: 'MAT-FONT-02',
          name: 'Accesorios prensar multicapa (codos/tés)',
          unit: 'ud',
          discipline: 'fontaneria',
          kind: 'material',
          costPrice: 3.20,
          supplierDiscount: 10,
          wasteRatio: 1.05,
        },
        quantityFormula: 'tomasAgua * 2 + metrosTirada * 0.3',
      },
      {
        id: 'c-mo-fontanero',
        resource: {
          id: 'res-mo-fontanero',
          code: 'MO-FONT-01',
          name: 'Oficial 1ª Fontanero',
          unit: 'h',
          discipline: 'fontaneria',
          kind: 'labor',
          costPrice: 27.5,
          categoryRole: 'oficial_1',
          hourlyRate: 27.5,
        },
        quantityFormula: 'tomasAgua * 0.75 + metrosTirada * 0.08',
      },
    ],
  },
  {
    id: 'kit-clima-split',
    code: 'CLIMA-KIT-01',
    name: 'Instalación básica de Split 1x1',
    description: 'Montaje de unidad interior y exterior de climatización con línea frigorífica y vacío',
    discipline: 'climatizacion',
    parameters: [
      { key: 'metrosFrigorifica', label: 'Metros línea frigorífica', defaultValue: 5, unit: 'm' },
    ],
    components: [
      {
        id: 'c-linea-frigorifica',
        resource: {
          id: 'res-tubo-cobre-clima',
          code: 'MAT-CLIMA-01',
          name: 'Línea bitubo cobre aislado 1/4" - 3/8"',
          unit: 'm',
          discipline: 'climatizacion',
          kind: 'material',
          costPrice: 8.50,
          supplierDiscount: 10,
          wasteRatio: 1.05,
        },
        quantityFormula: 'metrosFrigorifica',
      },
      {
        id: 'c-soporte-antivibratorio',
        resource: {
          id: 'res-soporte-clima',
          code: 'MAT-CLIMA-02',
          name: 'Juego de soportes escuadra con silentblocks',
          unit: 'ud',
          discipline: 'climatizacion',
          kind: 'material',
          costPrice: 24.0,
          supplierDiscount: 15,
          wasteRatio: 1.0,
        },
        quantityFormula: '1',
      },
      {
        id: 'c-mo-frigorista',
        resource: {
          id: 'res-mo-frigorista',
          code: 'MO-CLIMA-01',
          name: 'Oficial 1ª Climatización / Frigorista',
          unit: 'h',
          discipline: 'climatizacion',
          kind: 'labor',
          costPrice: 32.0,
          categoryRole: 'oficial_1',
          hourlyRate: 32.0,
        },
        quantityFormula: '3.5 + metrosFrigorifica * 0.15',
      },
    ],
  },
];
