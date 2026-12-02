import { CommandChoices } from "../commands/CommandChoices";
import { COMMAND_TOOL_MODEL } from "../commands/commandIntent.js";
import type { CommandChoice } from "../commands/commandsService";
import { useEffect, useState, type Ref } from "react";
import { Icon } from "../../components/Icon";
import { BrowserChoices } from "../browser/BrowserChoices";
import { BROWSER_TOOL_MODEL } from "../browser/browserIntent.js";
import type { BrowserChoice } from "../browser/browserService.js";
import { MarkdownMessage } from "../../components/MarkdownMessage.js";
import { LocalToolMessage } from "../files/LocalToolMessage.js";
import type { LocalEntry } from "../files/localToolService";
import { LOCAL_TOOL_MODEL, type LocalOutput } from "../files/localTools.js";
import { webSourcesMarkdown, withoutWebSources } from "../web-search/webSearch.js";
import type { StoredConversation } from "./chat.js";

export type StreamState = {
  phase?: string;
  webSearch: boolean;
  requestId: string;
  content: string;
  model: string;
  createdAt: number;
  startedAt: number;
  firstContentMs: number | null;
};
export type CopyFeedback = { label: string; failed: boolean };

type Props = {
  conversation: StoredConversation;
  messageListRef: Ref<HTMLDivElement>;
  activeRequestId?: string;
  activeStream?: StreamState;
  voiceBusy: boolean;
  copyFeedbackByKey: Record<string, CopyFeedback>;
  localOutputs: Record<string, LocalOutput>;
  browserChoice?: BrowserChoice;
  commandChoice?: CommandChoice | null;
  onChooseCommand: (messageId: string, index: number | null) => void;
  onChooseBrowser: (messageId: string, index: number) => void;
  hasLocalChoice: (id: string) => boolean;
  onScroll: () => void;
  onCopy: (key: string, content: string) => void;
  onSpeak: (content: string) => void;
  onOpenLocal: (entry: LocalEntry) => void;
  onChooseLocal: (messageId: string, path: string) => void;
  onRetry: (id?: string) => void;
};

function durationLabel(milliseconds: number | null | undefined): string {
  return milliseconds == null || !Number.isFinite(milliseconds)
    ? "N/D"
    : `${(milliseconds / 1000).toFixed(1)} s`;
}

function StreamMetrics({ stream }: { stream: StreamState }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 100);
    return () => window.clearInterval(timer);
  }, []);
  const elapsed = Math.max(0, now - stream.startedAt);
  return (
    <div className="response-metrics">
      Primeiro texto:{" "}
      {stream.firstContentMs == null
        ? durationLabel(elapsed) + " · aguardando"
        : durationLabel(stream.firstContentMs)}{" "}
      · Total: {durationLabel(elapsed)} · Velocidade: N/D
    </div>
  );
}

const timeFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });

function messageTime(createdAt?: number): string {
  if (!createdAt || !Number.isFinite(createdAt)) return "Horário desconhecido";
  return timeFormat.format(createdAt);
}

