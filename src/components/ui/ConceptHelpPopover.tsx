import { useEffect, useId, useRef, useState } from 'react';
import { HelpCircle, X } from 'lucide-react';
import {
  getFinancialConcept,
  type FinancialConceptKey,
} from '../../data/glossary/financial-concepts';
import { cn } from '../../lib/utils';

interface ConceptHelpPopoverProps {
  conceptKey: FinancialConceptKey;
  align?: 'left' | 'right';
  className?: string;
}

export function ConceptHelpPopover({
  conceptKey,
  align = 'left',
  className,
}: ConceptHelpPopoverProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const popoverId = useId();

  const concept = getFinancialConcept(conceptKey);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  return (
    <div
      ref={containerRef}
      className={cn('relative inline-flex items-center', className)}
    >
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsOpen((prev) => !prev);
        }}
        aria-expanded={isOpen}
        aria-controls={popoverId}
        aria-label={`Ayuda sobre ${concept.title}`}
        title={`¿Qué es ${concept.shortBadge}?`}
        className={cn(
          'inline-flex items-center justify-center w-5 h-5 rounded-full border text-[11px] font-bold transition-colors focus:outline-none focus:ring-2 focus:ring-ring',
          isOpen
            ? 'bg-primary text-primary-foreground border-primary'
            : 'bg-muted/60 text-muted-foreground border-border hover:bg-primary/10 hover:text-primary hover:border-primary/40'
        )}
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>

      {isOpen && (
        <div
          id={popoverId}
          role="dialog"
          aria-label={concept.title}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            'absolute top-full mt-2 z-40 w-80 sm:w-96 p-4 rounded-xl border border-border bg-card text-card-foreground shadow-xl space-y-2.5 text-left',
            align === 'right' ? 'right-0' : 'left-0'
          )}
        >
          <div className="flex items-start justify-between gap-2 pb-2 border-b border-border">
            <div className="space-y-0.5">
              <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                {concept.shortBadge}
              </span>
              <h4 className="text-xs font-bold text-foreground pt-1">
                {concept.title}
              </h4>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted shrink-0"
              aria-label="Cerrar ayuda"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <p className="text-xs text-foreground/90 leading-relaxed">
            {concept.plainSummary}
          </p>

          <div className="p-2.5 rounded-lg bg-muted/50 border border-border space-y-1 text-[11px]">
            <div>
              <span className="font-bold text-foreground">Regla: </span>
              <span className="font-mono text-muted-foreground">
                {concept.formulaOrRule}
              </span>
            </div>
            <div>
              <span className="font-bold text-foreground">Ejemplo: </span>
              <span className="text-muted-foreground">
                {concept.practicalExample}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
