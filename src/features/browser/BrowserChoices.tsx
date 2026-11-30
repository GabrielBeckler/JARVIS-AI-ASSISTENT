import type { BrowserOption } from "./browserService.js";

type Props = {
  options: BrowserOption[];
  disabled: boolean;
  onChoose: (index: number) => void;
};

export function BrowserChoices({ options, disabled, onChoose }: Props) {
  return (
    <ol className="browser-choices" aria-label="Opções de navegação">
      {options.map((option, index) => (
        <li key={index}>
          <button type="button" disabled={disabled} onClick={() => onChoose(index)}>
            {option.title}
          </button>
          {option.url && <small>{option.url}</small>}
        </li>
      ))}
    </ol>
  );
}
