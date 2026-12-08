import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { useLocalVoice } from "./useLocalVoice";
import {
  acknowledgeWakeTranscript,
  type InterruptPolicy,
  type VoiceSessionRoute,
  type VoiceTranscript,
  type useWakeWord,
} from "./useWakeWord";

type Mode = "dictation" | "conversation";
type Session = { id: string; conversationId: string; paused: boolean };
type Turn = { requestId: string; interrupted: boolean };
export type SpokenRequest = {
  conversationId: string;
  sessionId: string;
  requestId: string;
  content: string;
  onFirstText: () => void;
  onPlaying: () => void;
};

function preference(key: string) {
  try {
    return localStorage.getItem(`aurion.voice.${key}`);
  } catch {
    return null;
  }
}

function savePreference(key: string, value: string) {
  try {
    localStorage.setItem(`aurion.voice.${key}`, value);
  } catch {
    /* Keep the session preference. */
  }
}

function voiceMetric(
  stage: string,
  detail: Record<string, number | string | null>,
) {
  if (preference("metrics") === "1")
    performance.mark(`j.voice.${stage}`, { detail });
}

type Options = {
  conversationId: string;
  restoring: boolean;
  sending: boolean;
  voice: ReturnType<typeof useLocalVoice>;
  wake: ReturnType<typeof useWakeWord>;
  onDraft: (id: string, text: string) => void;
  onRequest: (request: SpokenRequest) => boolean;
  onCancel: (conversationId: string, requestId: string) => void;
};

