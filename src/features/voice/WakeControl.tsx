import { useId } from "react";
import type { useWakeWord } from "./useWakeWord";

function listeningStatus(wake: ReturnType<typeof useWakeWord>, sessionActive: boolean) {
  const { snapshot } = wake;
  if (!snapshot) {
    return wake.error
      ? { state: "error", text: wake.error }
      : { state: "pending", text: "Verificando escuta…" };
  }
  if (sessionActive || snapshot.voiceSession) {
    return snapshot.enabled
      ? { state: "pending", text: "Escuta de fundo suspensa durante a conversa" }
      : { state: "off", text: "Escuta pausada" };
  }
  if (snapshot.stage === "error") return { state: "error", text: wake.label };
  if (!snapshot.enabled || snapshot.stage === "paused") {
    return { state: "off", text: "Escuta pausada" };
  }
  if (snapshot.stage === "connecting" || snapshot.stage === "suspended") {
    return { state: "pending", text: wake.label };
  }
  return { state: "on", text: wake.label };
}

export function WakeControl({
  wake,
  sessionActive,
}: {
  wake: ReturnType<typeof useWakeWord>;
  sessionActive: boolean;
}) {
  const statusId = useId();
  const helpId = useId();
  const { snapshot } = wake;
  const { state, text } = listeningStatus(wake, sessionActive);
  const action = snapshot?.enabled ? "Pausar escuta por Jota" : "Ativar escuta por Jota";
  const settled = state === "on" || state === "off";
  const canRetry = state === "error" && snapshot?.enabled;

  return (
    <div className="wake-bar">
      <button
        className="wake-toggle"
        type="button"
        data-state={state}
        role={settled ? "switch" : undefined}
        aria-checked={settled ? state === "on" : undefined}
        aria-describedby={settled ? `${statusId} ${helpId}` : statusId}
        title={action}
        disabled={!snapshot || wake.updating}
        onClick={() => void wake.configure({ enabled: !snapshot?.enabled })}
      >
        <span className="wake-track" aria-hidden="true" />
        {settled ? "Escuta por Jota" : action}
      </button>
      {settled && (
        <span id={helpId} className="visually-hidden">
          {action}
        </span>
      )}
      <span
        id={statusId}
        className="wake-status"
        data-state={state}
        role={state === "error" ? "alert" : "status"}
        aria-atomic="true"
      >
        {text}
      </span>
      {canRetry && (
        <button
          type="button"
          className="voice-action"
          disabled={wake.updating}
          onClick={() => void wake.configure({ enabled: true })}
        >
          Tentar de novo
        </button>
      )}
      {snapshot && wake.error && (
        <p className="voice-feedback voice-error" role="alert">
          {wake.error}
        </p>
      )}
    </div>
  );
}
