# Desempenho do chat e da voz

[Voltar ao README](../README.md)

## Preparação do contexto

O envio passa pelo roteamento no WebView. Comandos, projetos e arquivos têm rotas próprias. Perguntas sobre o computador aguardam uma leitura local em uma tarefa Rust de bloqueio. A amostragem de uso da CPU exige duas leituras de `/proc/stat` com 250 ms de intervalo e só entra no caminho do chat quando o uso da CPU faz parte da resposta. O painel continua coletando suas próprias amostras.

Para o Ollama, o J envia as instruções de sistema, os turnos inteiros mais recentes da conversa e a pergunta atual. O orçamento é de 10.000 caracteres Unicode, 6.500 para pesquisa e 5.500 para redação. Instruções e pergunta atual têm prioridade mesmo se excederem o orçamento. Fontes anexadas a respostas antigas, turnos de ferramentas locais e mensagens pendentes ou com falha ficam fora do contexto. O histórico completo continua no SQLite. A pesquisa, quando indicada, roda no Rust antes da geração e acrescenta evidências ao prompt. O limite conjunto de busca é de 13 s. Redações e pesquisas verificadas exibem o texto após validação.

## Como ler os tempos

Na resposta, *Primeiro texto* vai do início do envio até a atualização da interface que exibe texto no chat selecionado. *Total* termina quando a conclusão chega ao WebView. *Pesquisa*, *Contexto* e *Geração* medem etapas da solicitação. Em novas respostas, *Contexto* exclui a espera pelo coletor do computador. *Ollama* vem do servidor. A taxa em tok/s usa apenas os tokens e o tempo de avaliação da saída. Várias dessas medidas se sobrepõem. N/D indica medição indisponível, inclusive quando a conversa estava fora da tela. A reprodução pode continuar depois de *Total*.

## Repetir o benchmark

Execute o ensaio sintético na raiz do repositório. A opção `--ollama` pressupõe que o serviço esteja ativo na porta 11434.

```bash
node scripts/bench-chat.mjs
ollama ps
node scripts/bench-chat.mjs --ollama
```

O primeiro comando mede a preparação do contexto em Node. O último envia ao serviço local a mesma pergunta sobre RAM em dois chats novos e depois com histórico sintético longo, usando o preparador de mensagens do J, streaming, `think: false` e `keep_alive: "5m"`. Use `BENCH_MODEL` para testar outro modelo já instalado. A saída traz contagens e milissegundos. `residentBefore` consulta `/api/ps` antes de cada envio. Na API, *firstMs* marca a chegada do primeiro fragmento textual. Para comparar com o desktop, envie “Responda em uma frase: o que é memória RAM?” em **Nova conversa**, repita em outra conversa nova e depois em uma conversa longa de teste. Repita a sequência sob a mesma carga. Para uma execução fria, aguarde a expiração normal do modelo e confirme sua ausência em `ollama ps`. Registre se o prefixo do prompt já foi usado, pois a repetição pode aproveitar o cache do servidor.

No Fedora, use `ollama ps` para conferir a janela e a divisão CPU/GPU, `vmstat 1` para atividade de CPU e swap, `free -h` para memória disponível e `nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total --format=csv -l 1` para amostras da GPU. Em **IA → Manter modelo carregado**, 5 minutos é o padrão. A opção de 10 minutos pode evitar uma nova carga entre perguntas espaçadas e mantém os pesos e o contexto ocupando RAM/VRAM por mais tempo. **Descarregar ao terminar** libera esses recursos depois da resposta. A chegada da primeira pergunta após a expiração continua incluindo a carga.

## Diagnóstico no WebView

No console do WebView de desenvolvimento, execute os comandos abaixo antes de uma conversa de teste. As marcas ficam em memória e contêm identificadores, tempos, opções e contagens.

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

## Amostra histórica no Fedora KDE 44

Resultados registrados no README no commit `8e86cfb`, de 2 de dezembro de 2026. A data exata das medições não foi registrada. Os resultados descrevem a máquina e as condições desse ensaio.

O ensaio usou o WebView Tauri em uma sessão Wayland virtual, perfil temporário, histórico sintético, Ollama e RTX 2050. A entrada foi sintetizada e reproduzida como PCM de 16 kHz. Whisper e Piper usaram motores e pesos instalados, com saída de áudio simulada. O SearXNG local estava indisponível. Para repetir com voz humana, registre separadamente o fim da fala, a transcrição exibida e o primeiro som audível. [Teste da entrada de áudio](voz.md#testar-a-entrada-de-áudio)

A tabela usa a pergunta sobre RAM, `qwen3.5:4b`, janela 4096 e retenção de 5 minutos. A execução fria começou após expiração natural, confirmada pela API. As etapas do servidor vieram do evento NDJSON final, observado por um intermediário HTTP de loopback. Primeiro texto e total foram observados no DOM a partir do clique em enviar. Cada célula mostra **antes → depois**, em segundos, exceto tokens.

| Cenário no J | Carga | Avaliação do prompt | Primeiro texto | Avaliação da saída | Total no WebView | Tokens entrada / saída |
|---|---:|---:|---:|---:|---:|---:|
| Nova, fria | 8,214 → 6,931 | 0,613 → 0,566 | 8,929 → 7,557 | 2,751 → 2,624 | 11,642 → 10,185 | 203/44 → 203/47 |
| Mesma pergunta, nova, aquecida | 0,001 → 0,001 | 0,128 → 0,124 | 0,198 → 0,182 | 2,886 → 2,217 | 3,089 → 2,396 | 203/45 → 203/40 |
| 160 mensagens no histórico, aquecida | 0,001 → 0,001 | 2,591 → 2,519 | 2,763 → 2,606 | 3,657 → 2,833 | 6,378 → 5,430 | 2.348/53 → 2.348/46 |

São execuções individuais com comprimentos de saída diferentes. As medidas mais diretamente associadas às correções foram a mediana de digitação no histórico sintético (26 → 13 ms, 20 edições) e a coleta sem uso de CPU (314 → 84 ms, cinco chamadas). A maior lacuna de um temporizador de 20 ms durante o streaming longo foi de 77 → 39 ms. O terminal com o mesmo payload aquecido levou 0,117 → 0,131 s até o primeiro fragmento. O comando simples do CLI, com 25 tokens de entrada, terminou em 2,93 s na validação final.

O PCM de ditado tinha 3,829 s. Do estado de transcrição ao rascunho disponível passaram 1,085 → 1,019 s. Do início da captura solicitada ao início do player simulado passaram 8,807 → 9,847 s. O texto reconhecido diferiu da pergunta digitada, acionou a leitura do computador e as respostas tiveram 43 → 64 tokens. No modo contínuo, a medição final registrou 832 ms do último quadro de voz até o início da transcrição, 1.792 ms de transcrição e 1.313 ms entre a primeira síntese e a abertura do player. O atraso anterior de cerca de 70 s não se repetiu nessa matriz.
