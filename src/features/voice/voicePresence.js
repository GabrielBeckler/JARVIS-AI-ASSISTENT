/**
 * @param {{
 *   active: boolean,
 *   paused: boolean,
 *   sessionStage?: string,
 *   voiceStage: string,
 *   microphoneError?: string,
 *   pending?: boolean,
 *   phase?: string,
 * }} state
 */
export function voicePresence({
  active, paused, sessionStage, voiceStage, microphoneError, pending, phase,
}) {
  if (voiceStage === "playing") return { state: "speaking", label: "Falando" };
  if (microphoneError) return { state: "error", label: "Microfone indisponível" };
  if (voiceStage === "stopping") return { state: "waiting", label: "Interrompendo áudio" };
  if (voiceStage === "synthesizing") return { state: "thinking", label: "Preparando a voz" };
  if (active && !paused && sessionStage === "transcribing")
    return { state: "transcribing", label: "Transcrevendo" };
  if (pending) return phase
    ? { state: "working", label: phase }
    : { state: "thinking", label: "Pensando" };
  if (!active)
    return voiceStage === "error"
      ? { state: "error", label: "Falha no áudio" }
      : { state: "waiting", label: "Aguardando início" };
  if (paused) return { state: "paused", label: "Microfone pausado" };
  if (voiceStage === "waiting")
    return { state: "thinking", label: "Preparando o próximo trecho" };
  if (sessionStage === "interrupting")
    return { state: "listening", label: "Ouvindo a interrupção" };
  if (sessionStage === "listening" || sessionStage === "capturing" || sessionStage === "awaiting_request")
    return { state: "listening", label: "Ouvindo" };
  if (voiceStage === "error") return { state: "error", label: "Falha no áudio" };
  return { state: "waiting", label: "Preparando o microfone" };
}
