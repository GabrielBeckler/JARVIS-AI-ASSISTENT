import { type Ref, useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { ThemedSelect } from "../../components/ThemedSelect";
import type { DashboardTab } from "../../app/dashboardTabs.js";
import type { Project } from "../projects/projectsService";
import { ConversationMenu } from "./ConversationMenu";
import type { StoredConversation } from "./chat.js";
import {
  orderConversations,
  type SidebarFilter,
  type SidebarPreferences,
  type SidebarSorting,
} from "./sidebarPreferences.js";

export type ConversationMenuState = { id: string; anchor: HTMLButtonElement };

type Props = {
  conversations: StoredConversation[];
  activeId: string;
  view: "chat" | "projects";
  projects: Project[];
  projectLinks: Record<string, number>;
  isRestoring: boolean;
  search: string;
  searchInput: Ref<HTMLInputElement>;
  sidebarPreferences: SidebarPreferences;
  conversationNotice: string;
  conversationMenu: ConversationMenuState | null;
  onNewConversation: () => void;
  onSearchChange: (value: string) => void;
  onSelectConversation: (id: string) => void;
  onShowChat: () => void;
  onShowProjects: () => void;
  onPanelChange: (panel: DashboardTab) => void;
  onPreferenceChange: <K extends keyof SidebarPreferences>(
    key: K,
    value: SidebarPreferences[K],
  ) => void;
  onSortingChange: (sorting: SidebarSorting) => void;
  onReorderConversation: (id: string, section: StoredConversation[], direction: -1 | 1) => void;
  onDropConversation: (sourceId: string, targetId: string, section: StoredConversation[]) => void;
  onMenuChange: (menu: ConversationMenuState | null) => void;
  onDismissMenu: (restoreFocus: boolean) => void;
  onRename: (conversation: StoredConversation) => void;
  onUpdateFlags: (
    conversation: StoredConversation,
    changes: { pinned?: boolean; archived?: boolean },
  ) => void;
  onShare: (conversation: StoredConversation, mode: "copy" | "export") => void;
  onDelete: (id: string) => void;
};

export function ConversationSidebar({
  conversations,
  activeId,
  view,
  projects,
  projectLinks,
  isRestoring,
  search,
  searchInput,
  sidebarPreferences,
  conversationNotice,
  conversationMenu,
  onNewConversation,
  onSearchChange,
  onSelectConversation,
  onShowChat,
  onShowProjects,
  onPanelChange,
  onPreferenceChange,
  onSortingChange,
  onReorderConversation,
  onDropConversation,
  onMenuChange,
  onDismissMenu,
  onRename,
  onUpdateFlags,
  onShare,
  onDelete,
}: Props) {
  const [sidebarSettingsOpen, setSidebarSettingsOpen] = useState(false);
  const draggedConversationRef = useRef<string | null>(null);
  const suppressSelectionAfterDragRef = useRef(false);
  const conversationMenuId = conversationMenu?.id;
  const matching = conversations.filter(
    (conversation) =>
      conversation.messages.length > 0 &&
      (conversation.title ?? "Conversa sem título").toLowerCase().includes(search.toLowerCase()),
  );
  const orderedMatching = orderConversations(
    matching,
    sidebarPreferences.sorting,
    sidebarPreferences.manualOrder,
  );
  const pinnedConversations = orderedMatching.filter(
    (conversation) => conversation.pinned && !conversation.archived,
  );
  const archivedConversations = orderedMatching.filter((conversation) => conversation.archived);
  const recent = orderedMatching.filter(
    (conversation) => !conversation.pinned && !conversation.archived,
  );
  const filterCategories: Record<SidebarFilter, StoredConversation[]> = {
    all: orderedMatching,
    pinned: pinnedConversations,
    archived: archivedConversations,
    locked: [],
  };
  const filtered = filterCategories[sidebarPreferences.filter];
  const groupedProjects = projects.flatMap((project): Array<[string, StoredConversation[], string]> => {
    const linked = recent.filter((conversation) => projectLinks[conversation.id] === project.id);
    return linked.length ? [[project.name, linked, `project-${project.id}`]] : [];
  });
  const sections: Array<[string, StoredConversation[], string?]> =
    sidebarPreferences.filter === "locked"
      ? [["TRANCADAS", []]]
      : sidebarPreferences.filter === "pinned"
        ? [["FIXADAS", filtered]]
        : sidebarPreferences.filter === "archived"
          ? [["ARQUIVADAS", filtered]]
          : sidebarPreferences.organization === "project"
            ? [
                ["FIXADAS", pinnedConversations],
                ...groupedProjects,
                ["SEM PROJETO", recent.filter((item) => !projectLinks[item.id])],
                ["ARQUIVADAS", archivedConversations],
              ]
            : [
                ["FIXADAS", pinnedConversations],
                ["RECENTES", recent],
                ["ARQUIVADAS", archivedConversations],
              ];

  useEffect(() => {
    if (!sidebarSettingsOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        !event.target.closest(
          ".sidebar-settings-panel, .sidebar-settings-trigger, #sidebar-filter-options",
        )
      ) {
        setSidebarSettingsOpen(false);
      }
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSidebarSettingsOpen(false);
        document.querySelector<HTMLButtonElement>(".sidebar-settings-trigger")?.focus();
      }
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeEscape);
    };
  }, [sidebarSettingsOpen]);

  return (
    <aside id="left-rail" className="left-rail" aria-label="Navegação e conversas" tabIndex={0}>
      <div className="brand-lockup">
        <div className="brand-mark">
          <Icon name="spark" size={19} />
        </div>
        <div>
          <strong>J</strong>
          <span>Assistente local</span>
        </div>
      </div>
      <button className="new-chat" onClick={onNewConversation} disabled={isRestoring}>
        <Icon name="plus" size={17} />
        <span>{isRestoring ? "Restaurando histórico…" : "Nova conversa"}</span>
        <kbd>Ctrl K</kbd>
      </button>
      <label className="search-box">
        <Icon name="search" size={16} />
        <input
          ref={searchInput}
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Buscar conversas"
          aria-label="Buscar conversas"
        />
        <kbd>Ctrl F</kbd>
      </label>
      <div className="sidebar-section">
        <div className="section-label">Workspace</div>
        <button type="button" className="nav-item" aria-current={view === "chat" ? "page" : undefined} onClick={onShowChat}>
          <Icon name="chat" size={16} />
          Chat
        </button>
        <button type="button" className="nav-item" aria-current={view === "projects" ? "page" : undefined} onClick={onShowProjects}>
          <Icon name="folder" size={16} />
          Projetos
        </button>
      </div>
      <div className="sidebar-section recent-section">
        <div className="section-label recent-heading">
          <span>Recentes</span>
          <button
            type="button"
            className="sidebar-settings-trigger"
            aria-label="Configurar barra lateral"
            title="Configurar barra lateral"
            aria-controls="sidebar-settings"
            aria-expanded={sidebarSettingsOpen}
            onClick={() => setSidebarSettingsOpen((open) => !open)}
          >
            <Icon name="more" size={16} />
          </button>
        </div>
        {sidebarSettingsOpen && (
          <div
            id="sidebar-settings"
            className="sidebar-settings-panel"
            role="region"
            aria-label="Configurações da barra lateral"
          >
            <fieldset>
              <legend>Organização</legend>
              <label>
                <input
                  type="radio"
                  name="sidebar-organization"
                  checked={sidebarPreferences.organization === "list"}
                  onChange={() => onPreferenceChange("organization", "list")}
                />{" "}
                Lista
              </label>
              <label>
                <input
                  type="radio"
                  name="sidebar-organization"
                  checked={sidebarPreferences.organization === "project"}
                  onChange={() => onPreferenceChange("organization", "project")}
                />{" "}
                Por projeto
              </label>
            </fieldset>
            <fieldset>
              <legend>Ordenação</legend>
              <label>
                <input
                  type="radio"
                  name="sidebar-sorting"
                  checked={sidebarPreferences.sorting === "updated"}
                  onChange={() => onSortingChange("updated")}
                />{" "}
                Última atualização
              </label>
              <label>
                <input
                  type="radio"
                  name="sidebar-sorting"
                  checked={sidebarPreferences.sorting === "manual"}
                  onChange={() => onSortingChange("manual")}
                />{" "}
                Manual
              </label>
            </fieldset>
            <span className="sidebar-filter-label" id="sidebar-filter-label">
              Exibir
            </span>
            <ThemedSelect<SidebarFilter>
              id="sidebar-filter"
              labelId="sidebar-filter-label"
              value={sidebarPreferences.filter}
              onChange={(value) => onPreferenceChange("filter", value)}
              options={[
                { value: "all", label: "Todos" },
                { value: "pinned", label: "Fixadas" },
                { value: "archived", label: "Arquivadas" },
                { value: "locked", label: "Trancadas" },
              ]}
            />
            {sidebarPreferences.filter === "locked" && (
              <p className="sidebar-settings-note">
                Trancar conversas ainda não está disponível: o app não tem criptografia local em
                repouso.
              </p>
            )}
            {sidebarPreferences.organization === "project" && (
              <p className="sidebar-settings-note">
                Conversas sem vínculo aparecem em “Sem projeto”.
              </p>
            )}
          </div>
        )}
        {conversationNotice && (
          <p className="conversation-notice" role="status" aria-live="polite">
            {conversationNotice}
          </p>
        )}
        {sections.map(([section, sectionItems, projectKey]) => (
          <section className="conversation-group" key={projectKey ?? section}>
            <div className="section-label">
              {projectKey ? section : section[0] + section.slice(1).toLocaleLowerCase("pt-BR")}
            </div>
            {sectionItems.length ? (
              orderConversations(
                sectionItems,
                sidebarPreferences.sorting,
                sidebarPreferences.manualOrder,
              )
                .slice(
                  0,
                  !projectKey && section === "RECENTES" && !search && sidebarPreferences.sorting === "updated"
                    ? 8
                    : sectionItems.length,
                )
                .map((conversation, sectionIndex, visibleSection) => {
                  const title = conversation.title ?? "Conversa sem título";
                  const sectionIds = visibleSection.map((item) => item.id);
                  return (
                    <div
                      key={conversation.id}
                      className="conversation-entry"
                      draggable={sidebarPreferences.sorting === "manual"}
                      onDragStart={(event) => {
                        draggedConversationRef.current = conversation.id;
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData("text/plain", conversation.id);
                      }}
                      onDragOver={(event) => {
                        if (sidebarPreferences.sorting === "manual") event.preventDefault();
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        const sourceId =
                          draggedConversationRef.current ??
                          event.dataTransfer.getData("text/plain");
                        if (sourceId) {
                          onDropConversation(sourceId, conversation.id, sectionItems);
                          suppressSelectionAfterDragRef.current = true;
                          window.setTimeout(() => {
                            suppressSelectionAfterDragRef.current = false;
                          }, 0);
                        }
                        draggedConversationRef.current = null;
                      }}
                      onDragEnd={() => {
                        draggedConversationRef.current = null;
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (suppressSelectionAfterDragRef.current) return;
                          onSelectConversation(conversation.id);
                        }}
                        className={`conversation-link ${conversation.id === activeId ? "selected" : ""}`}
                        title={title}
                        aria-current={conversation.id === activeId ? "true" : undefined}
                        aria-label={`Abrir conversa: ${title}`}
                      >
                        <Icon name="chat" size={15} />
                        <span>{title}</span>
                      </button>
                      <button
                        type="button"
                        data-conversation-menu-trigger={conversation.id}
                        className="conversation-rename"
                        aria-haspopup="menu"
                        aria-expanded={conversationMenuId === conversation.id}
                        onClick={(event) =>
                          onMenuChange(
                            conversationMenuId === conversation.id
                              ? null
                              : { id: conversation.id, anchor: event.currentTarget },
                          )
                        }
                        disabled={isRestoring}
                        aria-label={`Ações da conversa: ${title}`}
                        title={`Ações: ${title}`}
                      >
                        <Icon name="more" size={16} />
                      </button>
                      {conversationMenu?.id === conversation.id && (
                        <ConversationMenu
                          anchor={conversationMenu.anchor}
                          label={`Ações para ${title}`}
                          onDismiss={onDismissMenu}
                        >
                          <button
                            role="menuitem"
                            tabIndex={-1}
                            onClick={() => {
                              onMenuChange(null);
                              onRename(conversation);
                            }}
                          >
                            Renomear
                          </button>
                          <button
                            role="menuitem"
                            tabIndex={-1}
                            onClick={() =>
                              onUpdateFlags(conversation, { pinned: !conversation.pinned })
                            }
                          >
                            {conversation.pinned ? "Desafixar" : "Fixar"}
                          </button>
                          <button
                            role="menuitem"
                            tabIndex={-1}
                            onClick={() =>
                              onUpdateFlags(conversation, { archived: !conversation.archived })
                            }
                          >
                            {conversation.archived ? "Desarquivar" : "Arquivar"}
                          </button>
                          {sidebarPreferences.sorting === "manual" && (
                            <>
                              <button
                                role="menuitem"
                                tabIndex={-1}
                                disabled={sectionIndex === 0}
                                onClick={() =>
                                  onReorderConversation(conversation.id, sectionItems, -1)
                                }
                              >
                                Mover para cima
                              </button>
                              <button
                                role="menuitem"
                                tabIndex={-1}
                                disabled={sectionIndex === sectionIds.length - 1}
                                onClick={() =>
                                  onReorderConversation(conversation.id, sectionItems, 1)
                                }
                              >
                                Mover para baixo
                              </button>
                            </>
                          )}
                          <button
                            role="menuitem"
                            tabIndex={-1}
                            onClick={() => void onShare(conversation, "copy")}
                          >
                            Copiar conversa
                          </button>
                          <button
                            role="menuitem"
                            tabIndex={-1}
                            onClick={() => void onShare(conversation, "export")}
                          >
                            Exportar Markdown
                          </button>
                          <button
                            role="menuitem"
                            tabIndex={-1}
                            disabled
                            title="Indisponível: o app ainda não dispõe de criptografia local para proteger dados em repouso."
                          >
                            Trancar · indisponível
                          </button>
                          <button
                            role="menuitem"
                            tabIndex={-1}
                            className="destructive"
                            onClick={() => {
                              onDelete(conversation.id);
                              onMenuChange(null);
                            }}
                          >
                            Excluir…
                          </button>
                        </ConversationMenu>
                      )}
                    </div>
                  );
                })
            ) : (
              <p className="empty-recent">
                {section === "TRANCADAS"
                  ? "Nenhuma conversa trancada. A proteção ainda não está disponível."
                  : section === "ARQUIVADAS"
                    ? "Nenhuma conversa arquivada corresponde ao filtro."
                    : section === "FIXADAS"
                      ? "Nenhuma conversa fixada corresponde ao filtro."
                      : "Nenhuma conversa corresponde ao filtro."}
              </p>
            )}
          </section>
        ))}
      </div>
      <div className="sidebar-bottom">
        <div className="local-badge">
          <span className="pulse-dot" /> Seus dados ficam neste dispositivo
        </div>
        <button className="profile-button" onClick={() => onPanelChange("ai")}>
          <div className="profile-copy">
            <strong>Workspace local</strong>
            <span>Configurações</span>
          </div>
          <Icon name="settings" size={16} />
        </button>
      </div>
    </aside>
  );
}
