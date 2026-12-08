import type { CSSProperties } from "react";
import { Icon } from "../../components/Icon";
import { WakeControl } from "./WakeControl";
import type { useLocalVoice } from "./useLocalVoice";
import type { useVoiceConversation } from "./useVoiceConversation";
import type { InterruptPolicy, useWakeWord } from "./useWakeWord";

type Props = {
  voice: ReturnType<typeof useLocalVoice>;
  conversation: ReturnType<typeof useVoiceConversation>;
  wake: ReturnType<typeof useWakeWord>;
  restoring: boolean;
  sending: boolean;
  hasDraft: boolean;
  presentation?: "chat" | "voice";
  onOpenVoiceView?: () => void;
};

export function AudioControls({
  voice, conversation, wake, restoring, sending, hasDraft,
  presentation = "chat", onOpenVoiceView,
}: Props) {
  const isVoiceView = presentation === "voice";
  const stage = voice.state.stage;
  const busy = stage !== "idle" && stage !== "error";
  const isDictation = conversation.mode === "dictation";
  const modeName = isDictation ? "Ditado" : "Conversa por voz";
  const nextMode = isDictation ? "conversation" : "dictation";
  const nextModeName = isDictation ? "Conversa por voz" : "Ditado";
  const capturePending = stage === "starting" || stage === "transcribing";
  const recordLabel =
    stage === "recording"
      ? "Transcrever ditado"
      : capturePending
        ? "Cancelar ditado"
        : stage === "stopping"
          ? "Interrompendo…"
          : busy
            ? "Parar áudio"
            : "Gravar ditado";
  const audioStatus = {
    idle: hasDraft ? "Revise a transcrição e envie quando estiver pronta." : "",
    error: "",
    starting: "Abrindo microfone…",
    recording: "Gravando · pode falar",
    transcribing: "Transcrevendo",
    waiting: "Aguardando o próximo trecho da resposta…",
    synthesizing: "Preparando a voz…",
    playing: "Falando",
    stopping: "Interrompendo áudio…",
  }[stage];
  const status = isVoiceView ? "" : conversation.active ? conversation.status : audioStatus;
  const error = conversation.error || (voice.state.stage === "error" ? voice.state.error : "");
  const interruptDisabled = isDictation || conversation.active;

  function toggleDictation() {
    if (stage === "recording") void voice.finishCapture();
    else if (busy) voice.stop();
    else void voice.startCapture();
  }

  const preferences = (
    <div className="audio-preferences">
      <label className="voice-choice voice-choice-model">
        Voz
        <span className="voice-select">
          <select
            aria-label="Escolher voz"
            value={voice.voiceName}
            onChange={(event) => voice.changeVoice(event.currentTarget.value)}
          >
            <option value="faber">Faber</option>
            <option value="cadu">Cadu</option>
            <option value="edresson">Edresson</option>
          </select>
          <span className="voice-select-icon" aria-hidden="true">
            <Icon name="chevron" size={14} />
          </span>
        </span>
      </label>
      <label className="voice-volume" title="Volume aplicado ao próximo trecho de voz">
        Volume
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={voice.volume}
          style={{ "--voice-volume": `${voice.volume}%` } as CSSProperties}
          aria-label="Volume da voz do J"
          aria-valuetext={`${voice.volume}%`}
          onChange={(event) => voice.changeVolume(event.currentTarget.valueAsNumber)}
        />
        <span aria-hidden="true">{voice.volume}%</span>
      </label>
      <label
        className="voice-choice voice-choice-interrupt"
        title={
          isDictation
            ? "Disponível em Conversa por voz"
            : conversation.active
              ? "Encerre a conversa para alterar"
              : undefined
        }
      >
        Interromper
        <span className="voice-select">
          <select
            aria-label="Forma de interrupção da conversa por voz"
            value={conversation.policy}
            disabled={interruptDisabled}
            onChange={(event) =>
              conversation.changePolicy(event.currentTarget.value as InterruptPolicy)
            }
          >
            <option value="keyword">Jota ou botão</option>
            <option value="speech">Fala ou botão</option>
            <option value="button">Somente botão</option>
          </select>
          <span className="voice-select-icon" aria-hidden="true">
            <Icon name="chevron" size={14} />
          </span>
        </span>
      </label>
    </div>
  );
  const switchMode = (
    <button
      type="button"
      className="voice-action voice-mode-button"
      aria-label={`Alterar modo para ${nextModeName}`}
      onClick={() => conversation.changeMode(nextMode)}
    >
      {isDictation ? "Conversa por voz" : isVoiceView ? "Voltar ao ditado" : "Modo ditado"}
    </button>
  );
  const wakeControl = <WakeControl wake={wake} sessionActive={conversation.active} />;

  return (
    <section className="audio-controls" aria-label="Controles de voz">
      <div className="audio-toolbar">
        {!isVoiceView && (
          <div className="audio-mode-controls">
            <p className="audio-mode" role="status" aria-atomic="true">
              <span className="audio-mode-dot" aria-hidden="true" />
              <span>
                Modo atual: <strong>{modeName}</strong>
              </span>
            </p>
            {switchMode}
            {!isDictation && onOpenVoiceView && (
              <button type="button" className="voice-action" onClick={onOpenVoiceView}>
                Abrir tela de voz
              </button>
            )}
          </div>
        )}
        {isDictation ? (
          <button
            type="button"
            className="voice-action voice-action-primary"
            data-stage={stage}
            disabled={restoring || stage === "stopping"}
            onClick={toggleDictation}
          >
            <Icon name={stage === "recording" || busy ? "stop" : "mic"} size={15} />
            {recordLabel}
          </button>
        ) : (
          <button
            type="button"
            className={`voice-action ${conversation.active && isVoiceView ? "voice-end" : "voice-action-primary"}`}
            disabled={!conversation.active && (restoring || sending || busy || !wake.snapshot)}
            aria-label={
              conversation.active ? "Encerrar conversa por voz" : "Iniciar conversa por voz"
            }
            onClick={conversation.active ? conversation.end : () => {
              conversation.start();
              onOpenVoiceView?.();
            }}
          >
            {isVoiceView && <Icon name={conversation.active ? "stop" : "mic"} size={15} />}
            {conversation.active ? "Encerrar conversa" : "Iniciar conversa"}
          </button>
        )}
      </div>

      <div className="audio-activity" data-empty={!status && !error && !conversation.active}>
        {status && <div className="voice-feedback" role="status" aria-atomic="true">{status}</div>}
        {conversation.active && (
          <div className="audio-session-actions">
            <button type="button" className="voice-action" onClick={conversation.togglePause}>
              {conversation.paused ? "Retomar microfone" : "Pausar microfone"}
            </button>
            <button
              type="button"
              className="voice-action"
              disabled={!conversation.answering}
              onClick={conversation.stopAnswer}
            >
              Parar resposta
            </button>
            {conversation.error && (
              <button type="button" className="voice-action" onClick={conversation.retry}>
                Tentar microfone de novo
              </button>
            )}
          </div>
        )}
        {error && <p className="voice-feedback voice-error" role="alert">{error}</p>}
      </div>

      {isVoiceView ? (
        <details className="voice-view-details">
          <summary>Configurações de voz</summary>
          <div className="voice-view-settings">
            {preferences}
            {wakeControl}
            {switchMode}
          </div>
        </details>
      ) : (
        <>
          {preferences}
          {wakeControl}
        </>
      )}
    </section>
  );
}
