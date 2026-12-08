import { useState, type ComponentProps, type Ref } from "react";
import { Icon } from "../../components/Icon";
import { MarkdownMessage } from "../../components/MarkdownMessage.js";
import type { StoredConversation } from "../chat/chat.js";
import type { StreamState } from "../chat/ChatMessages";
import { AudioControls } from "./AudioControls";
import { VoiceOrb } from "./VoiceOrb";
import { voicePresence } from "./voicePresence.js";
import "./VoiceConversationView.css";

type Props = Pick<ComponentProps<typeof AudioControls>, "voice" | "conversation" | "wake" | "restoring" | "sending"> & {
  titleRef: Ref<HTMLHeadingElement>;
  messages: StoredConversation["messages"];
  stream?: StreamState;
  requestError?: string;
  onShowChat: () => void;
};

function VoiceCaptions({ messages, stream }: Pick<Props, "messages" | "stream">) {
  const [open, setOpen] = useState(false);
  const last = messages[messages.length - 1];
  const answer = last?.role === "assistant" ? last : undefined;
  const question = answer ? messages[messages.length - 2] : last;
  const response = stream?.content || answer?.content;
  const responseStatus = stream?.content
    ? "Em andamento"
    : answer?.delivery === "failed" ? "Interrompida ou com falha" : "";
  return (
    <details className="voice-view-details" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Legendas</summary>
      {open && <div className="voice-caption-lines">
        {question?.role === "user" ? (
          <p>
            <strong>Você</strong>
            {question.delivery === "pending" && <small>Envio em andamento</small>}
            {question.delivery === "failed" && <small>Envio interrompido ou com falha</small>}
            <span>{question.content}</span>
          </p>
        ) : <p>Aguardando uma mensagem nesta conversa.</p>}
        {response && (
          <div className="voice-caption-answer">
            <strong>J</strong>
            {responseStatus && <small>{responseStatus}</small>}
            <MarkdownMessage content={response} allowLinks={false} />
          </div>
        )}
      </div>}
    </details>
  );
}

export function VoiceConversationView({
  titleRef, messages, stream, requestError, onShowChat,
  voice, conversation, wake, restoring, sending,
}: Props) {
  const microphoneError = conversation.error || (!wake.snapshot ? wake.error : "");
  const presence = voicePresence({
    active: conversation.active,
    paused: conversation.paused,
    sessionStage: conversation.sessionStage,
    voiceStage: voice.state.stage,
    microphoneError,
    pending: sending,
    phase: stream?.phase,
  });

  return (
    <section className="voice-view" aria-label="Conversa por voz com J">
      <header className="voice-view-header">
        <h1 id="voice-view-title" ref={titleRef} tabIndex={-1}>J</h1>
        <button type="button" className="voice-action" onClick={onShowChat}>
          <Icon name="chat" size={16} />
          Abrir chat
        </button>
      </header>
      <div className="voice-view-stage">
        <VoiceOrb state={presence.state} active={conversation.active} />
        <p className="voice-view-status" role="status" aria-atomic="true">{presence.label}</p>
        {conversation.paused && presence.state !== "paused" && (
          <p className="voice-view-paused">Microfone pausado</p>
        )}
      </div>
      <div className="voice-view-actions">
        {requestError && <p className="voice-feedback voice-error" role="alert">{requestError}</p>}
        {!wake.snapshot && wake.error && <p className="voice-feedback voice-error" role="alert">{wake.error}</p>}
        <AudioControls
          voice={voice}
          conversation={conversation}
          wake={wake}
          restoring={restoring}
          sending={sending}
          hasDraft={false}
          presentation="voice"
        />
        <VoiceCaptions messages={messages} stream={stream} />
      </div>
    </section>
  );
}