export function useVoiceConversation(options: Options) {
  const { conversationId, restoring, sending, voice, wake } = options;
  const [mode, setMode] = useState<Mode>(() =>
    preference("mode") === "conversation" ? "conversation" : "dictation",
  );
  const [policy, setPolicy] = useState<InterruptPolicy>(() => {
    const saved = preference("interrupt");
    return saved === "button" || saved === "speech" ? saved : "keyword";
  });
  const [session, setSession] = useState<Session | null>(null);
  const [turn, setTurn] = useState<Turn | null>(null);
  const [commandError, setCommandError] = useState("");
  const [routeAttempt, retryRoute] = useState(0);
  const sessionRef = useRef<Session | null>(null);
  const turnRef = useRef<Turn | null>(null);
  const firstWakeRequest = useRef<VoiceTranscript | null>(null);
  const wakeConversation = useRef<string | null>(null);
  const acknowledged = useRef(0);
  const handledInterrupt = useRef(0);
  const issuedRoute = useRef(false);
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });

  const active = session?.conversationId === conversationId ? session : null;
  const snapshot = wake.snapshot;
  const voiceStage = voice.state.stage;
  const voiceBusy = voiceStage !== "idle" && voiceStage !== "error";
  const phase =
    active?.paused || (!turn && (sending || voiceBusy))
      ? "pause"
      : turn
        ? "reply"
        : "listen";
  const activeSessionId = active?.id;
  const turnId = turn?.requestId ?? null;
  const routeSessionId = snapshot?.voiceSession?.id;
  const closedSessionId = snapshot?.closedVoiceSession;

  function saveSession(value: Session | null) {
    sessionRef.current = value;
    setSession(value);
  }

  function saveTurn(value: Turn | null) {
    turnRef.current = value;
    setTurn(value);
  }

  function start(target: string, initial?: VoiceTranscript) {
    if (sessionRef.current) return;
    firstWakeRequest.current = initial ?? null;
    setCommandError("");
    saveSession({
      id: crypto.randomUUID(),
      conversationId: target,
      paused: false,
    });
  }

  function stopAnswer(preserveCapture = false) {
    const current = sessionRef.current;
    const reply = turnRef.current;
    if (!current || !reply) return;
    const { voice, onCancel } = latest.current;
    voice.stopReply(reply.requestId);
    onCancel(current.conversationId, reply.requestId);
    if (preserveCapture) {
      voiceMetric("interrupt", { requestId: reply.requestId });
      saveTurn({ ...reply, interrupted: true });
    } else {
      saveTurn(null);
    }
  }

  function end() {
    stopAnswer();
    firstWakeRequest.current = null;
    setCommandError("");
    saveSession(null);
  }

  useLayoutEffect(() => {
    const current = sessionRef.current;
    if (
      current &&
      (current.conversationId !== conversationId ||
        current.id === closedSessionId)
    )
      end();
  }, [closedSessionId, conversationId]);

  useLayoutEffect(() => {
    // A newer command supersedes an in-flight command when the user pauses or switches chats.
    if (!activeSessionId && !routeSessionId && !issuedRoute.current) return;
    issuedRoute.current = Boolean(activeSessionId);
    const route: VoiceSessionRoute | null = activeSessionId
      ? {
          id: activeSessionId,
          phase,
          policy,
          turn: turnId,
          attempt: routeAttempt,
        }
      : null;
    let live = true;
    void latest.current.wake
      .routeVoiceSession(route)
      .catch((error: unknown) => {
        if (live)
          setCommandError(
            typeof error === "string"
              ? error
              : "Falha ao controlar o microfone.",
          );
      });
    return () => {
      live = false;
    };
  }, [activeSessionId, phase, policy, routeAttempt, routeSessionId, turnId]);

  function submit(current: Session, transcript: VoiceTranscript) {
    const requestId = crypto.randomUUID();
    let hasText = false;
    let hasAudio = false;
    const { clipMs, endpointMs, transcriptionMs, speechToTextMs } = transcript;
    voiceMetric("transcript", {
      requestId,
      clipMs,
      endpointMs,
      transcriptionMs,
      speechToTextMs,
    });
    const accepted = latest.current.onRequest({
      conversationId: current.conversationId,
      sessionId: current.id,
      requestId,
      content: transcript.text,
      onFirstText: () => {
        if (hasText) return;
        hasText = true;
        voiceMetric("first-text", { requestId });
      },
      onPlaying: () => {
        if (hasAudio) return;
        hasAudio = true;
        voiceMetric("playing", { requestId });
      },
    });
    if (accepted) saveTurn({ requestId, interrupted: false });
    else retryRoute((attempt) => attempt + 1);
  }

  useLayoutEffect(() => {
    const current = sessionRef.current;
    const id = snapshot?.interruptId;
    if (
      !id ||
      id <= handledInterrupt.current ||
      snapshot?.voiceSession?.id !== current?.id
    )
      return;
    handledInterrupt.current = id;
    if (!current?.paused && turnRef.current) stopAnswer(true);
  }, [snapshot]);

  useEffect(() => {
    if (!snapshot || restoring) return;
    const isWake = !snapshot.voiceSession;
    const capturing = [
      "capturing",
      "awaiting_request",
      "transcribing",
    ].includes(snapshot.stage);
    if (isWake && capturing) wakeConversation.current ??= conversationId;
    for (const transcript of snapshot.transcripts) {
      if (transcript.id <= acknowledged.current) continue;
      acknowledged.current = transcript.id;
      void acknowledgeWakeTranscript(transcript.id).catch(() => undefined);
      const current = sessionRef.current;
      if (transcript.sessionId) {
        if (current?.id === transcript.sessionId && !current.paused)
          submit(current, transcript);
      } else if (!current) {
        const target = wakeConversation.current ?? conversationId;
        if (
          mode === "conversation" &&
          target === conversationId &&
          !sending &&
          !voiceBusy
        )
          start(target, transcript);
        else latest.current.onDraft(target, transcript.text);
      }
    }
    if (!isWake || !capturing) wakeConversation.current = null;

    const current = sessionRef.current;
    if (!current || current.id !== snapshot.voiceSession?.id) return;
    if (
      !current.paused &&
      firstWakeRequest.current &&
      snapshot.stage !== "error"
    ) {
      const transcript = firstWakeRequest.current;
      firstWakeRequest.current = null;
      submit(current, transcript);
    }
    const reply = turnRef.current;
    if (
      reply?.interrupted &&
      (current.paused || ["replying", "error"].includes(snapshot.stage))
    )
      saveTurn(null);
  }, [snapshot, restoring, conversationId, mode, sending, voiceBusy]);

  useEffect(() => {
    if (turn && !turn.interrupted && !sending && !voiceBusy) saveTurn(null);
  }, [turn, sending, voiceBusy]);

  const sessionStage =
    activeSessionId && routeSessionId === activeSessionId
      ? snapshot?.stage
      : undefined;
  const error =
    commandError ||
    (sessionStage === "error" ? snapshot?.detail || "Falha no microfone." : "");
  const status = !active
    ? ""
    : active.paused
      ? "Microfone pausado"
      : voiceStage === "playing"
        ? "Falando"
        : sessionStage === "transcribing"
          ? "Transcrevendo"
          : error
            ? "Microfone indisponível"
            : turn?.interrupted
              ? "Ouvindo a interrupção"
              : turn || sending || voiceBusy
                ? "Pensando"
                : sessionStage === "listening" || sessionStage === "capturing"
                  ? "Ouvindo"
                  : "Preparando o microfone";

  return {
    mode,
    active: Boolean(active),
    paused: Boolean(active?.paused),
    answering: Boolean(turn && !turn.interrupted),
    sessionStage,
    error,
    status,
    policy,
    changeMode(value: Mode) {
      if (value === mode) return;
      if (sessionRef.current) end();
      if (
        voiceStage === "starting" ||
        voiceStage === "recording" ||
        voiceStage === "transcribing"
      )
        voice.stop();
      setMode(value);
      savePreference("mode", value);
    },
    changePolicy(value: InterruptPolicy) {
      setPolicy(value);
      savePreference("interrupt", value);
    },
    start: () => start(conversationId),
    togglePause() {
      const current = sessionRef.current;
      if (!current) return;
      firstWakeRequest.current = null;
      setCommandError("");
      saveSession({ ...current, paused: !current.paused });
    },
    retry() {
      setCommandError("");
      retryRoute((attempt) => attempt + 1);
    },
    stopAnswer: () => stopAnswer(),
    end,
  };
}
