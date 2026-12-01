import { describeCommand, type CustomCommand } from "./commandsService";

export function CommandChoices({
  commands,
  disabled,
  onChoose,
}: {
  commands: CustomCommand[];
  disabled: boolean;
  onChoose: (index: number | null) => void;
}) {
  return (
    <div className="command-confirmation" aria-label="Confirmação de comando">
      <ol className="browser-choices">
        {commands.map((command, index) => (
          <li key={command.id}>
            <button type="button" disabled={disabled} onClick={() => onChoose(index)}>
              Executar {command.name}
            </button>
            <small>{describeCommand(command.action)}</small>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="outline-action"
        disabled={disabled}
        onClick={() => onChoose(null)}
      >
        Cancelar comando
      </button>
    </div>
  );
}
