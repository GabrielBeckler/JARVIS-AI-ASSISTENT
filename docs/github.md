# Projetos e GitHub

[Voltar ao README](../README.md)

## Cadastrar e usar projetos locais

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

## Integração com o GitHub

A autorização, as consultas de metadados e o calendário usam a rede. O cadastro por pasta e o painel Git local podem funcionar sem conectar uma conta. A consulta a repositórios públicos também aceita acesso sem conta, sujeito aos limites da API do GitHub.

### Configurar a conexão da conta

1. No GitHub, abra **Settings → Developer settings → GitHub Apps → New GitHub App**. Escolha um nome e preencha a página inicial com a URL do projeto ou outra página que o identifique. [Registro oficial de um GitHub App](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app)
2. Ative **Enable Device Flow** e mantenha a expiração dos tokens ativada. O fluxo por código usa o navegador para autorizar a conta. Callback e webhook são dispensáveis nesse fluxo. Para o seu próprio uso, escolha a instalação apenas na sua conta. [Autorização por dispositivo](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app#using-the-device-flow-to-generate-a-user-access-token)
3. Em **Repository permissions**, mantenha **Metadata → Read-only**. Essa é a permissão usada para consultar metadados e linguagens. Para consultar um repositório privado, instale o GitHub App na conta ou organização que tem acesso ao repositório e selecione-o na instalação. O GitHub limita o acesso ao que a instalação e o usuário autorizado podem ver. [Permissões e endpoints oficiais](https://docs.github.com/en/rest/repos/repos?apiVersion=2026-03-10)
4. Copie apenas o **Client ID** do GitHub App e cole em **Workspace → Configurações → IA → GitHub**. Clique em **Conectar conta**, abra a página de autorização pelo botão e digite o código exibido pelo J. A configuração mostra a conta quando a autorização e o armazenamento seguro terminarem.
5. Use **Atualizar conexão** para verificar a conta novamente. **Desconectar conta** remove a credencial no dispositivo. A autorização no GitHub pode ser revogada em **Settings → Applications → Authorized GitHub Apps**. [Renovação de tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens)

No Fedora, instale `secret-tool` com `sudo dnf install libsecret` se ele estiver ausente. A conexão usa esse utilitário e um chaveiro desbloqueado compatível com Secret Service, como o KWallet com essa interface ou o GNOME Keyring. O J persiste os tokens no chaveiro e avisa quando ele não está disponível. O registro contém o Client ID, a conta e os dados de validade e verificação. O J tenta renovar o acesso com o token de renovação quando disponível. O cadastro local e a consulta de repositórios públicos permanecem disponíveis sem conta conectada. O Client ID é público. Mantenha segredos, chaves privadas e tokens fora dos arquivos de configuração.

### Importar e revisar

- Em **Adicionar projeto**, selecione uma pasta ou informe um endereço de repositório em **Endereço do repositório**. Se a pasta for Git e tiver um remoto GitHub adequado, o J sugere o endereço. Endereços HTTPS, `git@github.com:dono/repositorio.git` e `ssh://git@github.com/dono/repositorio.git` são aceitos.
- Use **Buscar dados do GitHub**. A revisão mostra os valores atuais e os disponíveis no GitHub. Marque os campos que quer substituir, clique em **Aplicar dados revisados** e depois em **Salvar projeto**. Você continua escolhendo a categoria e pode editar as tecnologias sugeridas.
- Nos detalhes, **Atualizar dados do GitHub** abre a mesma revisão. Uma falha preserva os dados salvos. Os detalhes informam a última importação e sinalizam cópias de pelo menos sete dias.
- Um cadastro feito apenas pelo endereço exibe **Sem pasta local vinculada** e mantém indisponíveis as ações locais. Use **Vincular pasta local** quando os arquivos estiverem no computador. A clonagem fica para uma etapa futura.

### Calendário de contribuições

Na lista de **Projetos**, abra **Calendário de contribuições** e escolha o ano. Passe o mouse ou use Tab e as setas para consultar a data e a contagem de cada quadrado. O gráfico usa as datas, níveis e totais entregues pela API GraphQL para a conta conectada. A visibilidade de contribuições privadas ou internas depende do que o GitHub devolve com a autorização concedida. O calendário da conta pode diferir do gráfico exibido no perfil por essas permissões. [Referência do calendário GraphQL](https://docs.github.com/en/graphql/reference/users#contributioncalendar)
