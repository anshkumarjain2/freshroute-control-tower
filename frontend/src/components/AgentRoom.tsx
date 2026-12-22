import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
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
import type { AgentRunItem, AgentStepItem, PlanData } from '../types';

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
  onInspect?: (title: string, subtitle: string, body: string) => void;
}

const DEMO_COMMANDS = [
  'What is most at risk right now?',
  'Truck 2 do ghante late hai',
  'Why did you suggest that change?',
  'Haan, plan apply karo',
  'FIFO se compare karo',
];

type AgentStatusKey = 'idle' | 'thinking' | 'tool' | 'talking' | 'alert' | 'done';

const STATUS_META: Record<
  AgentStatusKey,
  { label: string; dotClass: string; textClass: string; pillClass: string }
> = {
  idle: {
    label: 'Idle',
    dotClass: 'bg-outline-soft',
    textClass: 'text-ink-muted',
    pillClass: 'bg-surface-low text-ink-muted border-outline-soft',
  },
  thinking: {
    label: 'Thinking',
    dotClass: 'bg-warning anim-pulse',
    textClass: 'text-on-warning-container',
    pillClass: 'bg-warning-container text-on-warning-container border-warning',
  },
  tool: {
    label: 'Using tool',
    dotClass: 'bg-primary anim-pulse',
    textClass: 'text-primary',
    pillClass: 'bg-primary-container text-on-primary-container border-primary/40',
  },
  talking: {
    label: 'Talking',
    dotClass: 'bg-safe anim-pulse',
    textClass: 'text-safe',
    pillClass: 'bg-safe-container text-on-safe-container border-safe/40',
  },
  alert: {
    label: 'Alert',
    dotClass: 'bg-danger anim-pulse',
    textClass: 'text-danger',
    pillClass: 'bg-danger-container text-on-danger-container border-danger/40',
  },
  done: {
    label: 'Done',
    dotClass: 'bg-safe',
    textClass: 'text-safe',
    pillClass: 'bg-safe text-on-safe border-safe',
  },
};

interface AgentCardSpec {
  id: string;
  name: string;
  shortShape: string;
  keywords: string[];
  idleQuote: string;
  renderSvg: (active: boolean) => React.ReactNode;
}

