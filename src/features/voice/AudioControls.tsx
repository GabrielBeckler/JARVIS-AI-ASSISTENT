import { Icon } from "../../components/Icon";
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
};

export function AudioControls({ voice, conversation, wake, restoring, sending, hasDraft }: Props) {
  const stage = voice.state.stage;
  const busy = stage !== "idle" && stage !== "error";
  const recordLabel =
    stage === "recording"
      ? "Encerrar gravação e transcrever"
      : busy
        ? "Interromper operação de voz"
        : "Gravar mensagem";
  const dictationStatus = {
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
  return (
    <section className="audio-controls" aria-label="Controles de voz">
      <div className="audio-actions">
        <label className="voice-choice">
          Modo de voz
          <select
            value={conversation.mode}
            onChange={(event) =>
              conversation.changeMode(
                event.currentTarget.value === "conversation" ? "conversation" : "dictation",
              )
            }
          >
            <option value="dictation">Ditado</option>
            <option value="conversation">Conversa por voz</option>
          </select>
        </label>
        {conversation.mode === "dictation" ? (
          <button
            type="button"
            className="voice-button"
            data-stage={stage}
            disabled={restoring || stage === "stopping"}
            aria-label={recordLabel}
            title={recordLabel}
            onClick={() => {
              if (stage === "recording") void voice.finishCapture();
              else if (busy) voice.stop();
              else void voice.startCapture();
            }}
          >
            <Icon name={busy ? "stop" : "mic"} size={16} />
          </button>
        ) : conversation.active ? (
          <>
            <button type="button" onClick={conversation.togglePause}>
              {conversation.paused ? "Retomar microfone" : "Pausar microfone"}
            </button>
            <button
              type="button"
              disabled={!conversation.answering}
              onClick={conversation.stopAnswer}
            >
              Parar resposta
            </button>
            <button type="button" onClick={conversation.end}>
              Encerrar conversa por voz
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={restoring || sending || busy || !wake.snapshot}
            onClick={conversation.start}
          >
            Iniciar conversa por voz
          </button>
        )}
      </div>
      <div className="audio-actions">
        <label className="voice-choice">
          Voz
          <select
            aria-label="Escolher voz"
            value={voice.voiceName}
            onChange={(event) => voice.changeVoice(event.target.value)}
          >
            <option value="faber">Faber</option>
            <option value="cadu">Cadu</option>
            <option value="edresson">Edresson</option>
          </select>
        </label>
        <label className="voice-volume" title="Volume aplicado ao próximo trecho de voz">
          <Icon name="speaker" size={15} />
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={voice.volume}
            aria-label="Volume da voz do J"
            aria-valuetext={`${voice.volume}%`}
            onChange={(event) => voice.changeVolume(event.currentTarget.valueAsNumber)}
          />
          <span>{voice.volume}%</span>
        </label>
        {conversation.mode === "conversation" && (
          <label className="voice-choice">
            Interromper com
            <select
              value={conversation.policy}
              disabled={conversation.active}
              onChange={(event) =>
                conversation.changePolicy(event.currentTarget.value as InterruptPolicy)
              }
            >
              <option value="keyword">“Jota” ou botão</option>
              <option value="speech">Fala ou botão</option>
              <option value="button">Somente botão</option>
            </select>
          </label>
        )}
      </div>
      <div className="voice-feedback" role="status" aria-atomic="true">
        {conversation.active ? conversation.status : dictationStatus}
      </div>
      {(conversation.error || voice.state.stage === "error") && (
        <p className="voice-feedback voice-error" role="alert">
          {conversation.error || (voice.state.stage === "error" && voice.state.error)}
        </p>
      )}
      {conversation.active && conversation.error && (
        <button type="button" onClick={conversation.retry}>
          Tentar microfone de novo
        </button>
      )}
      {wake.snapshot && (
        <div className="wake-bar">
          <button
            type="button"
            disabled={wake.updating}
            aria-pressed={wake.snapshot.enabled}
            onClick={() => void wake.configure({ enabled: !wake.snapshot?.enabled })}
          >
            {wake.snapshot.enabled ? "Pausar escuta por Jota" : "Ativar escuta por Jota"}
          </button>
          {!conversation.active && (
            <span role={wake.snapshot.stage === "error" || wake.error ? "alert" : "status"}>
              {wake.error || wake.label}
            </span>
          )}
          {!conversation.active && wake.snapshot.enabled && wake.snapshot.stage === "error" && (
            <button
              type="button"
              disabled={wake.updating}
              onClick={() => void wake.configure({ enabled: true })}
            >
              Tentar de novo
            </button>
          )}
        </div>
      )}
    </section>
  );
}
