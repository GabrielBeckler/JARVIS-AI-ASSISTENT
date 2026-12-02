# AURION AI

Assistente desktop local em desenvolvimento, feito com Tauri 2, React, TypeScript e Rust. O projeto tem como plataforma alvo o Fedora Linux com KDE Plasma e Wayland, com conversas realizadas por meio de um servidor Ollama local.

> **Status** — Chat com streaming, voz local, projetos e histórico em SQLite, navegação no Firefox e dashboard de métricas do computador.

## Índice

- [Visão geral](#visão-geral)
- [Estado do projeto](#estado-do-projeto)
- [Arquitetura atual](#arquitetura-atual)
- [Requisitos](#requisitos)
- [Instalação no Fedora](#instalação-no-fedora)
- [Configuração do ambiente](#configuração-do-ambiente)
- [Configuração do Ollama](#configuração-do-ollama)
- [Navegação no Firefox](#navegação-no-firefox)
- [Comandos personalizados](#comandos-personalizados)
- [Projetos locais](#projetos-locais)
- [GitHub em Projetos](#github-em-projetos)
- [Conversa por voz no Fedora](#conversa-por-voz-no-fedora)
- [Execução e build](#execução-e-build)
- [Privacidade e segurança](#privacidade-e-segurança)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Roadmap](#roadmap)
- [Referências oficiais](#referências-oficiais)

## Visão geral

O objetivo do AURION AI é oferecer um assistente pessoal que funcione localmente, converse em português brasileiro e, ao longo das próximas fases, ajude a acompanhar o computador e organizar projetos de desenvolvimento.

| Área | Tecnologia ou alvo |
| --- | --- |
| Aplicação desktop | Tauri 2 |
| Interface | React 19, TypeScript e Vite |
| Backend nativo | Rust |
| Banco local | SQLite com migration versionada e importação do histórico legado |
| Modelo padrão | Ollama com Qwen 3.5 4B (editável na aba **IA**) |
| Sistema alvo | Fedora 44, KDE Plasma e Wayland |
| Hardware de referência | Intel Core i5-12450H, NVIDIA RTX 2050 4 GB e 16 GB de RAM |

O uso do Ollama e a execução local do modelo não exigem uma conta ou uma API comercial. É necessária uma conexão com a internet para instalar as dependências e baixar o modelo pela primeira vez. Depois do download, o Ollama pode executar o modelo localmente.

## Estado do projeto

| Recurso | Estado atual |
| --- | --- |
| Interface desktop de três áreas | Implementada; janela configurada para 1440×900, mínimo 1000×680 |
| Chat textual com Ollama | Streaming pelo backend Rust; falhas são repetíveis, cancelamento descarta a resposta tardia e respostas parciais ficam marcadas como incompletas |
| Verificação da API local do Ollama | Estado do serviço separado do estado do modelo |
| Histórico de conversas | SQLite no diretório de dados Tauri; importa uma vez a chave legada `jarvis.conversations` e mantém a cópia de compatibilidade |
| Configuração do endpoint e modelo | Endereço configurável por Vite em loopback; modelo e permanência ajustáveis na aba **IA** |
| Monitoramento de CPU, GPU, RAM e temperaturas | Coleta local independente por campo; sensores indisponíveis aparecem como N/D |
| Renderização de respostas | Markdown sem HTML bruto nem imagens remotas automáticas; links são filtrados |
| Projetos | Cadastro por pasta ou repositório GitHub, pesquisa, favoritos, arquivo e vínculos com conversas |
| GitHub | Importação revisada de metadados e calendário da conta. Conexão opcional via GitHub App |
| Ditado e conversa por voz | Transcrição local para revisão ou conversa com envio e leitura automáticos. Usa PipeWire, whisper.cpp, Piper e Vosk para a conversa contínua |
| Navegação no Firefox | Abre sites e pesquisas em aba ou janela. Localiza páginas de canais e vídeos no YouTube |
| Comandos personalizados | Abrem aplicativos, páginas ou executáveis com argumentos cadastrados pelo usuário |
| Empacotamento e validação do RPM | Ainda não validados |

O SQLite é a fonte persistente principal depois da inicialização. Conversas antigas em `localStorage` são importadas em uma transação e a chave original não é removida. Os dados do dashboard são leituras da máquina atual, não um inventário fixo de hardware.

## Arquitetura atual

```mermaid
flowchart LR
    UI[React no WebView] -->|comandos e streaming| R[Rust / Tauri 2]
    R -->|HTTP loopback| API[Ollama local]
    R -->|transações curtas| DB[(SQLite em app_data_dir)]
    UI -. cópia de compatibilidade/importação única .-> LS[localStorage]
    R -->|/proc, sysfs, hwmon e ferramentas locais| HW[Métricas do sistema]
```

O React usa comandos Tauri assíncronos para consultar modelos e enviar chat. O stream NDJSON é analisado incrementalmente em Rust e encaminhado ao React por canal Tauri. As conversas são persistidas no arquivo `jarvis.db` dentro do diretório de dados do aplicativo. O dashboard chama uma coleta nativa a cada dois segundos enquanto a aba Sistema está ativa.

## Requisitos

- Fedora Linux com ambiente gráfico; KDE Plasma e Wayland são a plataforma alvo do produto.
- Node.js compatível com a versão instalada do Vite. Para Vite 8, use Node.js `20.19+` ou `22.12+`.
- npm.
- Rust stable e Cargo, instalados pelo `rustup`.
- Dependências de desenvolvimento Linux do Tauri e WebKitGTK 4.1.
- Ollama instalado e acessível localmente para usar o chat.

## Instalação no Fedora

### 1. Instale as dependências nativas do Tauri

Os pacotes abaixo seguem a lista de dependências Linux/Fedora da documentação do Tauri:

```bash
sudo dnf check-update
sudo dnf install webkit2gtk4.1-devel openssl-devel curl wget file \
  libappindicator-gtk3-devel librsvg2-devel libxdo-devel
sudo dnf group install "c-development"
```

### 2. Instale Node.js e Rust

Instale uma versão compatível do Node.js e o Rust stable. Consulte as instruções oficiais em [Node.js](https://nodejs.org/en/download) e [Rust](https://www.rust-lang.org/tools/install). Confirme que os comandos estão disponíveis:

```bash
node --version
npm --version
rustc --version
cargo --version
```

### 3. Prepare o projeto

Na pasta do repositório:

```bash
npm ci
cp .env.example .env.local
```

Edite `.env.local` se precisar usar outro endereço ou modelo. Esse arquivo é local e está ignorado pelo Git.

## Configuração do ambiente

O arquivo versionado [`.env.example`](.env.example) contém os valores padrão:

```dotenv
VITE_OLLAMA_BASE_URL=http://127.0.0.1:11434
VITE_OLLAMA_MODEL=qwen3.5:4b
```

| Variável | Descrição | Padrão |
| --- | --- | --- |
| `VITE_OLLAMA_BASE_URL` | Endereço base do Ollama. Não inclua `/api` no final. | `http://127.0.0.1:11434` |
| `VITE_OLLAMA_MODEL` | Nome do modelo local usado inicialmente pelo chat. | `qwen3.5:4b` |

O Vite carrega `.env.local` durante desenvolvimento e build. Variáveis com prefixo `VITE_` são incluídas no frontend e **não são apropriadas para segredos, senhas ou chaves privadas**. O projeto não precisa de uma chave de API para o Ollama local.

## Configuração do Ollama

Instale o Ollama pelas [instruções oficiais para Linux](https://docs.ollama.com/linux). Baixe o modelo configurado no exemplo:

```bash
ollama pull qwen3.5:4b
ollama list
```

O serviço do Ollama normalmente atende em `127.0.0.1:11434`. Se ele não estiver ativo como serviço, inicie-o em um terminal:

```bash
ollama serve
```

Confira a API local:

```bash
curl http://127.0.0.1:11434/api/tags
```

### Comunicação local com o Ollama

O React chama comandos assíncronos Tauri; o backend Rust faz as requisições para o endereço configurado, que deve ser HTTP em loopback (`localhost` ou `127.0.0.1`). Assim, o WebView não acessa a API do Ollama diretamente e não precisa de configuração CORS. O backend rejeita endereços remotos. Mantenha o Ollama vinculado a loopback; não exponha a API em `0.0.0.0`.

## Pesquisa na web

O J busca fontes automaticamente para perguntas sobre fatos externos, lançamentos, notícias e versões públicas. Pergunte **“Como está o lançamento do GTA VI?”** para testar. **“Pesquise sobre…”** também aciona a busca. Quando a resposta anterior teve fontes, uma continuação curta como **“E no PC?”** pode reaproveitar o assunto da pesquisa.

Perguntas sobre a data e o horário usam o relógio do sistema. Perguntas sobre o computador usam uma nova leitura da mesma coleta que alimenta o dashboard. O espaço disponível é consultado com `df` para os sistemas de arquivos de `/` e da pasta pessoal, que podem compartilhar o mesmo volume. Em uma comparação como **“Minha versão do Fedora é a mais recente?”**, o J consulta a versão instalada e pesquisa a versão pública separadamente. Só os termos públicos da pesquisa vão ao buscador.

O J examina os trechos retornados pelo SearXNG e pode fazer uma consulta complementar quando a primeira traz pouca evidência pertinente. O Ollama recebe até quatro trechos. Em resumos de pesquisa, o J confere a correspondência entre cada achado e o trecho citado antes de exibi-lo. A interface mostra os links usados e informa limites da evidência ou falhas da busca. A integração usa os trechos do buscador, sem baixar as páginas completas.

### Medir a demora de uma resposta

O envio passa pelo roteamento no WebView. Comandos, projetos e arquivos têm rotas próprias. Perguntas sobre o computador aguardam uma leitura local em uma tarefa Rust de bloqueio. A amostragem de uso da CPU exige duas leituras de `/proc/stat` com 250 ms de intervalo e só entra no caminho do chat quando o uso da CPU faz parte da resposta. O painel continua coletando suas próprias amostras.

Para o Ollama, o J envia as instruções de sistema, os turnos inteiros mais recentes da conversa e a pergunta atual. O orçamento é de 10.000 caracteres Unicode, 6.500 para pesquisa e 5.500 para redação. Instruções e pergunta atual têm prioridade mesmo se excederem o orçamento. Fontes anexadas a respostas antigas, turnos de ferramentas locais e mensagens pendentes ou com falha ficam fora do contexto. O histórico completo continua no SQLite. A pesquisa, quando indicada, roda no Rust antes da geração e acrescenta evidências ao prompt. O limite conjunto de busca é de 13 s. Redações e pesquisas verificadas exibem o texto após validação.

**Como ler os tempos.** Na resposta, *Primeiro texto* vai do início do envio até o commit de layout que contém texto no chat selecionado. *Total* termina quando a conclusão chega ao WebView. *Pesquisa*, *Contexto* e *Geração* medem etapas da solicitação. Nas novas respostas, *Contexto* exclui o tempo aguardando o coletor do computador. *Ollama* vem do servidor. A taxa em tok/s usa apenas os tokens e o tempo de avaliação da saída. Várias dessas medidas se sobrepõem. N/D indica medição indisponível, inclusive quando a conversa estava fora da tela. A reprodução pode continuar depois de *Total*.

Para executar o ensaio sintético na raiz do repositório:

```bash
node scripts/bench-chat.mjs
ollama ps
node scripts/bench-chat.mjs --ollama
```

O primeiro comando mede a preparação do contexto em Node. O último envia ao serviço local a mesma pergunta sobre RAM em dois chats novos e depois com histórico sintético longo, usando o preparador de mensagens do J, streaming, `think: false` e `keep_alive: "5m"`. Use `BENCH_MODEL` para testar outro modelo já instalado. A saída traz contagens e milissegundos. `residentBefore` consulta `/api/ps` antes de cada envio. Na API, *firstMs* marca a chegada do primeiro fragmento textual. Para comparar com o desktop, envie “Responda em uma frase: o que é memória RAM?” em **Nova conversa**, repita em outra conversa nova e depois em uma conversa longa de teste. Repita a sequência sob a mesma carga. Para uma execução fria, aguarde a expiração normal do modelo e confirme sua ausência em `ollama ps`. Registre se o prefixo do prompt já foi usado, pois a repetição pode aproveitar o cache do servidor.

No Fedora, use `ollama ps` para conferir a janela e a divisão CPU/GPU, `vmstat 1` para atividade de CPU e swap, `free -h` para memória disponível e `nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total --format=csv -l 1` para amostras da GPU. Em **IA → Manter modelo carregado**, 5 minutos é o padrão. A opção de 10 minutos pode evitar uma nova carga entre perguntas espaçadas e mantém os pesos e o contexto ocupando RAM/VRAM por mais tempo. **Descarregar ao terminar** libera esses recursos depois da resposta. A chegada da primeira pergunta após a expiração continua incluindo a carga.

**Diagnóstico opcional.** No console do WebView de desenvolvimento, execute os comandos abaixo antes de uma conversa de teste. As marcas ficam em memória e contêm identificadores, tempos, opções e contagens. As mensagens, os arquivos e as transcrições ficam fora dessas marcas.

```js
localStorage.setItem("jarvis.chat.metrics", "1")
localStorage.setItem("aurion.voice.metrics", "1")
// Depois do teste
console.table(performance.getEntriesByType("mark")
  .filter(entry => entry.name.startsWith("j."))
  .map(({ name, startTime, detail }) => ({ name, startTime, ...detail })))
// Desativar para os próximos envios
localStorage.removeItem("jarvis.chat.metrics")
localStorage.removeItem("aurion.voice.metrics")
```

Em `j.chat.completed`, `routeMs` mede o roteamento, `localMs` a espera pelo coletor quando usado e `searchMs` a busca no backend. `contextChars` conta unidades UTF-16 das mensagens preparadas no WebView, antes de acrescentar evidências no Rust. Os tokens efetivos e `loadMs`, `promptMs` e `evalMs` vêm do último evento do Ollama, com as durações convertidas de ns para ms. Na redação, os contadores do servidor correspondem à última chamada e `generationMs` abrange o conjunto de chamadas. O chat simples usa `/api/chat` com timeout de 120 s. A janela de contexto e o limite de saída padrão vêm do servidor/modelo. Pedidos diretos curtos e ditados desativam pensamento. Pedidos complexos digitados seguem a opção do modelo. O cancelamento interrompe a espera HTTP e o streaming. Uma nova tentativa é explícita.

No ditado, compare `j.voice.job.recording`, `transcribing` e `finished` do mesmo `jobId`. Na conversa contínua, `j.voice.transcript` traz a duração do PCM enviado (`clipMs`), a espera desde o último quadro detectado como voz até iniciar a transcrição (`endpointMs`) e o tempo de transcrição observado pelo worker (`transcriptionMs`). Compare a marca do texto ou da transcrição com o primeiro `playing` do mesmo pedido. Para cada trecho do Piper, `j.voice.job.synthesizing` até `j.voice.job.playing` inclui a síntese do WAV e a abertura do player. `playing` registra o início do processo de reprodução. A latência acústica do dispositivo exige uma medição externa.

**Condições da validação.** Usamos o WebView Tauri real em sessão Wayland virtual, perfil temporário, histórico sintético, Ollama e RTX 2050 reais. A entrada de voz foi sintetizada e reproduzida como PCM de 16 kHz. Whisper e Piper usaram motores e pesos instalados. A saída física foi simulada. Para repetir com voz humana, use a seção de teste da entrada de áudio e registre separadamente o fim da fala, a transcrição exibida e o primeiro som audível. O SearXNG local estava indisponível nesta execução. Os testes Rust de loopback cobrem também uma busca bem-sucedida.

#### Amostra no Fedora KDE 44

A tabela usa a pergunta sobre RAM, `qwen3.5:4b`, janela 4096 e retenção de 5 minutos. A execução fria começou após expiração natural, confirmada pela API. As etapas do servidor vieram do evento NDJSON final, observado por um intermediário HTTP de loopback. Primeiro texto e total foram observados no DOM a partir do clique em enviar. Cada célula mostra **antes → depois**, em segundos, exceto tokens.

| Cenário no J | Carga | Avaliação do prompt | Primeiro texto | Avaliação da saída | Total no WebView | Tokens entrada / saída |
|---|---:|---:|---:|---:|---:|---:|
| Nova, fria | 8,214 → 6,931 | 0,613 → 0,566 | 8,929 → 7,557 | 2,751 → 2,624 | 11,642 → 10,185 | 203/44 → 203/47 |
| Mesma pergunta, nova, aquecida | 0,001 → 0,001 | 0,128 → 0,124 | 0,198 → 0,182 | 2,886 → 2,217 | 3,089 → 2,396 | 203/45 → 203/40 |
| 160 mensagens no histórico, aquecida | 0,001 → 0,001 | 2,591 → 2,519 | 2,763 → 2,606 | 3,657 → 2,833 | 6,378 → 5,430 | 2.348/53 → 2.348/46 |

São execuções individuais com comprimentos de saída diferentes. As medidas mais diretamente associadas às correções foram a mediana de digitação no histórico sintético (26 → 13 ms, 20 edições) e a coleta sem uso de CPU (314 → 84 ms, cinco chamadas). A maior lacuna de um temporizador de 20 ms durante o streaming longo foi de 77 → 39 ms. O terminal com o mesmo payload aquecido levou 0,117 → 0,131 s até o primeiro fragmento. O comando simples do CLI, com 25 tokens de entrada, terminou em 2,93 s na validação final.

O PCM de ditado tinha 3,829 s. Do estado de transcrição ao rascunho disponível passaram 1,085 → 1,019 s. Do início da captura solicitada ao início do player simulado passaram 8,807 → 9,847 s. O texto reconhecido diferiu da pergunta digitada, acionou a leitura do computador e as respostas tiveram 43 → 64 tokens. No modo contínuo, a medição final registrou 832 ms do último quadro de voz até o início da transcrição, 1.792 ms de transcrição e 1.313 ms entre a primeira síntese e a abertura do player. O atraso anterior de cerca de 70 s não se repetiu nessa matriz.

### Redação ENEM

Pedidos de redação passam por planejamento e revisão antes da entrega. O padrão é de quatro parágrafos, com tese, dois argumentos, repertório identificável e proposta de intervenção. É possível pedir outro número de parágrafos. Se o pedido determinar que apenas o texto fornecido seja usado, o J mantém essa base local. A redação revisada aparece em prosa; fontes e limitações ficam abaixo. Os tempos de pesquisa, preparação do contexto e geração são registrados no histórico.

### SearXNG local sem chave do Ollama

O endereço padrão do SearXNG é `http://127.0.0.1:8888`. Para usar outra porta local, defina `AURION_SEARXNG_URL` no ambiente do processo que inicia o J. O SearXNG encaminha a consulta aos buscadores habilitados. A geração da resposta segue no Ollama local.

No Fedora, instale o Podman se precisar, com `sudo dnf install podman`. Configure a instância e inicie o contêiner:

```bash
searx_dir="${XDG_CONFIG_HOME:-$HOME/.config}/aurion/searxng"
mkdir -p "$searx_dir"
if [ ! -f "$searx_dir/settings.yml" ]; then
  searx_secret="$(python3 -c 'import secrets; print(secrets.token_hex(32))')"
  cat > "$searx_dir/settings.yml" <<EOF_SETTINGS
use_default_settings: true
server:
  secret_key: "$searx_secret"
  limiter: false
search:
  formats:
    - html
    - json
EOF_SETTINGS
fi

podman run -d --name aurion-searxng -p 127.0.0.1:8888:8080 \
  -v "$searx_dir:/etc/searxng:Z" docker.io/searxng/searxng:latest
```

Depois que o serviço iniciar, teste a busca e abra o Aurion:

```bash
curl -fsS -G 'http://127.0.0.1:8888/search' \
  --data-urlencode 'q=Fedora Linux' --data 'format=json'

npm run tauri dev
```

Se o contêiner já existir e estiver parado, use `podman start aurion-searxng`. Se o JSON vier com poucos ou nenhum resultado, teste outra consulta e confira os motores da instância pelo endereço local.

### Serviço de busca do Ollama

Quando `OLLAMA_API_KEY` estiver configurada no ambiente do aplicativo, a integração existente usa a busca do Ollama por padrão. Para selecionar o SearXNG nesse ambiente, defina também `AURION_SEARXNG_URL`.

Crie uma chave em [Ollama](https://ollama.com/settings/keys) e execute o comando abaixo na pasta do projeto. Cole a chave quando o terminal pedir e pressione Enter. A digitação fica oculta. O aplicativo lê a chave pelo ambiente do backend.

```bash
(
  read -rsp 'Chave do Ollama: ' OLLAMA_API_KEY &&
  printf '\n' &&
  export OLLAMA_API_KEY &&
  npm run tauri dev
)
```

Para conferir a chave sem imprimi-la, execute:

```bash
(
  read -rsp 'Chave do Ollama: ' OLLAMA_API_KEY || exit
  printf '\n'
  printf 'Authorization: Bearer %s\n' "$OLLAMA_API_KEY" |
    curl -sS --max-time 15 -o /dev/null -w 'HTTP %{http_code}\n' \
      --header @- --json '{"query":"Fedora Linux","max_results":1}' \
      https://ollama.com/api/web_search
)
```

Um HTTP 200 confirma o acesso. Para HTTP 401, confira a chave criada em ollama.com e inicie o Aurion com ela. Para HTTP 403, verifique o acesso à busca no painel da sua conta Ollama. Se o serviço retornar HTTP 402, verifique faturamento ou use o SearXNG local.

## Navegação no Firefox

No Fedora KDE, instale o Firefox nativo ou o Flatpak `org.mozilla.firefox` e inicie o J com `npm run tauri dev`. Digite um comando ou diga-o usando o Ditado ou a Conversa por voz. Em Ditado, revise e envie a transcrição. Em Conversa por voz, o J envia o pedido e lê o resultado automaticamente.

- “Jota, abra o ChatGPT no navegador.”
- “Jota, abra o Spotify no navegador.”
- “Abra https://www.mozilla.org no Firefox.”
- “Jota, abra o YouTube.”
- “Jota, pesquise inteligência artificial na educação.”
- “Jota, pesquise receitas de pão em uma nova janela.”
- “Abra uma receita de bolo no navegador.”
- “Abra uma nova janela e pesquise receita de bolo.”
- “Jota, abra o canal Alô Zoca no YouTube.”
- “Procure o canal Dona Zoca no YouTube.”
- “Jota, abra o vídeo *nome do vídeo* no YouTube.”

O J solicita uma aba por padrão. Para uma nova janela, diga “em uma nova janela”. O Firefox pode iniciar com o perfil padrão quando há uma só instalação e nenhuma sessão aberta. Quando uma instalação está em uso, o J tenta reutilizar a sessão gráfica existente. Se houver instalações ou sessões concorrentes, ou se o Firefox foi iniciado com um perfil explícito que o J não consegue reutilizar com segurança, deixe apenas a instalação desejada aberta em uma sessão padrão. O J confirma o encaminhamento do comando ao Firefox. O carregamento das páginas e a reprodução de vídeos ficam a cargo do navegador. [Parâmetros do Firefox](https://firefox-source-docs.mozilla.org/browser/CommandLineParameters.html) · [Referência do Flatpak](https://docs.flatpak.org/en/latest/flatpak-command-reference.html)

“Pesquise [assunto]” abre resultados no DuckDuckGo. Para receber uma resposta com evidências no chat, diga “pesquise na web e cite fontes”. Na busca por um canal ou vídeo, o J usa o serviço de pesquisa configurado na seção [Pesquisa na web](#pesquisa-na-web). Se aparecerem opções, clique no nome ou diga “abra a segunda opção”. Se a busca falhar ou não houver correspondência confiável, o J oferece pesquisar no próprio YouTube. Você pode cancelar uma navegação em andamento ou trocar de conversa durante a busca. Pedidos já encaminhados ao Firefox podem aparecer no navegador.

“Abra o aplicativo Spotify” procura o executável `spotify` ou o Flatpak `com.spotify.Client`. Quando o aplicativo está ausente, o J oferece abrir o Web Player e aguarda confirmação. “Abra o Spotify no navegador” abre diretamente o Web Player. “Abra o aplicativo ChatGPT” oferece o site para confirmação. [Spotify para Linux](https://www.spotify.com/ag/download/linux/) · [Spotify no Flathub](https://flathub.org/en/apps/com.spotify.Client)

O histórico e a exportação guardam o texto enviado. O J pode interpretar “na vegador” como destino em um pedido claro e mantém a transcrição recebida no chat. Quando você escolhe uma opção, o J guarda seu destino em um campo separado para permitir uma nova tentativa. Mensagens de navegação ficam fora do contexto do Ollama. A abertura no Firefox e as pesquisas recusam entradas com credenciais identificáveis. O Firefox e os serviços de pesquisa seguem suas próprias configurações de histórico.

## Comandos personalizados

Abra **Workspace local → Configurações → Comandos**. Clique em **Novo comando** ou escolha um dos exemplos de Spotify, VS Code e Spotify no navegador. Edite o nome, informe uma frase por linha e selecione a ação. Os exemplos abrem um formulário para revisão e ficam ocultos quando já existe um comando para o mesmo destino.

1. Para **Abrir aplicativo instalado**, escolha o aplicativo. O J verifica `spotify` ou o Flatpak `com.spotify.Client`, `code` ou `com.visualstudio.code` e lista entradas gráficas visíveis que pode abrir com `gio` no Fedora. [Spotify no Flathub](https://flathub.org/en/apps/com.spotify.Client) · [VS Code no Flathub](https://flathub.org/en/apps/com.visualstudio.code)
2. Para **Abrir site no Firefox**, informe um endereço HTTP ou HTTPS e escolha aba ou janela.
3. Para **Abrir programa com argumentos**, informe um executável ELF pelo nome no PATH ou por caminho absoluto. Escreva cada argumento em uma linha. Por exemplo, use o programa `flatpak` com as linhas `run` e `com.spotify.Client`. Clique em **Revisar ação** para conferir os valores, depois em **Salvar comando**. O backend passa os argumentos separadamente e recusa scripts, shells, interpretadores, ferramentas comuns de elevação e opções arbitrárias do Flatpak.

Com o comando salvo, clique em **Testar** para solicitar uma abertura e ver o resultado. Use **Editar**, o seletor de estado ativo ou **Excluir** para gerenciar a configuração. O arquivo `commands.json` fica no diretório de dados do J, separado do SQLite de conversas.

Você pode escrever “Abre o Spotify”, ditar e revisar, ou usar a Conversa por voz. Com um comando de aplicativo ativo, “Abre o Spotify” usa esse comando. “Abra o Spotify no navegador” encaminha a abertura do site. A opção **Pedir confirmação antes de executar** controla comandos inequívocos. Para várias opções, escolha pelo botão ou diga “segunda opção”. Uma confirmação se refere ao último pedido da conversa e expira ao trocar de conversa ou iniciar outro pedido. O controle de cancelamento pode interromper uma ação antes de enviá-la ao sistema.

O J interpreta algumas variações e, em transcrições duvidosas, pede confirmação para o destino concreto. “A vida é Spotify” pode produzir uma pergunta, e a transcrição permanece visível como recebida. O Whisper continua em português com a configuração de áudio existente. A opção `--prompt` do Whisper altera o contexto do decodificador, por isso as frases cadastradas são usadas na interpretação posterior. [Opções do Whisper CLI](https://github.com/ggml-org/whisper.cpp/blob/master/examples/cli/cli.cpp)

## Projetos locais

Abra **Workspace → Projetos → Adicionar projeto → Selecionar pasta** e escolha uma pasta no seletor nativo. Revise o nome sugerido e, se quiser, preencha descrição, categoria, tecnologias separadas por vírgulas e endereço do repositório. O J verifica nomes de arquivos na raiz, como `package.json`, `Cargo.toml` e `README.md`, e sugere Rust quando encontra `Cargo.toml`. Você pode editar essa sugestão.

- Pesquise por nome, descrição, categoria ou tecnologia. Use **Opções** para favoritar, arquivar, editar ou remover o cadastro. Filtros separam ativos e arquivados.
- Abra o projeto para ver os detalhes, ler o README da raiz, consultar as conversas vinculadas ou abrir a pasta, o VS Code ou o endereço do repositório. O VS Code precisa disponibilizar o comando `code` no PATH.
- Se a pasta mudar de lugar, use **Editar ou alterar pasta** para selecionar o novo caminho. O cadastro e os vínculos são preservados. A remoção de um cadastro preserva a pasta, seus arquivos e as conversas.
- No chat, use **Projeto da conversa** para vincular o projeto ou escolha **Sem projeto** para desvincular. Cada conversa tem seu próprio vínculo.

Exemplos no chat e na conversa por voz

- “Abra este projeto no VS Code.”
- “Leia o README deste projeto.”
- “Abra o OdontoFlow no VS Code.”

O J oferece opções quando há nomes semelhantes ou quando “este projeto” não identifica um vínculo. O SQLite guarda os cadastros e os vínculos. A seleção e os detalhes verificam a raiz, e o conteúdo do README é lido mediante pedido explícito. Se a pasta for um repositório, o painel **Git local** pode mostrar branch, último commit, arquivos com alterações e remoto. Essas consultas usam comandos de leitura com argumentos separados e sem gravar o índice. A ausência do Git afeta apenas a detecção do remoto e as informações Git.

## GitHub em Projetos

### Configurar a conexão da conta

1. No GitHub, abra **Settings → Developer settings → GitHub Apps → New GitHub App**. Escolha um nome e preencha a página inicial com a URL do projeto ou outra página que o identifique. [Registro oficial de um GitHub App](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app)
2. Ative **Enable Device Flow** e mantenha a expiração dos tokens ativada. O fluxo por código usa o navegador para autorizar a conta. Callback e webhook são dispensáveis nesse fluxo. Para o seu próprio uso, escolha a instalação apenas na sua conta. [Autorização por dispositivo](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app#using-the-device-flow-to-generate-a-user-access-token)
3. Em **Repository permissions**, mantenha **Metadata → Read-only**. Essa é a permissão usada para consultar metadados e linguagens. Para consultar um repositório privado, instale o GitHub App na conta ou organização que tem acesso ao repositório e selecione-o na instalação. O GitHub limita o acesso ao que a instalação e o usuário autorizado podem ver. [Permissões e endpoints oficiais](https://docs.github.com/en/rest/repos/repos?apiVersion=2026-03-10)
4. Copie apenas o **Client ID** do GitHub App e cole em **J → Configurações → IA → GitHub**. Clique em **Conectar conta**, abra a página de autorização pelo botão e digite o código exibido pelo J. A configuração mostra a conta quando a autorização e o armazenamento seguro terminarem.
5. Use **Atualizar conexão** para verificar a conta novamente. **Desconectar conta** remove a credencial no dispositivo. A autorização no GitHub pode ser revogada em **Settings → Applications → Authorized GitHub Apps**. [Renovação de tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens)

No Fedora, a conexão usa `secret-tool` do `libsecret` e um chaveiro desbloqueado compatível com Secret Service, como o KWallet com essa interface ou o GNOME Keyring. O J guarda os tokens apenas no chaveiro e avisa quando ele não está disponível. O cadastro local e a consulta de repositórios públicos permanecem disponíveis sem conta conectada. O Client ID é público. Mantenha segredos, chaves privadas e tokens fora dos arquivos de configuração.

### Importar e revisar

- Em **Adicionar projeto**, selecione uma pasta ou informe um endereço de repositório em **Endereço do repositório**. Se a pasta for Git e tiver um remoto GitHub adequado, o J sugere o endereço. Endereços HTTPS, `git@github.com:dono/repositorio.git` e `ssh://git@github.com/dono/repositorio.git` são aceitos.
- Use **Buscar dados do GitHub**. A revisão mostra os valores atuais e os disponíveis no GitHub. Marque os campos que quer substituir, clique em **Aplicar dados revisados** e depois em **Salvar projeto**. Você continua escolhendo a categoria e pode editar as tecnologias sugeridas.
- Nos detalhes, **Atualizar dados do GitHub** abre a mesma revisão. Uma falha preserva os dados salvos. Os detalhes informam a última importação e sinalizam cópias de pelo menos sete dias.
- Um cadastro feito apenas pelo endereço exibe **Sem pasta local vinculada** e mantém indisponíveis as ações locais. Use **Vincular pasta local** quando os arquivos estiverem no computador. A clonagem fica para uma etapa futura.

### Calendário de contribuições

Na lista de **Projetos**, abra **Calendário de contribuições** e escolha o ano. Passe o mouse ou use Tab e as setas para consultar a data e a contagem de cada quadrado. O gráfico usa as datas, níveis e totais entregues pela API GraphQL para a conta conectada. A visibilidade de contribuições privadas ou internas depende do que o GitHub devolve com a autorização concedida. O calendário da conta pode diferir do gráfico exibido no perfil por essas permissões. [Referência do calendário GraphQL](https://docs.github.com/en/graphql/reference/users#contributioncalendar)

## Conversa por voz no Fedora

Instale as ferramentas abaixo na sessão de usuário que roda o Aurion. A voz usa a entrada e a saída padrão configuradas no Fedora. Depois da instalação e dos downloads, gravação, transcrição e síntese funcionam localmente.

```bash
sudo dnf install pipewire-utils wireplumber git cmake gcc-c++ make curl python3 python3-pip

voice_dir="${XDG_DATA_HOME:-$HOME/.local/share}/br.com.jarvis.ai/voice"
mkdir -p "$voice_dir"
whisper_src="$(mktemp -d)/whisper.cpp"
git clone --depth 1 --branch v1.9.6 https://github.com/ggml-org/whisper.cpp.git "$whisper_src"
cmake -S "$whisper_src" -B "$whisper_src/build" \
  -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF \
  -DCMAKE_INSTALL_PREFIX="$voice_dir/whisper"
cmake --build "$whisper_src/build" --config Release --parallel
cmake --install "$whisper_src/build"
curl -fL --retry 2 -o "$voice_dir/ggml-base.bin" \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin

python3 -m venv "$voice_dir/venv"
"$voice_dir/venv/bin/python" -m pip install 'piper-tts==1.8.0'
piper_source="https://huggingface.co/rhasspy/piper-voices/resolve/2f358b6a560e3a913ebf509b2f3344f20b367f94/pt/pt_BR/faber/medium"
for file in pt_BR-faber-medium.onnx pt_BR-faber-medium.onnx.json MODEL_CARD; do
  curl -fL --retry 2 -o "$voice_dir/$file" "$piper_source/$file"
done
```

O Aurion procura o Whisper e o Piper nos caminhos instalados acima e aceita os executáveis `whisper-cli` e `piper` no PATH como alternativa. Para usar outra pasta com os modelos e executáveis locais, defina `AURION_VOICE_DIR` no ambiente do processo Tauri. O arquivo `ggml-base.bin` deve ser a versão multilíngue. O Whisper recebe `-l pt` e transcreve sem traduzir. A voz Faber é `pt_BR`.

Se o modelo base trocar ou omitir palavras, experimente o Whisper small multilíngue. Ele ocupa mais espaço e pode levar mais tempo para transcrever. Defina `AURION_WHISPER_MODEL=base` ou `AURION_WHISPER_MODEL=small` ao iniciar o J para usar o mesmo modelo no ditado, no chamado e na conversa contínua. O padrão, `auto`, dá preferência ao Small quando instalado e usa o Base quando o Small está ausente.

```bash
voice_dir="${XDG_DATA_HOME:-$HOME/.local/share}/br.com.jarvis.ai/voice"
curl -fL --retry 2 -o "$voice_dir/ggml-small.bin.part" \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin &&
mv "$voice_dir/ggml-small.bin.part" "$voice_dir/ggml-small.bin"
```

### Fontes e licenças

- O [whisper.cpp](https://github.com/ggml-org/whisper.cpp/blob/v1.9.6/LICENSE) e os [pesos Whisper em formato GGML](https://huggingface.co/ggerganov/whisper.cpp) usam MIT.
- O [motor Piper](https://github.com/OHF-Voice/piper1-gpl/blob/main/COPYING) usa GPLv3 e roda como executável separado. A revisão indicada do [modelo Faber](https://huggingface.co/rhasspy/piper-voices/commit/2f358b6a560e3a913ebf509b2f3344f20b367f94) foi treinada com um conjunto CC0 e parte da base Hi-Fi TTS de Cori Samuel (leitora 92), sob CC BY 4.0. Preserve essa atribuição conforme o [guia de licenças das vozes do Piper](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md). Os pesos são baixados separadamente do aplicativo.

### Teste no Aurion

1. Confira os dispositivos padrão no painel de som do Fedora ou com `wpctl status`. Abra o aplicativo com `npm run tauri dev` e confirme que o modelo Ollama aparece como pronto na aba **IA**.
2. Selecione **Ditado** em **Modo de voz**. Clique no microfone, espere aparecer **Gravando · pode falar**, fale em português e clique novamente para transcrever. A gravação também termina ao atingir 60 segundos. Revise a transcrição acrescentada ao rascunho e clique em enviar.
3. Aguarde a primeira frase da resposta. Em um envio por ditado, o Aurion sintetiza trechos em ordem enquanto o Ollama ainda pode estar gerando. O texto completo aparece normalmente. Use o botão de voz para interromper a leitura sem cancelar o chat. **Ouvir resposta** também permite reproduzir uma resposta escrita ou já salva.
4. Para falar em vários turnos, instale o Vosk e selecione **Conversa por voz → Iniciar conversa por voz**. Espere **Ouvindo**, faça uma pergunta e deixe uma pausa. O J a envia, exibe a transcrição e a resposta no histórico, lê a resposta em voz alta e volta a **Ouvindo**. O rascunho digitado fica no campo de mensagem. A captura usa áudio mono de 16 kHz e encerra cada trecho após cerca de 800 ms de silêncio ou 24 segundos de gravação.
5. Da segunda pergunta em diante, fale diretamente quando o J estiver ouvindo. Use **Pausar microfone** para suspender a captura ou **Parar resposta** para interromper a leitura e a geração em andamento. A sessão termina ao clicar em **Encerrar conversa por voz**, trocar de conversa, selecionar Ditado ou fechar a janela. A escuta por nome volta ao estado configurado anteriormente.

Os arquivos temporários de áudio e de texto são removidos ao terminar a operação. Só o conteúdo enviado entra no histórico de conversas.

Na leitura, o Aurion usa o texto dos títulos, listas e links, omite emojis e anuncia a presença de blocos de código. O Markdown original continua disponível na conversa, na cópia e na exportação.

O controle **Volume da voz do Aurion** é salvo neste dispositivo e vale a partir da próxima reprodução ou do próximo trecho. Em 100%, o Aurion reproduz o sinal original. Ele não amplifica o sinal nem altera a saída padrão do Fedora. Se o volume estiver baixo em 100%, confira o fluxo **Aurion** e o dispositivo de saída no painel de som enquanto a voz está tocando.

### Chamar o J por “Jota” no Fedora

A escuta por nome começa pausada. Instale o Whisper como descrito acima e adicione o detector no mesmo diretório de voz. Os comandos abaixo usam Python, curl e unzip e podem ser executados com a conta do usuário.

```bash
voice_dir="${AURION_VOICE_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/br.com.jarvis.ai/voice}"
wake_dir="$voice_dir/wake"
mkdir -p "$wake_dir"
python3 -m venv "$wake_dir/venv"
"$wake_dir/venv/bin/python" -m pip install 'vosk==0.3.45'
curl -fL --retry 2 -o "$wake_dir/vosk-model-small-pt-0.3.zip" \
  https://alphacephei.com/vosk/models/vosk-model-small-pt-0.3.zip
unzip -n "$wake_dir/vosk-model-small-pt-0.3.zip" -d "$wake_dir"
```

No chat, selecione **Ativar escuta por Jota**. Quando o indicador mostrar **Aguardando “Jota”**, diga “Oi, Jota, como está meu computador?” de uma vez. Se disser só “Jota”, aguarde o aviso **Estou ouvindo. Pode falar.** e faça o pedido em até oito segundos. O chamado segue o modo selecionado. Em Ditado, a fala vai para o rascunho. Em Conversa por voz, o primeiro pedido inicia a sessão e é enviado automaticamente. A gravação manual e a leitura fora de uma sessão suspendem temporariamente a escuta de fundo.

Em **Dashboard → IA → Escuta por Jota**, é possível manter o J na bandeja ao fechar a janela ou iniciar o J na bandeja após o login. O login preserva a escolha entre escutar e ficar pausado. Use o menu da bandeja para abrir o J, pausar ou retomar a escuta, ou encerrar o processo. Para o login, prefira o aplicativo instalado em um caminho permanente. A sessão do KDE controla se a janela que reapareceu também recebe foco.

O [Vosk](https://github.com/alphacep/vosk-api/blob/master/COPYING) e o [modelo português de 31 MB](https://alphacephei.com/vosk/models) usam Apache 2.0 e funcionam offline depois de instalados. O J verifica se “jota” está no vocabulário e configura uma gramática curta com saudações, alternativas e sons desconhecidos. A detecção usa o áudio e mantém até 3,2 segundos em memória para preservar o começo da frase. O Whisper transcreve em português depois do chamado e do fim da fala. Somente o áudio da fala ativada usa um WAV temporário, removido após a transcrição ou o cancelamento. A captura de fundo não depende do Ollama nem usa VRAM.

Ruído, sotaques e conversas que começam com um nome parecido podem afetar a detecção. Se o PipeWire perder áudio, o indicador mostra o erro e a escuta tenta reconectar ao microfone padrão. O modelo não identifica quem falou.

### Interromper uma resposta e ajustar o áudio

- **“Jota” ou botão** é o padrão. Diga “Jota” durante a resposta para parar e continue com a pergunta na mesma frase ou depois do aviso. O Vosk é usado aqui mesmo com a escuta de fundo desativada. O botão **Parar resposta** também funciona enquanto o J está pensando.
- **Fala ou botão** usa o nível de ruído recente e exige várias janelas de energia com variação de amplitude. A captura preserva o início da fala. O ajuste padrão exige 480 ms de som compatível com fala. Use `AURION_VOICE_INTERRUPT_MS` (240 a 1200 ms) e `AURION_VOICE_RMS` (60 a 4000 em PCM de 16 bits, padrão 180) antes de iniciar o aplicativo. Música com voz, fala de outras pessoas e eco podem passar pelo filtro. Prefira fones ou uma entrada com cancelamento de eco para usar essa opção.
- **Somente botão** fecha a captura enquanto há uma resposta. Nas três opções, o J aguarda de 240 a 450 ms ao reabrir a escuta após a reprodução para reduzir o eco residual.

O J segue os dispositivos padrão do PipeWire, selecionáveis em **Configurações do Sistema → Áudio** no KDE. Se você já usa um par de nós com cancelamento de eco do PipeWire, inicie o aplicativo configurando os nomes desses nós. A entrada recebe áudio filtrado e a saída fornece a referência de áudio do Piper ao filtro. Use `wpctl status -n` para conferir os nomes. Consulte a configuração do [módulo de cancelamento de eco do PipeWire](https://docs.pipewire.org/1.2/page_module_echo_cancel.html).

```bash
AURION_VOICE_SOURCE=nome_da_fonte_filtrada \
AURION_VOICE_SINK=nome_da_saida_de_referencia \
npm run tauri dev
```

Para rodar os testes da captura simulada e das pronúncias sintéticas, instale também eSpeak NG e FFmpeg e execute na raiz do projeto:

```bash
JOTA_TEST_MODEL="$wake_dir/vosk-model-small-pt-0.3" PYTHONDONTWRITEBYTECODE=1 \
  "$wake_dir/venv/bin/python" -m unittest discover -s tests -p test_wake_worker.py -v
```

### Testar a entrada de áudio

Se a transcrição chegar com palavras trocadas ou faltando, grave a mesma frase fora do Aurion e ouça a entrada padrão do Fedora. O teste grava oito segundos. Conte um segundo antes de falar e deixe uma pausa depois da última palavra.

```bash
audio_test_dir="$(mktemp -d)"
pw-record --rate=16000 --channels=1 --format=s16 --sample-count=128000 "$audio_test_dir/ditado.wav" &&
pw-play "$audio_test_dir/ditado.wav"
```

Se a gravação já sair cortada, abafada ou distorcida, confira a fonte padrão e o nível de entrada em Configurações do Sistema → Áudio. Se a gravação estiver clara, compare a transcrição da mesma amostra usando os modelos instalados:

```bash
voice_dir="${AURION_VOICE_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/br.com.jarvis.ai/voice}"
for modelo in ggml-base.bin ggml-small.bin; do
  [ -s "$voice_dir/$modelo" ] || continue
  printf '\n%s\n' "$modelo"
  "$voice_dir/whisper/bin/whisper-cli" --no-gpu -l pt -nt \
    -m "$voice_dir/$modelo" -f "$audio_test_dir/ditado.wav"
done
```

O teste usa a amostra local. Os modelos comparam a mesma entrada, independente do Ollama.

## Execução e build

| Comando | Finalidade |
| --- | --- |
| `npm run tauri dev` | Inicia a aplicação desktop em modo de desenvolvimento. |
| `npm run dev` | Inicia somente o servidor de desenvolvimento web do Vite. |
| `npm run build` | Verifica os tipos TypeScript e gera os arquivos web de produção. |
| `npm run tauri build` | Gera o pacote desktop com Tauri para a plataforma local. |

O suporte a RPM aparece como meta na especificação do produto, mas a configuração e o resultado do empacotamento ainda precisam ser validados no Fedora.

## Privacidade e segurança

- As mensagens são enviadas pelo backend Rust ao Ollama local. O histórico principal fica em SQLite no diretório de dados do aplicativo Tauri (`jarvis.db`); a chave `jarvis.conversations` do WebView é mantida como cópia de compatibilidade e fonte da importação legada.
- O padrão aponta para loopback (`127.0.0.1`); não configure um servidor remoto se quiser manter o processamento nesta máquina.
- O download inicial do Ollama e do modelo requer internet. Este protótipo não chama uma API comercial.
- O app não captura áudio atualmente. Não há gravação de áudio ou transcrição implementada.
- `.env.local` pode conter configurações locais; nunca adicione arquivos `.env` ao Git. O `.env.example` deve conter somente valores públicos e genéricos.
- Permissões por projeto, confirmação de ações do agente e ativação pela frase “Ei, Aurion” ainda não foram implementadas. A coleta de temperatura e estatísticas da GPU depende do driver e dos sensores disponíveis; velocidade da RAM pode não estar acessível sem uma fonte EDAC/SMBIOS legível.

## Estrutura do repositório

```text
.
├── public/                 # Recursos estáticos da interface
├── src/
│   ├── app/                # Entrada do React, composição, layout e estilos da janela
│   ├── components/         # Controles e apresentação reutilizáveis
│   ├── features/
│   │   ├── chat/           # Conversas, histórico, compositor e preparação das mensagens
│   │   ├── files/          # Ferramentas locais e apresentação dos resultados
│   │   ├── github/         # Conexão da conta e calendário de contribuições
│   │   ├── projects/       # Cadastro de pastas e integração com conversas
│   │   ├── system/         # Coleta, contexto e dashboard do computador
│   │   ├── voice/          # Ditado, leitura e ativação por Jota
│   │   └── web-search/     # Consultas públicas e fontes das respostas
│   ├── services/           # Comunicação com o Ollama pelo Tauri
│   └── assets/             # Recursos da interface
├── src-tauri/              # Aplicação nativa, configuração, capacidades e ícones
├── tests/                  # Suítes Node e Python
├── .env.example            # Modelo versionado de configuração local
├── package.json            # Scripts e dependências JavaScript
└── README.md               # Documentação do projeto
```

As declarações `.d.ts` ficam junto dos módulos JavaScript que descrevem. Os testes Node importam os módulos `.js` diretamente.

## Roadmap

O plano de trabalho segue a especificação funcional do AURION AI:

1. **Fundação:** chat local, streaming, configuração, histórico SQLite e métricas de hardware implementados; estabilização e empacotamento RPM pendentes.
2. **Projetos:** cadastro local ou por repositório GitHub, vínculo com conversas, Git local em leitura e calendário da conta. Tarefas, comandos por projeto e operações Git ficam para etapas futuras.
3. **Voz:** detecção de palavra de ativação, VAD, transcrição e síntese locais.
4. **Contexto e memória:** indexação autorizada de arquivos e memória controlável.
5. **Agente:** ferramentas locais supervisionadas e registro das operações.

## Referências oficiais

As referências abaixo documentam as ferramentas, os requisitos e a sintaxe usada neste repositório. A estrutura em seções e links segue práticas de documentação para repositórios e Markdown descritas pela Microsoft e pelo GitHub.

- **Microsoft Learn:** [README e Wiki de projetos no Azure DevOps](https://learn.microsoft.com/en-us/azure/devops/project/wiki/about-readme-wiki) — documentação de README e wiki para projetos.
- **GitHub Docs (Microsoft):** [Formatação básica de Markdown](https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax) — títulos, links, listas e blocos de código.
- **Tauri:** [Pré-requisitos para Linux e Fedora](https://v2.tauri.app/start/prerequisites/) e [configuração](https://v2.tauri.app/reference/config/).
- **Ollama:** [API de chat](https://docs.ollama.com/api/chat), [FAQ e configuração local](https://docs.ollama.com/faq) e [biblioteca Qwen 3.5 4B](https://ollama.com/library/qwen3.5:4b).
- **Rust:** [Instalação oficial](https://doc.rust-lang.org/book/ch01-01-installation.html).
- **React:** [Documentação oficial](https://react.dev/learn).
- **Vite:** [Guia de início e requisitos do Node.js](https://vite.dev/guide/).
- **Tauri SQL Plugin:** [Documentação do plugin e migrations](https://docs.rs/tauri-plugin-sql/latest/tauri_plugin_sql/).
- **SQLite:** [Documentação oficial](https://www.sqlite.org/docs.html).
- **Fedora:** [Documentação oficial do Fedora](https://docs.fedoraproject.org/).
