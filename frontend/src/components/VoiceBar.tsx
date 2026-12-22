import { useCallback, useRef, useState } from 'react';
import { api } from '../api';

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechCtor = new () => SpeechRecognitionInstance;

export function useVoiceAssistant(onTranscript: (text: string) => void) {
  const [voiceLang, setVoiceLang] = useState<'en-IN' | 'hi-IN'>('en-IN');
  const [listening, setListening] = useState(false);
  const [muted, setMuted] = useState(false);
  const [caption, setCaption] = useState('');

  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const speak = useCallback(
    (text: string, langHint?: string) => {
      setCaption(text);
      if (muted || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(text);
      const wantHindi = langHint === 'hi' || langHint === 'hinglish' || /[\u0900-\u097F]/.test(text);
      utt.lang = wantHindi ? 'hi-IN' : 'en-IN';
      // Prefer local offline OS voice when available
      const voices = window.speechSynthesis.getVoices();
      const localMatch =
        voices.find((v) => v.localService && v.lang.toLowerCase().startsWith(wantHindi ? 'hi' : 'en-in')) ||
        voices.find((v) => v.localService && v.lang.toLowerCase().startsWith(wantHindi ? 'hi' : 'en')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith(wantHindi ? 'hi' : 'en'));
      if (localMatch) utt.voice = localMatch;
      window.speechSynthesis.speak(utt);
    },
    [muted]
  );

  const startLocalWhisper = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        if (blob.size < 400) return;
        try {
          setCaption('Transcribing offline with faster-whisper...');
          const res = await api.transcribeAudio(blob, voiceLang);
          if (res.text) onTranscript(res.text);
        } catch {
          setCaption('Offline speech model not downloaded yet — use the text box or run setup.bat.');
        }
      };
      mediaRecRef.current = mr;
      mr.start();
      setListening(true);
    } catch {
      setCaption('Microphone permission unavailable — use the text box backup.');
      setListening(false);
    }
  }, [onTranscript, voiceLang]);

  const startTalk = useCallback(() => {
    stopSpeaking();
    const w = window as unknown as {
      SpeechRecognition?: SpeechCtor;
      webkitSpeechRecognition?: SpeechCtor;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;

    // Prefer Web Speech when online in Chrome/Edge; switch to local faster-whisper when offline
    if (Ctor && navigator.onLine) {
      try {
        const rec = new Ctor();
        rec.lang = voiceLang;
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        rec.onresult = (event) => {
          const transcript = event.results?.[0]?.[0]?.transcript?.trim();
          if (transcript) onTranscript(transcript);
        };
        rec.onerror = () => {
          setListening(false);
        };
        rec.onend = () => {
          setListening(false);
        };
        recRef.current = rec;
        rec.start();
        setListening(true);
        return;
      } catch {
        // Fall through to local Whisper
      }
    }
    void startLocalWhisper();
  }, [onTranscript, startLocalWhisper, stopSpeaking, voiceLang]);

  const stopTalk = useCallback(() => {
    setListening(false);
    if (recRef.current) {
      try {
        recRef.current.stop();
      } catch {
        // ignore
      }
      recRef.current = null;
    }
    if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      try {
        mediaRecRef.current.stop();
      } catch {
        // ignore
      }
      mediaRecRef.current = null;
    }
  }, []);

  return {
    voiceLang,
    listening,
    muted,
    caption,
    setCaption,
    toggleLang: () => setVoiceLang((l) => (l === 'en-IN' ? 'hi-IN' : 'en-IN')),
    toggleMute: () => {
      stopSpeaking();
      setMuted((m) => !m);
    },
    startTalk,
    stopTalk,
    stopSpeaking,
    speak,
  };
}
