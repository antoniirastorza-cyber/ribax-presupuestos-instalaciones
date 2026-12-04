import { useState, useEffect, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { VoiceDictationButton } from '../common/VoiceDictationButton';

// ── 1. DICTATION INPUT ──────────────────────────────────────────────────────

interface DictationInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  value: string;
  onChange: (val: string) => void;
  dictationTitle?: string;
  dictationAppend?: boolean;
}

export function DictationInput({
  value,
  onChange,
  dictationTitle = 'Dictar por voz',
  dictationAppend = false,
  className = '',
  placeholder,
  disabled,
  ...props
}: DictationInputProps) {
  const handleDictatedText = (text: string) => {
    if (!text.trim()) return;
    if (dictationAppend && value.trim()) {
      onChange(`${value.trim()} ${text.trim()}`);
    } else {
      onChange(text.trim());
    }
  };

  return (
    <div className="relative flex items-center w-full">
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        className={`w-full pr-9 px-3.5 py-2 rounded-lg border border-border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50 ${className}`}
        {...props}
      />
      {!disabled && (
        <div className="absolute right-2 flex items-center">
          <VoiceDictationButton onTranscript={handleDictatedText} title={dictationTitle} />
        </div>
      )}
    </div>
  );
}

// ── 2. DICTATION TEXTAREA ───────────────────────────────────────────────────

interface DictationTextareaProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'value'> {
  value: string;
  onChange: (val: string) => void;
  dictationTitle?: string;
  dictationAppend?: boolean;
}

export function DictationTextarea({
  value,
  onChange,
  dictationTitle = 'Dictar por voz',
  dictationAppend = true,
  className = '',
  placeholder,
  rows = 3,
  disabled,
  ...props
}: DictationTextareaProps) {
  const handleDictatedText = (text: string) => {
    if (!text.trim()) return;
    if (dictationAppend && value.trim()) {
      onChange(`${value.trim()}\n${text.trim()}`);
    } else {
      onChange(text.trim());
    }
  };

  return (
    <div className="relative w-full">
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={rows}
        disabled={disabled}
        className={`w-full pr-9 px-3.5 py-2 rounded-lg border border-border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50 ${className}`}
        {...props}
      />
      {!disabled && (
        <div className="absolute right-2 top-2">
          <VoiceDictationButton onTranscript={handleDictatedText} title={dictationTitle} />
        </div>
      )}
    </div>
  );
}

// ── 3. NUMERIC INPUT WITH MOBILE KEYPAD ─────────────────────────────────────

interface NumericInputProps {
  value: number;
  onChange: (val: number) => void;
  mode?: 'decimal' | 'integer' | 'tel';
  min?: number;
  max?: number;
  step?: number | 'any';
  prefix?: string;
  suffix?: string;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  id?: string;
}

export function NumericInput({
  value,
  onChange,
  mode = 'decimal',
  min = 0,
  max,
  step = 'any',
  prefix,
  suffix,
  placeholder,
  className = '',
  disabled,
  id,
}: NumericInputProps) {
  // Keep local string state to allow natural typing with commas or backspaces
  const [localVal, setLocalVal] = useState<string>(
    value === undefined || value === null || isNaN(value) ? '' : String(value)
  );

  useEffect(() => {
    const parsedLocal = parseFloat(localVal.replace(',', '.'));
    if (parsedLocal !== value && !isNaN(value)) {
      setLocalVal(String(value));
    }
  }, [value, localVal]);

  const handleChange = (raw: string) => {
    setLocalVal(raw);
    if (!raw.trim()) {
      onChange(0);
      return;
    }

    const normalized = raw.replace(',', '.');
    const parsed = mode === 'integer' ? parseInt(normalized, 10) : parseFloat(normalized);

    if (!isNaN(parsed)) {
      if (min !== undefined && parsed < min) {
        onChange(min);
      } else if (max !== undefined && parsed > max) {
        onChange(max);
      } else {
        onChange(parsed);
      }
    }
  };

  const inputMode = mode === 'tel' ? 'tel' : mode === 'integer' ? 'numeric' : 'decimal';

  return (
    <div
      className={`relative flex items-center w-full rounded-lg border border-border bg-background focus-within:ring-2 focus-within:ring-ring focus-within:border-primary transition-all overflow-hidden ${className}`}
    >
      {prefix && (
        <span className="px-3 py-2 text-xs text-muted-foreground font-mono bg-muted/40 border-r border-border select-none shrink-0">
          {prefix}
        </span>
      )}

      <input
        id={id}
        type={mode === 'tel' ? 'tel' : 'text'}
        inputMode={inputMode}
        value={localVal}
        onChange={(e) => handleChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        step={step}
        className="w-full py-2 px-3 bg-transparent text-foreground text-sm font-mono text-right focus:outline-none disabled:opacity-50 min-w-0 flex-1"
      />

      {suffix && (
        <span className="px-3 py-2 text-xs font-semibold text-muted-foreground bg-muted/40 border-l border-border select-none shrink-0 whitespace-nowrap">
          {suffix}
        </span>
      )}
    </div>
  );
}
