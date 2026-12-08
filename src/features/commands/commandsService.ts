import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import type { CommandRoute } from "./commandIntent.js";

export type CommandAction =
  | { kind: "application"; application: string }
  | { kind: "site"; url: string; mode: "tab" | "window" }
  | { kind: "program"; program: string; args: string[] };

export type CustomCommand = {
  id: string;
  revision: number;
  name: string;
  phrases: string[];
  enabled: boolean;
  confirm: boolean;
  action: CommandAction;
};

export type InstalledApplication = {
  id: string;
  name: string;
  available: boolean;
};
export type CommandChoice = { messageId: string; commands: CustomCommand[] };

export function commandError(error: unknown) {
  return typeof error === "string"
    ? error
    : error instanceof Error
      ? error.message
      : "Falha ao acessar os comandos deste dispositivo.";
}

export function runSavedCommand(
  command: CustomCommand,
  requestId: string,
  confirmed: boolean,
  test = false,
) {
  return invoke<string>("custom_command_run", {
    id: command.id,
    revision: command.revision,
    requestId,
    confirmed,
    test,
  });
}

export function listInstalledApplications() {
  return invoke<InstalledApplication[]>("custom_commands_apps");
}

export function describeCommand(
  action: CommandAction,
  applications: InstalledApplication[] = [],
) {
  if (action.kind === "site")
    return `${action.url} · ${action.mode === "window" ? "Nova janela" : "Nova aba"} do Firefox`;
  if (action.kind === "program")
    return [action.program, ...action.args]
      .map((part) => JSON.stringify(part))
      .join(" ");
  const name =
    applications.find((app) => app.id === action.application)?.name ??
    (
      { spotify: "Spotify", vs_code: "Visual Studio Code" } as Record<
        string,
        string
      >
    )[action.application] ??
    action.application;
  return `Abrir ${name}`;
}

export async function runCustomRoute(
  route: CommandRoute,
  requestId: string,
  isCurrent: () => boolean,
) {
  if (!isCurrent()) return null;
  if (route.kind === "notice") return { message: route.message };
  if (route.kind === "offer") {
    return {
      message:
        route.commands.length > 1
          ? "Mais de um comando corresponde ao pedido. Escolha o que você quer executar."
          : route.uncertain
            ? `Você quis executar “${route.commands[0].name}”? Confirme a ação ou cancele.`
            : `Confirme a ação do comando “${route.commands[0].name}”.`,
      commands: route.commands,
    };
  }
  const message = await runSavedCommand(
    route.command,
    requestId,
    route.confirmed,
  );
  return isCurrent() ? { message } : null;
}

export function useCustomCommands() {
  const [list, setList] = useState<CustomCommand[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  async function reload() {
    setLoading(true);
    try {
      setList(await invoke<CustomCommand[]>("custom_commands_list"));
      setLoadError("");
    } catch (error) {
      setLoadError(commandError(error));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void reload();
  }, []);

  return {
    list,
    loading,
    loadError,
    reload,
    async save(command: CustomCommand, reviewed: boolean) {
      setList(
        await invoke<CustomCommand[]>("custom_command_save", {
          command,
          reviewed,
        }),
      );
    },
    async remove(command: CustomCommand) {
      setList(
        await invoke<CustomCommand[]>("custom_command_delete", {
          id: command.id,
          revision: command.revision,
        }),
      );
    },
  };
}
