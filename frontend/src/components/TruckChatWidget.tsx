import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Mic,
  MicOff,
  PackagePlus,
  Send,
  ShieldAlert,
  ShieldCheck,
  Truck,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { fmtINR } from '../api';
import type { AgentRunItem, PlanData } from '../types';

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  meta?: string;
}

interface TruckChatWidgetProps {
  runs: AgentRunItem[];
  messages: ChatMessage[];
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
  onOpenAddTruck: () => void;
  onOpenAddMaterial: () => void;
}

const QUICK_PROMPTS = [
  'What is most at risk right now?',
  'Truck 2 jaldi pahunchao',
  'Truck 2 do ghante late hai',
  'Haan, plan apply karo',
  'FIFO se compare karo',
];

const MINI_AGENTS = [
  { name: 'Risk Analyst', key: 'risk', color: '#12499C' },
  { name: 'Logistics Planner', key: 'planner', color: '#14663A' },
  { name: 'Rescue Broker', key: 'rescue', color: '#F2A900' },
  { name: 'Safety Auditor', key: 'safety', color: '#394955' },
  { name: 'Communicator', key: 'comm', color: '#B3261E' },
];

export const TruckChatWidget: React.FC<TruckChatWidgetProps> = ({
  runs,
  messages,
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
  onOpenAddTruck,
  onOpenAddMaterial,
}) => {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'chat' | 'agents'>('chat');
  const [input, setInput] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  const latest = runs[0] || null;
  const isRunning = latest?.status === 'running' || sending;
  const hasAlert = Boolean(proposedPlan) || isRunning;

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, open, tab]);

  const submit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const t = input.trim();
    if (!t || sending) return;
    onStopSpeaking();
    onSendCommand(t);
    setInput('');
  };

  return (
    <div className="fixed bottom-5 right-5 z-[2100] flex flex-col items-end gap-3">
      {/* Expanded Chatbot + Agents + Voice Drawer */}
      {open && (
        <aside
          aria-label="FreshRoute Truck Assistant"
          className="flex h-[540px] max-h-[82vh] w-[385px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border-2 border-primary bg-surface-lowest shadow-2xl"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-outline-soft bg-primary px-3.5 py-2.5 text-on-primary">
            <div className="flex items-center gap-2">
              <svg width="32" height="22" viewBox="0 0 34 24" fill="none" aria-hidden="true">
                <rect x="2" y="4" width="20" height="14" rx="3" fill="#FFFFFF" />
                <rect x="4" y="6" width="16" height="4" rx="1" fill="#F2A900" />
                <path d="M22 8H28L32 13V18H22V8Z" fill="#14663A" />
                <circle cx="8" cy="19" r="3" fill="#10202B" />
                <circle cx="26" cy="19" r="3" fill="#10202B" />
              </svg>
              <div>
                <h3 className="font-headline text-sm font-bold leading-none">
                  FreshRoute Assistant
                </h3>
                <p className="mt-0.5 flex items-center gap-1 text-[10px] opacity-90">
                  {llmConfigured ? <Wifi className="h-2.5 w-2.5" /> : <WifiOff className="h-2.5 w-2.5" />}
                  {llmConfigured ? llmModel.replace('gemini/', '') : 'Rule router'} · Chat + Agents + Voice
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onToggleLang}
                className="rounded border border-white/30 bg-white/10 px-1.5 py-0.5 text-[10px] font-bold hover:bg-white/20"
              >
                {voiceLang === 'hi-IN' ? 'HI' : 'EN'}
              </button>
              <button
                type="button"
                onClick={onToggleMute}
                title={muted ? 'Unmute voice' : 'Mute voice'}
                className="rounded p-1 hover:bg-white/20"
              >
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Minimize assistant"
                className="rounded p-1 hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Quick Tabs + Add Truck / Warehouse Material Actions */}
          <div className="flex items-center justify-between gap-2 border-b border-outline-soft bg-surface-low px-3 py-2">
            <div className="flex rounded-lg border border-outline-soft bg-surface-lowest p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setTab('chat')}
                className={`rounded-md px-2.5 py-1 ${
                  tab === 'chat' ? 'bg-primary text-on-primary' : 'text-ink-muted hover:text-ink'
                }`}
              >
                Chat &amp; Voice
              </button>
              <button
                type="button"
                onClick={() => setTab('agents')}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1 ${
                  tab === 'agents' ? 'bg-primary text-on-primary' : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Bot className="h-3 w-3" />
                Agents ({latest?.steps.length ?? 0})
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onOpenAddTruck}
                title="Add a new truck"
                className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-surface-lowest px-2 py-1 text-[10px] font-extrabold text-primary hover:bg-primary hover:text-on-primary"
              >
                <Truck className="h-3 w-3" />+ Truck
              </button>
              <button
                type="button"
                onClick={onOpenAddMaterial}
                title="Add warehouse material / batch"
                className="inline-flex items-center gap-1 rounded-md border border-safe/40 bg-surface-lowest px-2 py-1 text-[10px] font-extrabold text-safe hover:bg-safe hover:text-on-safe"
              >
                <PackagePlus className="h-3 w-3" />+ Material
              </button>
            </div>
          </div>

          {/* Approval Gate Banner inside Drawer */}
          {proposedPlan && (
            <div className="border-b border-warning bg-warning-container px-3 py-2 text-[11px]">
              <div className="font-extrabold text-on-warning-container">
                Approve proposed Plan v{proposedPlan.version}? ({fmtINR(proposedPlan.total_loss_inr)} vs{' '}
                {fmtINR(activePlan?.total_loss_inr ?? 0)})
              </div>
              <div className="mt-1.5 flex gap-1.5">
                <button
                  type="button"
                  onClick={onApprovePlan}
                  className="inline-flex items-center gap-1 rounded bg-safe px-2.5 py-1 text-[10px] font-extrabold text-on-safe"
                >
                  <CheckCircle2 className="h-3 w-3" /> Approve
                </button>
                <button
                  type="button"
                  onClick={onRejectPlan}
                  className="inline-flex items-center gap-1 rounded border border-danger bg-surface-lowest px-2 py-1 text-[10px] font-bold text-danger"
                >
                  <XCircle className="h-3 w-3" /> Reject
                </button>
              </div>
            </div>
          )}

          {/* Drawer Body */}
          {tab === 'chat' ? (
            <div className="flex-1 space-y-2.5 overflow-y-auto bg-surface p-3">
              {messages.length === 0 && (
                <div className="rounded-xl border border-outline-soft bg-surface-lowest p-3 text-xs text-ink-muted">
                  <p className="font-headline text-sm font-bold text-ink">Namaste! I&apos;m FreshRoute Bot.</p>
                  <p className="mt-1">
                    Ask in English, Hindi, or Hinglish, hold the mic to speak, or add trucks &amp; warehouse materials right above.
                  </p>
                </div>
              )}

              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.sender === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed shadow-sm ${
                      m.sender === 'user'
                        ? 'rounded-br-sm bg-primary text-on-primary'
                        : 'rounded-bl-sm border border-outline-soft bg-surface-lowest text-ink'
                    }`}
                  >
                    <div>{m.text}</div>
                    {m.meta && (
                      <div
                        className={`mt-1 text-[10px] font-semibold ${
                          m.sender === 'user' ? 'text-white/75' : 'text-ink-muted'
                        }`}
                      >
                        {m.meta}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {sending && (
                <div className="flex justify-start">
                  <div className="rounded-2xl rounded-bl-sm border border-outline-soft bg-surface-lowest px-3 py-2 text-xs font-semibold text-ink-muted">
                    Agents working...
                  </div>
                </div>
              )}

              {/* Quick Suggestion Chips */}
              <div className="flex flex-wrap gap-1.5 pt-1">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={sending}
                    onClick={() => {
                      onStopSpeaking();
                      onSendCommand(q);
                    }}
                    className="rounded-full border border-outline-soft bg-surface-lowest px-2.5 py-1 text-[10px] font-bold text-ink-muted hover:border-primary hover:text-primary disabled:opacity-50"
                  >
                    “{q}”
                  </button>
                ))}
              </div>
              <div ref={endRef} />
            </div>
          ) : (
            <div className="flex-1 space-y-2 overflow-y-auto bg-surface p-3">
              {/* Mini 5-Agent Status Grid */}
              <div className="grid grid-cols-1 gap-1.5">
                {MINI_AGENTS.map((a) => {
                  const hit = latest?.steps.find((s) =>
                    s.agent_name.toLowerCase().includes(a.key)
                  );
                  return (
                    <div
                      key={a.key}
                      className="flex items-center justify-between rounded-lg border border-outline-soft bg-surface-lowest px-2.5 py-1.5 text-[11px]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${isRunning && hit ? 'anim-pulse' : ''}`}
                          style={{ backgroundColor: a.color }}
                        />
                        <div className="min-w-0">
                          <div className="font-headline font-bold text-ink">{a.name}</div>
                          <div className="truncate text-[10px] text-ink-muted">
                            {hit ? hit.output_summary || hit.tool_name || hit.event_type : 'Standing by'}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 rounded bg-surface-low px-1.5 py-0.5 text-[10px] font-bold text-ink-muted">
                        {hit ? 'Active' : 'Idle'}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Live event trace */}
              {latest && latest.steps.length > 0 && (
                <div className="space-y-1 pt-1">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-ink-muted">
                    Run #{latest.id} trace ({latest.route_taken})
                  </div>
                  {latest.steps.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-start justify-between gap-2 rounded-lg border border-outline-soft bg-surface-lowest px-2.5 py-1.5 text-[10px]"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="font-bold text-primary">{s.agent_name}</span> ·{' '}
                        <span className="font-mono text-ink-muted">{s.tool_name || s.event_type}</span>
                        {(s.output_summary || s.input_summary) && (
                          <div className="mt-0.5 text-ink">{s.output_summary || s.input_summary}</div>
                        )}
                      </div>
                      {s.guardrail_passed !== null &&
                        (s.guardrail_passed ? (
                          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-safe" />
                        ) : (
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-danger" />
                        ))}
                    </div>
                  ))}
                </div>
              )}

              {(latest?.driver_msg_hi || latest?.farmer_msg_hi) && (
                <div className="space-y-1.5 pt-1 text-[10px]">
                  <div className="rounded-lg border border-primary/30 bg-primary-container/25 p-2">
                    <div className="font-bold text-primary">Driver (EN / HI)</div>
                    <div>{latest.driver_msg_en}</div>
                    <div className="text-ink-muted">{latest.driver_msg_hi}</div>
                  </div>
                  <div className="rounded-lg border border-safe/30 bg-safe-container/45 p-2">
                    <div className="font-bold text-safe">Farmer (EN / HI)</div>
                    <div>{latest.farmer_msg_en}</div>
                    <div className="text-ink-muted">{latest.farmer_msg_hi}</div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Voice caption line */}
          {caption && (
            <div className="truncate border-t border-outline-soft bg-primary-container/35 px-3 py-1 text-[10px] font-semibold text-ink">
              🔊 {caption}
            </div>
          )}

          {/* Footer Input + Hold Mic */}
          <form
            onSubmit={submit}
            className="flex items-center gap-1.5 border-t border-outline-soft bg-surface-lowest p-2.5"
          >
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
              title="Hold to speak (EN / HI)"
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition ${
                listening
                  ? 'animate-pulse bg-danger text-on-danger'
                  : 'bg-primary text-on-primary hover:opacity-95'
              }`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask or command in EN / HI..."
              className="h-9 flex-1 rounded-full border border-outline-soft bg-surface-low px-3 text-xs font-medium text-ink placeholder-outline focus:border-primary focus:bg-surface-lowest focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-safe text-on-safe hover:opacity-95 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </aside>
      )}

      {/* Floating Mini Truck Launcher Button (Bottom-Right) */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Open FreshRoute Truck Assistant"
        title="FreshRoute Chat + Agents + Voice + Add Truck/Material"
        className={`group relative flex h-16 w-16 items-center justify-center rounded-full border-2 shadow-xl transition hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
          open
            ? 'border-primary bg-surface-lowest'
            : hasAlert
              ? 'border-warning bg-primary'
              : 'border-white bg-primary'
        }`}
      >
        {/* Notification badge if agents running or plan waiting approval */}
        {hasAlert && !open && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-white bg-warning text-[9px] font-extrabold text-ink anim-pulse">
            !
          </span>
        )}
        {open ? (
          <X className="h-7 w-7 text-primary" />
        ) : (
          <div className="flex flex-col items-center">
            <svg
              width="38"
              height="26"
              viewBox="0 0 34 24"
              fill="none"
              aria-hidden="true"
              className="anim-bounce"
            >
              <rect x="2" y="4" width="20" height="14" rx="3" fill="#FFFFFF" />
              <rect x="4" y="6" width="16" height="4" rx="1" fill="#F2A900" />
              <path d="M22 8H28L32 13V18H22V8Z" fill="#14663A" />
              <rect x="24" y="10" width="5" height="4" rx="1" fill="#E5EFF7" />
              <circle cx="8" cy="19" r="3" fill="#10202B" />
              <circle cx="26" cy="19" r="3" fill="#10202B" />
            </svg>
            <span className="-mt-0.5 text-[8px] font-extrabold uppercase tracking-wider text-white">
              Ask
            </span>
          </div>
        )}
      </button>
    </div>
  );
};
