import React, { useState, useEffect, useRef } from 'react';

declare global {
  interface Window {
    SpeechRecognition: any;
    webkitSpeechRecognition: any;
  }
}

const Icon = ({ name, className = "" }: { name: string, className?: string }) => (
  <span className={`material-symbols-outlined ${className}`}>{name}</span>
);

interface VoiceInputButtonProps {
  onTranscript: (transcript: string) => void;
  onInterimTranscript: (transcript: string) => void;
  className?: string;
}

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

const languages = [
  { code: 'en-US', name: 'English', flag: '🇺🇸' },
  { code: 'pl-PL', name: 'Polski', flag: '🇵🇱' },
  { code: 'es-ES', name: 'Español', flag: '🇪🇸' },
  { code: 'de-DE', name: 'Deutsch', flag: '🇩🇪' },
];

export const VoiceInputButton: React.FC<VoiceInputButtonProps> = ({ 
  onTranscript, 
  onInterimTranscript,
  className = '' 
}) => {
  const [isSupported, setIsSupported] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [showLangModal, setShowLangModal] = useState(false);
  // Initialize from localStorage if available
  const [selectedLangCode, setSelectedLangCode] = useState<string | null>(() => {
    return localStorage.getItem('voice_input_lang') || null;
  });

  const recognitionRef = useRef<any | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  const onInterimTranscriptRef = useRef(onInterimTranscript);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
    onInterimTranscriptRef.current = onInterimTranscript;
  }, [onTranscript, onInterimTranscript]);

  useEffect(() => {
    setIsSupported(!!SpeechRecognition);
  }, []);

  const triggerHaptic = () => {
    if (navigator.vibrate) {
      navigator.vibrate(10);
    }
  };

  const stopListening = () => {
    triggerHaptic();
    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }
  };

  const startListening = (lang: string) => {
    triggerHaptic();
    if (isListening || !SpeechRecognition) return;

    if (recognitionRef.current) {
      recognitionRef.current.abort();
    }
    
    const recognition = new SpeechRecognition();
    recognitionRef.current = recognition;
    
    recognition.lang = lang;
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onstart = () => setIsListening(true);
    recognition.onend = () => {
      setIsListening(false);
      onInterimTranscriptRef.current('');
      recognitionRef.current = null;
    };
    recognition.onerror = (event: any) => {
      console.error('Speech recognition error:', event.error);
      setIsListening(false);
      onInterimTranscriptRef.current('');
      recognitionRef.current = null;
    };

    recognition.onresult = (event: any) => {
      let interimTranscript = '';
      let finalTranscript = '';

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript.trim() + ' ';
        } else {
          interimTranscript += event.results[i][0].transcript;
        }
      }
      
      onInterimTranscriptRef.current(interimTranscript);
      if (finalTranscript) {
        onTranscriptRef.current(finalTranscript.trim());
      }
    };
    
    recognition.start();
  };
  
  const handleMicClick = () => {
    if (isListening) {
      stopListening();
    } else {
      // If language is already selected, start immediately.
      // Otherwise, open modal.
      if (selectedLangCode) {
        startListening(selectedLangCode);
      } else {
        triggerHaptic();
        setShowLangModal(true);
      }
    }
  };

  const handleLangSelect = (code: string) => {
    triggerHaptic();
    setSelectedLangCode(code);
    localStorage.setItem('voice_input_lang', code);
    setShowLangModal(false);
    // Start listening immediately after selection
    startListening(code);
  };

  const openLangSettings = () => {
    triggerHaptic();
    setShowLangModal(true);
  };

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
    };
  }, []);

  if (!isSupported) {
    return null;
  }

  const currentFlag = languages.find(l => l.code === selectedLangCode)?.flag;

  return (
    <div className={`flex items-center gap-1 ${className}`}>
      {/* Small Language Toggle - Only visible if a language is selected and not currently listening */}
      {selectedLangCode && !isListening && (
        <button
          type="button"
          onClick={openLangSettings}
          className="w-8 h-8 flex items-center justify-center rounded-full bg-zinc-900/50 border border-white/5 text-sm hover:bg-zinc-800 transition-all opacity-60 hover:opacity-100"
          title="Change Language"
        >
          {currentFlag}
        </button>
      )}

      {/* Main Mic Button */}
      <button
        type="button"
        onClick={handleMicClick}
        className={`w-10 h-10 flex items-center justify-center rounded-full transition-colors duration-300 z-20 ${
          isListening 
            ? 'bg-zinc-800/80' 
            : 'bg-transparent text-zinc-500 hover:bg-zinc-800/50 hover:text-zinc-300'
        }`}
        title={isListening ? "Stop listening" : "Start voice input"}
        aria-label="Voice input"
      >
        {isListening ? (
          <div className="mic-wave">
              <span></span><span></span><span></span><span></span>
          </div>
        ) : (
          <Icon name="mic_none" className="text-xl" />
        )}
      </button>

      {/* Language Modal */}
      {showLangModal && (
        <div 
          className="modal-overlay animate-fade-in" 
          style={{animationDuration: '200ms'}} 
          onClick={() => setShowLangModal(false)}
        >
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <h3 className="serif text-2xl text-white mb-6 text-center">Select Language</h3>
            <div className="flex flex-col gap-3">
              {languages.map(lang => (
                <button key={lang.code} onClick={() => handleLangSelect(lang.code)} className="lang-button">
                  <span className="flag">{lang.flag}</span>
                  {lang.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
