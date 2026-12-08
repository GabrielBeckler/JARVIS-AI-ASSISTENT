# Arquitetura e persistência

[Voltar ao README](../README.md)

## Fluxo de uma solicitação

```mermaid
flowchart LR
    UI[React no WebView] -->|Comandos Tauri| R[Rust]
    R -->|HTTP em loopback| O[Ollama]
    R --> DB[(SQLite)]
    UI --> LS[localStorage]
    R --> V[PipeWire, Whisper, Piper e Vosk]
    R --> F[Arquivos, programas e métricas locais]
    R --> S[SearXNG ou busca do Ollama]
    R --> G[API do GitHub e chaveiro]
    R --> B[Firefox]
```

O [frontend](../src/app/App.tsx) reconhece pedidos para ferramentas, projetos, comandos personalizados e navegador antes de montar o chat do Ollama. A interpretação de projetos recebe o catálogo local e o identificador do projeto vinculado à conversa ativa. “Abrir projeto” usa esse vínculo; um nome explícito cadastrado tem prioridade e é resolvido sem depender do vínculo. Se não houver projeto atual, o chat oferece os projetos cadastrados com pasta local. O executor `project_action` valida a pasta e inicia `code`; falhas de caminho ou de instalação retornam ao chat como erro. O vínculo é obtido por conversa, sem consultar o último projeto aberto nem inferir dados do histórico de outras conversas.

A mesma mensagem também pode seguir os roteadores já existentes de arquivos, pastas, Firefox e comandos personalizados. Esses caminhos usam invocações Tauri e não chamam o Ollama para interpretar comandos reconhecidos. A rota de projetos fica em `src/features/projects/projectIntent.js`; para acrescentar uma intenção, ajuste o reconhecimento determinístico, use um serviço/command existente quando possível e adicione cobertura para precedência contextual e destinos concorrentes. O [backend](../src-tauri/src/lib.rs) consulta o buscador quando recebe um plano de pesquisa e acrescenta evidências ao contexto local. O [cliente Rust](../src-tauri/src/ollama.rs) lê o NDJSON do Ollama incrementalmente e entrega o texto por um canal Tauri. O histórico pode conservar respostas incompletas. A interface renderiza Markdown, filtra URLs e evita HTML bruto e carregamento automático de imagens remotas. [Renderização Markdown](../src/components/MarkdownMessage.js)

O painel Sistema coleta periodicamente enquanto está ativo. Perguntas sobre o computador podem disparar uma leitura própria. As fontes incluem `/proc`, sysfs, hwmon e ferramentas locais como `df` e `nvidia-smi`. A interface usa N/D para campos indisponíveis. Sensores, drivers e acesso a EDAC/SMBIOS afetam a disponibilidade de indicadores como temperatura, GPU e velocidade da RAM. [Coletor](../src-tauri/src/system_metrics.rs)

## Onde os dados ficam

No Linux, o diretório de dados Tauri normalmente é `${XDG_DATA_HOME:-$HOME/.local/share}/br.com.jarvis.ai`.

| Dado | Armazenamento |
| --- | --- |
| Conversas, mensagens, projetos e vínculos | `jarvis.db` no diretório de dados Tauri, com migrações versionadas. |
| Histórico legado e cópia de compatibilidade | `jarvis.conversations` no `localStorage` do WebView. O SQLite importa o histórico legado em transação e preserva a chave original. |
| Preferências da interface | `localStorage` para layout, barra lateral, retenção do modelo e opções de voz como volume, voz e modo de interrupção. |
| Comandos e escuta por nome | `commands.json` e `wake.json` no diretório de dados Tauri. A opção de iniciar no login cria uma entrada `autostart/br.com.jarvis.ai.wake.desktop` no diretório de configuração do usuário. |
| Modelos e ferramentas de voz | Subdiretório `voice/` dos dados Tauri ou o caminho configurado por `AURION_VOICE_DIR`. |
| Credenciais da conta GitHub | Chaveiro Secret Service pelo `secret-tool`. Os metadados importados dos repositórios ficam no cadastro SQLite. |

Resultados de ferramentas locais podem aparecer como mensagens no histórico e em exportações. Esses turnos são excluídos da preparação do prompt do Ollama. O acesso a arquivos depende das permissões do usuário. Os comandos locais são ações previstas pelo aplicativo ou cadastradas pelo usuário. Operações Git nos projetos são de consulta. [Ferramentas locais](ferramentas-locais.md) · [Projetos e GitHub](github.md)

A captura manual e a síntese usam diretórios temporários com limpeza no encerramento normal ou cancelamento. O worker da escuta mantém em memória o áudio recente e usa um temporário para transcrever um trecho selecionado. Os arquivos brutos não integram o histórico. Depois do envio de uma transcrição, o roteamento é o mesmo de um texto digitado e pode gerar uma consulta externa. [Voz e tratamento de áudio](voz.md) · [Dados enviados na pesquisa](pesquisa-web.md)

Pesquisas e operações do GitHub usam os serviços configurados conforme a ação. Abrir links e sites entrega a navegação ao navegador, que aplica as próprias configurações. Os filtros de consulta são heurísticas. Evite fornecer credenciais ou dados privados em pedidos de pesquisa.
