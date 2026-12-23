import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  ShieldCheck,
  ThermometerSnowflake,
  Truck,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import { api, fmtINR } from '../api';
import type { AgentRunItem, AgentStepItem, PlanData } from '../types';
import { getAffectedTrucks } from '../utils/driverDispatch';

interface AgentRoomProps {
  runs: AgentRunItem[];
  llmConfigured?: boolean;
  llmModel?: string;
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
  busy?: boolean;
  onClose?: () => void;
  onInspect?: (title: string, subtitle: string, body: string) => void;
}

const QUICK_PROMPTS = [
  'What is most at risk?',
  'Truck 2 do ghante late hai',
  'FIFO se compare karo',
];

type AgentStatusKey = 'idle' | 'working' | 'alert' | 'done';

const STATUS_DOT: Record<AgentStatusKey, string> = {
  idle: 'bg-slate-400',
  working: 'bg-amber-500 animate-pulse',
  alert: 'bg-rose-600 animate-pulse',
  done: 'bg-emerald-600',
};

interface AgentChipSpec {
  id: 'orchestrator' | 'fleet' | 'inventory';
  shortName: string;
  fullName: string;
  roleDesc: string;
  keywords: string[];
  idleQuote: string;
  Icon: React.FC<{ className?: string }>;
}

const AGENT_CHIPS: AgentChipSpec[] = [
  {
    id: 'orchestrator',
    shortName: 'Orchestrator',
    fullName: 'Orchestrator',
    roleDesc: 'Decomposes tasks, coordinates shared memory, and synthesizes bilingual replies.',
    keywords: ['orchestrator', 'task', 'communicator', 'comm', 'coordinator', 'delegate'],
    idleQuote: 'Shared memory & task routing ready',
    Icon: BrainCircuit,
  },
  {
    id: 'fleet',
    shortName: 'Fleet & Route',
    fullName: 'Fleet & Route Manager',
    roleDesc: 'Plans truck trips, route sequences, deliveries, and FIFO/FEFO comparisons.',
    keywords: ['fleet', 'route', 'truck', 'delivery', 'deliveries', 'planner', 'logistics'],
    idleQuote: 'Trucks & OR-Tools routes ready',
    Icon: Truck,
  },
  {
    id: 'inventory',
    shortName: 'Cold-Chain',
    fullName: 'Inventory & Cold-Chain Manager',
    roleDesc: 'Tracks crop stock, shelf-life risk, ambient/cold-room temperature, and safety.',
    keywords: ['inventory', 'stock', 'temp', 'temperature', 'cold', 'risk', 'shelf', 'safety', 'audit'],
    idleQuote: 'Stock, shelf-life & temp checks ready',
    Icon: ThermometerSnowflake,
  },
];

function findStepsForAgent(steps: AgentStepItem[], keywords: string[]): AgentStepItem[] {
  return steps.filter((s) => {
    const n = `${s.agent_name} ${s.tool_name || ''}`.toLowerCase();
    return keywords.some((k) => n.includes(k));
  });
}

function extractKpiPills(text: string): string[] {
  const pills: string[] = [];
  const seen = new Set<string>();
  const patterns = [
    /\b\d[\d,]*\s+batches\b/gi,
    /\b\d[\d,]*(?:\.\d+)?\s*kg\b/gi,
    /₹\s*\d[\d,]*(?:\.\d+)?/g,
    /\b\d+(?:\.\d+)?°C\b/g,
    /\b\d+(?:\.\d+)?%\s*(?:safe|left|remaining)?/gi,
    /\b\d+(?:\.\d+)?\s*h(?:ours?)?\b/gi,
  ];
  for (const re of patterns) {
    const matches = text.match(re) || [];
    for (const raw of matches) {
      const clean = raw.trim().replace(/\s+/g, ' ').replace(/[,.;:]+$/, '');
      const key = clean.toLowerCase();
      if (!seen.has(key) && pills.length < 4) {
        seen.add(key);
        pills.push(clean);
      }
    }
  }
  return pills;
}

