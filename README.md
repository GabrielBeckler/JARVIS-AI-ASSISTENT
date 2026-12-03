# J — assistente desktop local

J é o assistente do projeto Aurion AI, um aplicativo desktop em desenvolvimento para conversar em português brasileiro, consultar informações do computador e organizar projetos. O chat usa um modelo executado na própria máquina pelo Ollama. O Fedora 44 com KDE Plasma e Wayland é o ambiente de referência para desenvolvimento e testes.

## Status e funcionalidades

| Recurso | Estado |
| --- | --- |
| Chat | Respostas em streaming pelo Ollama local, com cancelamento, histórico em SQLite e exportação em Markdown. |
| Voz | Ditado para revisar antes de enviar, leitura de respostas e conversa com envio automático. A escuta opcional por **“Jota”** começa pausada na primeira execução e depende dos componentes de voz instalados. |
| Sistema | Painel de CPU, GPU, RAM e temperaturas. A disponibilidade dos dados depende de sensores, drivers e permissões. |
| Pesquisa web | Consultas por SearXNG ou pela busca do Ollama, com links e avisos no chat conforme os resultados. |
| Ferramentas locais | Localizam, listam, leem arquivos de texto e abrem itens a pedido. A navegação abre sites e buscas no Firefox. Comandos personalizados abrem aplicativos, sites ou executáveis cadastrados. |
| Projetos e GitHub | Cadastro de pastas e repositórios, vínculo com conversas, consulta ao Git local e importação revisada de metadados. A conta GitHub é opcional e habilita o calendário de contribuições. |

## Tecnologias utilizadas

O J é um assistente desktop em desenvolvimento que integra uma interface
web a recursos nativos do computador. A aplicação utiliza Tauri para
conectar o frontend ao backend em Rust e SQLite para armazenar os dados
localmente.

### Linguagens

| Linguagem | Uso no projeto |
|---|---|
| **TypeScript** | Desenvolvimento da interface e integração dos componentes. |
| **Rust** | Backend nativo e comunicação com os recursos do sistema. |
| **SQL** | Estruturação e persistência de dados no SQLite. |

### Frameworks e ferramentas

| Tecnologia | Função |
|---|---|
| **React** | Construção da interface do usuário. |
| **Vite** | Ambiente de desenvolvimento e geração dos arquivos da interface. |
| **Tauri 2** | Integração entre a interface e o backend nativo, além do empacotamento desktop. |
| **SQLite** | Armazenamento local dos dados da aplicação. |

### Empacotamento e compatibilidade

O empacotamento da aplicação está configurado pelo Tauri. O projeto tem
como foco o Fedora Linux; a instalação e a execução do pacote RPM, assim
como a compatibilidade com outros sistemas operacionais, ainda precisam
ser validadas.

## Executar em desenvolvimento

Use o Fedora com sessão gráfica, Node.js 22.13 ou superior na linha 22 (ou Node.js 24), npm, Rust stable com Cargo e as dependências nativas do Tauri. Instale também o Ollama para usar o chat. Os comandos de instalação estão no [guia do Fedora](docs/instalacao.md).

Se o serviço do Ollama estiver parado, execute `ollama serve` em outro terminal. Na raiz do repositório, rode:

```bash
npm ci
ollama pull qwen3.5:4b
npm run tauri dev
```

A aba **IA** mostra se o serviço está acessível e o modelo está pronto. O endereço padrão é `http://127.0.0.1:11434`. A instalação básica usa os valores padrão do código. Para mudar o endereço local ou o modelo inicial, veja a [configuração do ambiente](docs/instalacao.md#configuração-do-ambiente).

## Documentação

| Guia | Conteúdo |
| --- | --- |
| [Instalação e desenvolvimento](docs/instalacao.md) | Dependências do Fedora, Ollama, configuração, build e testes. |
| [Voz](docs/voz.md) | Whisper, Piper e Vosk, escuta por “Jota”, controles e diagnóstico de áudio. |
| [Pesquisa web](docs/pesquisa-web.md) | Seleção do provedor, SearXNG, busca do Ollama e tratamento das fontes. |
| [Ferramentas locais e navegação](docs/ferramentas-locais.md) | Leitura e abertura de arquivos, Firefox e comandos personalizados. |
| [Projetos e GitHub](docs/github.md) | Cadastro, Git local, importação revisada, autorização e credenciais. |
| [Desempenho](docs/desempenho.md) | Benchmark, interpretação dos tempos e amostra histórica. |
| [Arquitetura e persistência](docs/arquitetura.md) | Roteamento, fluxo de chat, armazenamento e limites de acesso. |

## Privacidade e limitações

- O histórico e os vínculos de projetos ficam no banco local `jarvis.db`. O WebView mantém preferências e uma cópia de compatibilidade das conversas. Os tokens do GitHub ficam no chaveiro do sistema.
- A gravação, a transcrição e a síntese de voz são locais, com arquivos temporários tratados ao fim de cada operação. A escuta detecta “Jota” pela fala, sem identificar a pessoa. Depois do envio, uma transcrição segue as mesmas rotas de um texto digitado.
- A pesquisa web pode ser acionada por perguntas reconhecidas como públicas. O provedor recebe termos da consulta. GitHub e Firefox usam rede ao consultar serviços ou abrir páginas. O processamento do chat continua no Ollama local.

## Estrutura do projeto

- [`src/`](src/) contém a interface e os módulos de chat, voz, sistema, projetos e ferramentas.
- [`src-tauri/`](src-tauri/) contém o backend Rust e a configuração desktop.
- [`tests/`](tests/) contém as suítes Node e Python. [`scripts/`](scripts/) contém o benchmark de chat.
- [`docs/`](docs/) reúne os guias de uso e desenvolvimento.

## Próximos passos

O plano registrado no projeto inclui validar o RPM no Fedora, ampliar a gestão de projetos e estudar indexação de arquivos autorizados e controle de memória.
