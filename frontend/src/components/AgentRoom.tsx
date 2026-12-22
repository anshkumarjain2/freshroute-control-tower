import React, { useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  ShieldCheck,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { fmtINR } from '../api';
import type { AgentRunItem, PlanData } from '../types';

interface AgentRoomProps {
  runs: AgentRunItem[];
  llmConfigured: boolean;
  llmModel: string;
  proposedPlan: PlanData | null;
  activePlan: PlanData | null;
  sending: boolean;
  caption: string;
  listening: boolean;
  voiceLang: 'en-IN' | 'hi-IN';
  muted: boolean;
  onToggleLang: () => void;
  onToggleMute: () => void;
  onStartTalk: () => void;
  onStopTalk: () => void;
  onStopSpeaking: () => void;
  onSendCommand: (text: string) => void;
  onApprovePlan: () => void;
  onRejectPlan: () => void;
}

const DEMO_COMMANDS = [
  'What is most at risk right now?',
  'Truck 2 do ghante late hai',
  'Why did you suggest that change?',
  'Haan, plan apply karo',
  'FIFO se compare karo',
];

export const AgentRoom: React.FC<AgentRoomProps> = ({
  runs,
  llmConfigured,
  llmModel,
  proposedPlan,
  activePlan,
  sending,
  caption,
  listening,
  voiceLang,
  muted,
  onToggleLang,
  onToggleMute,
  onStartTalk,
  onStopTalk,
  onStopSpeaking,
  onSendCommand,
  onApprovePlan,
  onRejectPlan,
}) => {
  const [input, setInput] = useState('');
  const latest = runs[0] || null;

  // Hold Space push-to-talk (disabled when typing inside an input/textarea)
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      onStopSpeaking();
      onStartTalk();
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      onStopTalk();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [onStartTalk, onStopTalk, onStopSpeaking]);

  const submit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const t = input.trim();
    if (!t || sending) return;
    onStopSpeaking();
    onSendCommand(t);
    setInput('');
  };

  return (
    <div className="rounded-xl border border-indigo-500/40 bg-slate-900 p-4 shadow-lg">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600/30 text-indigo-300">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-white">
              Agent Room <span className="text-xs font-semibold text-indigo-300">· CrewAI Flow</span>
            </h3>
            <p className="text-[11px] text-slate-400">
              English / Hindi / Hinglish · Rule router + 5-agent crew · Hold Space to talk
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
              llmConfigured
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
            }`}
          >
            {llmConfigured ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            {llmConfigured ? llmModel.replace('gemini/', '') : 'Gemini key missing'}
          </span>

          <button
            onClick={onToggleLang}
            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-200 hover:bg-slate-700"
          >
            {voiceLang === 'hi-IN' ? 'HI (हिन्दी)' : 'EN (India)'}
          </button>

          <button
            onClick={onToggleMute}
            title={muted ? 'Unmute voice replies' : 'Mute voice replies'}
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
          >
            {muted ? <VolumeX className="h-4 w-4 text-red-400" /> : <Volume2 className="h-4 w-4 text-emerald-400" />}
          </button>
        </div>
      </div>

      {/* Proposal Approval Gate Banner */}
      {proposedPlan && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/60 bg-amber-950/35 px-4 py-3">
          <div>
            <div className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
              Approval Required — Proposed Plan v{proposedPlan.version} (Active is v{activePlan?.version ?? 1})
            </div>
            <div className="mt-0.5 text-sm font-bold text-white">
              Expected loss {fmtINR(proposedPlan.total_loss_inr)} ({proposedPlan.safe_delivery_pct.toFixed(1)}% safe)
              {activePlan ? ` vs active ${fmtINR(activePlan.total_loss_inr)}` : ''}. Nothing is applied until you approve.
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onApprovePlan}
              className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-500"
            >
              <CheckCircle2 className="h-4 w-4" />
              Approve &amp; Apply
            </button>
            <button
              onClick={onRejectPlan}
              className="flex items-center gap-1.5 rounded-lg border border-red-500/50 bg-red-600/20 px-3 py-2 text-xs font-bold text-red-200 hover:bg-red-600/35"
            >
              <XCircle className="h-4 w-4" />
              Reject
            </button>
          </div>
        </div>
      )}

      {/* Command Input + Push-to-Talk Mic */}
      <form onSubmit={submit} className="mt-3 flex items-center gap-2">
        <button
          type="button"
          onMouseDown={() => {
            onStopSpeaking();
            onStartTalk();
          }}
          onMouseUp={onStopTalk}
          onMouseLeave={() => {
            if (listening) onStopTalk();
          }}
          title="Hold to talk (or hold Space)"
          className={`flex h-10 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-extrabold transition ${
            listening
              ? 'animate-pulse bg-red-600 text-white shadow-lg shadow-red-900/60'
              : 'bg-indigo-600 text-white hover:bg-indigo-500'
          }`}
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          {listening ? 'Listening...' : 'Hold Mic'}
        </button>

        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder='Ask or command in EN / HI / Hinglish (e.g. "Truck 2 do ghante late hai")'
          className="h-10 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
        />

        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="flex h-10 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-extrabold text-white hover:bg-emerald-500 disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
          Send
        </button>
      </form>

      {/* 5 Demo Quick Commands */}
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {DEMO_COMMANDS.map((cmd) => (
          <button
            key={cmd}
            type="button"
            disabled={sending}
            onClick={() => {
              onStopSpeaking();
              onSendCommand(cmd);
            }}
            className="rounded-full border border-slate-700 bg-slate-950/90 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:border-indigo-500/60 hover:text-white disabled:opacity-50"
          >
            &quot;{cmd}&quot;
          </button>
        ))}
      </div>

      {/* Live Spoken Reply Caption */}
      {caption && (
        <div className="mt-3 rounded-lg border border-indigo-500/30 bg-indigo-950/30 px-3 py-2 text-xs text-indigo-100">
          <span className="mr-2 font-bold uppercase text-indigo-400">Reply:</span>
          {caption}
        </div>
      )}

      {/* Latest Agent Run Trace */}
      {latest && (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>
              Last run #{latest.id} · Route: <strong className="text-slate-200">{latest.route_taken}</strong> · Model:{' '}
              <strong className="text-slate-200">{latest.model_used}</strong>
            </span>
            <span
              className={`rounded px-2 py-0.5 font-bold uppercase ${
                latest.status === 'completed'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : latest.status === 'running'
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              {latest.status}
            </span>
          </div>

          <div className="max-h-[190px] space-y-1.5 overflow-y-auto pr-1">
            {latest.steps.map((s) => (
              <div
                key={s.id}
                className="flex items-start justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 text-[11px]"
              >
                <div className="min-w-0 flex-1">
                  <span className="font-extrabold text-indigo-300">{s.agent_name}</span>
                  <span className="mx-1.5 text-slate-600">·</span>
                  <span className="font-mono text-slate-400">{s.event_type}</span>
                  {s.tool_name && (
                    <span className="ml-1.5 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
                      {s.tool_name}
                    </span>
                  )}
                  {(s.output_summary || s.input_summary) && (
                    <div className="mt-0.5 truncate text-slate-300">
                      {s.output_summary || s.input_summary}
                    </div>
                  )}
                </div>
                {s.guardrail_passed !== null && (
                  <span className="shrink-0">
                    {s.guardrail_passed ? (
                      <ShieldCheck className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <ShieldAlert className="h-4 w-4 text-red-400" />
                    )}
                  </span>
                )}
              </div>
            ))}
          </div>

          {/* Bilingual Driver & Farmer Messages from Communicator */}
          {(latest.driver_msg_hi || latest.farmer_msg_hi) && (
            <div className="grid grid-cols-1 gap-2 pt-1 md:grid-cols-2">
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-2 text-[11px]">
                <div className="font-bold text-sky-300">Driver Message (EN / HI)</div>
                <div className="mt-0.5 text-slate-300">{latest.driver_msg_en}</div>
                <div className="mt-0.5 text-emerald-200">{latest.driver_msg_hi}</div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-2 text-[11px]">
                <div className="font-bold text-amber-300">Farmer Message (EN / HI)</div>
                <div className="mt-0.5 text-slate-300">{latest.farmer_msg_en}</div>
                <div className="mt-0.5 text-emerald-200">{latest.farmer_msg_hi}</div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
