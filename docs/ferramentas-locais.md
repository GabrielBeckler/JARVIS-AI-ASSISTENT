# Ferramentas locais e navegação

[Voltar ao README](../README.md)

## Arquivos e pastas

Peça para localizar um arquivo ou uma pasta pelo nome, listar uma pasta ou Downloads, ler um arquivo de texto ou abrir um item no aplicativo padrão. Quando houver vários resultados, escolha o item apresentado no chat ou informe o caminho. Exibir um item no gerenciador de arquivos e abrir um projeto no VS Code também são ações previstas.

A leitura direta aceita texto UTF-8 e mostra até os primeiros 64 KiB. PDFs e outros binários podem ser abertos quando há um aplicativo associado. A busca trabalha sob demanda, com limites de profundidade, tempo e quantidade, e está sujeita às permissões da sessão. Os resultados podem ser registrados na conversa. [Implementação das ferramentas](../src-tauri/src/local_tools.rs)

## Navegação no Firefox

No Fedora KDE, instale o Firefox nativo ou o Flatpak `org.mozilla.firefox` e inicie o J com `npm run tauri dev`. Digite um comando ou diga-o usando o [Ditado ou a Conversa por voz](voz.md). Em Ditado, revise e envie a transcrição. Em Conversa por voz, o J envia o pedido e lê o resultado automaticamente.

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

Quando reconhecido como comando de navegação, “Pesquise [assunto]” abre resultados no DuckDuckGo. Para receber uma resposta com evidências no chat, diga “pesquise na web e cite fontes”. Na busca por um canal ou vídeo, o J usa o serviço de pesquisa configurado na seção [Pesquisa na web](pesquisa-web.md). Se aparecerem opções, clique no nome ou diga “abra a segunda opção”. Se a busca falhar ou não houver correspondência confiável, o J oferece pesquisar no próprio YouTube. Você pode cancelar uma navegação em andamento ou trocar de conversa durante a busca. Pedidos já encaminhados ao Firefox podem aparecer no navegador.

“Abra o aplicativo Spotify” procura o executável `spotify` ou o Flatpak `com.spotify.Client`. Quando o aplicativo está ausente, o J oferece abrir o Web Player e aguarda confirmação. “Abra o Spotify no navegador” abre diretamente o Web Player. “Abra o aplicativo ChatGPT” oferece o site para confirmação. [Spotify para Linux](https://www.spotify.com/ag/download/linux/) · [Spotify no Flathub](https://flathub.org/en/apps/com.spotify.Client)

O histórico e a exportação guardam o texto enviado. O J pode interpretar “na vegador” como destino em um pedido claro e mantém a transcrição recebida no chat. Quando você escolhe uma opção, o J guarda seu destino em um campo separado para permitir uma nova tentativa. Mensagens de navegação ficam fora do contexto do Ollama. A abertura no Firefox e as pesquisas filtram padrões de credenciais reconhecidos pelo aplicativo. O Firefox e os serviços de pesquisa seguem suas próprias configurações de histórico.

## Comandos personalizados

Abra **Workspace local → Configurações → Comandos**. Clique em **Novo comando** ou escolha um dos exemplos de Spotify, VS Code e Spotify no navegador. Edite o nome, informe uma frase por linha e selecione a ação. Os exemplos abrem um formulário para revisão e ficam ocultos quando já existe um comando para o mesmo destino.

1. Para **Abrir aplicativo instalado**, escolha o aplicativo. O J verifica `spotify` ou o Flatpak `com.spotify.Client`, `code` ou `com.visualstudio.code` e lista entradas gráficas visíveis que pode abrir com `gio` no Fedora. [Spotify no Flathub](https://flathub.org/en/apps/com.spotify.Client) · [VS Code no Flathub](https://flathub.org/en/apps/com.visualstudio.code)
2. Para **Abrir site no Firefox**, informe um endereço HTTP ou HTTPS e escolha aba ou janela.
3. Para **Abrir programa com argumentos**, informe um executável ELF pelo nome no PATH ou por caminho absoluto. Escreva cada argumento em uma linha. Por exemplo, use o programa `flatpak` com as linhas `run` e `com.spotify.Client`. Clique em **Revisar ação** para conferir os valores, depois em **Salvar comando**. O backend passa os argumentos separadamente e recusa scripts, shells, interpretadores, ferramentas comuns de elevação e opções arbitrárias do Flatpak.

Com o comando salvo, clique em **Testar** para solicitar uma abertura e ver o resultado. Use **Editar**, o seletor de estado ativo ou **Excluir** para gerenciar a configuração. O arquivo `commands.json` fica no diretório de dados do J, separado do SQLite de conversas.

Você pode escrever “Abre o Spotify”, ditar e revisar, ou usar a Conversa por voz. Com um comando de aplicativo ativo, “Abre o Spotify” usa esse comando. “Abra o Spotify no navegador” encaminha a abertura do site. A opção **Pedir confirmação antes de executar** controla comandos inequívocos. Para várias opções, escolha pelo botão ou diga “segunda opção”. Uma confirmação se refere ao último pedido da conversa e expira ao trocar de conversa ou iniciar outro pedido. O controle de cancelamento pode interromper uma ação antes de enviá-la ao sistema.

O J interpreta algumas variações e, em transcrições duvidosas, pede confirmação para o destino concreto. “A vida é Spotify” pode produzir uma pergunta, e a transcrição permanece visível como recebida. O Whisper continua em português com a configuração de áudio existente. A opção `--prompt` do Whisper altera o contexto do decodificador, por isso as frases cadastradas são usadas na interpretação posterior. [Opções do Whisper CLI](https://github.com/ggml-org/whisper.cpp/blob/master/examples/cli/cli.cpp)