const AGENT_SPECS: AgentCardSpec[] = [
  {
    id: 'risk',
    name: 'Risk Analyst',
    shortShape: 'Square · Binoculars',
    keywords: ['risk', 'analyst', 'shelf'],
    idleQuote: 'Ready to scan risk',
    renderSvg: (active) => (
      <svg width="38" height="38" viewBox="0 0 36 36" aria-hidden="true" className={active ? 'anim-bounce' : ''}>
        <rect x="8" y="8" width="20" height="18" rx="6" fill="#12499C" />
        <circle cx="14" cy="16" r="4" fill="#FFFFFF" stroke="#10202B" strokeWidth="1.5" />
        <circle cx="22" cy="16" r="4" fill="#FFFFFF" stroke="#10202B" strokeWidth="1.5" />
        <rect x="15" y="15" width="6" height="2" fill="#10202B" />
        <circle cx="14" cy="16" r="1.3" fill="#12499C" />
        <circle cx="22" cy="16" r="1.3" fill="#12499C" />
        <rect x="12" y="28" width="12" height="4" rx="2" fill="#10202B" />
      </svg>
    ),
  },
  {
    id: 'planner',
    name: 'Logistics Planner',
    shortShape: 'Pentagon · Map',
    keywords: ['planner', 'logistics', 'route', 'router', 'optim'],
    idleQuote: 'OR-Tools standing by',
    renderSvg: (active) => (
      <svg width="38" height="38" viewBox="0 0 36 36" aria-hidden="true" className={active ? 'anim-bounce' : ''}>
        <polygon points="18,4 30,12 26,28 10,28 6,12" fill="#14663A" />
        <circle cx="14" cy="15" r="2" fill="#FFFFFF" />
        <circle cx="22" cy="15" r="2" fill="#FFFFFF" />
        <polygon points="8,24 15,21 21,24 28,21 28,31 21,34 15,31 8,34" fill="#F2A900" stroke="#10202B" strokeWidth="1" />
      </svg>
    ),
  },
  {
    id: 'broker',
    name: 'Rescue Broker',
    shortShape: 'Tall · Megaphone',
    keywords: ['rescue', 'broker', 'storage', 'buyer'],
    idleQuote: 'Cold store & buyers ready',
    renderSvg: (active) => (
      <svg width="38" height="38" viewBox="0 0 36 36" aria-hidden="true" className={active ? 'anim-bounce' : ''}>
        <rect x="7" y="7" width="18" height="20" rx="4" fill="#F2A900" stroke="#10202B" strokeWidth="1.5" />
        <circle cx="13" cy="14" r="2" fill="#10202B" />
        <circle cx="19" cy="14" r="2" fill="#10202B" />
        <rect x="13" y="19" width="6" height="3" rx="1" fill="#10202B" className={active ? 'anim-talk' : ''} />
        <polygon points="24,18 33,13 33,25 24,20" fill="#B3261E" />
      </svg>
    ),
  },
  {
    id: 'auditor',
    name: 'Safety Auditor',
    shortShape: 'Dome · Clipboard',
    keywords: ['safety', 'auditor', 'guardrail', 'validator', 'check'],
    idleQuote: 'Chilling & ethylene OK',
    renderSvg: (active) => (
      <svg width="38" height="38" viewBox="0 0 36 36" aria-hidden="true" className={active ? 'anim-bounce' : ''}>
        <circle cx="16" cy="16" r="10" fill="#394955" />
        <circle cx="13" cy="14" r="2" fill="#FFFFFF" />
        <circle cx="19" cy="14" r="2" fill="#FFFFFF" />
        <rect x="22" y="18" width="10" height="13" rx="2" fill="#FFFFFF" stroke="#10202B" strokeWidth="1.5" />
        <line x1="24" y1="22" x2="30" y2="22" stroke="#14663A" strokeWidth="1.5" />
        <line x1="24" y1="26" x2="29" y2="26" stroke="#12499C" strokeWidth="1.5" />
        <circle cx="10" cy="26" r="4" fill="#D9E2FF" stroke="#12499C" strokeWidth="1.5" />
      </svg>
    ),
  },
  {
    id: 'comm',
    name: 'Communicator',
    shortShape: 'Round · Headset',
    keywords: ['communicator', 'comm', 'sms', 'voice', 'message'],
    idleQuote: 'EN / HI voice ready',
    renderSvg: (active) => (
      <svg width="38" height="38" viewBox="0 0 36 36" aria-hidden="true" className={active ? 'anim-bounce' : ''}>
        <rect x="9" y="9" width="18" height="18" rx="9" fill="#B3261E" />
        <path d="M7 18 A11 11 0 0 1 29 18" stroke="#10202B" strokeWidth="2.5" fill="none" />
        <rect x="5" y="15" width="4" height="7" rx="2" fill="#10202B" />
        <rect x="27" y="15" width="4" height="7" rx="2" fill="#10202B" />
        <circle cx="15" cy="17" r="2" fill="#FFFFFF" />
        <circle cx="21" cy="17" r="2" fill="#FFFFFF" />
        <rect x="15" y="21.5" width="6" height="2" rx="1" fill="#FFFFFF" className={active ? 'anim-talk' : ''} />
      </svg>
    ),
  },
];

