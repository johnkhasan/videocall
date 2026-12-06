"use client";

import React, { useEffect, useState, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useParticipants,
  useRoomContext,
} from "@livekit/components-react";
import {
  RoomEvent,
  VideoPresets,
  RoomOptions,
  RoomConnectOptions,
  ConnectionState,
  Participant,
} from "livekit-client";
import VideoGrid from "./VideoGrid";
import ControlsBar from "./ControlsBar";
import ReactionsOverlay from "./ReactionsOverlay";
import { Shield, Copy, Check, Clock, Pencil } from "lucide-react";
import { playJoinSound, playLeaveSound, playEndCallSound } from "@/lib/sounds";
import { formatDuration, saveName } from "@/lib/userName";
import { useLanguage } from "@/context/LanguageContext";

export interface CallSummaryParticipant {
  identity: string;
  name: string;
  seconds: number;
  isLocal: boolean;
  stillInCall: boolean;
}

export interface CallSummaryData {
  totalSeconds: number;
  participants: CallSummaryParticipant[];
}

interface TrackedParticipant {
  name: string;
  isLocal: boolean;
  totalMs: number;
  activeSince: number | null;
}

type Tracker = Map<string, TrackedParticipant>;

interface FaceTimeRoomProps {
  token: string;
  serverUrl: string;
  roomId: string;
  username: string;
  initialFacingMode?: "user" | "environment";
  onCallEnd?: (summary: CallSummaryData) => void;
}

export default function FaceTimeRoom({
  token,
  serverUrl,
  roomId,
  username,
  initialFacingMode = "user",
  onCallEnd,
}: FaceTimeRoomProps) {
  const router = useRouter();
  const trackerRef = useRef<Tracker>(new Map());
  const callStartRef = useRef<number | null>(null);
  const endedRef = useRef(false);

  // Mobile wakeLock & auto-resume video when returning from background
  useEffect(() => {
    let wakeLock: any = null;
    const requestWake = async () => {
      if (typeof navigator !== "undefined" && "wakeLock" in navigator) {
        try {
          wakeLock = await (navigator as any).wakeLock.request("screen");
        } catch (e) {}
      }
    };
    requestWake();

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        requestWake();
        // Resume all videos when returning to browser tab
        document.querySelectorAll("video").forEach((video) => {
          if (video.paused) video.play().catch(() => {});
        });
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      if (wakeLock) wakeLock.release().catch(() => {});
    };
  }, []);

  const buildSummary = (): CallSummaryData => {
    const now = Date.now();
    const participants: CallSummaryParticipant[] = [];
    trackerRef.current.forEach((p, identity) => {
      const activeMs = p.activeSince !== null ? now - p.activeSince : 0;
      participants.push({
        identity,
        name: p.name,
        seconds: Math.round((p.totalMs + activeMs) / 1000),
        isLocal: p.isLocal,
        stillInCall: !p.isLocal && p.activeSince !== null,
      });
    });
    participants.sort((a, b) => (a.isLocal ? -1 : b.isLocal ? 1 : b.seconds - a.seconds));
    const totalSeconds = callStartRef.current
      ? Math.round((now - callStartRef.current) / 1000)
      : 0;
    return { totalSeconds, participants };
  };

  const handleDisconnected = async () => {
    if (endedRef.current) return;
    endedRef.current = true;
    // Snapshot durations right away, before the room tears down participants
    const summary = buildSummary();
    await playEndCallSound();
    if (onCallEnd) onCallEnd(summary);
    else router.push("/");
  };

  // Ultra-low latency & high video/audio quality room options
  const roomOptions: RoomOptions = useMemo(
    () => ({
      adaptiveStream: true,
      dynacast: true,
      stopLocalTrackOnUnpublish: true,
      publishDefaults: {
        simulcast: true,
        videoCodec: "h264",
        backupCodec: true,
        videoEncoding: {
          maxBitrate: 2_500_000, // 2.5 Mbps crisp 720p HD
          maxFramerate: 30,
        },
        videoSimulcastLayers: [
          VideoPresets.h540,
          VideoPresets.h216,
        ],
        audioPreset: {
          maxBitrate: 64_000, // 64 kbps studio quality Opus
        },
        dtx: false, // continuous audio, 0ms voice clipping
        red: true, // redundant audio data, instant 0ms packet loss recovery
        degradationPreference: "maintain-framerate", // fluid 30fps real-time communication
      },
      audioCaptureDefaults: {
        autoGainControl: true,
        echoCancellation: true,
        noiseSuppression: true,
        sampleRate: 48000,
        channelCount: 1,
      },
      videoCaptureDefaults: {
        resolution: VideoPresets.h720.resolution,
        facingMode: initialFacingMode || "user",
      },
    }),
    [initialFacingMode]
  );

  const connectOptions: RoomConnectOptions = useMemo(
    () => ({
      autoSubscribe: true,
      rtcConfig: {
        bundlePolicy: "max-bundle",
        rtcpMuxPolicy: "require",
        iceCandidatePoolSize: 2,
      },
    }),
    []
  );

  return (
    <LiveKitRoom
      token={token}
      serverUrl={serverUrl}
      connect={true}
      video={true}
      audio={true}
      options={roomOptions}
      connectOptions={connectOptions}
      onDisconnected={handleDisconnected}
      data-lk-theme="default"
      className="relative w-full h-[100dvh] overflow-hidden bg-black flex flex-col justify-between"
    >
      {/* Sound Events for join & leave */}
      <RoomAudioEvents />

      {/* Tracks how long each participant stays in the call */}
      <CallTimeTracker trackerRef={trackerRef} callStartRef={callStartRef} />

      {/* Top Header Bar */}
      <RoomHeader roomId={roomId} callStartRef={callStartRef} />

      {/* Main FaceTime Video Stage */}
      <div className="flex-1 w-full h-full relative overflow-hidden flex items-center justify-center">
        <VideoGrid roomId={roomId} />
        <ReactionsOverlay />
      </div>

      {/* Floating Bottom Controls */}
      <RoomControls onLeave={handleDisconnected} initialFacingMode={initialFacingMode} />

      {/* Automatically renders all incoming remote audio streams */}
      <RoomAudioRenderer />
    </LiveKitRoom>
  );
}

