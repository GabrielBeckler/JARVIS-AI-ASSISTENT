# Instalação e desenvolvimento no Fedora

[Voltar ao README](../README.md)

## Dependências da aplicação

O ambiente de referência é Fedora 44 com KDE Plasma e Wayland. A compilação precisa de Rust stable e Cargo, npm e Node.js compatível com o lockfile. Use Node.js 22 a partir de 22.13 ou Node.js 24. O Vite aceita Node.js 22 a partir de 22.12, mas as dependências opcionais de WebAssembly no lockfile exigem 22.13 nessa linha. [Lockfile do projeto](../package-lock.json)

Instale as dependências nativas e as ferramentas de compilação do Fedora. [Pré-requisitos do Tauri](https://v2.tauri.app/start/prerequisites/)

```bash
sudo dnf install webkit2gtk4.1-devel openssl-devel curl wget file \
  libappindicator-gtk3-devel librsvg2-devel libxdo-devel
sudo dnf group install "c-development"
```

Instale o Node.js e o Rust stable e confira as ferramentas disponíveis. [Node.js](https://nodejs.org/en/download) · [Rust](https://www.rust-lang.org/tools/install)

```bash
node --version
npm --version
rustc --version
cargo --version
```

Na raiz do repositório, rode `npm ci`. O Ollama é necessário para gerar respostas no chat. Voz, pesquisa web, Firefox e autenticação no GitHub têm dependências próprias nos respectivos guias.

## Ollama

Instale o Ollama e, se ele ainda estiver parado, inicie o serviço instalado ou execute `ollama serve` em outro terminal. [Instalação oficial do Ollama para Linux](https://docs.ollama.com/linux)

```bash
ollama pull qwen3.5:4b
ollama list
curl -fsS http://127.0.0.1:11434/api/tags
npm run tauri dev
```

O download inicial precisa de rede. Com o modelo instalado, a geração pode rodar localmente sem chave de API. O backend Rust exige HTTP em loopback e chama a API diretamente. Mantenha o Ollama vinculado ao endereço local. A aba **IA** permite trocar de modelo durante a execução. A configuração abaixo define o modelo inicial.

## Configuração do ambiente

A configuração padrão já existe no código. Para personalizá-la, edite o `.env.local` existente ou crie um a partir do [modelo versionado](../.env.example). O comando abaixo só copia o modelo se o destino estiver ausente.

```bash
if [ ! -e .env.local ] && [ ! -L .env.local ]; then
  cp .env.example .env.local
fi
```

| Variável | Leitura | Padrão |
| --- | --- | --- |
| `VITE_OLLAMA_BASE_URL` | Vite. Use a URL base HTTP em loopback, sem o sufixo `/api`. | `http://127.0.0.1:11434` |
| `VITE_OLLAMA_MODEL` | Vite. Use a tag de um modelo instalado. | `qwen3.5:4b` |
| `OLLAMA_API_KEY` | Ambiente do processo Rust, para a busca do Ollama. O valor vazio no exemplo serve de lembrete. | Vazio |

O Vite lê as opções `VITE_*` de `.env.local` no desenvolvimento e no build. Essas variáveis entram no frontend e devem conter somente configuração pública. O backend Rust lê a chave e as opções de voz e SearXNG do ambiente em que foi iniciado. Para usar `OLLAMA_API_KEY`, forneça a variável conforme o [guia de pesquisa](pesquisa-web.md#serviço-de-busca-do-ollama).

## Build e testes

Execute a partir da raiz do repositório.

| Comando | Finalidade |
| --- | --- |
| `npm run tauri dev` | Inicia o desktop e sobe o Vite na porta 1420. |
| `npm run dev` | Inicia apenas o servidor web do Vite. Comandos nativos dependem do desktop. |
| `npm test` | Executa as suítes JavaScript com `node --test`. |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Executa as suítes Rust. Alguns testes simulam serviços HTTP em loopback. |
| `npm run build` | Verifica os tipos e gera o frontend em `dist/`. |
| `npm run preview` | Serve localmente o frontend de produção já compilado. |
| `npm run tauri build` | Compila a aplicação e solicita os pacotes da plataforma de build. |

A suíte Python e os testes de pronúncia estão no [guia de voz](voz.md#testes-e-diagnóstico). O roteiro de medição com Ollama está no [guia de desempenho](desempenho.md).

O [Tauri está configurado](../src-tauri/tauri.conf.json) com empacotamento ativo e `targets: "all"`, que seleciona os formatos da plataforma do build. A geração, instalação e execução de um RPM no Fedora ainda precisam de validação. A configuração do bundle por si só não atesta suporte em outros sistemas. A escuta por “Jota” e os comandos personalizados têm implementação nativa específica para Linux. [Empacotamento RPM no Tauri](https://v2.tauri.app/distribute/rpm/)
