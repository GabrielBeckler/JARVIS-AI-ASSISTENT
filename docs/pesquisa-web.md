# Pesquisa web

[Voltar ao README](../README.md)

## Quando o J consulta a web

Perguntas sobre fatos externos, lançamentos, notícias e versões públicas podem acionar pesquisa automaticamente. Para pedir uma resposta com fontes no chat, use **“Pesquise na web sobre… e cite fontes”**. Um pedido simples **“Pesquise [assunto]”** pode abrir os resultados no Firefox. Uma continuação curta após uma resposta com fontes pode reaproveitar o assunto anterior. [Navegação](ferramentas-locais.md#navegação-no-firefox)

Data e hora vêm do relógio do sistema. Perguntas sobre o computador usam novas leituras locais. Se você perguntar “Minha versão do Fedora é a mais recente?”, o J consulta a versão instalada localmente e envia ao buscador uma consulta separada sobre a versão pública. O espaço disponível vem de `df` para `/` e para a pasta pessoal, que podem compartilhar o mesmo volume.

O serviço de pesquisa recebe os termos da consulta, que podem ser extraídos do pedido ou de um assunto de pesquisa anterior. O SearXNG encaminha os termos aos motores habilitados. A busca do Ollama envia a consulta diretamente a `ollama.com`. O código aplica filtros para referências privadas, credenciais e pedidos de uso apenas de conteúdo fornecido. Esses filtros são heurísticos. [Roteamento de pesquisa](../src/features/web-search/webSearch.js)

O backend pode complementar a consulta quando encontra pouca evidência pertinente. Até quatro trechos seguem para o Ollama local. A interface exibe links e pode mostrar avisos de falha ou evidência insuficiente. Resumos verificados passam por uma checagem de correspondência entre o achado e o trecho citado. O fluxo usa os trechos retornados pelo buscador, sem baixar as páginas completas. [Backend da pesquisa](../src-tauri/src/web_search.rs)

Em pedidos reconhecidos como redação, o backend usa etapas de planejamento e revisão. Quando o pedido limita a base ao texto fornecido, o roteamento mantém esse trabalho local. A redação revisada aparece em prosa, com fontes e limitações quando disponíveis. [Fluxo de redação](../src-tauri/src/essay.rs)

## Seleção do provedor

| Configuração do processo Rust | Provedor |
| --- | --- |
| `AURION_SEARXNG_URL` definida | SearXNG no endereço configurado, inclusive quando há chave do Ollama. Informe a raiz em loopback. |
| `OLLAMA_API_KEY` preenchida, sem `AURION_SEARXNG_URL` | Busca do Ollama em `https://ollama.com/api/web_search`. |
| Ambas ausentes ou chave vazia, sem URL explícita | SearXNG em `http://127.0.0.1:8888`. |

Uma falha no provedor selecionado não troca de serviço automaticamente.

### SearXNG local sem chave do Ollama

Para usar outra porta, ajuste o mapeamento do contêiner e defina `AURION_SEARXNG_URL` no ambiente que inicia o J. O aplicativo acrescenta `/search` ao endereço informado.

No Fedora, instale as ferramentas com `sudo dnf install podman python3 curl` se estiverem ausentes. Crie a configuração da instância e inicie o contêiner. Se já houver um `settings.yml`, confira se `search.formats` inclui `json`. [Contêiner do SearXNG](https://docs.searxng.org/admin/installation-docker.html) · [API de pesquisa](https://docs.searxng.org/dev/search_api.html)

```bash
searx_dir="${XDG_CONFIG_HOME:-$HOME/.config}/aurion/searxng"
mkdir -p "$searx_dir"
if [ ! -e "$searx_dir/settings.yml" ] && [ ! -L "$searx_dir/settings.yml" ]; then
  (
    umask 077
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
  )
fi

podman run -d --name aurion-searxng -p 127.0.0.1:8888:8080 \
  -v "$searx_dir:/etc/searxng:Z" docker.io/searxng/searxng:latest
```

Depois que o serviço iniciar, teste a busca e abra o J na raiz do repositório.

```bash
curl -fsS -G 'http://127.0.0.1:8888/search' \
  --data-urlencode 'q=Fedora Linux' --data 'format=json'

AURION_SEARXNG_URL=http://127.0.0.1:8888 npm run tauri dev
```

Se o contêiner já existir e estiver parado, use `podman start aurion-searxng`. Se o JSON vier com poucos ou nenhum resultado, teste outra consulta e confira os motores da instância pelo endereço local.

### Serviço de busca do Ollama

Para selecionar a busca hospedada, inicie o aplicativo com `OLLAMA_API_KEY` e remova `AURION_SEARXNG_URL` apenas do ambiente de execução abaixo. A chave é lida pelo Rust. [Documentação oficial da busca do Ollama](https://docs.ollama.com/capabilities/web-search)

Crie uma chave e execute o comando abaixo na pasta do projeto. Cole a chave quando o terminal pedir e pressione Enter. A digitação fica oculta. [Chaves do Ollama](https://ollama.com/settings/keys)

```bash
(
  unset AURION_SEARXNG_URL
  read -rsp 'Chave do Ollama: ' OLLAMA_API_KEY &&
  printf '\n' &&
  export OLLAMA_API_KEY &&
  npm run tauri dev
)
```

Para conferir a chave sem imprimi-la, use o comando abaixo.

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

Um HTTP 200 confirma o acesso. Para HTTP 401, confira a chave criada em ollama.com e inicie o J com ela. Para HTTP 403, verifique o acesso à busca no painel da sua conta Ollama. Se o serviço retornar HTTP 402, verifique faturamento ou use o SearXNG local.