/**
 * Records join/leave times of every participant (including yourself)
 * so a per-person duration summary can be shown when the call ends.
 */
function CallTimeTracker({
  trackerRef,
  callStartRef,
}: {
  trackerRef: React.MutableRefObject<Tracker>;
  callStartRef: React.MutableRefObject<number | null>;
}) {
  const room = useRoomContext();

  useEffect(() => {
    if (!room) return;
    const tracker = trackerRef.current;

    const nameOf = (p: Participant) => p.name || p.identity;

    const markActive = (p: Participant, isLocal: boolean, since: number) => {
      const existing = tracker.get(p.identity);
      if (existing) {
        existing.name = nameOf(p);
        if (existing.activeSince === null) existing.activeSince = since;
      } else {
        tracker.set(p.identity, {
          name: nameOf(p),
          isLocal,
          totalMs: 0,
          activeSince: since,
        });
      }
    };

    const markInactive = (p: Participant) => {
      const entry = tracker.get(p.identity);
      if (entry && entry.activeSince !== null) {
        entry.totalMs += Date.now() - entry.activeSince;
        entry.activeSince = null;
      }
    };

    const onConnected = () => {
      const now = Date.now();
      if (callStartRef.current === null) callStartRef.current = now;
      markActive(room.localParticipant, true, now);
      room.remoteParticipants.forEach((p) => {
        // joinedAt comes from the server, so people who were already here are counted correctly
        const since = p.joinedAt ? Math.min(p.joinedAt.getTime(), now) : now;
        markActive(p, false, since);
      });
    };

    const onParticipantConnected = (p: Participant) => markActive(p, false, Date.now());

    const onParticipantDisconnected = (p: Participant) => {
      // Ignore the mass "disconnect" the SDK emits while we ourselves are leaving
      if (room.state !== ConnectionState.Connected) return;
      markInactive(p);
    };

    const onNameChanged = (name: string, p: Participant) => {
      const entry = tracker.get(p.identity);
      if (entry && name) entry.name = name;
    };

    if (room.state === ConnectionState.Connected) onConnected();
    room.on(RoomEvent.Connected, onConnected);
    room.on(RoomEvent.ParticipantConnected, onParticipantConnected);
    room.on(RoomEvent.ParticipantDisconnected, onParticipantDisconnected);
    room.on(RoomEvent.ParticipantNameChanged, onNameChanged);

    return () => {
      room.off(RoomEvent.Connected, onConnected);
      room.off(RoomEvent.ParticipantConnected, onParticipantConnected);
      room.off(RoomEvent.ParticipantDisconnected, onParticipantDisconnected);
      room.off(RoomEvent.ParticipantNameChanged, onNameChanged);
    };
  }, [room, trackerRef, callStartRef]);

  return null;
}

/**
 * Handles Web Audio chime playback when participants join or leave
 */
function RoomAudioEvents() {
  const room = useRoomContext();
  const isFirstMountRef = useRef(true);

  useEffect(() => {
    if (!room) return;

    // Small delay so initial participants don't trigger join sound
    const timer = setTimeout(() => {
      isFirstMountRef.current = false;
    }, 1500);

    const handleParticipantConnected = () => {
      if (!isFirstMountRef.current) {
        playJoinSound();
      }
    };

    const handleParticipantDisconnected = () => {
      playLeaveSound();
    };

    room.on(RoomEvent.ParticipantConnected, handleParticipantConnected);
    room.on(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);

    return () => {
      clearTimeout(timer);
      room.off(RoomEvent.ParticipantConnected, handleParticipantConnected);
      room.off(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);
    };
  }, [room]);

  return null;
}

