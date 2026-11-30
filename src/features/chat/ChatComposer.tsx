import type { FormEvent, Ref } from "react";
import { Icon } from "../../components/Icon";
import type { useLocalVoice } from "../voice/useLocalVoice";
import type { useWakeWord } from "../voice/useWakeWord";

type Props = {
  textarea: Ref<HTMLTextAreaElement>;
  draft: string;
  draftSendsWebQuery: boolean;
  isDictatedDraft: boolean;
  showJumpToLatest: boolean;
  isRestoring: boolean;
  isSending: boolean;
  voice: ReturnType<typeof useLocalVoice>;
  voiceBusy: boolean;
  wake: ReturnType<typeof useWakeWord>;
  onDraftChange: (value: string) => void;
  onSend: (event?: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
  onJumpToLatest: () => void;
};

export function ChatComposer({
  textarea,
  draft,
  draftSendsWebQuery,
  isDictatedDraft,
  showJumpToLatest,
  isRestoring,
  isSending,
  voice,
  voiceBusy,
  wake,
  onDraftChange,
  onSend,
  onCancel,
  onJumpToLatest,
}: Props) {
  const voiceStage = voice.state.stage;
  const voiceNote =
    voice.state.stage === "error"
      ? voice.state.error
      : {
          idle: "",
          waiting: "Aguardando o próximo trecho da resposta…",
          starting: "Abrindo microfone…",
          recording: "Gravando · pode falar",
          transcribing: "Transcrevendo em português…",
          synthesizing: "Preparando a voz…",
          playing: "Reproduzindo a resposta…",
          stopping: "Interrompendo áudio…",
        }[voiceStage as Exclude<typeof voiceStage, "error">];

  return (
    <div className="composer-area">
      {showJumpToLatest && (
        <button
          type="button"
          className="jump-to-latest"
          onClick={onJumpToLatest}
          aria-label="Voltar ao final da conversa"
          title="Voltar ao final da conversa"
        >
          <Icon name="chevron" size={14} />
          <span>Mensagens recentes</span>
        </button>
      )}
      <div className="composer-wrap">
        <form className="composer" onSubmit={onSend}>
          <textarea
            ref={textarea}
            rows={1}
            value={draft}
            onChange={(event) => onDraftChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void onSend();
              }
            }}
            placeholder="Pergunte qualquer coisa ao J..."
            aria-label="Mensagem"
            aria-describedby="composer-hint"
          />
          <div className="composer-bottom">
            <div className="composer-tools">
              <button
                type="button"
                className="voice-button"
                data-stage={voiceStage}
                disabled={isRestoring || voiceStage === "stopping"}
                aria-label={
                  voiceStage === "recording"
                    ? "Encerrar gravação e transcrever"
                    : voiceBusy
                      ? "Interromper operação de voz"
                      : "Gravar mensagem"
                }
                title={
                  voiceStage === "recording"
                    ? "Encerrar gravação e transcrever"
                    : voiceBusy
                      ? "Interromper operação de voz"
                      : "Gravar mensagem"
                }
                onClick={() => {
                  if (voiceStage === "recording") void voice.finishCapture();
                  else if (voiceBusy) voice.stop();
                  else void voice.startCapture();
                }}
              >
                <Icon name={voiceBusy ? "stop" : "mic"} size={16} />
              </button>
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
              <span className="composer-hint" id="composer-hint">
                Enter para enviar <span>·</span> Shift + Enter para nova linha
              </span>
            </div>
            {isSending ? (
              <button
                type="button"
                className="send-button cancel-generation"
                onClick={onCancel}
                aria-label="Parar geração"
                title="Parar geração"
              >
                <Icon name="stop" size={15} />
              </button>
            ) : (
              <button
                className={`send-button ${draft.trim() ? "ready" : ""}`}
                type="submit"
                disabled={!draft.trim() || isRestoring}
                aria-label="Enviar mensagem"
                title="Enviar mensagem"
              >
                <Icon name="send" size={16} />
              </button>
            )}
          </div>
          {voice.state.stage === "error" ? (
            <p className="voice-feedback voice-error" role="alert">
              {voiceNote}
            </p>
          ) : (
            <div className="voice-feedback" role="status">
              {voiceNote ||
                (draft.trim() && isDictatedDraft
                  ? "Revise a transcrição e envie para ouvir a resposta."
                  : "")}
            </div>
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
              <span role={wake.snapshot.stage === "error" || wake.error ? "alert" : "status"}>
                {wake.error || wake.label}
              </span>
              {wake.snapshot.enabled && wake.snapshot.stage === "error" && (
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
        </form>
        <p className="privacy-note">
          <span className="lock-icon">⌑</span>{" "}
          {draftSendsWebQuery
            ? "A consulta será enviada a um buscador. A resposta é gerada no computador."
            : "As conversas são processadas localmente no seu computador."}
        </p>
      </div>
    </div>
  );
}