function findStepsForAgent(steps: AgentStepItem[], keywords: string[]): AgentStepItem[] {
  return steps.filter((s) => {
    const n = `${s.agent_name} ${s.tool_name || ''}`.toLowerCase();
    return keywords.some((k) => n.includes(k));
  });
}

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
  onInspect,
}) => {
  const [input, setInput] = useState('');
  const [showTrace, setShowTrace] = useState(false);
  const latest = runs[0] || null;
  const runActive = latest?.status === 'running' || sending;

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

  const getAgentState = (spec: AgentCardSpec): {
    status: AgentStatusKey;
    quote: string;
    detail: string;
  } => {
    if (!latest) {
      return { status: 'idle', quote: spec.idleQuote, detail: 'Waiting for a command or disruption event.' };
    }
    const matching = findStepsForAgent(latest.steps, spec.keywords);
    const lastStep = matching[matching.length - 1];

    // Special case: Communicator reflects latest reply or driver/farmer messages
    if (spec.id === 'comm' && !lastStep && (latest.driver_msg_hi || latest.reply_text)) {
      const msg = latest.driver_msg_en || latest.summary_en || latest.reply_text || spec.idleQuote;
      return {
        status: proposedPlan ? 'alert' : latest.status === 'running' ? 'talking' : 'done',
        quote: msg.slice(0, 62),
        detail: [
          latest.driver_msg_en ? `Driver (EN): ${latest.driver_msg_en}` : '',
          latest.driver_msg_hi ? `Driver (HI): ${latest.driver_msg_hi}` : '',
          latest.farmer_msg_en ? `Farmer (EN): ${latest.farmer_msg_en}` : '',
          latest.reply_text ? `Reply: ${latest.reply_text}` : '',
        ]
          .filter(Boolean)
          .join(' | '),
      };
    }

    if (!lastStep) {
      if (latest.status === 'running' && spec.id === 'planner') {
        return {
          status: 'thinking',
          quote: 'Running crew orchestration...',
          detail: `Active run #${latest.id} (${latest.route_taken})`,
        };
      }
      return {
        status: 'idle',
        quote: spec.idleQuote,
        detail: `No step recorded for ${spec.name} in run #${latest.id} (${latest.route_taken}).`,
      };
    }

    const failedGuard = lastStep.guardrail_passed === false;
    const isLastOverall = latest.steps[latest.steps.length - 1]?.id === lastStep.id;
    let status: AgentStatusKey = 'done';
    if (failedGuard) status = 'alert';
    else if (latest.status === 'running' && isLastOverall) status = lastStep.tool_name ? 'tool' : 'thinking';
    else if (lastStep.event_type.includes('tool')) status = 'tool';
    else if (spec.id === 'comm' || spec.id === 'broker') status = latest.status === 'running' ? 'talking' : 'done';
    else if (latest.status === 'failed') status = 'alert';

    const quoteRaw = lastStep.output_summary || lastStep.input_summary || lastStep.tool_name || spec.idleQuote;
    const detail = `${lastStep.event_type}${lastStep.tool_name ? ` · Tool: ${lastStep.tool_name}` : ''}. ${
      lastStep.output_summary || lastStep.input_summary || ''
    }${lastStep.guardrail_passed !== null ? ` (Guardrail: ${lastStep.guardrail_passed ? 'PASS' : 'FAIL'})` : ''}`;

    return {
      status,
      quote: quoteRaw.slice(0, 62),
      detail,
    };
  };

  return (
    <section
      aria-label="Agent room"
      className="rounded-xl border border-outline-soft bg-surface-lowest p-4 shadow-sm"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <div>
          <h2 className="font-headline text-lg font-bold leading-tight text-ink">
            Agent room — Five characters at work
          </h2>
          <p className="text-xs text-ink-muted">
            Synced with <span className="font-mono">crewai.events</span> · EN / HI / Hinglish · Hold Space to talk
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
              llmConfigured
                ? 'border-safe/40 bg-safe-container text-on-safe-container'
                : 'border-warning bg-warning-container text-on-warning-container'
            }`}
          >
            {llmConfigured ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            {llmConfigured ? llmModel.replace('gemini/', '') : 'Gemini key missing'}
          </span>

          <button
            type="button"
            onClick={onToggleLang}
            className="rounded-lg border border-outline-soft bg-surface-low px-2.5 py-1 text-[11px] font-bold text-ink hover:bg-surface-mid"
          >
            {voiceLang === 'hi-IN' ? 'HI (हिन्दी)' : 'EN (India)'}
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            title={muted ? 'Unmute voice replies' : 'Mute voice replies'}
            className="rounded-lg border border-outline-soft bg-surface-low p-1.5 text-ink hover:bg-surface-mid"
          >
            {muted ? <VolumeX className="h-4 w-4 text-danger" /> : <Volume2 className="h-4 w-4 text-safe" />}
          </button>
        </div>
      </div>

      {/* Proposal Approval Gate Banner */}
      {proposedPlan && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-warning bg-warning-container px-4 py-3">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-on-warning-container">
              Approval Required — Proposed Plan v{proposedPlan.version} (Active is v{activePlan?.version ?? 1})
            </div>
            <div className="mt-0.5 text-sm font-bold text-ink">
              Expected loss {fmtINR(proposedPlan.total_loss_inr)} ({proposedPlan.safe_delivery_pct.toFixed(1)}% safe)
              {activePlan ? ` vs active ${fmtINR(activePlan.total_loss_inr)}` : ''}. Nothing is applied until you approve.
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onApprovePlan}
              className="flex items-center gap-1.5 rounded-lg bg-safe px-4 py-2 text-xs font-extrabold text-on-safe hover:opacity-95"
            >
              <CheckCircle2 className="h-4 w-4" />
              Approve &amp; Apply
            </button>
            <button
              type="button"
              onClick={onRejectPlan}
              className="flex items-center gap-1.5 rounded-lg border border-danger bg-surface-lowest px-3 py-2 text-xs font-bold text-danger hover:bg-danger-container"
            >
              <XCircle className="h-4 w-4" />
              Reject
            </button>
          </div>
        </div>
      )}

      {/* 5 Animated Robot Character Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {AGENT_SPECS.map((spec) => {
          const st = getAgentState(spec);
          const meta = STATUS_META[st.status];
          const isAnimated =
            runActive && (st.status === 'thinking' || st.status === 'tool' || st.status === 'talking');
          return (
            <button
              key={spec.id}
              type="button"
              onClick={() => onInspect?.(spec.name, `${meta.label} · ${spec.shortShape}`, st.detail)}
              className={`group flex flex-col justify-between rounded-xl border p-2.5 text-left transition hover:border-primary hover:bg-surface-mid ${
                st.status === 'alert'
                  ? 'border-danger bg-danger-container/40'
                  : st.status === 'tool' || st.status === 'thinking'
                    ? 'border-primary/60 bg-primary-container/35'
                    : 'border-outline-soft bg-surface-low'
              }`}
            >
              <div className="flex items-center gap-2">
                <div className="shrink-0">{spec.renderSvg(isAnimated || st.status === 'talking')}</div>
                <div className="min-w-0">
                  <p className="truncate font-headline text-xs font-bold text-ink">{spec.name}</p>
                  <p className={`mt-0.5 flex items-center gap-1 text-[11px] font-bold leading-none ${meta.textClass}`}>
                    <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />
                    {meta.label}
                  </p>
                </div>
              </div>
              <p className="mt-2 truncate rounded-md border border-outline-soft bg-surface-lowest px-2 py-1 text-[11px] font-medium text-ink">
                “{st.quote}”
              </p>
            </button>
          );
        })}
      </div>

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
          className={`flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-extrabold transition ${
            listening
              ? 'animate-pulse bg-danger text-on-danger shadow-sm'
              : 'bg-primary text-on-primary hover:opacity-95'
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
          className="h-9 flex-1 rounded-lg border border-outline-soft bg-surface-low px-3 text-xs font-medium text-ink placeholder-outline focus:border-primary focus:bg-surface-lowest focus:outline-none"
        />

        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="flex h-9 items-center gap-1.5 rounded-lg bg-safe px-3.5 text-xs font-extrabold text-on-safe hover:opacity-95 disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" />
          Send
        </button>
      </form>

      {/* 5 Demo Quick Commands */}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {DEMO_COMMANDS.map((cmd) => (
          <button
            key={cmd}
            type="button"
            disabled={sending}
            onClick={() => {
              onStopSpeaking();
              onSendCommand(cmd);
            }}
            className="rounded-full border border-outline-soft bg-surface-low px-2.5 py-1 text-[11px] font-semibold text-ink-muted hover:border-primary hover:bg-primary-container/40 hover:text-primary disabled:opacity-50"
          >
            “{cmd}”
          </button>
        ))}
      </div>

      {/* Live Spoken Reply Caption */}
      {caption && (
        <div className="mt-2.5 rounded-lg border border-primary/30 bg-primary-container/40 px-3 py-1.5 text-xs text-ink">
          <span className="mr-2 font-extrabold uppercase text-primary">Reply:</span>
          {caption}
        </div>
      )}

      {/* Expandable Real Trace from crewai.events + Bilingual Driver/Farmer Messages */}
      {latest && (
        <div className="mt-2.5 border-t border-outline-soft/70 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
            <span>
              Run #{latest.id} · Route: <strong className="text-ink">{latest.route_taken}</strong> · Model:{' '}
              <strong className="text-ink">{latest.model_used}</strong> · {latest.steps.length} events
            </span>
            <div className="flex items-center gap-2">
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                  latest.status === 'completed'
                    ? 'border-safe/40 bg-safe-container text-on-safe-container'
                    : latest.status === 'running'
                      ? 'border-primary/40 bg-primary-container text-on-primary-container'
                      : 'border-warning bg-warning-container text-on-warning-container'
                }`}
              >
                {latest.status}
              </span>
              <button
                type="button"
                onClick={() => setShowTrace((v) => !v)}
                className="inline-flex items-center gap-1 rounded border border-outline-soft bg-surface-low px-2 py-0.5 font-bold text-ink hover:bg-surface-mid"
              >
                {showTrace ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                {showTrace ? 'Hide trace' : 'Show trace'}
              </button>
            </div>
          </div>

          {showTrace && (
            <div className="mt-2 max-h-[160px] space-y-1.5 overflow-y-auto pr-1">
              {latest.steps.map((s) => (
                <div
                  key={s.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-outline-soft bg-surface-low px-2.5 py-1.5 text-[11px]"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-extrabold text-primary">{s.agent_name}</span>
                    <span className="mx-1.5 text-outline">·</span>
                    <span className="font-mono text-ink-muted">{s.event_type}</span>
                    {s.tool_name && (
                      <span className="ml-1.5 rounded bg-primary-container px-1.5 py-0.5 font-mono text-[10px] font-bold text-on-primary-container">
                        {s.tool_name}
                      </span>
                    )}
                    {(s.output_summary || s.input_summary) && (
                      <div className="mt-0.5 text-ink">{s.output_summary || s.input_summary}</div>
                    )}
                  </div>
                  {s.guardrail_passed !== null && (
                    <span className="shrink-0">
                      {s.guardrail_passed ? (
                        <ShieldCheck className="h-4 w-4 text-safe" />
                      ) : (
                        <ShieldAlert className="h-4 w-4 text-danger" />
                      )}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {(latest.driver_msg_hi || latest.farmer_msg_hi) && (
            <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
              <div className="rounded-lg border border-primary/30 bg-primary-container/25 p-2 text-[11px]">
                <div className="font-extrabold text-primary">Driver Message (EN / HI)</div>
                <div className="mt-0.5 text-ink">{latest.driver_msg_en}</div>
                <div className="mt-0.5 font-medium text-ink-muted">{latest.driver_msg_hi}</div>
              </div>
              <div className="rounded-lg border border-safe/30 bg-safe-container/45 p-2 text-[11px]">
                <div className="font-extrabold text-safe">Farmer Message (EN / HI)</div>
                <div className="mt-0.5 text-ink">{latest.farmer_msg_en}</div>
                <div className="mt-0.5 font-medium text-ink-muted">{latest.farmer_msg_hi}</div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
