import { useCallback, useEffect, useRef, useState } from 'react';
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

// Preferred warm/sweet Indian female voices across Windows Edge, Chrome, macOS, and Android
const PREFERRED_EN_IN_FEMALE = [
  'neerja',
  'heera',
  'kavya',
  'ananya',
  'veena',
  'priya',
  'raveena',
  'aditi',
  'google english (india)',
];

const PREFERRED_HI_IN_FEMALE = [
  'swara',
  'kalpana',
  'lekha',
  'ananya',
  'aditi',
  'google हिन्दी',
  'google hindi',
];

function pickSweetIndianFemaleVoice(
  voices: SpeechSynthesisVoice[],
  wantHindi: boolean
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;

  const langPrefix = wantHindi ? 'hi' : 'en-in';
  const preferredNames = wantHindi ? PREFERRED_HI_IN_FEMALE : PREFERRED_EN_IN_FEMALE;
  const maleHints = ['prabhat', 'madhur', 'ravi', 'hemant', 'rishi', 'male', 'man', 'david', 'mark'];

  const isNotMale = (v: SpeechSynthesisVoice) =>
    !maleHints.some((m) => v.name.toLowerCase().includes(m));

  // 1. Exact preferred Indian female voice name match
  for (const hint of preferredNames) {
    const exact = voices.find((v) => v.name.toLowerCase().includes(hint) && isNotMale(v));
    if (exact) return exact;
  }

  // 2. Any non-male voice matching exact target locale (hi-IN / en-IN)
  const localeMatch = voices.find(
    (v) => v.lang.toLowerCase().startsWith(langPrefix) && isNotMale(v)
  );
  if (localeMatch) return localeMatch;

  // 3. Female-named voice in broader language family (en-GB / en-US / hi)
  const femaleHints = ['female', 'zira', 'aria', 'samantha', 'karen', 'moira', 'tessa', 'susan', 'jenny', 'maya'];
  const broadPrefix = wantHindi ? 'hi' : 'en';
  const broadFemale = voices.find(
    (v) =>
      v.lang.toLowerCase().startsWith(broadPrefix) &&
      isNotMale(v) &&
      femaleHints.some((f) => v.name.toLowerCase().includes(f))
  );
  if (broadFemale) return broadFemale;

  // 4. Fallback to any non-male voice in language family
  return (
    voices.find((v) => v.lang.toLowerCase().startsWith(broadPrefix) && isNotMale(v)) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(broadPrefix)) ||
    null
  );
}

export function useVoiceAssistant(onTranscript: (text: string) => void) {
  const [voiceLang, setVoiceLang] = useState<'en-IN' | 'hi-IN'>('en-IN');
  const [listening, setListening] = useState(false);
  const [muted, setMuted] = useState(false);
  const [caption, setCaption] = useState('');

  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const speakSeqRef = useRef(0);

  // Preload browser voices eagerly so the first spoken reply uses the Indian female voice
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => {
      voicesRef.current = window.speechSynthesis.getVoices();
    };
    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, []);

  const stopSpeaking = useCallback(() => {
    speakSeqRef.current += 1;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const speak = useCallback(
    (text: string, langHint?: string) => {
      setCaption(text);
      if (muted || typeof window === 'undefined' || !text.trim()) return;
      stopSpeaking();
      const mySeq = speakSeqRef.current;

      const wantHindi =
        langHint === 'hi' ||
        langHint === 'hinglish' ||
        voiceLang === 'hi-IN' ||
        /[\u0900-\u097F]/.test(text);
      const targetLang = wantHindi ? 'hi-IN' : 'en-IN';

      // Prefer realistic sweet Gemini TTS female voice, falling back to browser SpeechSynthesis
      void api
        .speakAudio(text, targetLang)
        .then((blob) => {
          if (mySeq !== speakSeqRef.current) return;
          const url = URL.createObjectURL(blob);
          audioUrlRef.current = url;
          const audio = new Audio(url);
          audioRef.current = audio;
          audio.onended = () => {
            if (audioUrlRef.current === url) {
              URL.revokeObjectURL(url);
              audioUrlRef.current = null;
            }
          };
          void audio.play().catch(() => {
            // Browser autoplay or playback fallback
          });
        })
        .catch(() => {
          if (mySeq !== speakSeqRef.current || !('speechSynthesis' in window)) return;
          const utt = new SpeechSynthesisUtterance(text);
          utt.lang = targetLang;
          utt.rate = 0.96;
          utt.pitch = 1.08;
          utt.volume = 1.0;

          const available =
            voicesRef.current.length > 0 ? voicesRef.current : window.speechSynthesis.getVoices();
          const chosen = pickSweetIndianFemaleVoice(available, wantHindi);
          if (chosen) {
            utt.voice = chosen;
            utt.lang = chosen.lang;
          }
          window.speechSynthesis.speak(utt);
        });
    },
    [muted, stopSpeaking, voiceLang]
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
          setCaption('Transcribing speech...');
          const res = await api.transcribeAudio(blob, voiceLang);
          if (res.text) onTranscript(res.text);
        } catch {
          setCaption('Speech recognition unavailable in this browser — use Chrome/Edge or the text box.');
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

    if (Ctor) {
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
        // Fall through to recorder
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
