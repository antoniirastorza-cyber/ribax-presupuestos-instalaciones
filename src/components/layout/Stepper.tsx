import type { ComponentType } from 'react';
import { User, Layers, Percent, ShieldCheck, FileCheck } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface StepItem {
  id: number;
  label: string;
  shortLabel: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
}

export const STEPS: StepItem[] = [
  {
    id: 1,
    label: '1. Obra y Cliente',
    shortLabel: 'Cliente',
    description: 'Agentes REA y datos fiscales',
    icon: User,
  },
  {
    id: 2,
    label: '2. Mediciones y Capítulos',
    shortLabel: 'Capítulos',
    description: 'Kits paramétricos y descompuestos',
    icon: Layers,
  },
  {
    id: 3,
    label: '3. Márgenes e IVA',
    shortLabel: 'Márgenes',
    description: 'Escalera de costes y regla 40% AEAT',
    icon: Percent,
  },
  {
    id: 4,
    label: '4. Auditoría Técnica',
    shortLabel: 'Auditoría',
    description: 'Comprobaciones REBT/CTE y Gemini BOE',
    icon: ShieldCheck,
  },
  {
    id: 5,
    label: '5. Emisión de PDFs',
    shortLabel: 'PDFs',
    description: 'Cliente, Estudio y Obra',
    icon: FileCheck,
  },
];

interface StepperProps {
  currentStep: number;
  onSelectStep: (stepId: number) => void;
}

export function Stepper({ currentStep, onSelectStep }: StepperProps) {
  const handleStepClick = (stepId: number) => {
    onSelectStep(stepId);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <nav
      aria-label="Progreso del presupuesto"
      className="w-full bg-card border-b border-border py-3 px-4 sm:px-6 shadow-xs"
    >
      <ol className="max-w-7xl mx-auto grid grid-cols-5 gap-2 sm:gap-4 list-none p-0 m-0">
        {STEPS.map((step) => {
          const isActive = step.id === currentStep;
          const isCompleted = step.id < currentStep;
          const Icon = step.icon;

          return (
            <li key={step.id} className="relative flex flex-col">
              <button
                type="button"
                onClick={() => handleStepClick(step.id)}
                className={cn(
                  'group flex flex-col sm:flex-row items-center sm:items-start text-left p-2 rounded-lg transition-all focus:outline-none focus:ring-2 focus:ring-ring w-full',
                  isActive
                    ? 'bg-primary/10 border-primary text-primary font-semibold'
                    : isCompleted
                    ? 'text-foreground hover:bg-muted/60'
                    : 'text-muted-foreground hover:bg-muted/40 opacity-80'
                )}
                aria-current={isActive ? 'step' : undefined}
              >
                <div
                  className={cn(
                    'flex items-center justify-center w-8 h-8 rounded-full text-xs font-bold transition-colors shrink-0 mb-1 sm:mb-0 sm:mr-3',
                    isActive
                      ? 'bg-primary text-primary-foreground shadow-xs'
                      : isCompleted
                      ? 'bg-primary/20 text-primary border border-primary/30'
                      : 'bg-muted text-muted-foreground border border-border'
                  )}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1 text-center sm:text-left">
                  <div className="text-xs sm:text-sm truncate">
                    <span className="hidden md:inline">{step.label}</span>
                    <span className="md:hidden">{step.shortLabel}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground hidden lg:block truncate font-normal">
                    {step.description}
                  </p>
                </div>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
