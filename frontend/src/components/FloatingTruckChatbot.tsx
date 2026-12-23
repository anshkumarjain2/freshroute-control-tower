import React, { useState } from 'react';
import type { AgentRunItem, PlanData } from '../types';
import { AgentRoom } from './AgentRoom';

interface FloatingTruckChatbotProps {
  runs: AgentRunItem[];
  llmConfigured: boolean;
  llmModel: string;
  proposedPlan: PlanData | null;
  activePlan: PlanData | null;
  sending: boolean;
  busy?: boolean;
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

export const FloatingTruckChatbot: React.FC<FloatingTruckChatbotProps> = (props) => {
  const [open, setOpen] = useState(false);
  const latest = props.runs[0] || null;
  const isActive = props.sending || latest?.status === 'running';
  const hasProposal = Boolean(props.proposedPlan);

  return (
    <div className="fixed bottom-5 right-5 z-[1800] flex flex-col items-end gap-3">
      {open && (
        <div className="h-[min(82vh,640px)] w-[min(94vw,430px)] overflow-hidden rounded-2xl border border-slate-200 bg-[#F8FAFC] shadow-2xl">
          <AgentRoom {...props} onClose={() => setOpen(false)} />
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? 'Close FreshRoute Copilot' : 'Open FreshRoute Copilot'}
        title="FreshRoute Copilot (Click to view all 3 agents)"
        className={`group relative flex items-center gap-2.5 rounded-full border px-4 py-2.5 shadow-xl transition hover:scale-105 ${
          open
            ? 'border-[#0F172A] bg-[#0F172A] text-white'
            : hasProposal
              ? 'border-amber-400 bg-amber-50 text-amber-950'
              : 'border-slate-200 bg-white text-[#0F172A] hover:border-[#1E3A8A]'
        }`}
      >
        {/* Mini Truck Icon */}
        <svg width="32" height="22" viewBox="0 0 34 24" fill="none" aria-hidden="true" className={isActive ? 'anim-bounce' : ''}>
          <rect x="2" y="4" width="20" height="14" rx="3" fill="#1E3A8A" />
          <rect x="4" y="6" width="16" height="4" rx="1" fill="#F2A900" />
          <path d="M22 8H28L32 13V18H22V8Z" fill="#059669" />
          <rect x="24" y="10" width="5" height="4" rx="1" fill="#E5EFF7" />
          <circle cx="8" cy="19" r="3" fill={open ? '#F8FAFC' : '#0F172A'} />
          <circle cx="26" cy="19" r="3" fill={open ? '#F8FAFC' : '#0F172A'} />
        </svg>
        <div className="text-left leading-tight">
          <div className="font-headline text-xs font-bold">
            {open ? 'Hide Copilot' : 'FreshRoute Copilot'}
          </div>
          <div className="text-[10px] font-medium opacity-75">
            {isActive ? 'Working...' : hasProposal ? 'Approval needed' : '3 agents ready'}
          </div>
        </div>
        <span
          className={`h-2.5 w-2.5 rounded-full ${
            isActive
              ? 'bg-amber-500 animate-pulse'
              : hasProposal
                ? 'bg-rose-600 animate-pulse'
                : 'bg-emerald-600'
          }`}
        />
      </button>
    </div>
  );
};
