import { lazy, Suspense, type FormEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { diagnosticsEnabled } from "../services/diagnostics";
import { Icon } from "../components/Icon";
import {
  BROWSER_TOOL_MODEL,
  browserChoiceFor,
  browserRequestFor,
} from "../features/browser/browserIntent.js";
import {
  runBrowserRequest,
  type BrowserChoice,
  type BrowserOption,
} from "../features/browser/browserService.js";
import { ChatComposer } from "../features/chat/ChatComposer";
import { ChatMessages, type CopyFeedback, type StreamState } from "../features/chat/ChatMessages";
import { ConversationDialog } from "../features/chat/ConversationDialog";
import {
  ConversationSidebar,
  type ConversationMenuState,
} from "../features/chat/ConversationSidebar";
import {
  appendAssistantOnce,
  captureScrollPosition,
  createRequestContext,
  exportConversationMarkdown,
  getConversationDraft,
  isCurrentRequest,
  removeConversation,
  renameConversationTitle,
  restoreConversations,
  restoreScrollTop,
  setConversationDraft,
  updateConversationFlags,
  updateMessage,
  type StoredConversation,
} from "../features/chat/chat.js";
import { planChatRequest, prepareChatRequest } from "../features/chat/chatRequest.js";
import {
  exportMarkdownFile,
  initializeChatStore,
  persistChatStore,
} from "../features/chat/chatStore";
import { copyResponseText } from "../features/chat/clipboard.js";
import { calculateComposerSize } from "../features/chat/composerSizing.js";
import { getConversationShortcut } from "../features/chat/conversationShortcuts.js";
import {
  resolveConversationTitle,
  validateConversationTitle,
} from "../features/chat/conversationTitle.js";
import { sanitizeExportFilename } from "../features/chat/exportFilename.js";
import { isModelInstalled, type StoredMessage } from "../features/chat/ollama.js";
import {
  dropWithinSection,
  moveWithinSection,
  orderConversations,
  restoreSidebarPreferences,
  SIDEBAR_PREFERENCES_KEY,
  type SidebarPreferences,
  type SidebarSorting,
} from "../features/chat/sidebarPreferences.js";
import {
  executeLocalTool,
  type LocalIntent,
  type LocalEntry,
  type LocalToolResult,
} from "../features/files/localToolService";
import {
  LOCAL_TOOL_MODEL,
  isSameLocalList,
  latestLocalContext,
  localRequestFor,
  localResultText,
  resolveLocalReference,
  type LocalList,
  type LocalOutput,
} from "../features/files/localTools.js";
import { CommandSettings } from "../features/commands/CommandSettings";
import {
  COMMAND_TOOL_MODEL,
  commandDecision,
  matchCustomCommand,
  type CommandRoute,
} from "../features/commands/commandIntent.js";
import {
  commandError,
  runCustomRoute,
  useCustomCommands,
  type CommandChoice,
  type CustomCommand,
} from "../features/commands/commandsService";
import { getSystemSnapshot } from "../features/system/systemMonitor";
import { useLocalVoice } from "../features/voice/useLocalVoice";
import { useVoiceConversation, type SpokenRequest } from "../features/voice/useVoiceConversation";
import { useWakeWord } from "../features/voice/useWakeWord";
import { VoiceConversationView } from "../features/voice/VoiceConversationView";
import { ProjectChatLink } from "../features/projects/ProjectChatLink";
import { useGithub } from "../features/github/useGithub";
import { projectRequestFor } from "../features/projects/projectIntent.js";
import { runProjectAction, type ProjectAction } from "../features/projects/projectsService";
import { useProjects } from "../features/projects/useProjects";
import { appendWebSources } from "../features/web-search/webSearch.js";
import {
  cancelOllamaChat,
  listOllamaModels,
  normalizeOllamaError,
  streamOllamaChat,
} from "../services/ollamaService";

import { WorkspaceDashboard, type ModelStatus, type ServiceStatus } from "./WorkspaceDashboard";
import type { DashboardTab } from "./dashboardTabs.js";
import { useWorkspaceLayout } from "./useWorkspaceLayout";
import "./App.css";
import "../features/projects/ProjectsPage.css";
import "../features/github/Github.css";

const ProjectsPage = lazy(() => import("../features/projects/ProjectsPage"));

type Message = StoredMessage;
type Conversation = StoredConversation;
type ChatStoreStatus = "checking" | "ready" | "failed";
type RenameDialogState = { conversationId: string; value: string };
type LocalChoice = {
  intent: LocalIntent;
  entries: LocalEntry[];
  list?: LocalList;
  projectOptions?: { action: ProjectAction; byPath: Record<string, number> };
};

const ollamaBaseUrl = (import.meta.env.VITE_OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(
  /\/+$/,
  "",
);
const defaultModel = import.meta.env.VITE_OLLAMA_MODEL || "qwen3.5:4b";

const starter: Conversation = {
  id: "welcome",
  title: "Nova conversa",
  updatedAt: Date.now(),
  messages: [],
};

function loadConversations(): Conversation[] {
  try {
    const saved = localStorage.getItem("jarvis.conversations");
    return restoreConversations(saved, [starter]);
  } catch {
    return [starter];
  }
}

function App() {
  const {
    appShellRef,
    layoutStyle,
    layoutWidths,
    layoutLimits,
    startResize,
    resizeFromPointer,
    resizeFromKeyboard,
    endResize,
  } = useWorkspaceLayout();
  const [conversations, setConversations] = useState<Conversation[]>(loadConversations);
  const [chatStoreStatus, setChatStoreStatus] = useState<ChatStoreStatus>("checking");
  const [chatStoreError, setChatStoreError] = useState("");
  const [chatStoreWarning, setChatStoreWarning] = useState("");
  const [activeId, setActiveId] = useState(conversations[0]?.id ?? starter.id);
  const [draftsByConversation, setDraftsByConversation] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [renameDialog, setRenameDialog] = useState<RenameDialogState | null>(null);
  const [conversationMenu, setConversationMenu] = useState<ConversationMenuState | null>(null);
  const [deleteDialogId, setDeleteDialogId] = useState<string | null>(null);
  const [conversationNotice, setConversationNotice] = useState("");
  const [sidebarPreferences, setSidebarPreferences] = useState<SidebarPreferences>(() => {
    try {
      return restoreSidebarPreferences(localStorage.getItem(SIDEBAR_PREFERENCES_KEY));
    } catch {
      return restoreSidebarPreferences(null);
    }
  });
  const [panel, setPanel] = useState<DashboardTab>("system");
  const [view, setView] = useState<"chat" | "projects">("chat");
  const [textVoiceFor, setTextVoiceFor] = useState<string | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const projects = useProjects(chatStoreStatus !== "checking");
  const github = useGithub();
  const [serviceStatus, setServiceStatus] = useState<ServiceStatus>("checking");
  const [modelStatus, setModelStatus] = useState<ModelStatus>("checking");
  const [model, setModel] = useState(defaultModel);
  const [keepAlive, setKeepAlive] = useState(() => {
    const saved = localStorage.getItem("jarvis.ollama.keepAlive");
    return saved && ["0", "5m", "10m"].includes(saved) ? saved : "5m";
  });
  const modelRef = useRef(model);
  const [activeRequests, setActiveRequests] = useState<Record<string, string>>({});
  const [streamingByConversation, setStreamingByConversation] = useState<
    Record<string, StreamState>
  >({});
  const [localChoices, setLocalChoices] = useState<Record<string, LocalChoice>>({});
  const [browserChoices, setBrowserChoices] = useState<Record<string, BrowserChoice>>({});
  const customCommands = useCustomCommands();
  const restoring =
    chatStoreStatus === "checking" || projects.status === "loading" || customCommands.loading;
  const [commandChoice, setCommandChoice] = useState<
    (CommandChoice & { conversationId: string }) | null
  >(null);
  const [localOutputs, setLocalOutputs] = useState<Record<string, LocalOutput>>({});
  const [errorsByConversation, setErrorsByConversation] = useState<Record<string, string>>({});
  const [copyFeedbackByKey, setCopyFeedbackByKey] = useState<Record<string, CopyFeedback>>({});
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [statusError, setStatusError] = useState("");
  const activeRequestsRef = useRef(new Map<string, string>());
  const actionRequests = useRef(new Map<string, string>());
  const requestTextRef = useRef(new Map<string, string>());
  const firstContentVisibleRef = useRef(new Map<string, number>());
  const preserveLegacyCopyRef = useRef(false);
  const statusCheckRef = useRef(0);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const voiceTitle = useRef<HTMLHeadingElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const focusNewConversationRef = useRef(false);
  const messageListRef = useRef<HTMLDivElement>(null);
  const scrollPositionsRef = useRef(
    new Map<string, { scrollTop: number; followBottom: boolean }>(),
  );
  const copyFeedbackTimersRef = useRef(new Map<string, number>());
  const active =
    conversations.find((conversation) => conversation.id === activeId) ??
    conversations[0] ??
    starter;
  const activeProject = projects.projects.find((project) => project.id === projects.links[active.id]);
  const selectedProject = projects.projects.find((project) => project.id === selectedProjectId);
  const workspaceTitle = view === "projects"
    ? "Projetos"
    : active.messages.length ? (active.title ?? "Conversa sem título") : "Nova conversa";
  const draft = getConversationDraft(draftsByConversation, active.id);
  const dictatedDrafts = useRef(new Set<string>());
  const dictatedQuestions = useRef(new Set<string>());
  const openedResult = useRef(new Map<string, { entry: LocalEntry; afterMessageId?: string }>());
  const pendingLocalMessage = [...active.messages]
    .reverse()
    .find((message) => message.id && localChoices[message.id]);
  const pendingBrowserChoice =
    browserChoices[active.id]?.messageId === active.messages[active.messages.length - 1]?.id
      ? browserChoices[active.id]
      : undefined;
  const pendingCustomChoice =
    commandChoice?.conversationId === active.id &&
      commandChoice.messageId === active.messages[active.messages.length - 1]?.id
      ? commandChoice
      : null;
  const draftCommand =
    matchCustomCommand(draft, customCommands.list, dictatedDrafts.current.has(active.id)) ||
    (pendingCustomChoice && commandDecision(draft, pendingCustomChoice.commands.length));
  const draftProjectIntent = projectRequestFor(draft, projects.projects, activeProject?.id);
  const draftBrowserIntent = draftProjectIntent ? null : browserRequestFor(draft);
  const draftSendsWebQuery =
    !draftCommand &&
    !draftProjectIntent &&
    !draftBrowserIntent &&
    !localRequestFor(draft) &&
    Boolean(planChatRequest(draft, active.messages).webQuery);
  const acceptDictation = useCallback((id: string, text: string) => {
    dictatedDrafts.current.add(id);
    setDraftsByConversation((drafts) => {
      const previous = getConversationDraft(drafts, id);
      const separator = previous && !previous.endsWith("\n") ? "\n" : "";
      return setConversationDraft(drafts, id, previous + separator + text);
    });
    textarea.current?.focus({ preventScroll: true });
  }, []);
  const voice = useLocalVoice(active.id, acceptDictation);
  const wake = useWakeWord();
  const voiceStage = voice.state.stage;
  const voiceBusy = voiceStage !== "idle" && voiceStage !== "error";
  const renameValidation = renameDialog ? validateConversationTitle(renameDialog.value) : null;
  const activeRequestId = activeRequests[active.id];
  const activeStream = streamingByConversation[active.id];
  const voiceConversation = useVoiceConversation({
    conversationId: active.id,
    restoring,
    sending: Boolean(activeRequestId),
    voice,
    wake,
    onDraft: (id, text) =>
      acceptDictation(conversations.some((item) => item.id === id) ? id : active.id, text),
    onRequest: (request) => {
      if (
        active.id !== request.conversationId ||
        restoring ||
        activeRequestsRef.current.has(active.id)
      )
        return false;
      void sendMessage(undefined, undefined, undefined, request);
      return true;
    },
    onCancel: (id, requestId) => cancelGeneration(id, requestId),
  });
  const showVoiceView = view === "chat" && voiceConversation.mode === "conversation" &&
    textVoiceFor !== active.id;
  const previousCenter = useRef({ view, showVoiceView, id: active.id });

  useLayoutEffect(() => {
    const previous = previousCenter.current;
    previousCenter.current = { view, showVoiceView, id: active.id };
    if (previous.view === "chat" && view === "chat" && previous.id === active.id &&
      previous.showVoiceView !== showVoiceView) {
      (showVoiceView ? voiceTitle.current : textarea.current)?.focus({ preventScroll: true });
    }
  }, [view, showVoiceView, active.id]);

  useLayoutEffect(() => {
    if (textVoiceFor && (textVoiceFor !== active.id || voiceConversation.mode === "dictation"))
      setTextVoiceFor(null);
  }, [active.id, textVoiceFor, voiceConversation.mode]);
  const syncScrollPosition = useCallback(
    (conversationId: string, list: HTMLDivElement) => {
      const position = captureScrollPosition(list);
      scrollPositionsRef.current.set(conversationId, position);
      if (conversationId === activeId) setShowJumpToLatest(!position.followBottom);
    },
    [activeId],
  );
  const overallStatusLabel =
    serviceStatus === "checking" || (serviceStatus === "available" && modelStatus === "checking")
      ? "Verificando"
      : serviceStatus === "unavailable"
        ? "Serviço indisponível"
        : modelStatus === "missing"
          ? "Modelo ausente"
          : modelStatus === "ready"
            ? "Pronto"
            : "Modelo desconhecido";
  const statusClass =
    serviceStatus === "checking" || modelStatus === "checking"
      ? "checking"
      : serviceStatus === "unavailable"
        ? "offline"
        : modelStatus === "missing"
          ? "missing"
          : modelStatus === "ready"
            ? "ready"
            : "unknown";

  useEffect(() => {
    let mounted = true;
    let legacyJson: string | null = null;
    try {
      legacyJson = localStorage.getItem("jarvis.conversations");
    } catch {
      /* SQLite remains the source of truth if browser storage is unavailable. */
    }
    void initializeChatStore(legacyJson)
      .then((result) => {
        if (!mounted) return;
        if (result.importStatus === "invalid" && result.conversations.length === 0) {
          preserveLegacyCopyRef.current = true;
          setChatStoreWarning(
            `Histórico antigo mantido no navegador; importação ignorada: ${result.warning ?? "formato inválido"}.`,
          );
        } else {
          setConversations(result.conversations.length ? result.conversations : [starter]);
          setActiveId((currentId) =>
            result.conversations.some((conversation) => conversation.id === currentId)
              ? currentId
              : (result.conversations[0]?.id ?? starter.id),
          );
          if (result.importStatus === "invalid") {
            preserveLegacyCopyRef.current = true;
            setChatStoreWarning(
              `Histórico do banco carregado; cópia antiga mantida sem alteração: ${result.warning ?? "formato inválido"}.`,
            );
          }
        }
        setChatStoreStatus("ready");
      })
      .catch((error) => {
        if (!mounted) return;
        setChatStoreStatus("failed");
        setChatStoreError(error instanceof Error ? error.message : String(error));
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (chatStoreStatus === "checking") return;
    if (chatStoreStatus === "failed") {
      try {
        localStorage.setItem("jarvis.conversations", JSON.stringify(conversations));
      } catch {
        setChatStoreWarning(
          "O histórico SQLite está indisponível e o armazenamento local do navegador não pôde ser atualizado.",
        );
      }
      return;
    }
    void persistChatStore(conversations)
      .then(() => {
        setChatStoreError("");
        if (!preserveLegacyCopyRef.current) {
          try {
            localStorage.setItem("jarvis.conversations", JSON.stringify(conversations));
          } catch {
            setChatStoreWarning(
              "O banco SQLite foi atualizado, mas a cópia de compatibilidade do navegador não pôde ser atualizada.",
            );
          }
        }
      })
      .catch((error) => {
        setChatStoreError(error instanceof Error ? error.message : String(error));
      });
  }, [conversations, chatStoreStatus]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_PREFERENCES_KEY, JSON.stringify(sidebarPreferences));
    } catch {
      setConversationNotice(
        "Não foi possível salvar as preferências da barra lateral neste dispositivo.",
      );
    }
  }, [sidebarPreferences]);

  useEffect(() => {
    localStorage.setItem("jarvis.ollama.keepAlive", keepAlive);
  }, [keepAlive]);

  useEffect(
    () => () => {
      for (const timer of copyFeedbackTimersRef.current.values()) window.clearTimeout(timer);
      copyFeedbackTimersRef.current.clear();
    },
    [],
  );

  useLayoutEffect(() => {
    if (view !== "chat") return;
    const list = messageListRef.current;
    if (!list) return;
    list.scrollTop = restoreScrollTop(list, scrollPositionsRef.current.get(active.id));
    syncScrollPosition(active.id, list);
  }, [view, showVoiceView, activeId, active.messages.length, activeStream?.content, syncScrollPosition]);

  useLayoutEffect(() => {
    if (!focusNewConversationRef.current) return;
    focusNewConversationRef.current = false;
    (showVoiceView ? voiceTitle.current : textarea.current)?.focus({ preventScroll: true });
  }, [activeId, showVoiceView]);

  const dismissConversationMenu = useCallback(
    (restoreFocus: boolean) => {
      if (restoreFocus) conversationMenu?.anchor.focus({ preventScroll: true });
      setConversationMenu(null);
    },
    [conversationMenu],
  );

  useEffect(() => {
    const list = messageListRef.current;
    if (view !== "chat" || !list || !active.messages.length || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (!list.clientHeight) return;
      list.scrollTop = restoreScrollTop(list, scrollPositionsRef.current.get(active.id));
      syncScrollPosition(active.id, list);
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [view, showVoiceView, active.id, active.messages.length > 0, syncScrollPosition]);

  const rememberMessageScroll = () => {
    const list = messageListRef.current;
    if (view === "chat" && list?.clientHeight) syncScrollPosition(active.id, list);
  };

  const jumpToLatest = () => {
    const list = messageListRef.current;
    if (!list) return;
    list.scrollTop = list.scrollHeight;
    syncScrollPosition(active.id, list);
    list.focus({ preventScroll: true });
  };

  const resizeComposerTextarea = useCallback(() => {
    const field = textarea.current;
    if (!field) return;
    const computed = window.getComputedStyle(field);
    const fontSize = Number.parseFloat(computed.fontSize) || 12;
    const lineHeight = Number.parseFloat(computed.lineHeight) || fontSize * 1.55;
    const paddingTop = Number.parseFloat(computed.paddingTop) || 0;
    const paddingBottom = Number.parseFloat(computed.paddingBottom) || 0;
    field.style.height = "auto";
    const size = calculateComposerSize(field.scrollHeight, lineHeight, paddingTop, paddingBottom);
    field.style.maxHeight = `${size.maxHeight}px`;
    field.style.height = `${size.height}px`;
    field.style.overflowY = size.overflowY;
  }, []);

  useLayoutEffect(() => {
    if (view === "chat") resizeComposerTextarea();
  }, [draft, view, showVoiceView, resizeComposerTextarea]);

  useEffect(() => {
    const field = textarea.current;
    if (!field || typeof ResizeObserver === "undefined") return;
    let observedWidth = field.clientWidth;
    const observer = new ResizeObserver(() => {
      if (field.clientWidth === observedWidth) return;
      observedWidth = field.clientWidth;
      resizeComposerTextarea();
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, [view, showVoiceView, resizeComposerTextarea]);

  useLayoutEffect(() => {
    if (view !== "chat" || !messageListRef.current) return;
    for (const [conversationId, stream] of Object.entries(streamingByConversation)) {
      if (conversationId !== activeId) continue;
      if (!stream.content || stream.firstContentMs != null) continue;
      const firstContentMs = Math.round(performance.now() - stream.startedAt);
      firstContentVisibleRef.current.set(stream.requestId, firstContentMs);
      setStreamingByConversation((items) => {
        const current = items[conversationId];
        if (!current || current.requestId !== stream.requestId || current.firstContentMs != null)
          return items;
        return { ...items, [conversationId]: { ...current, firstContentMs } };
      });
    }
  }, [view, showVoiceView, activeId, streamingByConversation]);

  const checkOllama = useCallback(async () => {
    const checkId = ++statusCheckRef.current;
    const selectedModel = model;
    setServiceStatus("checking");
    setModelStatus("checking");
    setStatusError("");
    try {
      const models = await listOllamaModels(ollamaBaseUrl);
      if (checkId !== statusCheckRef.current) return;
      setServiceStatus("available");
      setModelStatus(isModelInstalled(models, selectedModel) ? "ready" : "missing");
    } catch (error) {
      if (checkId !== statusCheckRef.current) return;
      const result = normalizeOllamaError(error);
      const serviceReachable = !["connection", "timeout", "configuration"].includes(result.kind);
      setServiceStatus(serviceReachable ? "available" : "unavailable");
      setModelStatus("unknown");
      setStatusError(result.message);
    }
  }, [model]);

  useEffect(() => {
    let alive = true;
    const check = async () => {
      if (!alive) return;
      await checkOllama();
    };
    void check();
    const timer = window.setInterval(check, 15000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [checkOllama]);

  const newConversation = useCallback(() => {
    if (chatStoreStatus === "checking") return;
    const conversation = { ...starter, id: crypto.randomUUID(), updatedAt: Date.now() };
    setView("chat");
    focusNewConversationRef.current = true;
    setConversations((items) => [conversation, ...items]);
    setSidebarPreferences((prefs) => ({
      ...prefs,
      manualOrder: [conversation.id, ...prefs.manualOrder.filter((id) => id !== conversation.id)],
    }));
    setActiveId(conversation.id);
  }, [chatStoreStatus]);

  function showProjects(id: number | null = null) {
    setSelectedProjectId(id);
    setView("projects");
  }

  function showConversation(id: string) {
    setActiveId(id);
    setView("chat");
  }

  const setSidebarPreference = <K extends keyof SidebarPreferences>(
    key: K,
    value: SidebarPreferences[K],
  ) => {
    setSidebarPreferences((current) => ({ ...current, [key]: value }));
  };

  const setSidebarSorting = (sorting: SidebarSorting) => {
    setSidebarPreferences((current) => ({
      ...current,
      sorting,
      manualOrder:
        sorting === "manual"
          ? [
            ...orderConversations(conversations, "updated", current.manualOrder).map(
              (conversation) => conversation.id,
            ),
          ]
          : current.manualOrder,
    }));
  };

  const reorderSidebarConversation = (
    conversationId: string,
    sectionItems: Conversation[],
    direction: -1 | 1,
  ) => {
    const sectionIds = sectionItems.map((conversation) => conversation.id);
    setSidebarPreferences((current) => ({
      ...current,
      manualOrder: moveWithinSection(current.manualOrder, sectionIds, conversationId, direction),
    }));
  };

  const dropSidebarConversation = (
    sourceId: string,
    targetId: string,
    sectionItems: Conversation[],
  ) => {
    const sectionIds = sectionItems.map((conversation) => conversation.id);
    setSidebarPreferences((current) => ({
      ...current,
      manualOrder: dropWithinSection(current.manualOrder, sectionIds, sourceId, targetId),
    }));
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLocaleLowerCase("en-US");
      const localShortcutChord =
        event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        !event.shiftKey &&
        (key === "k" || key === "f");
      if (!localShortcutChord) return;
      const overlayOpen = Boolean(
        document.querySelector(
          'dialog[open], [role="dialog"]:not([hidden]), [role="menu"]:not([hidden]), [aria-modal="true"]',
        ),
      );
      const action = getConversationShortcut(event, overlayOpen);
      // Ctrl+F must never reach the WebView's built-in page finder, including repeats.
      if (key === "f" && !event.isComposing && !event.defaultPrevented) event.preventDefault();
      if (!action) {
        if (event.repeat) event.stopPropagation();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (action === "new_conversation") newConversation();
      else searchInput.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [newConversation]);

  const startRenameConversation = (conversation: Conversation) => {
    setRenameDialog({ conversationId: conversation.id, value: conversation.title ?? "" });
  };

  const restoreConversationFocus = (id: string, fallback = searchInput.current) => {
    requestAnimationFrame(() => {
      const trigger = document.querySelector<HTMLButtonElement>(
        `[data-conversation-menu-trigger="${CSS.escape(id)}"]`,
      );
      (trigger ?? fallback)?.focus({ preventScroll: true });
    });
  };

  const closeRenameDialog = () => {
    if (renameDialog) restoreConversationFocus(renameDialog.conversationId);
    setRenameDialog(null);
  };

  const closeDeleteDialog = () => {
    if (deleteDialogId) restoreConversationFocus(deleteDialogId);
    setDeleteDialogId(null);
  };

  const saveConversationTitle = (event: FormEvent) => {
    event.preventDefault();
    if (!renameDialog) return;
    const validation = validateConversationTitle(renameDialog.value);
    if (!validation.valid) return;
    const updatedAt = Date.now();
    setConversations((items) =>
      renameConversationTitle(items, renameDialog.conversationId, validation.value, updatedAt),
    );
    closeRenameDialog();
  };

  const updateFlags = (
    conversation: Conversation,
    changes: { pinned?: boolean; archived?: boolean },
  ) => {
    setConversations((items) => updateConversationFlags(items, conversation.id, changes));
    if (changes.pinned)
      setSidebarPreferences((current) => ({
        ...current,
        manualOrder: [
          conversation.id,
          ...current.manualOrder.filter((id) => id !== conversation.id),
        ],
      }));
    setConversationMenu(null);
    restoreConversationFocus(conversation.id);
    if (changes.archived && conversation.id === activeId) {
      const next = conversations.find((item) => item.id !== conversation.id && !item.archived);
      if (next) setActiveId(next.id);
      else newConversation();
    }
  };

  const confirmDeleteConversation = () => {
    if (!deleteDialogId) return;
    const id = deleteDialogId;
    dictatedDrafts.current.delete(id);
    openedResult.current.delete(id);
    const messages = conversations.find((item) => item.id === id)?.messages ?? [];
    for (const message of messages) {
      if (message.id) dictatedQuestions.current.delete(message.id);
    }
    const removeLocalMessages = <T,>(items: Record<string, T>) => {
      const next = { ...items };
      for (const message of messages) if (message.id) delete next[message.id];
      return next;
    };
    setBrowserChoices((items) => {
      const next = { ...items };
      delete next[id];
      return next;
    });
    setLocalOutputs(removeLocalMessages);
    setLocalChoices(removeLocalMessages);
    const next = conversations.find((item) => item.id !== id && !item.archived);
    setConversations((items) => removeConversation(items, id));
    if (activeId === id) {
      if (next) setActiveId(next.id);
      else newConversation();
    }
    if (activeId !== id || next) restoreConversationFocus(id);
    setDeleteDialogId(null);
  };

  const shareConversation = async (conversation: Conversation, mode: "copy" | "export") => {
    setConversationMenu(null);
    restoreConversationFocus(conversation.id);
    const markdown = exportConversationMarkdown(conversation);
    try {
      if (mode === "copy") {
        await copyResponseText(markdown);
        setConversationNotice("Conversa copiada para a área de transferência.");
      } else {
        const safeName = sanitizeExportFilename(conversation.title);
        const saved = await exportMarkdownFile(`${safeName || "conversa"}.md`, markdown);
        setConversationNotice(saved ? "Conversa exportada em Markdown." : "Exportação cancelada.");
      }
    } catch {
      setConversationNotice(
        mode === "copy"
          ? "Não foi possível copiar a conversa."
          : "Não foi possível exportar a conversa.",
      );
    }
  };

  const updateActiveDraft = (value: string) => {
    if (!value.trim()) dictatedDrafts.current.delete(active.id);
    setDraftsByConversation((drafts) => setConversationDraft(drafts, active.id, value));
  };

  const copyResponse = async (key: string, content: string) => {
    const previousTimer = copyFeedbackTimersRef.current.get(key);
    if (previousTimer != null) window.clearTimeout(previousTimer);
    setCopyFeedbackByKey((items) => ({ ...items, [key]: { label: "Copiando…", failed: false } }));
    let feedback: CopyFeedback;
    try {
      await copyResponseText(content);
      feedback = { label: "Copiado!", failed: false };
    } catch {
      feedback = { label: "Falha ao copiar", failed: true };
    }
    setCopyFeedbackByKey((items) => ({ ...items, [key]: feedback }));
    const timer = window.setTimeout(() => {
      copyFeedbackTimersRef.current.delete(key);
      setCopyFeedbackByKey((items) => {
        const next = { ...items };
        delete next[key];
        return next;
      });
    }, 2_000);
    copyFeedbackTimersRef.current.set(key, timer);
  };

  const setRequestState = (conversationId: string, requestId: string | null) => {
    if (requestId) activeRequestsRef.current.set(conversationId, requestId);
    else activeRequestsRef.current.delete(conversationId);
    setActiveRequests((current) => {
      const next = { ...current };
      if (requestId) next[conversationId] = requestId;
      else delete next[conversationId];
      return next;
    });
  };

  const openResultPath = async (conversation: Conversation, entry: LocalEntry) => {
    const conversationId = conversation.id;
    const showError = (message: string) =>
      setErrorsByConversation((items) => ({ ...items, [conversationId]: message }));
    try {
      const result = await executeLocalTool(
        { action: "open_item", targetKind: entry.kind },
        entry.path,
      );
      if (result.status !== "success") showError(result.message);
      else
        openedResult.current.set(conversationId, {
          entry,
          afterMessageId: conversation.messages[conversation.messages.length - 1]?.id,
        });
    } catch (error) {
      showError(
        typeof error === "string"
          ? error
          : error instanceof Error
            ? error.message
            : "Falha ao executar a ferramenta local.",
      );
    }
  };

  const sendMessage = async (
    event?: FormEvent,
    retryMessageId?: string,
    localSelection?: { messageId: string; path: string },
    spoken?: SpokenRequest,
    browserSelection?: { messageId: string; index: number },
    commandSelection?: { messageId: string; index: number | null },
  ) => {
    const startedAt = performance.now();
    event?.preventDefault();
    if (restoring) return;
    const conversation = active;
    if (activeRequestsRef.current.has(conversation.id)) return;
    const retrying = retryMessageId
      ? conversation.messages.find(
        (message) =>
          message.id === retryMessageId &&
          message.role === "user" &&
          message.delivery === "failed",
      )
      : undefined;
    if (retryMessageId && !retrying) return;
    if (browserSelection && browserSelection.messageId !== pendingBrowserChoice?.messageId) return;
    if (commandSelection && commandSelection.messageId !== pendingCustomChoice?.messageId) return;
    const content =
      browserSelection || commandSelection
        ? ""
        : (spoken?.content ?? localSelection?.path ?? retrying?.content ?? draft);
    const choiceId = localSelection?.messageId ?? pendingLocalMessage?.id;
    const choice = choiceId ? localChoices[choiceId] : undefined;
    const projectChoiceIndex =
      !retrying && !localSelection && choice?.projectOptions &&
        choiceId === conversation.messages[conversation.messages.length - 1]?.id
        ? browserChoiceFor(content, choice.entries.length, false)
        : null;
    const typedProjectPath =
      projectChoiceIndex === null ? undefined : choice?.entries[projectChoiceIndex]?.path;
    const optionIndex =
      browserSelection?.index ??
      (!retrying && !localSelection && !commandSelection && pendingBrowserChoice
        ? browserChoiceFor(content, pendingBrowserChoice.options.length)
        : null);
    const browserOption =
      optionIndex === null ? undefined : pendingBrowserChoice?.options[optionIndex];
    if (browserSelection && !browserOption) return;
    if (!content.trim() && !browserOption && !commandSelection) return;
    const selectedBrowserTarget = browserOption?.target ?? retrying?.selectedBrowserTarget;
    let customRequest: CommandRoute | null = null;
    let confirmedCommand: CustomCommand | undefined;
    if (
      !localSelection &&
      !browserSelection &&
      !selectedBrowserTarget &&
      retrying?.model !== BROWSER_TOOL_MODEL
    ) {
      const decision =
        pendingCustomChoice && !retrying
          ? commandSelection
            ? commandSelection.index === null
              ? { kind: "cancel" as const }
              : { kind: "select" as const, index: commandSelection.index }
            : commandDecision(content, pendingCustomChoice.commands.length)
          : null;
      if (pendingCustomChoice && decision) {
        if (decision.kind === "cancel") {
          customRequest = { kind: "notice", message: "Comando cancelado." };
        } else if (decision.kind === "choose") {
          customRequest = {
            kind: "offer",
            commands: pendingCustomChoice.commands,
            uncertain: false,
          };
        } else {
          confirmedCommand = pendingCustomChoice.commands[decision.index];
          if (!confirmedCommand) return;
          customRequest = { kind: "run", command: confirmedCommand, confirmed: true };
        }
      } else {
        const fromVoice =
          Boolean(spoken) ||
          dictatedDrafts.current.has(conversation.id) ||
          Boolean(retrying?.id && dictatedQuestions.current.has(retrying.id));
        customRequest = matchCustomCommand(content, customCommands.list, fromVoice);
        if (!customRequest && retrying?.model === COMMAND_TOOL_MODEL) {
          customRequest = {
            kind: "notice",
            message: "Repita a frase de ativação para selecionar novamente o comando.",
          };
        }
      }
    }
    const projectRoute =
      localSelection || typedProjectPath || customRequest || selectedBrowserTarget
        ? null
        : projectRequestFor(content, projects.projects, activeProject?.id);
    const browserRequest =
      localSelection || typedProjectPath || projectRoute || customRequest
        ? null
        : (selectedBrowserTarget ??
          browserRequestFor(content) ??
          (retrying?.model === BROWSER_TOOL_MODEL
            ? {
              kind: "clarify" as const,
              message: "Informe novamente o que você quer abrir ou pesquisar.",
            }
            : null));
    const storedContent = commandSelection
      ? confirmedCommand
        ? `Confirmar ${confirmedCommand.name}`
        : "Cancelar comando"
      : browserSelection && browserOption
        ? browserOption.title
        : content;
    const prompt = content.trim();
    const parsed =
      browserRequest || customRequest || projectRoute ? null : localRequestFor(prompt, choice?.intent);
    const choicePath =
      localSelection?.path ??
      typedProjectPath ??
      (parsed?.intent === choice?.intent ? parsed?.selectedPath : undefined);
    const chosen = choicePath
      ? choice?.entries.find((entry) => entry.path === choicePath)
      : undefined;
    if (localSelection && (!choice || !chosen)) return;
    const localRequest: ReturnType<typeof localRequestFor> =
      (localSelection || typedProjectPath) && choice
        ? { intent: choice.intent, selectedPath: choicePath, reference: undefined }
        : projectRoute
          ? {
            intent: { action: projectRoute.action === "open_code" ? "open_project" : "read_file" },
            selectedPath: undefined,
            reference: undefined,
          }
          : parsed;
    const localIntent = localRequest?.intent;
    const readAnswer =
      Boolean(spoken) ||
      (retrying
        ? Boolean(retrying.id && dictatedQuestions.current.has(retrying.id))
        : !localSelection &&
        !browserSelection &&
        !commandSelection &&
        dictatedDrafts.current.delete(conversation.id));
    if (activeId !== conversation.id) setActiveId(conversation.id);
    setView("chat");

    const requestContext = createRequestContext(
      conversation.id,
      spoken?.requestId ?? crypto.randomUUID(),
      model,
    );
    const { conversationId, requestId, model: requestedModel } = requestContext;
    const history = retrying
      ? conversation.messages.slice(0, conversation.messages.indexOf(retrying))
      : conversation.messages;
    const plan =
      localIntent || browserRequest || customRequest ? null : planChatRequest(prompt, history);
    const toolModel = customRequest
      ? COMMAND_TOOL_MODEL
      : browserRequest
        ? BROWSER_TOOL_MODEL
        : localIntent
          ? LOCAL_TOOL_MODEL
          : requestedModel;
    const isCurrent = () => isCurrentRequest(activeRequestsRef.current, conversationId, requestId);
    const now = Date.now();
    const chatDiagnostics = diagnosticsEnabled("jarvis.chat.metrics");
    const routeMs = performance.now() - startedAt;
    if (readAnswer)
      voice.startReply(conversationId, requestId, spoken?.sessionId, spoken?.onPlaying);
    scrollPositionsRef.current.set(conversationId, { scrollTop: 0, followBottom: true });
    const userMessage: Message = {
      ...(retrying ?? {}),
      id: retrying?.id ?? crypto.randomUUID(),
      role: "user",
      content: storedContent,
      model: toolModel,
      createdAt: now,
      requestId,
      delivery: "pending",
      ...(selectedBrowserTarget && { selectedBrowserTarget }),
    };
    if (readAnswer) dictatedQuestions.current.add(userMessage.id!);
    let answer = "";

    if (!localIntent && !browserRequest && !customRequest) statusCheckRef.current += 1;
    if (browserRequest || customRequest) actionRequests.current.set(conversationId, requestId);
    if (pendingCustomChoice) setCommandChoice(null);
    setRequestState(conversationId, requestId);
    if (pendingBrowserChoice) {
      setBrowserChoices((items) => {
        const next = { ...items };
        delete next[conversationId];
        return next;
      });
    }
    const localStatus =
      localIntent &&
      {
        open_project: "Abrindo projeto",
        open_item: "Abrindo item",
        reveal_item: "Mostrando item na pasta",
        read_file: "Lendo arquivo",
        list_directory: "Listando arquivos",
        search: "Procurando arquivos",
        inspect_path: "Verificando caminho",
      }[localIntent.action];
    const phase =
      (customRequest && "Verificando comando") ||
      (browserRequest &&
        (browserRequest.kind === "youtube" ? "Buscando no YouTube" : "Preparando navegação")) ||
      localStatus ||
      (plan?.system
        ? "Consultando computador"
        : plan?.clock
          ? "Consultando relógio do sistema"
          : plan?.webQuery
            ? "Pesquisando fontes"
            : plan?.essay
              ? "Preparando redação"
              : "Preparando resposta");
    setStreamingByConversation((items) => ({
      ...items,
      [conversationId]: {
        phase,
        webSearch: Boolean(plan?.webQuery),
        requestId,
        content: "",
        model: toolModel,
        createdAt: now,
        startedAt,
        firstContentMs: null,
      },
    }));
    const setPhase = (phase?: string) => {
      if (!isCurrent()) return;
      setStreamingByConversation((items) => {
        const stream = items[conversationId];
        return stream?.requestId === requestId
          ? { ...items, [conversationId]: { ...stream, phase } }
          : items;
      });
    };
    setErrorsByConversation((items) => {
      const next = { ...items };
      delete next[conversationId];
      return next;
    });
    if (!retrying && !localSelection && !browserSelection && !commandSelection && !spoken)
      setDraftsByConversation((drafts) => setConversationDraft(drafts, conversationId, ""));
    setConversations((items) =>
      (items.length ? items : [conversation]).map((item) => {
        if (item.id !== conversationId) return item;
        const messages = retrying
          ? item.messages.map((message) => (message.id === retrying.id ? userMessage : message))
          : [...item.messages, userMessage];
        return {
          ...item,
          title: resolveConversationTitle(
            item.messages.length === 0 && item.title === "Nova conversa" ? undefined : item.title,
            item.messages,
            customRequest
              ? "Comandos personalizados"
              : browserRequest
                ? "Navegação no Firefox"
                : prompt,
          ),
          updatedAt: now,
          messages,
        };
      }),
    );

    try {
      if (browserRequest || customRequest) {
        const operation = customRequest
          ? runCustomRoute(customRequest, requestId, isCurrent)
          : runBrowserRequest(browserRequest!, requestId, isCurrent);
        const result: {
          message: string;
          options?: BrowserOption[];
          commands?: CustomCommand[];
          failed?: boolean;
        } | null = await operation.catch((error: unknown) => ({
          message: commandError(error),
          failed: true,
        }));
        if (!result || !isCurrent()) return;
        const assistantMessageId = crypto.randomUUID();
        const completedAt = Date.now();
        setConversations((items) => {
          const sent = updateMessage(items, conversationId, userMessage.id!, {
            delivery: result.failed ? "failed" : "sent",
          });
          return appendAssistantOnce(sent, conversationId, requestId, {
            id: assistantMessageId,
            role: "assistant",
            content: result.message,
            model: toolModel,
            createdAt: completedAt,
            requestId,
            delivery: "sent",
          }).map((item) =>
            item.id === conversationId ? { ...item, updatedAt: completedAt } : item,
          );
        });
        if (result.commands?.length) {
          setCommandChoice({
            conversationId,
            messageId: assistantMessageId,
            commands: result.commands,
          });
        }
        if (result.options?.length) {
          const options = result.options;
          setBrowserChoices((items) => ({
            ...items,
            [conversationId]: { messageId: assistantMessageId, options },
          }));
        }
        if (readAnswer) {
          if (!result.failed) dictatedQuestions.current.delete(userMessage.id!);
          spoken?.onFirstText();
          voice.finishReply(requestId, result.message);
        }
        return;
      }
      if (localRequest) {
        const { intent, reference } = localRequest;
        let { selectedPath } = localRequest;
        let result: LocalToolResult | null = null;
        let explanation = intent.clarification;
        let requestedIntent = intent;
        let listToCheck = choicePath ? choice?.list : undefined;
        let entryToOpen = chosen;
        let projectOptions: LocalChoice["projectOptions"];
        if (projectRoute?.choose) {
          const localProjects = projectRoute.projects.flatMap((project) =>
            project.path ? [{ id: project.id, name: project.name, path: project.path }] : [],
          );
          if (localProjects.length) {
            result = {
              action: intent.action,
              status: "ambiguous",
              message: projectRoute.message + (localProjects.length < projectRoute.projects.length
                ? " As opções abaixo têm uma pasta local vinculada." : ""),
              results: localProjects.map((project) => ({
                kind: "directory", path: project.path, label: project.name,
              })),
              path: null,
              content: null,
              truncated: false,
            };
            projectOptions = {
              action: projectRoute.action,
              byPath: Object.fromEntries(localProjects.map((project) => [project.path, project.id])),
            };
          } else explanation = projectRoute.projects.length
            ? "Os projetos encontrados estão sem pasta local vinculada."
            : projectRoute.message;
        }
        if (
          choicePath &&
          !chosen &&
          (intent.action === "open_item" || intent.action === "reveal_item")
        ) {
          explanation =
            "Esse caminho não está entre as opções. Escolha um dos resultados ou envie um novo pedido de abertura.";
        }
        if (reference) {
          const { list, recent: lastToolItem } = latestLocalContext(
            conversation.messages,
            localOutputs,
          );
          const lastOpened = openedResult.current.get(conversationId);
          const recent =
            lastOpened &&
              lastOpened.afterMessageId ===
              conversation.messages[conversation.messages.length - 1]?.id
              ? lastOpened.entry
              : lastToolItem;
          const resolved = resolveLocalReference(reference, intent.targetKind, list, recent);
          if ("message" in resolved) {
            if (reference.mode === "name" && !list?.truncated)
              requestedIntent = { ...intent, fileName: reference.name };
            else explanation = resolved.message;
          } else {
            listToCheck = "entry" in resolved && resolved.entry === recent ? undefined : list;
            if ("entry" in resolved) {
              entryToOpen = resolved.entry;
              selectedPath = resolved.entry.path;
            } else {
              result = {
                action: intent.action,
                status: "ambiguous",
                message: "Mais de um item da lista corresponde ao pedido. Escolha um resultado.",
                results: resolved.choices,
                path: null,
                content: null,
                truncated: false,
              };
            }
          }
        }
        if (listToCheck && !explanation) {
          const refreshed = await executeLocalTool(listToCheck.intent, listToCheck.selectedPath);
          if (!isCurrentRequest(activeRequestsRef.current, conversationId, requestId)) return;
          if (!isSameLocalList(listToCheck, refreshed)) {
            explanation =
              "A última lista mudou ou não pôde ser verificada. Faça uma nova busca ou informe o caminho completo.";
            result = null;
          }
        }
        if (!explanation && !result) {
          const request =
            entryToOpen && (intent.action === "open_item" || intent.action === "reveal_item")
              ? { ...requestedIntent, targetKind: entryToOpen.kind }
              : requestedIntent;
          if (projectRoute) {
            result = await runProjectAction(projectRoute.projects[0].id, projectRoute.action);
          } else if (choice?.projectOptions && intent === choice.intent && selectedPath) {
            const id = choice.projectOptions.byPath[selectedPath];
            if (id === undefined || !projects.projects.some((project) => project.id === id && project.path === selectedPath)) {
              explanation = "O projeto ou o caminho mudou. Repita o pedido para obter as opções atuais.";
            } else result = await runProjectAction(id, choice.projectOptions.action);
          } else result = await executeLocalTool(request, selectedPath);
        }
        if (!isCurrentRequest(activeRequestsRef.current, conversationId, requestId)) return;
        const localAnswer = result ? localResultText(result) : explanation!;
        const assistantMessageId = crypto.randomUUID();
        const nowDone = Date.now();
        if (result) {
          const list =
            result.status === "success" &&
              (result.action === "list_directory" || result.action === "search")
              ? { entries: result.results, truncated: result.truncated, intent, selectedPath }
              : undefined;
          const recent =
            result.status === "success" && result.results.length === 1
              ? result.results[0]
              : undefined;
          const output = { result, list, recent };
          setLocalOutputs((items) => ({ ...items, [assistantMessageId]: output }));
        }
        setConversations((items) => {
          const sent = updateMessage(items, conversationId, userMessage.id!, { delivery: "sent" });
          return appendAssistantOnce(sent, conversationId, requestId, {
            id: assistantMessageId,
            role: "assistant",
            content: localAnswer,
            model: LOCAL_TOOL_MODEL,
            createdAt: nowDone,
            requestId,
            delivery: "sent",
          }).map((item) => (item.id === conversationId ? { ...item, updatedAt: nowDone } : item));
        });
        if (result)
          setLocalChoices((choices) => {
            const next = { ...choices };
            if (
              choiceId &&
              intent === choice?.intent &&
              (result.status === "success" || result.status === "ambiguous")
            )
              delete next[choiceId];
            if (result.status === "ambiguous")
              next[assistantMessageId] = { intent, entries: result.results, list: listToCheck, projectOptions };
            return next;
          });
        if (readAnswer) {
          dictatedQuestions.current.delete(userMessage.id!);
          spoken?.onFirstText();
          voice.finishReply(requestId, result?.message ?? localAnswer);
        }
        return;
      }
      if (!plan) return;
      const contextStartedAt = performance.now();
      let localMs: number | null = null;
      const prepared = await prepareChatRequest(prompt, history, plan, {
        dictated: readAnswer,
        getSnapshot: async () => {
          const start = performance.now();
          try {
            return await getSystemSnapshot(true, Boolean(plan.system?.cpu && plan.system.usage));
          } finally {
            localMs = performance.now() - start;
          }
        },
        isCurrent,
      });
      if (!prepared || !isCurrent()) return;
      const frontendContextMs = Math.round(performance.now() - contextStartedAt - (localMs ?? 0));
      setPhase(
        plan.research ? "Pesquisando fontes" : plan.essay ? "Preparando redação" : "Preparando resposta",
      );
      const request = streamOllamaChat(
        ollamaBaseUrl,
        requestedModel,
        prepared.messages,
        prepared.think,
        requestId,
        keepAlive,
        (fragment) => {
          if (!isCurrentRequest(activeRequestsRef.current, conversationId, requestId)) return;
          answer += fragment;
          requestTextRef.current.set(requestId, answer);
          spoken?.onFirstText();
          if (readAnswer) voice.appendReply(requestId, fragment);
          setStreamingByConversation((items) => {
            const previous = items[conversationId];
            if (previous?.requestId !== requestId) return items;
            return {
              ...items,
              [conversationId]: { ...previous, content: previous.content + fragment },
            };
          });
        },
        { research: plan.research, essay: plan.essay, onPhase: setPhase },
      );
      const completion = await request.completion;
      if (!isCurrentRequest(activeRequestsRef.current, conversationId, requestId)) return;
      const completedAt = performance.now();
      if (!answer && completion.content) {
        // Validated research and essays deliver their first displayable text at completion.
        setStreamingByConversation((items) => {
          const current = items[conversationId];
          return current?.requestId === requestId
            ? { ...items, [conversationId]: { ...current, content: completion.content } }
            : items;
        });
      }
      if (!firstContentVisibleRef.current.has(requestId)) {
        await new Promise<void>((resolve) => {
          // A hidden or occluded WebView can suspend animation frames.
          const frame = window.requestAnimationFrame(() => {
            window.clearTimeout(fallback);
            resolve();
          });
          const fallback = window.setTimeout(() => {
            window.cancelAnimationFrame(frame);
            resolve();
          }, 100);
        });
      }
      if (!isCurrentRequest(activeRequestsRef.current, conversationId, requestId)) return;
      statusCheckRef.current += 1;
      setServiceStatus("available");
      if (modelRef.current === requestedModel) setModelStatus("ready");
      const totalElapsedMs = Math.round(completedAt - startedAt);
      const firstContentMs = firstContentVisibleRef.current.get(requestId) ?? null;
      const ollamaTotalMs =
        completion.totalDuration == null ? null : completion.totalDuration / 1_000_000;
      const tokensPerSecond =
        completion.evalCount != null && completion.evalDuration && completion.evalDuration > 0
          ? (completion.evalCount * 1_000_000_000) / completion.evalDuration
          : null;
      if (chatDiagnostics) {
        const ms = (ns: number | null) => ns == null ? null : ns / 1_000_000;
        performance.mark("j.chat.completed", {
          detail: {
            requestId, routeMs, localMs, searchMs: completion.timings?.searchMs ?? null,
            contextMs: frontendContextMs + (completion.timings?.contextMs ?? 0),
            firstContentMs, totalElapsedMs, generationMs: completion.timings?.generationMs ?? null,
            loadMs: ms(completion.loadDuration), promptMs: ms(completion.promptEvalDuration),
            evalMs: ms(completion.evalDuration), inputTokens: completion.promptEvalCount,
            outputTokens: completion.evalCount, messages: prepared.messages.length,
            contextChars: prepared.messages.reduce((n, m) => n + m.content.length, 0),
            think: prepared.think ?? null, keepAlive,
          }
        });
      }
      setConversations((items) => {
        const sent = updateMessage(items, conversationId, userMessage.id!, { delivery: "sent" });
        return appendAssistantOnce(sent, conversationId, requestId, {
          id: crypto.randomUUID(),
          role: "assistant",
          content: appendWebSources(
            completion.content || answer,
            completion.sources,
            completion.notice ?? undefined,
          ),
          model: completion.model || requestedModel,
          createdAt: Date.now(),
          requestId,
          delivery: "sent",
          metrics: {
            firstContentMs,
            totalElapsedMs,
            ollamaTotalMs,
            tokensPerSecond,
            searchMs: completion.timings?.searchMs,
            contextMs: frontendContextMs + (completion.timings?.contextMs ?? 0),
            generationMs: completion.timings?.generationMs,
          },
        }).map((item) => (item.id === conversationId ? { ...item, updatedAt: Date.now() } : item));
      });
      firstContentVisibleRef.current.delete(requestId);
      if (readAnswer) {
        dictatedQuestions.current.delete(userMessage.id!);
        spoken?.onFirstText();
        const tail = completion.content?.startsWith(answer)
          ? completion.content.slice(answer.length)
          : "";
        voice.finishReply(requestId, tail);
      }
    } catch (error) {
      if (!isCurrentRequest(activeRequestsRef.current, conversationId, requestId)) return;
      if (readAnswer) voice.stopReply(requestId);
      const result = normalizeOllamaError(error);
      if (!localIntent && result.kind !== "web_search" && result.kind !== "essay") {
        statusCheckRef.current += 1;
        if (["connection", "timeout", "configuration"].includes(result.kind)) {
          setServiceStatus("unavailable");
          setModelStatus("unknown");
        } else {
          setServiceStatus("available");
          if (result.kind === "model_not_found" && modelRef.current === requestedModel)
            setModelStatus("missing");
        }
      }
      const partial = answer;
      const firstVisibleMs = firstContentVisibleRef.current.get(requestId) ?? null;
      const message =
        localIntent && typeof error !== "string" && !(error instanceof Error)
          ? "Falha ao executar a ferramenta local."
          : result.message;
      setErrorsByConversation((items) => ({ ...items, [conversationId]: message }));
      setConversations((items) => {
        let next = updateMessage(items, conversationId, userMessage.id!, { delivery: "failed" });
        if (partial) {
          next = appendAssistantOnce(next, conversationId, `${requestId}:partial`, {
            id: crypto.randomUUID(),
            role: "assistant",
            content: partial,
            model: requestedModel,
            createdAt: Date.now(),
            requestId: `${requestId}:partial`,
            delivery: "failed",
            metrics: {
              firstContentMs: firstVisibleMs,
              totalElapsedMs: null,
              ollamaTotalMs: null,
              tokensPerSecond: null,
            },
          });
        }
        return next;
      });
    } finally {
      requestTextRef.current.delete(requestId);
      if (actionRequests.current.get(conversationId) === requestId)
        actionRequests.current.delete(conversationId);
      if (isCurrentRequest(activeRequestsRef.current, conversationId, requestId)) {
        setRequestState(conversationId, null);
        setStreamingByConversation((items) => {
          const next = { ...items };
          delete next[conversationId];
          return next;
        });
        firstContentVisibleRef.current.delete(requestId);
      }
    }
  };

  const cancelGeneration = (conversationId: string, requestId: string) => {
    if (!isCurrentRequest(activeRequestsRef.current, conversationId, requestId)) return;
    voice.stopReply(requestId);
    const actionRequest = actionRequests.current.get(conversationId) === requestId;
    if (actionRequest) actionRequests.current.delete(conversationId);
    const stream = streamingByConversation[conversationId];
    const partial = requestTextRef.current.get(requestId) ?? stream?.content;
    requestTextRef.current.delete(requestId);
    void cancelOllamaChat(requestId).catch(() => undefined);
    setRequestState(conversationId, null);
    firstContentVisibleRef.current.delete(requestId);
    setStreamingByConversation((items) => {
      const next = { ...items };
      delete next[conversationId];
      return next;
    });
    setErrorsByConversation((items) => ({
      ...items,
      [conversationId]: actionRequest
        ? "Pedido interrompido. Uma ação já encaminhada pode aparecer no aplicativo de destino."
        : partial
          ? "Geração cancelada. O trecho parcial foi preservado como incompleto e não será enviado ao modelo."
          : "Geração cancelada antes do primeiro trecho de texto.",
    }));
    setConversations((items) => {
      let next = updateMessage(
        items,
        conversationId,
        items
          .find((item) => item.id === conversationId)
          ?.messages.find((message) => message.requestId === requestId && message.role === "user")
          ?.id ?? "",
        { delivery: "failed" },
      );
      if (partial) {
        next = appendAssistantOnce(next, conversationId, `${requestId}:partial`, {
          id: crypto.randomUUID(),
          role: "assistant",
          content: partial,
          model: stream?.model ?? modelRef.current,
          createdAt: Date.now(),
          requestId: `${requestId}:partial`,
          delivery: "failed",
          metrics: {
            firstContentMs: stream?.firstContentMs ?? null,
            totalElapsedMs: null,
            ollamaTotalMs: null,
            tokensPerSecond: null,
          },
        });
      }
      return next;
    });
  };

  useLayoutEffect(() => {
    setCommandChoice((current) => (current?.conversationId === active.id ? current : null));
    for (const [conversationId, requestId] of actionRequests.current) {
      if (conversationId !== active.id) cancelGeneration(conversationId, requestId);
    }
  }, [active.id]);

  return (
    <div className={`app-shell${showVoiceView ? " show-voice-view" : ""}`} ref={appShellRef} style={layoutStyle}>
      <ConversationSidebar
        conversations={conversations}
        activeId={activeId}
        view={view}
        projects={projects.projects}
        projectLinks={projects.links}
        isRestoring={chatStoreStatus === "checking"}
        search={search}
        searchInput={searchInput}
        sidebarPreferences={sidebarPreferences}
        conversationNotice={conversationNotice}
        conversationMenu={conversationMenu}
        onNewConversation={newConversation}
        onSearchChange={setSearch}
        onSelectConversation={showConversation}
        onShowChat={() => showConversation(active.id)}
        onShowProjects={() => showProjects()}
        onPanelChange={setPanel}
        onPreferenceChange={setSidebarPreference}
        onSortingChange={setSidebarSorting}
        onReorderConversation={reorderSidebarConversation}
        onDropConversation={dropSidebarConversation}
        onMenuChange={setConversationMenu}
        onDismissMenu={dismissConversationMenu}
        onRename={startRenameConversation}
        onUpdateFlags={updateFlags}
        onShare={shareConversation}
        onDelete={setDeleteDialogId}
      />

      <div
        className="resize-divider sidebar-divider"
        role="separator"
        aria-label="Redimensionar barra lateral esquerda"
        aria-orientation="vertical"
        aria-controls="left-rail main-area"
        aria-valuemin={layoutLimits.sidebar.min}
        aria-valuemax={layoutLimits.sidebar.max}
        aria-valuenow={layoutWidths.sidebarWidth}
        aria-valuetext={`${layoutWidths.sidebarWidth} pixels`}
        tabIndex={0}
        onPointerDown={(event) => startResize("sidebar", event)}
        onPointerMove={(event) => resizeFromPointer("sidebar", event)}
        onLostPointerCapture={endResize}
        onKeyDown={(event) => resizeFromKeyboard("sidebar", event)}
      />

      <main id="main-area" className="main-area">
        <header className="topbar">
          <div className="breadcrumbs">
            <span>Workspace</span>
            <Icon name="chevron" size={14} />
            <strong tabIndex={0} title={workspaceTitle} aria-label={workspaceTitle}>{workspaceTitle}</strong>
          </div>
          <div className="topbar-actions">
            <button
              type="button"
              className="model-chip"
              onClick={() => setPanel("ai")}
              title={model + " · " + overallStatusLabel}
              aria-label={"Configurar Ollama: " + overallStatusLabel}
            >
              <span
                className={`status-dot ${serviceStatus === "checking" ? "checking" : serviceStatus === "available" ? "online" : "offline"}`}
              />
              <span className="model-chip-name">{model}</span>
              <Icon name="settings" size={14} />
            </button>
          </div>
        </header>

        {view === "chat" && projects.status === "ready" && (
          <ProjectChatLink
            key={active.id}
            active={activeProject}
            projects={projects.projects}
            disabled={projects.saving || chatStoreStatus !== "ready" || !conversations.some((conversation) => conversation.id === active.id)}
            onLink={(id) => projects.link(active.id, id)}
            onOpen={showProjects}
          />
        )}
        {view === "projects" && (
          <Suspense fallback={<p className="projects-page" role="status">Carregando projetos…</p>}>
            <ProjectsPage
              catalog={projects}
              github={github}
              selected={selectedProject}
              conversations={conversations}
              onSelect={setSelectedProjectId}
              onOpenConversation={showConversation}
            />
          </Suspense>
        )}
        {showVoiceView && (
          <VoiceConversationView
            key={active.id}
            titleRef={voiceTitle}
            messages={active.messages}
            stream={activeStream?.requestId === activeRequestId ? activeStream : undefined}
            requestError={errorsByConversation[active.id]}
            onShowChat={() => setTextVoiceFor(active.id)}
            voice={voice}
            conversation={voiceConversation}
            wake={wake}
            restoring={restoring}
            sending={Boolean(activeRequestId)}
          />
        )}
        {view === "chat" && !showVoiceView && <section className={`chat-view ${active?.messages.length ? "has-messages" : ""}`}>
          {!active?.messages.length ? (
            <div className="welcome-wrap">
              <div className="welcome-mark">
                <Icon name="spark" size={32} />
              </div>
              <h1>
                Bom dia, Gabriel<span>.</span>
              </h1>
              <p className="welcome-subtitle">No que vamos trabalhar hoje?</p>
              <div className="suggestion-grid">
                <button
                  className="suggestion-card"
                  onClick={() => {
                    textarea.current?.focus();
                    updateActiveDraft("Como está o desempenho do meu computador?");
                  }}
                >
                  <span className="suggestion-icon violet">
                    <Icon name="cpu" />
                  </span>
                  <span>
                    <strong>Verificar meu sistema</strong>
                    <small>Acompanhe o desempenho do computador</small>
                  </span>
                  <Icon name="chevron" size={15} />
                </button>
                <button
                  className="suggestion-card"
                  onClick={() => {
                    textarea.current?.focus();
                    updateActiveDraft("Me ajude a planejar meu próximo projeto.");
                  }}
                >
                  <span className="suggestion-icon blue">
                    <Icon name="folder" />
                  </span>
                  <span>
                    <strong>Começar um projeto</strong>
                    <small>Organize ideias e próximos passos</small>
                  </span>
                  <Icon name="chevron" size={15} />
                </button>
                <button
                  className="suggestion-card"
                  onClick={() => {
                    textarea.current?.focus();
                    updateActiveDraft("Explique como posso usar modelos locais com Ollama.");
                  }}
                >
                  <span className="suggestion-icon amber">
                    <Icon name="spark" />
                  </span>
                  <span>
                    <strong>Explorar IA local</strong>
                    <small>Converse com seu modelo no Ollama</small>
                  </span>
                  <Icon name="chevron" size={15} />
                </button>
              </div>
            </div>
          ) : (
            <ChatMessages
              conversation={active}
              messageListRef={messageListRef}
              activeRequestId={activeRequestId}
              activeStream={activeStream}
              voiceBusy={voiceBusy || voiceConversation.active}
              copyFeedbackByKey={copyFeedbackByKey}
              localOutputs={localOutputs}
              browserChoice={pendingBrowserChoice}
              commandChoice={pendingCustomChoice}
              onChooseCommand={(messageId, index) =>
                void sendMessage(undefined, undefined, undefined, undefined, undefined, {
                  messageId,
                  index,
                })
              }
              onChooseBrowser={(messageId, index) =>
                void sendMessage(undefined, undefined, undefined, undefined, { messageId, index })
              }
              hasLocalChoice={(id) => Boolean(localChoices[id])}
              onScroll={rememberMessageScroll}
              onCopy={copyResponse}
              onSpeak={voice.speak}
              onOpenLocal={(entry) => void openResultPath(active, entry)}
              onChooseLocal={(messageId, path) =>
                void sendMessage(undefined, undefined, { messageId, path })
              }
              onRetry={(id) => void sendMessage(undefined, id)}
            />
          )}
          {(chatStoreError || chatStoreWarning) && (
            <div
              className={`notice-banner ${chatStoreError ? "storage-error" : "storage-warning"}`}
              role={chatStoreError ? "alert" : "status"}
            >
              <span>!</span>
              <p>
                {chatStoreError
                  ? `Banco SQLite de conversas indisponível: ${chatStoreError}. As conversas continuam no armazenamento local do navegador.`
                  : chatStoreWarning}
              </p>
            </div>
          )}
          {errorsByConversation[active.id] && (
            <div className="notice-banner" role="alert">
              <span aria-hidden="true">!</span>
              <p>{errorsByConversation[active.id]}</p>
              <button
                onClick={() =>
                  setErrorsByConversation((items) => {
                    const next = { ...items };
                    delete next[active.id];
                    return next;
                  })
                }
              >
                Fechar
              </button>
            </div>
          )}
          <ChatComposer
            textarea={textarea}
            draft={draft}
            draftSendsWebQuery={draftSendsWebQuery}
            draftUsesBrowser={Boolean(draftBrowserIntent && !draftCommand)}
            isRunningCommand={activeStream?.model === COMMAND_TOOL_MODEL}
            isNavigating={Boolean(
              activeRequestId && actionRequests.current.get(active.id) === activeRequestId,
            )}
            isDictatedDraft={dictatedDrafts.current.has(active.id)}
            showJumpToLatest={showJumpToLatest && active.messages.length > 0}
            isRestoring={restoring}
            isSending={Boolean(activeRequestId)}
            voice={voice}
            wake={wake}
            voiceConversation={voiceConversation}
            onDraftChange={updateActiveDraft}
            onSend={sendMessage}
            onCancel={() => {
              if (voiceConversation.answering) voiceConversation.stopAnswer();
              else if (activeRequestId) cancelGeneration(active.id, activeRequestId);
            }}
            onJumpToLatest={jumpToLatest}
            onOpenVoiceView={() => setTextVoiceFor(null)}
          />
        </section>}
      </main>

      <div
        className="resize-divider dashboard-divider"
        role="separator"
        aria-label="Redimensionar dashboard direito"
        aria-orientation="vertical"
        aria-controls="main-area right-rail"
        aria-valuemin={layoutLimits.dashboard.min}
        aria-valuemax={layoutLimits.dashboard.max}
        aria-valuenow={layoutWidths.dashboardWidth}
        aria-valuetext={`${layoutWidths.dashboardWidth} pixels`}
        tabIndex={0}
        onPointerDown={(event) => startResize("dashboard", event)}
        onPointerMove={(event) => resizeFromPointer("dashboard", event)}
        onLostPointerCapture={endResize}
        onKeyDown={(event) => resizeFromKeyboard("dashboard", event)}
      />

      <WorkspaceDashboard
        panel={panel}
        model={model}
        modelStatus={modelStatus}
        serviceStatus={serviceStatus}
        statusError={statusError}
        overallStatusLabel={overallStatusLabel}
        statusClass={statusClass}
        keepAlive={keepAlive}
        wake={wake}
        commands={<CommandSettings settings={customCommands} />}
        github={github}
        project={view === "projects" ? selectedProject : activeProject}
        onShowProjects={showProjects}
        onPanelChange={setPanel}
        onModelChange={(value) => {
          modelRef.current = value;
          setModel(value);
          setModelStatus("checking");
        }}
        onKeepAliveChange={setKeepAlive}
        onCheckOllama={checkOllama}
      />
      {renameDialog && renameValidation && (
        <ConversationDialog labelId="rename-dialog-title" onDismiss={closeRenameDialog}>
          <h2 id="rename-dialog-title">Renomear conversa</h2>
          <form onSubmit={saveConversationTitle}>
            <label htmlFor="conversation-title-input">Nome da conversa</label>
            <input
              id="conversation-title-input"
              value={renameDialog.value}
              onChange={(event) =>
                setRenameDialog((current) =>
                  current ? { ...current, value: event.target.value } : current,
                )
              }
              aria-invalid={!renameValidation.valid}
              aria-describedby="conversation-title-count"
              autoComplete="off"
            />
            <p
              id="conversation-title-count"
              className={
                renameValidation.valid ? "rename-title-count" : "rename-title-count invalid"
              }
              role="status"
              aria-live="polite"
            >
              {renameValidation.count}/120 caracteres
              {renameValidation.valid
                ? ""
                : renameValidation.count === 0
                  ? " · O nome não pode ficar vazio."
                  : " · Use no máximo 120 caracteres."}
            </p>
            <div className="rename-dialog-actions">
              <button type="button" className="rename-cancel" onClick={closeRenameDialog}>
                Cancelar
              </button>
              <button type="submit" className="rename-save" disabled={!renameValidation.valid}>
                Salvar nome
              </button>
            </div>
          </form>
        </ConversationDialog>
      )}
      {deleteDialogId && (
        <ConversationDialog
          labelId="delete-dialog-title"
          descriptionId="delete-dialog-description"
          onDismiss={closeDeleteDialog}
        >
          <h2 id="delete-dialog-title">Excluir conversa?</h2>
          <p id="delete-dialog-description">
            Esta ação remove a conversa e suas mensagens salvas deste dispositivo. Não pode ser
            desfeita.
          </p>
          <div className="rename-dialog-actions">
            <button type="button" onClick={closeDeleteDialog}>
              Cancelar
            </button>
            <button
              type="button"
              className="rename-save destructive"
              onClick={confirmDeleteConversation}
            >
              Excluir conversa
            </button>
          </div>
        </ConversationDialog>
      )}
    </div>
  );
}

export default App;
