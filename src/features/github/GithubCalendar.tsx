import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import {
  contributionLevels,
  githubCalendar,
  githubError,
  githubTime,
  type ContributionCalendar,
} from "./githubService";
import type { useGithub } from "./useGithub";

export function GithubCalendar({ github }: { github: ReturnType<typeof useGithub> }) {
  const [open, setOpen] = useState(false);
  const { connection, busy, error, load } = github;
  const account = connection?.user;
  const panel = useId();

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  return (
    <section className="github-calendar">
      <button className="outline-action" type="button" aria-expanded={open} aria-controls={panel}
        onClick={() => setOpen((value) => !value)}>
        Calendário de contribuições
      </button>
      <div id={panel} hidden={!open}>
        {open && (account ? (
          <CalendarPeriod key={account.login} login={account.login} createdYear={account.createdYear} />
        ) : (
          <>
            {busy && <p role="status">Verificando conexão com o GitHub…</p>}
            {error && <p role="alert" className="project-error">{error}</p>}
            {!busy && <p>Conecte sua conta em Configurações → IA → GitHub para ver suas contribuições.</p>}
          </>
        ))}
      </div>
    </section>
  );
}

function CalendarPeriod({ login, createdYear }: { login: string; createdYear: number }) {
  const thisYear = new Date().getUTCFullYear();
  const firstYear = Math.min(thisYear, Math.max(2008, createdYear));
  const [year, setYear] = useState(thisYear);
  const [revision, setRevision] = useState(0);
  const [cache, setCache] = useState<Record<number, ContributionCalendar>>({});
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const data = cache[year];

  useEffect(() => {
    let current = true;
    setBusy(true);
    setError("");
    void githubCalendar(year).then((result) => {
      if (!current) return;
      if (result.login.toLowerCase() !== login.toLowerCase() || result.year !== year) {
        throw new Error("A resposta do calendário não corresponde à conta ou ao ano selecionado.");
      }
      setCache((existing) => ({ ...existing, [year]: result }));
    }).catch((failure: unknown) => {
      if (current) setError(githubError(failure));
    }).finally(() => {
      if (current) setBusy(false);
    });
    return () => { current = false; };
  }, [year, login, revision]);

  return (
    <div className="github-calendar-content">
      <header>
        <h2>Contribuições de @{login}</h2>
        <div className="github-calendar-controls">
          <label>
            Ano
            <select value={year} onChange={(event) => setYear(Number(event.currentTarget.value))}>
              {Array.from({ length: thisYear - firstYear + 1 }, (_, index) => thisYear - index)
                .map((option) => <option key={option}>{option}</option>)}
            </select>
          </label>
          <button className="outline-action" type="button" disabled={busy}
            onClick={() => setRevision((value) => value + 1)}>
            Atualizar calendário
          </button>
        </div>
      </header>
      {busy && <p role="status">Carregando contribuições de {year}…</p>}
      {error && <p role="alert" className="project-error">{error}</p>}
      {data && (
        <>
          <p className="github-calendar-total">
            <strong>{data.totalContributions.toLocaleString("pt-BR")}</strong>{" "}
            {data.totalContributions === 1 ? "contribuição" : "contribuições"} em {data.year}
          </p>
          {data.weeks.some((week) => week.contributionDays.length > 0)
            ? <CalendarGrid key={year} data={data} />
            : <p>O GitHub não retornou dias para este período.</p>}
          <p className="project-muted">Última atualização em {githubTime(data.fetchedAt)}</p>
        </>
      )}
    </div>
  );
}

const dateFormat = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeZone: "UTC" });

function CalendarGrid({ data }: { data: ContributionCalendar }) {
  const days = data.weeks.flatMap((week, column) =>
    week.contributionDays.map((day) => ({ ...day, column })),
  );
  const [activeDate, setActiveDate] = useState<string>();
  const [hoveredDate, setHoveredDate] = useState<string>();
  const scroll = useRef<HTMLDivElement>(null);
  const selected = days.find((day) => day.date === activeDate) ?? days[0];
  const visible = days.find((day) => day.date === hoveredDate) ?? selected;

  const label = (day: (typeof days)[number]) => [
    dateFormat.format(new Date(day.date)),
    day.contributionCount.toLocaleString("pt-BR") +
      (day.contributionCount === 1 ? " contribuição" : " contribuições"),
  ].join(" · ");

  function navigate(event: KeyboardEvent<HTMLButtonElement>, day: (typeof days)[number]) {
    const keys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const col = day.column + (event.key === "ArrowLeft" ? -1 : Number(event.key === "ArrowRight"));
    const row = day.weekday + (event.key === "ArrowUp" ? -1 : Number(event.key === "ArrowDown"));
    const target = event.key === "Home" ? days[0] : event.key === "End" ? days[days.length - 1]
      : days.find((item) => item.column === col && item.weekday === row);
    if (!target) return;
    setHoveredDate(undefined);
    const container = scroll.current;
    const element = container?.querySelector<HTMLButtonElement>('[data-date="' + CSS.escape(target.date) + '"]');
    if (!container || !element) return;
    element.focus({ preventScroll: true });
    const bounds = container.getBoundingClientRect();
    const square = element.getBoundingClientRect();
    if (square.left < bounds.left + 4) container.scrollLeft += square.left - bounds.left - 4;
    else if (square.right > bounds.right - 4) container.scrollLeft += square.right - bounds.right + 4;
  }

  return (
    <>
      <div className="github-calendar-scroll" ref={scroll}>
        <div className="github-calendar-days" role="group" aria-label="Dias de contribuição. Use as setas para navegar."
          style={{ gridTemplateColumns: "repeat(" + data.weeks.length + ", var(--contribution-square))" }}>
          {days.map((day) => (
            <button key={day.date} type="button" className="github-calendar-day"
              data-level={day.contributionLevel} data-date={day.date}
              style={{ gridColumn: day.column + 1, gridRow: day.weekday + 1 }}
              aria-label={label(day)}
              title={label(day)}
              tabIndex={day.date === selected.date ? 0 : -1}
              onFocus={() => setActiveDate(day.date)}
              onMouseEnter={() => setHoveredDate(day.date)}
              onMouseLeave={() => setHoveredDate(undefined)}
              onKeyDown={(event) => navigate(event, day)}
            />
          ))}
        </div>
      </div>
      <p className="github-calendar-date">{label(visible)}</p>
      <div className="github-calendar-legend" aria-label="Legenda de intensidade">
        <span>Nenhuma</span>
        {contributionLevels.map((level) => <span key={level} className="github-calendar-day" data-level={level} aria-hidden="true" />)}
        <span>Mais contribuições</span>
      </div>
    </>
  );
}