function RoomHeader({
  roomId,
  callStartRef,
}: {
  roomId: string;
  callStartRef: React.MutableRefObject<number | null>;
}) {
  const { t } = useLanguage();
  const room = useRoomContext();
  const [seconds, setSeconds] = useState(0);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");

  // Call duration timer: derived from the real start time, so it never drifts
  // when the tab is in the background and timers get throttled
  useEffect(() => {
    const tick = () => {
      const start = callStartRef.current;
      setSeconds(start ? Math.floor((Date.now() - start) / 1000) : 0);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [callStartRef]);

  const startEditName = () => {
    setNameDraft(room?.localParticipant.name || "");
    setIsEditingName(true);
  };

  const submitName = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = nameDraft.trim();
    if (!next) return;
    saveName(next);
    setIsEditingName(false);
    try {
      await room?.localParticipant.setName(next);
    } catch (err) {
      console.warn("Failed to update name:", err);
    }
  };

  const handleCopy = () => {
    if (typeof window !== "undefined") {
      navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <header className="absolute top-[max(0.75rem,env(safe-area-inset-top))] left-0 right-0 z-40 px-3 sm:px-6 flex items-center justify-between pointer-events-none">
      {/* Left: Shield icon. On click, expands to reveal room info & duration */}
      <div className="relative flex items-center gap-2 pointer-events-auto">
        <button
          type="button"
          onClick={() => setIsDetailsOpen((prev) => !prev)}
          className={`glass-pill w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center transition-all shadow-md active:scale-95 ${
            isDetailsOpen
              ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-400 ring-2 ring-emerald-500/30"
              : "text-zinc-300 hover:text-white hover:bg-white/15"
          }`}
          title="Xavfsizlik va xona ma'lumotlari"
        >
          <Shield className="w-4 h-4 text-emerald-400" />
        </button>

        {/* Dropdown Card when Shield Icon is clicked */}
        {isDetailsOpen && (
          <div className="absolute top-11 left-0 glass-panel p-4 rounded-3xl border border-white/15 shadow-2xl w-64 text-left animate-in fade-in slide-in-from-top-2 duration-200 z-50">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">
                Xona ma'lumotlari
              </span>
              <div className="flex items-center gap-1 text-[11px] font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                <Clock className="w-3 h-3" />
                <span>{formatDuration(seconds)}</span>
              </div>
            </div>

            <div className="p-2.5 rounded-2xl bg-zinc-900/90 border border-white/5 mb-3 flex items-center justify-between gap-2">
              <span className="font-mono text-xs text-white truncate select-all">{roomId}</span>
              <button
                type="button"
                onClick={handleCopy}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition active:scale-95 shrink-0"
                title="Havolani nusxalash"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>

            {/* Your name + rename */}
            <div className="mb-3">
              <span className="block text-[11px] font-semibold text-zinc-400 uppercase tracking-wider mb-1.5">
                {t.yourName}
              </span>
              {isEditingName ? (
                <form onSubmit={submitName} className="flex flex-col gap-2">
                  <input
                    type="text"
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    maxLength={40}
                    autoFocus
                    className="w-full px-3 py-2 rounded-xl bg-zinc-800/90 border border-white/10 text-white text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                  />
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={!nameDraft.trim()}
                      className="flex-1 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-black text-xs font-semibold transition active:scale-95"
                    >
                      {t.saveBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsEditingName(false)}
                      className="flex-1 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition active:scale-95"
                    >
                      {t.cancelBtn}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="p-2.5 rounded-2xl bg-zinc-900/90 border border-white/5 flex items-center justify-between gap-2">
                  <span className="text-xs text-white truncate">{room?.localParticipant.name}</span>
                  <button
                    type="button"
                    onClick={startEditName}
                    className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition active:scale-95 shrink-0"
                    title={t.changeName}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            <p className="text-[11px] text-zinc-400 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              <span>Xavfsiz va shifrlangan aloqa</span>
            </p>
          </div>
        )}
      </div>

      {/* Right side is intentionally empty for clean, distraction-free view */}
      <div />
    </header>
  );
}

function RoomControls({
  onLeave,
  initialFacingMode,
}: {
  onLeave: () => void;
  initialFacingMode?: "user" | "environment";
}) {
  const participants = useParticipants();
  return (
    <ControlsBar
      participantCount={participants.length}
      onLeave={onLeave}
      initialFacingMode={initialFacingMode}
    />
  );
}
