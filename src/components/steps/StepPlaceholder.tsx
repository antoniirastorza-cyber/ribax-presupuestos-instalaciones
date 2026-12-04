import { Layers, ArrowLeft } from 'lucide-react';

interface StepPlaceholderProps {
  stepNumber: number;
  stepName: string;
  milestoneName: string;
  description: string;
  onBackToStep1: () => void;
}

export function StepPlaceholder({
  stepNumber,
  stepName,
  milestoneName,
  description,
  onBackToStep1,
}: StepPlaceholderProps) {
  return (
    <div className="max-w-4xl mx-auto py-12 px-4 sm:px-6">
      <div className="bg-card text-card-foreground border border-border rounded-xl p-8 shadow-xs text-center">
        <div className="w-14 h-14 rounded-full bg-primary/10 text-primary flex items-center justify-center mx-auto mb-4">
          <Layers className="w-7 h-7" />
        </div>
        <span className="inline-block px-3 py-1 text-xs font-semibold rounded-full bg-primary/15 text-primary mb-3">
          {milestoneName}
        </span>
        <h2 className="text-2xl font-bold mb-2">
          Paso {stepNumber}: {stepName}
        </h2>
        <p className="text-muted-foreground max-w-lg mx-auto mb-6 text-sm">
          {description}
        </p>
        <button
          type="button"
          onClick={onBackToStep1}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground font-medium text-sm hover:opacity-90 transition-opacity focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver al Paso 1 (Datos de Obra y Cliente)
        </button>
      </div>
    </div>
  );
}
