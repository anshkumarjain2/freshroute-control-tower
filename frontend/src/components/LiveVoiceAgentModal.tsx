import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneOff, Radio, Send, Volume2, X } from 'lucide-react';
import { api } from '../api';
import type { AppState } from '../types';

interface LiveVoiceAgentModalProps {
  open: boolean;
  state: AppState;
  onClose: () => void;
  onStateUpdate: (next: AppState) => void;
}

interface LiveTurn {
  id: number;
  role: 'user' | 'agent';
  text: string;
  meta?: string;
}

interface SpeechRecResultEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecResultEvent) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const LiveVoiceAgentModal: React.FC<LiveVoiceAgentModalProps> = ({
  open,
  state,
  onClose,
  onStateUpdate,
}) => {
  const [liveActive, setLiveActive] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'listening' | 'thinking' | 'speaking'>('idle');
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const [turns, setTurns] = useState<LiveTurn[]>([]);
  const [interimText, setInterimText] = useState('');
  const [textInput, setTextInput] = useState('');

  const recRef = useRef<SpeechRecInstance | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const activeRef = useRef(false);
  const langRef = useRef<'en' | 'hi'>('en');
  const phaseRef = useRef<'idle' | 'listening' | 'thinking' | 'speaking'>('idle');
  const busyRef = useRef(false);
  const speakSeqRef = useRef(0);
  const querySeqRef = useRef(0);
  const silenceTimerRef = useRef<number | null>(null);
  const accumulatedFinalRef = useRef<string>('');
  const bufferRef = useRef<string>('');
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  activeRef.current = liveActive;
  langRef.current = lang;
  phaseRef.current = phase;

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns.length, phase, interimText]);

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const stopAudio = useCallback(() => {
    speakSeqRef.current += 1;
    if (audioRef.current) {
      audioRef.current.onended = null;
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

  const stopMic = useCallback(() => {
    clearSilenceTimer();
    if (recRef.current) {
      const rec = recRef.current;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        // ignore
      }
      recRef.current = null;
    }
  }, [clearSilenceTimer]);

  useEffect(() => {
    if (!open) {
      setLiveActive(false);
      setPhase('idle');
      setInterimText('');
      accumulatedFinalRef.current = '';
      bufferRef.current = '';
      busyRef.current = false;
      stopMic();
      stopAudio();
    }
  }, [open, stopAudio, stopMic]);

  const startListeningOnce = useCallback(
    (preserveBuffer = false) => {
      if (!activeRef.current || busyRef.current) return;
      const w = window as unknown as {
        SpeechRecognition?: new () => SpeechRecInstance;
        webkitSpeechRecognition?: new () => SpeechRecInstance;
      };
      const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
      if (!Ctor) {
        setPhase('idle');
        return;
      }
      stopMic();
      if (!preserveBuffer) {
        accumulatedFinalRef.current = '';
        bufferRef.current = '';
        setInterimText('');
      }

      try {
        const rec = new Ctor();
        rec.lang = langRef.current === 'hi' ? 'hi-IN' : 'en-IN';
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 1;

        rec.onresult = (ev) => {
          if (phaseRef.current !== 'listening' || busyRef.current) return;
          let sessionFinal = '';
          let sessionInterim = '';
          for (let i = 0; i < ev.results.length; i += 1) {
            const res = ev.results[i];
            const txt = res[0]?.transcript || '';
            if (res.isFinal) {
              sessionFinal += `${txt} `;
            } else {
              sessionInterim += `${txt} `;
            }
          }
          const combined = `${accumulatedFinalRef.current} ${sessionFinal}${sessionInterim}`
            .replace(/\s+/g, ' ')
            .trim();
          bufferRef.current = combined;
          setInterimText(combined);

          // Wait 2.0s of silence after the user stops speaking before sending the full sentence
          clearSilenceTimer();
          if (combined.length >= 3) {
            silenceTimerRef.current = window.setTimeout(() => {
              const fullSentence = bufferRef.current.trim();
              if (fullSentence && activeRef.current && phaseRef.current === 'listening' && !busyRef.current) {
                accumulatedFinalRef.current = '';
                bufferRef.current = '';
                setInterimText('');
                void handleQuery(fullSentence);
              }
            }, 2000);
          }
        };

        rec.onerror = () => {
          clearSilenceTimer();
          if (activeRef.current && phaseRef.current === 'listening' && !busyRef.current) {
            setPhase('idle');
          }
        };

        rec.onend = () => {
          if (!activeRef.current || phaseRef.current !== 'listening' || busyRef.current) return;
          const buffered = bufferRef.current.trim();
          const wordCount = buffered ? buffered.split(/\s+/).length : 0;
          // If browser ended early on a short 1-2 word fragment (e.g., "What if"), keep buffering & restart mic!
          if (wordCount < 3) {
            accumulatedFinalRef.current = buffered;
            startListeningOnce(true);
            return;
          }
          // Otherwise wait 1.2s in case user is still continuing, then flush
          clearSilenceTimer();
          silenceTimerRef.current = window.setTimeout(() => {
            const fullSentence = bufferRef.current.trim();
            if (fullSentence && activeRef.current && phaseRef.current === 'listening' && !busyRef.current) {
              accumulatedFinalRef.current = '';
              bufferRef.current = '';
              setInterimText('');
              void handleQuery(fullSentence);
            }
          }, 1200);
        };

        recRef.current = rec;
        rec.start();
        setPhase('listening');
      } catch {
        setPhase('idle');
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clearSilenceTimer, stopMic]
  );

  const speakAndResume = useCallback(
    (replyText: string, replyLang: string) => {
      stopMic();
      stopAudio();
      const mySpeakSeq = speakSeqRef.current;
      setPhase('speaking');
      const targetLang = replyLang === 'hi' || langRef.current === 'hi' ? 'hi-IN' : 'en-IN';

      const finishSpeaking = () => {
        if (mySpeakSeq !== speakSeqRef.current) return;
        busyRef.current = false;
        if (activeRef.current) {
          startListeningOnce(false);
        } else {
          setPhase('idle');
        }
      };

      void api
        .speakAudio(replyText, targetLang)
        .then((blob) => {
          if (mySpeakSeq !== speakSeqRef.current) return;
          const url = URL.createObjectURL(blob);
          audioUrlRef.current = url;
          const audio = new Audio(url);
          audioRef.current = audio;
          audio.onended = () => {
            if (audioUrlRef.current === url) {
              URL.revokeObjectURL(url);
              audioUrlRef.current = null;
            }
            finishSpeaking();
          };
          void audio.play().catch(finishSpeaking);
        })
        .catch(() => {
          if (mySpeakSeq !== speakSeqRef.current) return;
          if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
            window.speechSynthesis.cancel();
            const utt = new SpeechSynthesisUtterance(replyText);
            utt.lang = targetLang;
            utt.rate = 0.96;
            utt.pitch = 1.08;
            utt.onend = finishSpeaking;
            utt.onerror = finishSpeaking;
            window.speechSynthesis.speak(utt);
          } else {
            finishSpeaking();
          }
        });
    },
    [startListeningOnce, stopAudio, stopMic]
  );

  const handleQuery = async (queryText: string) => {
    const clean = queryText.trim();
    if (!clean || busyRef.current) return;
    busyRef.current = true;
    stopMic();
    stopAudio();
    const myQuerySeq = ++querySeqRef.current;

    setTurns((prev) => [...prev, { id: Date.now(), role: 'user', text: clean }]);
    setPhase('thinking');
    try {
      const res = await api.sendLiveAgentQuery(clean, langRef.current);
      if (myQuerySeq !== querySeqRef.current) return;
      if (res.state) onStateUpdate(res.state);
      setTurns((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          role: 'agent',
          text: res.reply,
          meta: `${res.model_used}${res.tool_executed ? ` · ${res.tool_executed}` : ''}`,
        },
      ]);
      speakAndResume(res.reply, res.language);
    } catch (e) {
      if (myQuerySeq !== querySeqRef.current) return;
      busyRef.current = false;
      setTurns((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          role: 'agent',
          text: e instanceof Error ? e.message : 'Live query failed',
        },
      ]);
      setPhase('idle');
    }
  };

  if (!open) return null;

  const totalKg = state.batches.reduce((acc, b) => acc + b.weight_kg, 0);

  return (
    <div className="fixed inset-0 z-[2200] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="flex h-[min(86vh,620px)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-700 bg-[#0F172A] text-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400">
              <Radio className="h-4 w-4 animate-pulse" />
            </span>
            <div>
              <h2 className="font-headline text-sm font-bold text-white">
                FreshRoute Live Voice Agent
              </h2>
              <p className="text-[11px] text-slate-400">
                Real-time inventory, trucks &amp; trips assistant
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-700 bg-slate-800 p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`rounded-md px-2 py-1 ${lang === 'en' ? 'bg-blue-600 text-white' : 'text-slate-400'}`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLang('hi')}
                className={`rounded-md px-2 py-1 ${lang === 'hi' ? 'bg-blue-600 text-white' : 'text-slate-400'}`}
              >
                HI
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Live Agent"
              className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Live Data Context Strip */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-800 bg-slate-900/70 px-4 py-2 text-[11px] font-semibold text-slate-300">
          <span className="tabular-nums rounded-md bg-slate-800 px-2 py-0.5">
            {state.batches.length} Batches · {totalKg.toFixed(0)} kg
          </span>
          <span className="tabular-nums rounded-md bg-slate-800 px-2 py-0.5">
            {state.vehicles.length} Trucks
          </span>
          <span className="tabular-nums rounded-md bg-slate-800 px-2 py-0.5">
            Plan v{state.plan_version} · {state.kpi_summary.freshroute_safe_pct.toFixed(1)}% Safe
          </span>
        </div>

        {/* Live Orb + Transcript */}
        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
          <div className="flex flex-col items-center justify-center py-3">
            <button
              type="button"
              onClick={() => {
                if (phase === 'listening' && bufferRef.current.trim()) {
                  // Tap while listening with buffered speech -> send immediately!
                  const fullSentence = bufferRef.current.trim();
                  accumulatedFinalRef.current = '';
                  bufferRef.current = '';
                  setInterimText('');
                  void handleQuery(fullSentence);
                } else if (liveActive) {
                  setLiveActive(false);
                  setPhase('idle');
                  setInterimText('');
                  accumulatedFinalRef.current = '';
                  bufferRef.current = '';
                  busyRef.current = false;
                  stopMic();
                  stopAudio();
                } else {
                  setLiveActive(true);
                  activeRef.current = true;
                  busyRef.current = false;
                  startListeningOnce(false);
                }
              }}
              className={`flex h-20 w-20 items-center justify-center rounded-full border-2 transition ${
                phase === 'listening'
                  ? 'animate-pulse border-rose-400 bg-rose-500/20 text-rose-300 shadow-[0_0_28px_rgba(244,63,94,0.45)]'
                  : phase === 'speaking'
                    ? 'animate-pulse border-emerald-400 bg-emerald-500/20 text-emerald-300 shadow-[0_0_28px_rgba(16,185,129,0.45)]'
                    : phase === 'thinking'
                      ? 'animate-pulse border-amber-400 bg-amber-500/20 text-amber-300'
                      : 'border-blue-500/60 bg-blue-500/15 text-blue-300 hover:bg-blue-500/25'
              }`}
            >
              {phase === 'speaking' ? (
                <Volume2 className="h-8 w-8" />
              ) : liveActive ? (
                <Mic className="h-8 w-8" />
              ) : (
                <MicOff className="h-8 w-8" />
              )}
            </button>
            <div className="mt-2 text-xs font-bold text-slate-300">
              {phase === 'listening'
                ? interimText
                  ? 'Listening... (pause or tap orb to send)'
                  : 'Listening — speak your full question...'
                : phase === 'thinking'
                  ? 'Checking live inventory & trips...'
                  : phase === 'speaking'
                    ? 'Speaking...'
                    : 'Tap the orb to start live voice conversation'}
            </div>
            {interimText && (
              <div className="mt-1.5 max-w-sm rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1 text-center text-[11px] italic text-blue-300">
                “{interimText}”
              </div>
            )}
          </div>

          {turns.map((t) => (
            <div
              key={t.id}
              className={`flex ${t.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                  t.role === 'user'
                    ? 'rounded-br-sm bg-blue-600 text-white'
                    : 'rounded-bl-sm border border-slate-700 bg-slate-800/90 text-slate-100'
                }`}
              >
                <p>{t.text}</p>
                {t.meta && <p className="mt-1 font-mono text-[10px] text-slate-400">{t.meta}</p>}
              </div>
            </div>
          ))}
          <div ref={feedEndRef} />
        </div>

        {/* Footer Controls + Quick Text Fallback */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const q = textInput.trim();
            if (!q || busyRef.current) return;
            setTextInput('');
            void handleQuery(q);
          }}
          className="flex items-center gap-2 border-t border-slate-800 bg-slate-900 px-3 py-2.5"
        >
          <input
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder="Or type a live question..."
            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!textInput.trim() || phase === 'thinking' || phase === 'speaking'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
          {liveActive && (
            <button
              type="button"
              onClick={() => {
                setLiveActive(false);
                setPhase('idle');
                setInterimText('');
                accumulatedFinalRef.current = '';
                bufferRef.current = '';
                busyRef.current = false;
                stopMic();
                stopAudio();
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-rose-600 px-2.5 text-xs font-bold text-white hover:bg-rose-500"
            >
              <PhoneOff className="h-3.5 w-3.5" />
              End
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
