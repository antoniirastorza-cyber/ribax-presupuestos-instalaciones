import { useState, useEffect, useRef, useCallback } from 'react';

// Declaration for browser SpeechRecognition APIs
interface IWindowSpeech extends Window {
  SpeechRecognition?: any;
  webkitSpeechRecognition?: any;
}

interface UseSpeechDictationOptions {
  lang?: string;
  onResult?: (text: string) => void;
  onError?: (errorMsg: string) => void;
}

export function useSpeechDictation({
  lang = 'es-ES',
  onResult,
  onError,
}: UseSpeechDictationOptions = {}) {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSupported, setIsSupported] = useState(false);

  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const win = window as unknown as IWindowSpeech;
    const SpeechRecognitionClass = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRecognitionClass) {
      setIsSupported(false);
      return;
    }

    setIsSupported(true);

    try {
      const recognition = new SpeechRecognitionClass();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = lang;

      recognition.onstart = () => {
        setIsListening(true);
        setError(null);
      };

      recognition.onresult = (event: any) => {
        const lastResultIndex = event.results.length - 1;
        const recognizedText = event.results[lastResultIndex][0].transcript?.trim() || '';
        if (recognizedText) {
          setTranscript(recognizedText);
          onResult?.(recognizedText);
        }
      };

      recognition.onerror = (event: any) => {
        setIsListening(false);
        const errType = event.error || 'error_desconocido';
        let friendlyMsg = 'Error en el reconocimiento de voz';
        if (errType === 'not-allowed') {
          friendlyMsg = 'Permiso de micrófono denegado en el navegador.';
        } else if (errType === 'no-speech') {
          friendlyMsg = 'No se ha detectado voz.';
        }
        setError(friendlyMsg);
        onError?.(friendlyMsg);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
    } catch (e) {
      console.warn('Error al inicializar SpeechRecognition:', e);
      setIsSupported(false);
    }

    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore cleanup abort errors
        }
      }
    };
  }, [lang, onResult, onError]);

  const startListening = useCallback(() => {
    if (!recognitionRef.current || !isSupported) {
      const msg = 'El dictado por voz no está disponible en este navegador.';
      setError(msg);
      onError?.(msg);
      return;
    }

    setError(null);
    try {
      recognitionRef.current.start();
    } catch (e: any) {
      // If already started, ignore or restart
      if (e?.name !== 'InvalidStateError') {
        console.warn('Error al iniciar reconocimiento de voz:', e);
      }
    }
  }, [isSupported, onError]);

  const stopListening = useCallback(() => {
    if (recognitionRef.current && isListening) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop errors
      }
    }
  }, [isListening]);

  const toggleListening = useCallback(() => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  }, [isListening, startListening, stopListening]);

  return {
    isListening,
    transcript,
    error,
    isSupported,
    startListening,
    stopListening,
    toggleListening,
  };
}