export function ChatMessages({
  conversation,
  messageListRef,
  activeRequestId,
  activeStream,
  voiceBusy,
  copyFeedbackByKey,
  localOutputs,
  browserChoice,
  commandChoice,
  onChooseCommand,
  onChooseBrowser,
  hasLocalChoice,
  onScroll,
  onCopy,
  onSpeak,
  onOpenLocal,
  onChooseLocal,
  onRetry,
}: Props) {
  const streamFeedback = activeStream && copyFeedbackByKey[activeStream.requestId];
  return (
    <div
      className="message-list"
      ref={messageListRef}
      onScroll={onScroll}
      role="region"
      aria-label="Mensagens da conversa"
      tabIndex={0}
    >
      <div className="conversation-date">MENSAGENS DA CONVERSA</div>
      {conversation.messages.map((message, index) => {
        const messageKey = `${conversation.id}-${index}`;
        const copyKey = message.requestId ?? message.id ?? messageKey;
        const feedback = copyFeedbackByKey[copyKey];
        const isLocal = message.model === LOCAL_TOOL_MODEL;
        const sources = isLocal ? "" : webSourcesMarkdown(message.content);
        const messageId = message.id;
        const localOutput = isLocal && messageId ? localOutputs[messageId] : undefined;

        return (
          <article
            className={`message-row ${message.role} ${message.delivery === "failed" ? "failed" : ""}`}
            key={messageKey}
          >
            <div className={`message-avatar ${message.role}`}>
              {message.role === "user" ? "G" : <Icon name="spark" size={15} />}
            </div>
            <div className="message-content">
              <div className="message-author">
                <span className="message-author-name">
                  {message.role === "user" ? "Você" : "J"}
                </span>
                <span>
                  {message.model ?? "Modelo desconhecido"} · {messageTime(message.createdAt)}
                </span>
              </div>
              {message.role === "assistant" ? (
                <div className="assistant-markdown">
                  {messageId && localOutput ? (
                    <LocalToolMessage
                      result={localOutput.result}
                      onOpen={onOpenLocal}
                      onChoose={
                        hasLocalChoice(messageId)
                          ? (entry) => onChooseLocal(messageId, entry.path)
                          : undefined
                      }
                      choosingDisabled={Boolean(activeRequestId)}
                    />
                  ) : (
                    <MarkdownMessage
                      content={isLocal ? message.content : withoutWebSources(message.content)}
                      allowLinks={!sources}
                    />
                  )}
                  {!isLocal && <MarkdownMessage content={sources} />}
                  {commandChoice && messageId === commandChoice.messageId && (
                    <CommandChoices
                      commands={commandChoice.commands}
                      disabled={Boolean(activeRequestId)}
                      onChoose={(index) => onChooseCommand(messageId, index)}
                    />
                  )}
                  {browserChoice && messageId === browserChoice.messageId && (
                    <BrowserChoices
                      options={browserChoice.options}
                      disabled={Boolean(activeRequestId)}
                      onChoose={(index) => onChooseBrowser(messageId, index)}
                    />
                  )}
                </div>
              ) : (
                <p>{message.content}</p>
              )}
              {message.role === "assistant" && (
                <div className="message-actions">
                  <button
                    type="button"
                    className="copy-response"
                    aria-label="Copiar resposta"
                    title="Copiar resposta"
                    onClick={() => void onCopy(copyKey, message.content)}
                  >
                    <Icon name="copy" size={14} />
                    <span>Copiar resposta</span>
                  </button>
                  {message.delivery !== "failed" && message.content.trim() && (
                    <button
                      type="button"
                      className="copy-response"
                      disabled={voiceBusy}
                      onClick={() => onSpeak(withoutWebSources(message.content))}
                    >
                      <Icon name="speaker" size={15} /> Ouvir resposta
                    </button>
                  )}
                  {feedback && (
                    <span
                      className={`copy-feedback ${feedback.failed ? "failed" : ""}`}
                      role={feedback.failed ? "alert" : "status"}
                      aria-live="polite"
                    >
                      {feedback.label}
                    </span>
                  )}
                </div>
              )}
              {message.delivery === "failed" && (
                <div className="message-failure-label">
                  {message.role === "assistant"
                    ? "Resposta interrompida · não será enviada no próximo contexto"
                    : message.model === BROWSER_TOOL_MODEL
                      ? "Navegação interrompida ou com falha"
                      : message.model === COMMAND_TOOL_MODEL
                        ? "Comando interrompido ou com falha"
                        : "Envio falhou · pergunta preservada"}
                </div>
              )}
              {message.role === "assistant" && message.metrics && (
                <div className="response-metrics">
                  Primeiro texto: {durationLabel(message.metrics.firstContentMs)} · Total:{" "}
                  {durationLabel(message.metrics.totalElapsedMs)} · Ollama:{" "}
                  {durationLabel(message.metrics.ollamaTotalMs)} · Velocidade:{" "}
                  {message.metrics.tokensPerSecond == null
                    ? "N/D"
                    : `${message.metrics.tokensPerSecond.toFixed(1)} tok/s`}
                  {message.metrics.searchMs != null && (
                    <> · Pesquisa: {durationLabel(message.metrics.searchMs)}</>
                  )}
                  {message.metrics.contextMs != null && (
                    <> · Contexto: {durationLabel(message.metrics.contextMs)}</>
                  )}
                  {message.metrics.generationMs != null && (
                    <> · Geração: {durationLabel(message.metrics.generationMs)}</>
                  )}
                </div>
              )}
              {message.role === "user" && message.delivery === "failed" && (
                <button
                  className="retry-message"
                  onClick={() => onRetry(message.id)}
                  disabled={Boolean(activeRequestId)}
                >
                  Tentar novamente
                </button>
              )}
            </div>
          </article>
        );
      })}
      {activeRequestId && activeStream?.requestId === activeRequestId && (
        <article className="message-row assistant">
          <div className="message-avatar assistant">
            <Icon name="spark" size={15} />
          </div>
          <div className="message-content">
            <div className="message-author">
              <span className="message-author-name">J</span>
              <span>
                {activeStream.model} · {messageTime(activeStream.createdAt)}
              </span>
            </div>
            {activeStream.content ? (
              <div className="assistant-markdown">
                <MarkdownMessage
                  content={activeStream.content}
                  allowLinks={!activeStream.webSearch}
                />
              </div>
            ) : activeStream.phase ? (
              <p role="status">{activeStream.phase}…</p>
            ) : (
              <div className="typing-indicator">
                <i />
                <i />
                <i />
              </div>
            )}
            {activeStream.content && (
              <div className="message-actions">
                <button
                  type="button"
                  className="copy-response"
                  aria-label="Copiar resposta"
                  title="Copiar resposta"
                  onClick={() => void onCopy(activeStream.requestId, activeStream.content)}
                >
                  <Icon name="copy" size={14} />
                  <span>Copiar resposta</span>
                </button>
                {streamFeedback && (
                  <span
                    className={`copy-feedback ${streamFeedback.failed ? "failed" : ""}`}
                    role={streamFeedback.failed ? "alert" : "status"}
                    aria-live="polite"
                  >
                    {streamFeedback.label}
                  </span>
                )}
              </div>
            )}
            <StreamMetrics key={activeStream.requestId} stream={activeStream} />
          </div>
        </article>
      )}
      <div className="message-end" />
    </div>
  );
}
