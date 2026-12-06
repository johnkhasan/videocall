"use client";

import React from "react";
import { PhoneOff, Clock, Home, RotateCcw } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { formatDuration } from "@/lib/userName";
import type { CallSummaryData } from "./FaceTimeRoom";

interface CallSummaryProps {
  summary: CallSummaryData;
  onHome: () => void;
  onRejoin: () => void;
}

export default function CallSummary({ summary, onHome, onRejoin }: CallSummaryProps) {
  const { t } = useLanguage();
  const maxSeconds = Math.max(1, ...summary.participants.map((p) => p.seconds));

  return (
    <div className="min-h-[100dvh] w-full flex items-center justify-center px-4 py-6 bg-gradient-to-b from-[#141418] via-[#09090b] to-[#040405] text-white">
      <div className="w-full max-w-md glass-panel p-5 sm:p-7 rounded-3xl border border-white/10 shadow-2xl">
        <div className="flex flex-col items-center text-center mb-5">
          <div className="w-12 h-12 rounded-2xl bg-red-500/20 text-red-400 flex items-center justify-center mb-3 border border-red-500/30">
            <PhoneOff className="w-5 h-5" />
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">{t.callEndedTitle}</h1>
          <div className="mt-2 flex items-center gap-1.5 text-sm text-zinc-400">
            <Clock className="w-4 h-4 text-emerald-400" />
            <span>{t.callTotalDuration}:</span>
            <span className="font-mono text-emerald-400">{formatDuration(summary.totalSeconds)}</span>
          </div>
        </div>

        {summary.participants.length > 0 && (
          <div className="mb-5">
            <h2 className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider mb-2">
              {t.participantsDuration}
            </h2>
            <ul className="space-y-2 max-h-[45vh] overflow-y-auto pr-1">
              {summary.participants.map((p) => (
                <li
                  key={p.identity}
                  className="p-3 rounded-2xl bg-zinc-900/90 border border-white/5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-zinc-800 flex items-center justify-center text-sm font-semibold shrink-0 border border-white/5">
                        {p.name.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">
                          {p.name} {p.isLocal && <span className="text-zinc-500">({t.you})</span>}
                        </p>
                        {p.stillInCall && (
                          <p className="text-[11px] text-emerald-400/80">{t.stillInCall}</p>
                        )}
                      </div>
                    </div>
                    <span className="font-mono text-sm text-zinc-200 shrink-0">
                      {formatDuration(p.seconds)}
                    </span>
                  </div>
                  <div className="mt-2 h-1 rounded-full bg-white/5 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-500/70"
                      style={{ width: `${(p.seconds / maxSeconds) * 100}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onHome}
            className="py-3 rounded-2xl bg-white/10 hover:bg-white/20 text-white text-sm font-medium flex items-center justify-center gap-2 transition active:scale-95"
          >
            <Home className="w-4 h-4" />
            <span>{t.backHomeBtn}</span>
          </button>
          <button
            type="button"
            onClick={onRejoin}
            className="py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-black text-sm font-semibold flex items-center justify-center gap-2 transition active:scale-95"
          >
            <RotateCcw className="w-4 h-4" />
            <span>{t.rejoinBtn}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
