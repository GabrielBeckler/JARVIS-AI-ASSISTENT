# Voz no Fedora

[Voltar ao README](../README.md)

O ditado usa PipeWire e Whisper. A leitura em voz alta usa PipeWire e Piper. A conversa contínua e a escuta por “Jota” também usam Vosk. A captura, a transcrição e a síntese funcionam localmente após a instalação dos componentes e dos modelos.

## Instalar Whisper e Piper

Execute na sessão de usuário que roda o J. Para instalar em outro diretório, defina `AURION_VOICE_DIR` também ao iniciar o aplicativo.

```bash
sudo dnf install pipewire-utils wireplumber git cmake gcc-c++ make curl python3 python3-pip

voice_dir="${AURION_VOICE_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/br.com.jarvis.ai/voice}"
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

O J procura o Whisper e o Piper nos caminhos instalados acima e aceita os executáveis `whisper-cli` e `piper` no PATH como alternativa. Para usar outra pasta com os modelos e executáveis locais, defina `AURION_VOICE_DIR` no ambiente do processo Tauri. O arquivo `ggml-base.bin` deve ser a versão multilíngue. O Whisper recebe `-l pt` e transcreve sem traduzir. A voz Faber é `pt_BR`.

Se o modelo base trocar ou omitir palavras, experimente o Whisper small multilíngue. Ele ocupa mais espaço e pode levar mais tempo para transcrever. Defina `AURION_WHISPER_MODEL=base` ou `AURION_WHISPER_MODEL=small` ao iniciar o J para usar o mesmo modelo no ditado, no chamado e na conversa contínua. O padrão, `auto`, dá preferência ao Small quando instalado e usa o Base quando o Small está ausente.

```bash
voice_dir="${AURION_VOICE_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/br.com.jarvis.ai/voice}"
curl -fL --retry 2 -o "$voice_dir/ggml-small.bin.part" \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin &&
mv "$voice_dir/ggml-small.bin.part" "$voice_dir/ggml-small.bin"
```

## Fontes e licenças

- O [whisper.cpp](https://github.com/ggml-org/whisper.cpp/blob/v1.9.6/LICENSE) e os [pesos Whisper em formato GGML](https://huggingface.co/ggerganov/whisper.cpp) usam MIT.
- O [motor Piper](https://github.com/OHF-Voice/piper1-gpl/blob/main/COPYING) usa GPLv3 e roda como executável separado. A revisão indicada do [modelo Faber](https://huggingface.co/rhasspy/piper-voices/commit/2f358b6a560e3a913ebf509b2f3344f20b367f94) foi treinada com um conjunto CC0 e parte da base Hi-Fi TTS de Cori Samuel (leitora 92), sob CC BY 4.0. Preserve essa atribuição conforme o [guia de licenças das vozes do Piper](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md). Os pesos são baixados separadamente do aplicativo.

## Usar ditado, leitura e conversa

1. Confira os dispositivos padrão no painel de som do Fedora ou com `wpctl status`. Abra o aplicativo com `npm run tauri dev` e confirme que o modelo Ollama aparece como pronto na aba **IA**.
2. Selecione **Ditado** em **Modo de voz**. Clique no microfone, espere aparecer **Gravando · pode falar**, fale em português e clique novamente para transcrever. A gravação também termina ao atingir 60 segundos. Revise a transcrição acrescentada ao rascunho e clique em enviar.
3. Aguarde a primeira frase da resposta. Em um envio por ditado, o J sintetiza trechos em ordem enquanto o Ollama ainda pode estar gerando. O texto completo aparece normalmente. Use o botão de voz para interromper a leitura sem cancelar o chat. **Ouvir resposta** também permite reproduzir uma resposta escrita ou já salva.
4. Para falar em vários turnos, instale o Vosk e selecione **Conversa por voz → Iniciar conversa**. Espere **Ouvindo**, faça uma pergunta e deixe uma pausa. O J a envia, exibe a transcrição e a resposta no histórico, lê a resposta em voz alta e volta a **Ouvindo**. O rascunho digitado fica no campo de mensagem. A captura usa áudio mono de 16 kHz e encerra cada trecho após cerca de 800 ms de silêncio ou 24 segundos de gravação. [Instalação do Vosk](#instalar-o-vosk-e-ativar-a-escuta-por-jota)
5. Da segunda pergunta em diante, fale diretamente quando o J estiver ouvindo. Use **Pausar microfone** para suspender a captura ou **Parar resposta** para interromper a leitura e a geração em andamento. A sessão termina ao clicar em **Encerrar conversa**, trocar de conversa, selecionar Ditado ou fechar a janela. A escuta por nome volta ao estado configurado anteriormente.

A captura manual usa arquivos temporários para o PCM, o WAV e a saída do Whisper. A síntese usa texto e WAV temporários. A limpeza ocorre no fim normal da operação ou no cancelamento. O áudio bruto fica fora do histórico. Só o texto enviado entra na conversa. O processamento de voz é local, mas perguntas transcritas podem seguir para os mesmos serviços de rede que um pedido digitado. [Pesquisa web](pesquisa-web.md)

Na leitura, o J usa o texto dos títulos, listas e links, omite emojis e anuncia a presença de blocos de código. O Markdown original continua disponível na conversa, na cópia e na exportação.

O controle **Volume da voz do J** é salvo neste dispositivo e vale a partir da próxima reprodução ou do próximo trecho. Em 100%, o J reproduz o sinal original. Se o volume estiver baixo em 100%, confira o fluxo **Aurion** e o dispositivo de saída no painel de som enquanto a voz está tocando.

## Tela de conversa por voz

No chat, escolha **Conversa por voz** para abrir a tela da esfera. Use **Iniciar conversa** para abrir o microfone e **Encerrar conversa** para terminar a sessão. **Abrir chat** mostra a conversa textual e mantém a sessão ativa. No chat, **Abrir tela de voz** volta à esfera. Trocar de conversa encerra a sessão anterior.

**Legendas** mostra a mensagem enviada e a resposta mais recente, com indicações para trechos em andamento e mensagens interrompidas ou com falha. O histórico completo continua no chat. Abra **Configurações de voz** para acessar voz, volume, política de interrupção e escuta por “Jota”. A política de interrupção pode ser alterada entre sessões.

| Estado | Esfera |
| --- | --- |
| Aguardando início ou preparando o microfone | Halo discreto. A esfera fica estática antes de iniciar a sessão. |
| Ouvindo | O halo se abre suavemente e os fluxos internos se deslocam mais. |
| Transcrevendo | Os fluxos se movem mais depressa em uma área menor. |
| Pensando ou preparando a síntese | As manchas mudam de posição lentamente. |
| Pesquisa, geração ou ferramenta | O estado exibe a etapa reportada pelo chat e os fluxos ficam mais pronunciados. |
| Falando | Os fluxos e o halo ganham intensidade durante a reprodução. |
| Microfone pausado | O brilho diminui e a esfera para entre respostas. Durante uma resposta, o aviso de microfone pausado aparece junto ao estado da resposta. |
| Erro | A esfera fica estática, com contorno em pêssego e mensagem de erro em texto. |

A esfera combina gradientes CSS com uma textura em Canvas 2D reaproveitada ao mover a camada. As atualizações são espaçadas por pelo menos 80 ms. O worker do PipeWire usa a energia do sinal internamente para detectar fala. O frontend recebe eventos de captura, transcrição e reprodução sem receber níveis de volume, por isso a esfera responde aos estados do aplicativo. A tela usa a mesma captura e a mesma reprodução da sessão de voz.

O movimento é suspenso quando a janela perde o foco ou a página fica oculta. A preferência do sistema por movimento reduzido mantém a esfera estática. Em janelas menores, áreas laterais são recolhidas conforme a largura, e os controles podem ser acessados rolando a tela.

### Validação da tela

Os testes Node cobrem a seleção de estados a partir dos eventos de voz e do chat. A interface foi exercitada no WebView do Tauri em Wayland virtual com Vosk, Whisper, Ollama e Piper, entrada sintética e saída simulada. O WebKit também foi testado com Tab, Enter e janelas estreitas. O teste de movimento reduzido ativou a regra CSS em isolamento, pois a sessão virtual não propagou a preferência do sistema. Microfone e saída físicos ficaram fora do ensaio.

Em 3 de dezembro de 2026, uma amostra de quatro segundos por condição, durante a escuta sem geração, registrou 26,9% de um núcleo de CPU para os processos do J e do WebKit com a esfera animada e 0,7% com a animação suspensa. A leitura veio dos contadores de CPU de `/proc` em uma sessão Wayland virtual com o renderizador DMA-BUF desativado. A mediana de 90 intervalos de `requestAnimationFrame` foi de 16 ms e 11 ms, respectivamente. O ensaio mede o agendamento da interface, com a textura atualizada a cada 80 ms. VRAM e latência de geração sob carga simultânea ficaram fora da medição.

## Instalar o Vosk e ativar a escuta por “Jota”

A escuta por nome começa pausada. Instale o Whisper como descrito acima e adicione o detector no mesmo diretório de voz. Os comandos usam Python, curl e unzip. No Fedora, instale `unzip` com `sudo dnf install unzip` se ele estiver ausente.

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

No chat, ligue **Escuta por Jota**. Quando o indicador mostrar **Aguardando “Jota”**, diga “Oi, Jota, como está meu computador?” de uma vez. Se disser só “Jota”, aguarde o aviso **Estou ouvindo. Pode falar.** e faça o pedido em até oito segundos. O chamado segue o modo selecionado. Em Ditado, a fala vai para o rascunho. Em Conversa por voz, o primeiro pedido inicia a sessão e é enviado automaticamente. A gravação manual e a leitura fora de uma sessão suspendem temporariamente a escuta de fundo.

Em **Dashboard → IA → Escuta por Jota**, é possível manter o J na bandeja ao fechar a janela ou iniciar o J na bandeja após o login. O login preserva a escolha entre escutar e ficar pausado. Use o menu da bandeja para abrir o J, pausar ou retomar a escuta, ou encerrar o processo. Para o login, prefira o aplicativo instalado em um caminho permanente. A sessão do KDE controla se a janela que reapareceu também recebe foco.

O [Vosk](https://github.com/alphacep/vosk-api/blob/master/COPYING) e o [modelo português de 31 MB](https://alphacephei.com/vosk/models) usam Apache 2.0 e funcionam offline depois de instalados. O J verifica se “jota” está no vocabulário e configura uma gramática curta com saudações, alternativas e sons desconhecidos. A detecção usa o áudio e mantém até 3,2 segundos em memória para preservar o começo da frase. O Whisper transcreve em português depois do chamado e do fim da fala. Na escuta de fundo, só o trecho selecionado após a ativação vai para um WAV temporário. O worker limpa o diretório de transcrição no fluxo normal ou no cancelamento. A captura de fundo não depende do Ollama nem usa VRAM.

Ruído, sotaques e conversas que começam com um nome parecido podem afetar a detecção. Se o PipeWire perder áudio, o indicador mostra o erro e a escuta tenta reconectar ao microfone padrão. O detector reconhece a palavra de ativação sem identificar quem falou.

## Interromper uma resposta e ajustar o áudio

- **“Jota” ou botão** é o padrão. Diga “Jota” durante a resposta para parar e continue com a pergunta na mesma frase ou depois do aviso. O Vosk é usado aqui mesmo com a escuta de fundo desativada. O botão **Parar resposta** também funciona enquanto o J está pensando.
- **Fala ou botão** usa o nível de ruído recente e exige várias janelas de energia com variação de amplitude. A captura preserva o início da fala. O ajuste padrão exige 480 ms de som compatível com fala. Use `AURION_VOICE_INTERRUPT_MS` (240 a 1200 ms) e `AURION_VOICE_RMS` (60 a 4000 em PCM de 16 bits, padrão 180) antes de iniciar o aplicativo. Música com voz, fala de outras pessoas e eco podem passar pelo filtro. Prefira fones ou uma entrada com cancelamento de eco para usar essa opção.
- **Somente botão** fecha a captura enquanto há uma resposta. Nas três opções, o J aguarda de 240 a 450 ms ao reabrir a escuta após a reprodução para reduzir o eco residual.

O J segue os dispositivos padrão do PipeWire, selecionáveis em **Configurações do Sistema → Áudio** no KDE. Se você já usa um par de nós com cancelamento de eco do PipeWire, inicie o aplicativo configurando os nomes desses nós. A entrada recebe áudio filtrado e a saída fornece a referência de áudio do Piper ao filtro. Use `wpctl status -n` para conferir os nomes. Consulte a configuração do [módulo de cancelamento de eco do PipeWire](https://docs.pipewire.org/1.2/page_module_echo_cancel.html).

```bash
AURION_VOICE_SOURCE=nome_da_fonte_filtrada \
AURION_VOICE_SINK=nome_da_saida_de_referencia \
npm run tauri dev
```

## Testes e diagnóstico

Para rodar os testes da captura simulada e das pronúncias sintéticas, instale também eSpeak NG e FFmpeg e execute na raiz do projeto. Defina o diretório novamente se estiver em outro terminal.

```bash
voice_dir="${AURION_VOICE_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/br.com.jarvis.ai/voice}"
wake_dir="$voice_dir/wake"
JOTA_TEST_MODEL="$wake_dir/vosk-model-small-pt-0.3" PYTHONDONTWRITEBYTECODE=1 \
  "$wake_dir/venv/bin/python" -m unittest discover -s tests -p test_wake_worker.py -v
```

### Testar a entrada de áudio

Se a transcrição chegar com palavras trocadas ou faltando, grave a mesma frase fora do J e ouça a entrada padrão do Fedora. O teste grava oito segundos. Conte um segundo antes de falar e deixe uma pausa depois da última palavra.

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

O teste usa a amostra local. Os modelos comparam a mesma entrada, independentemente do Ollama.
