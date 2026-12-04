import { Mic } from 'lucide-react';
import { useSpeechDictation } from '../../hooks/useSpeechDictation';

interface VoiceDictationButtonProps {
  onTranscript: (text: string) => void;
  title?: string;
  className?: string;
}

export function VoiceDictationButton({
  onTranscript,
  title = 'Dictar por voz',
  className = '',
}: VoiceDictationButtonProps) {
  const { isListening, isSupported, toggleListening, error } = useSpeechDictation({
    onResult: (text) => {
      onTranscript(text);
    },
  });

  if (!isSupported) {
    return null; // Don't clutter the UI if browser doesn't support Web Speech API
  }

  return (
    <div className="relative inline-flex items-center">
      <button
        type="button"
        onClick={toggleListening}
        title={isListening ? 'Escuchando... Haz clic para parar' : error || title}
        className={`p-1.5 rounded-md transition-all ${
          isListening
            ? 'bg-red-500 text-white animate-pulse shadow-md ring-2 ring-red-400'
            : 'text-muted-foreground hover:text-primary hover:bg-muted/80'
        } ${className}`}
      >
        {isListening ? (
          <Mic className="w-3.5 h-3.5 animate-bounce" />
        ) : (
          <Mic className="w-3.5 h-3.5" />
        )}
      </button>

      {error && !isListening && (
        <span className="sr-only" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
