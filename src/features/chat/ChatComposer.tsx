import type { FormEvent, Ref } from "react";
import { Icon } from "../../components/Icon";
import { AudioControls } from "../voice/AudioControls";
import type { useVoiceConversation } from "../voice/useVoiceConversation";
import type { useLocalVoice } from "../voice/useLocalVoice";
import type { useWakeWord } from "../voice/useWakeWord";

type Props = {
  textarea: Ref<HTMLTextAreaElement>;
  draft: string;
  draftSendsWebQuery: boolean;
  draftUsesBrowser: boolean;
  isNavigating: boolean;
  isRunningCommand: boolean;
  isDictatedDraft: boolean;
  showJumpToLatest: boolean;
  isRestoring: boolean;
  isSending: boolean;
  voice: ReturnType<typeof useLocalVoice>;
  wake: ReturnType<typeof useWakeWord>;
  voiceConversation: ReturnType<typeof useVoiceConversation>;
  onDraftChange: (value: string) => void;
  onSend: (event?: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
  onJumpToLatest: () => void;
};

export function ChatComposer({
  textarea,
  draft,
  draftSendsWebQuery,
  draftUsesBrowser,
  isNavigating,
  isRunningCommand,
  isDictatedDraft,
  showJumpToLatest,
  isRestoring,
  isSending,
  voice,
  wake,
  voiceConversation,
  onDraftChange,
  onSend,
  onCancel,
  onJumpToLatest,
}: Props) {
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
              <span className="composer-hint" id="composer-hint">
                Enter para enviar <span>·</span> Shift + Enter para nova linha
              </span>
            </div>
            {isSending ? (
              <button
                type="button"
                className="send-button cancel-generation"
                onClick={onCancel}
                aria-label={
                  isRunningCommand
                    ? "Interromper comando"
                    : isNavigating
                      ? "Cancelar navegação"
                      : "Parar geração"
                }
                title={
                  isRunningCommand
                    ? "Interromper comando"
                    : isNavigating
                      ? "Cancelar navegação"
                      : "Parar geração"
                }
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
        </form>
        <AudioControls
          voice={voice}
          wake={wake}
          conversation={voiceConversation}
          restoring={isRestoring}
          sending={isSending}
          hasDraft={Boolean(draft.trim() && isDictatedDraft)}
        />
        <p className="privacy-note">
          <span className="lock-icon">⌑</span>{" "}
          {draftUsesBrowser
            ? "Este comando usa o Firefox ou localiza uma página para abrir nele."
            : draftSendsWebQuery
              ? "A consulta será enviada a um buscador. A resposta é gerada no computador."
              : "As conversas são processadas localmente no seu computador."}
        </p>
      </div>
    </div>
  );
}