export const AgentRoom: React.FC<AgentRoomProps> = ({
  runs,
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
  busy = false,
  onClose,
}) => {
  const [input, setInput] = useState('');
  const [expandedTraces, setExpandedTraces] = useState<Record<number, boolean>>({});
  const [selectedChipId, setSelectedChipId] = useState<string | null>(null);
  const [tgSent, setTgSent] = useState<Record<string, string>>({});
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  const latest = runs[0] || null;
  const runActive = latest?.status === 'running' || sending;

  // Chronological order for natural top-to-bottom chat flow
  const orderedRuns = useMemo(() => [...runs].reverse(), [runs]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [orderedRuns.length, sending, caption]);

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

  const getChipState = (spec: AgentChipSpec): { status: AgentStatusKey; quote: string } => {
    if (sending && spec.id === 'orchestrator') {
      return { status: 'working', quote: 'Processing request...' };
    }
    if (!latest) {
      return { status: 'idle', quote: spec.idleQuote };
    }
    const matching = findStepsForAgent(latest.steps, spec.keywords);
    const lastStep = matching[matching.length - 1];

    if (!lastStep) {
      if (spec.id === 'orchestrator' && latest.reply_text) {
        return {
          status: latest.status === 'running' ? 'working' : 'done',
          quote: latest.reply_text,
        };
      }
      if (latest.status === 'running' && spec.id === 'fleet') {
        return { status: 'working', quote: 'Optimizing routes & trucks...' };
      }
      return { status: 'idle', quote: spec.idleQuote };
    }

    if (lastStep.guardrail_passed === false || latest.status === 'failed') {
      return { status: 'alert', quote: lastStep.output_summary || spec.idleQuote };
    }
    const isLastOverall = latest.steps[latest.steps.length - 1]?.id === lastStep.id;
    if (latest.status === 'running' && isLastOverall) {
      return { status: 'working', quote: lastStep.output_summary || lastStep.input_summary || spec.idleQuote };
    }
    return { status: 'done', quote: lastStep.output_summary || lastStep.input_summary || spec.idleQuote };
  };

  const toggleTrace = (runId: number) => {
    setExpandedTraces((prev) => ({ ...prev, [runId]: !prev[runId] }));
  };

  const activeChipSpec = AGENT_CHIPS.find((c) => c.id === selectedChipId) || null;
  const activeChipState = activeChipSpec ? getChipState(activeChipSpec) : null;

  return (
    <section
      aria-label="FreshRoute Copilot"
      className="flex h-full flex-col bg-[#F8FAFC] text-slate-900"
    >
      {/* 1. Header Bar (Compact, single row) */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0F172A] text-white shadow-xs">
            <Truck className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-headline text-sm font-bold leading-tight text-[#0F172A]">
              FreshRoute Copilot
            </h2>
            <p className="text-[11px] font-medium text-slate-500">
              3 Agents · Shared Memory
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <div
            role="group"
            aria-label="Reply language"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-bold"
          >
            <button
              type="button"
              onClick={() => {
                if (voiceLang !== 'en-IN') onToggleLang();
              }}
              className={`inline-flex items-center justify-center rounded-md px-2 py-1 leading-none transition ${
                voiceLang === 'en-IN'
                  ? 'bg-[#0F172A] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => {
                if (voiceLang !== 'hi-IN') onToggleLang();
              }}
              title="Replies in Hindi even for English questions"
              className={`inline-flex items-center justify-center rounded-md px-2 py-1 leading-none transition ${
                voiceLang === 'hi-IN'
                  ? 'bg-[#0F172A] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              HI
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleMute}
            title={muted ? 'Unmute voice replies' : 'Mute voice replies'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50"
          >
            {muted ? (
              <VolumeX className="h-3.5 w-3.5 text-rose-600" />
            ) : (
              <Volume2 className="h-3.5 w-3.5 text-emerald-600" />
            )}
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close copilot"
              title="Minimize"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* 2. Compact Agent Status Strip */}
      <div className="relative shrink-0 border-b border-slate-200 bg-white/80 px-3 py-2">
        <div className="grid grid-cols-3 gap-1.5">
          {AGENT_CHIPS.map((spec) => {
            const st = getChipState(spec);
            const Icon = spec.Icon;
            const isSelected = selectedChipId === spec.id;
            return (
              <button
                key={spec.id}
                type="button"
                onClick={() => setSelectedChipId((prev) => (prev === spec.id ? null : spec.id))}
                title={`${spec.fullName}: ${st.quote}`}
                className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition ${
                  isSelected
                    ? 'border-[#1E3A8A] bg-blue-50/70 text-[#0F172A]'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0 text-[#1E3A8A]" />
                <span className="whitespace-nowrap leading-none">{spec.shortName}</span>
                <span className={`h-2 w-2 shrink-0 rounded-full transition-colors ${STATUS_DOT[st.status]}`} />
              </button>
            );
          })}
        </div>

        {/* Agent Role & Latest Output Popover */}
        {activeChipSpec && activeChipState && (
          <div className="mt-2 flex items-start justify-between gap-2 rounded-lg border border-slate-200 bg-white p-2.5 text-[11px] shadow-sm">
            <div className="min-w-0">
              <div className="font-bold text-[#0F172A]">{activeChipSpec.fullName}</div>
              <div className="mt-0.5 text-slate-500">{activeChipSpec.roleDesc}</div>
              <div className="mt-1 font-medium text-slate-800">{activeChipState.quote}</div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedChipId(null)}
              className="shrink-0 rounded p-0.5 text-slate-400 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Proposal Approval Gate Banner (when a new plan awaits user approval) */}
      {proposedPlan && (
        <div className="mx-3 mt-2.5 shrink-0 space-y-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-800">
                Approval Required · Plan v{proposedPlan.version}
              </div>
              <div className="tabular-nums font-semibold text-slate-900">
                Loss {fmtINR(proposedPlan.total_loss_inr)} ({proposedPlan.safe_delivery_pct.toFixed(1)}% safe)
                {activePlan ? ` vs v${activePlan.version} ${fmtINR(activePlan.total_loss_inr)}` : ''}
              </div>
              {proposedPlan.decision_log && proposedPlan.decision_log.length > 0 && (
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-amber-950/90">
                  {proposedPlan.decision_log[0]}
                </p>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={onApprovePlan}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {busy ? 'Applying...' : 'Approve'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onRejectPlan}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <XCircle className="h-3.5 w-3.5" />
                Reject
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1 border-t border-amber-200/80 pt-1.5">
            <span className="text-[10px] font-bold text-amber-900">Notify Reassigned Drivers:</span>
            {getAffectedTrucks(proposedPlan, activePlan).map((vCode) => (
              <button
                key={vCode}
                type="button"
                disabled={tgSent[vCode] === '...'}
                onClick={async () => {
                  setTgSent((p) => ({ ...p, [vCode]: '...' }));
                  try {
                    const res = await api.dispatchTelegram(vCode, proposedPlan || activePlan);
                    setTgSent((p) => ({ ...p, [vCode]: res.skipped_duplicate ? 'Already sent' : 'Sent' }));
                  } catch {
                    setTgSent((p) => ({ ...p, [vCode]: 'Err' }));
                  }
                }}
                className="inline-flex items-center gap-1 rounded-md bg-[#0088cc] px-2 py-0.5 text-[10px] font-bold text-white hover:opacity-95 disabled:opacity-60"
              >
                <Send className="h-3 w-3" />
                Telegram {vCode} {tgSent[vCode] ? `(${tgSent[vCode]})` : ''}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 3. Scrollable Conversation Feed */}
      <div className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3">
        {orderedRuns.length === 0 && !sending ? (
          <div className="rounded-xl border border-slate-200 border-l-4 border-l-[#1E3A8A] bg-white p-3.5 text-xs text-slate-700 shadow-xs">
            <p className="font-semibold text-[#0F172A]">
              Indore Cold-Chain Copilot ready.
            </p>
            <p className="mt-1 leading-relaxed text-slate-600">
              Ask about inventory risks, add or remove stock batches, reassign truck trips, or simulate delays in English, Hindi, or Hinglish.
            </p>
          </div>
        ) : (
          orderedRuns.map((run) => {
            const replyBody = run.reply_text || run.summary_en || 'Processing...';
            const kpis = extractKpiPills(replyBody);
            const traceOpen = Boolean(expandedTraces[run.id]);
            const statusLabel =
              run.status === 'completed'
                ? 'Completed'
                : run.status === 'running'
                  ? 'Working'
                  : run.status === 'offline'
                    ? 'Offline'
                    : run.status === 'timeout'
                      ? 'Timeout'
                      : 'Failed';

            return (
              <div key={run.id} className="space-y-2">
                {/* User Message */}
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#0F172A] px-3.5 py-2 text-xs font-medium leading-relaxed text-white shadow-xs">
                    {run.user_input}
                  </div>
                </div>

                {/* Assistant Message Bubble */}
                <div className="rounded-xl border border-slate-200 border-l-4 border-l-[#1E3A8A] bg-white p-3 shadow-xs">
                  {kpis.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {kpis.map((kpi) => (
                        <span
                          key={kpi}
                          className="tabular-nums inline-flex items-center justify-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold leading-tight text-[#0F172A]"
                        >
                          {kpi}
                        </span>
                      ))}
                    </div>
                  )}

                  <p className="whitespace-pre-line text-xs leading-relaxed text-slate-800">{replyBody}</p>

                  {/* Collapsible Trace Footer */}
                  <div className="mt-2.5 border-t border-slate-100 pt-2">
                    <button
                      type="button"
                      onClick={() => toggleTrace(run.id)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 transition hover:text-[#0F172A]"
                    >
                      <span>{statusLabel} · View trace</span>
                      {traceOpen ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>

                    <div
                      className={`grid transition-all duration-200 ease-in-out ${
                        traceOpen ? 'mt-2 grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                      }`}
                    >
                      <div className="overflow-hidden">
                        <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2 text-[11px]">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-slate-600">
                            <span>Run #{run.id}</span>
                            <span>·</span>
                            <span>Route: {run.route_taken}</span>
                            <span>·</span>
                            <span>Model: {run.model_used}</span>
                            <span>·</span>
                            <span>{run.steps.length} events</span>
                          </div>

                          {run.steps.length > 0 && (
                            <div className="max-h-36 space-y-1 overflow-y-auto pt-1">
                              {run.steps.map((s) => (
                                <div
                                  key={s.id}
                                  className="flex items-start justify-between gap-2 rounded border border-slate-200 bg-white px-2 py-1"
                                >
                                  <div className="min-w-0 flex-1">
                                    <span className="font-bold text-[#1E3A8A]">{s.agent_name}</span>
                                    <span className="mx-1 text-slate-400">·</span>
                                    <span className="font-mono text-[10px] text-slate-500">
                                      {s.event_type}
                                    </span>
                                    {s.tool_name && (
                                      <span className="ml-1 rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] text-slate-700">
                                        {s.tool_name}
                                      </span>
                                    )}
                                    {(s.output_summary || s.input_summary) && (
                                      <div className="mt-0.5 text-slate-700">
                                        {s.output_summary || s.input_summary}
                                      </div>
                                    )}
                                  </div>
                                  {s.guardrail_passed !== null && (
                                    <span className="shrink-0">
                                      {s.guardrail_passed ? (
                                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                                      ) : (
                                        <ShieldAlert className="h-3.5 w-3.5 text-rose-600" />
                                      )}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {(run.driver_msg_hi || run.farmer_msg_hi) && (
                            <div className="grid grid-cols-1 gap-1.5 pt-1">
                              {run.driver_msg_en && (
                                <div className="rounded border border-slate-200 bg-white p-1.5 text-[10px]">
                                  <div className="font-bold text-[#1E3A8A]">Driver Alert</div>
                                  <div className="text-slate-700">{run.driver_msg_en}</div>
                                  <div className="text-slate-500">{run.driver_msg_hi}</div>
                                </div>
                              )}
                              {run.farmer_msg_en && (
                                <div className="rounded border border-slate-200 bg-white p-1.5 text-[10px]">
                                  <div className="font-bold text-emerald-700">Farmer Alert</div>
                                  <div className="text-slate-700">{run.farmer_msg_en}</div>
                                  <div className="text-slate-500">{run.farmer_msg_hi}</div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}

        {runActive && sending && (
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 shadow-xs">
            <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
            <span>Coordinating agents...</span>
          </div>
        )}
        <div ref={feedEndRef} />
      </div>

      {/* 4. Quick-Prompt Chips (Single-row horizontally scrollable) */}
      <div className="shrink-0 border-t border-slate-200 bg-white px-3 pt-2.5 pb-1.5">
        <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1">
          {QUICK_PROMPTS.map((cmd) => (
            <button
              key={cmd}
              type="button"
              disabled={sending}
              onClick={() => {
                onStopSpeaking();
                onSendCommand(cmd);
              }}
              className="shrink-0 whitespace-nowrap rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-[#1E3A8A] hover:bg-blue-50 hover:text-[#1E3A8A] disabled:opacity-50"
            >
              {cmd}
            </button>
          ))}
        </div>
      </div>

      {/* 5. Sticky Input Dock */}
      <form onSubmit={submit} className="shrink-0 bg-white px-3 pb-3 pt-1">
        <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1.5 focus-within:border-[#1E3A8A] focus-within:bg-white">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask in EN, HI, or Hinglish..."
            className="min-w-0 flex-1 bg-transparent px-2 py-1 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />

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
            aria-label="Hold to talk"
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
              listening
                ? 'animate-pulse bg-rose-600 text-white shadow-sm'
                : 'bg-slate-200/80 text-slate-700 hover:bg-[#1E3A8A] hover:text-white'
            }`}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>

          <button
            type="submit"
            disabled={sending || !input.trim()}
            aria-label="Send message"
            title="Send"
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
              input.trim() && !sending
                ? 'bg-[#0F172A] text-white hover:bg-[#1E3A8A]'
                : 'bg-slate-200 text-slate-400'
            }`}
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>
    </section>
  );
};
