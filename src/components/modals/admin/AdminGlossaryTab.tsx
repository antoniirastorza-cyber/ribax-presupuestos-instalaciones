import { BookOpen } from 'lucide-react';
import { FINANCIAL_CONCEPTS_GLOSSARY } from '../../../data/glossary/financial-concepts';

export function AdminGlossaryTab() {
  return (
    <div className="space-y-4">
      <div>
        <h4 className="text-sm font-bold flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-primary" />
          Guía Rápida de Conceptos Financieros (REA) y Fiscales (AEAT)
        </h4>
        <p className="text-xs text-muted-foreground">
          Explicación práctica de cada parámetro de costes, márgenes, descuentos e IVA utilizado en RIBAX.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3.5">
        {FINANCIAL_CONCEPTS_GLOSSARY.map((concept) => (
          <article
            key={concept.key}
            className="p-4 rounded-xl border border-border bg-card space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h5 className="text-xs sm:text-sm font-bold text-foreground">
                {concept.title}
              </h5>
              <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-primary/10 text-primary border border-primary/20">
                {concept.shortBadge}
              </span>
            </div>

            <p className="text-xs text-foreground/90 leading-relaxed">
              {concept.plainSummary}
            </p>

            <div className="p-2.5 rounded-lg bg-muted/40 border border-border space-y-1 text-[11px]">
              <div>
                <span className="font-bold text-foreground">Fórmula / Regla: </span>
                <span className="font-mono text-muted-foreground">
                  {concept.formulaOrRule}
                </span>
              </div>
              <div>
                <span className="font-bold text-foreground">Ejemplo práctico: </span>
                <span className="text-muted-foreground">
                  {concept.practicalExample}
                </span>
              </div>
              <div>
                <span className="font-bold text-foreground">Dónde se ajusta: </span>
                <span className="text-primary font-medium">
                  {concept.whereConfigured}
                </span>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
