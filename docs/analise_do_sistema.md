# Análise do Sistema: Manga Translator

Este documento fornece uma análise técnica aprofundada da arquitetura, fluxo de dados e funcionamento detalhado de cada arquivo da extensão **Manga Translator** (Manifest V3).

---

## 🏗️ Arquitetura Geral do Sistema

A extensão foi projetada seguindo o modelo de arquitetura modular do **Manifest V3**. Como extensões no MV3 possuem restrições severas de execução de códigos externos e uso de Web Workers no Service Worker principal, a arquitetura utiliza um **Offscreen Document** dedicado para processar tarefas assíncronas pesadas (OCR com Web Assembly).

O diagrama abaixo ilustra como os diferentes componentes se comunicam:

```mermaid
graph TD
    %% Componentes
    Popup[popup/popup.html & js]
    Content[content/content.js & css]
    Background[background.js]
    Offscreen[offscreen/offscreen.html & js]
    TesseractWorker[Web Worker - Tesseract.js]
    GoogleAPI[Google Translate API]

    %% Fluxos de Comunicação
    Popup <-->|Lê/Grava Configurações & Logs| Storage[(chrome.storage.local)]
    Popup -->|Ações Manuais e Configurações| Content
    
    Content -->|Mutations / Page Load / Manual| Content
    Content -->|Solicita Tradução de Imagem| Background
    Background -->|Gerencia e Repassa Requisição| Offscreen
    
    Offscreen -->|Instancia e Orquestra| TesseractWorker
    Offscreen -->|Fetch Sem CORS| GoogleAPI
    
    %% Retorno do Fluxo
    GoogleAPI -->|Traduções| Offscreen
    TesseractWorker -->|Textos & Bounding Boxes| Offscreen
    Offscreen -->|Dados Consolidados| Background
    Background -->|Blocos de Texto Traduzidos| Content
    Content -->|Injeta Overlays Posicionados| DOM[Página Web / DOM]
```

---

## 📂 Estrutura de Pastas e Arquivos

Abaixo está o detalhamento de cada pasta e o papel de cada arquivo no funcionamento da extensão.

### 📁 Raiz do Projeto

#### 1. [manifest.json](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/manifest.json)
É o arquivo de configuração global da extensão. Define metadados, permissões, scripts e regras de segurança para o navegador.
*   **Permissões (`permissions`):**
    - `activeTab` e `scripting`: Permitem injetar scripts e interagir com a aba ativa do usuário.
    - `storage`: Permite salvar preferências do usuário (idioma, modo automático) e logs persistentes.
    - `offscreen`: Permite a criação do Offscreen Document necessário para o processamento do OCR.
*   **Permissões de Host (`host_permissions`):**
    - `<all_urls>`: Permite interceptar e processar imagens em qualquer site, além de realizar requisições de rede sem bloqueio de CORS.
*   **Background Service Worker:**
    - Registra o [background.js](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/background.js) como o worker de ciclo de vida da extensão.
*   **Content Scripts:**
    - Declara que o [content/content.js](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/content/content.js) e [content/content.css](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/content/content.css) serão injetados automaticamente em todas as páginas (`<all_urls>`).
*   **Recursos Acessíveis Web (`web_accessible_resources`):**
    - Expõe a pasta `lib/` para que o Web Worker do Tesseract, rodando no Offscreen Document, possa carregar localmente os scripts e o binário WebAssembly (`.wasm`), evitando o download de fontes externas inseguras.
*   **CSP (`content_security_policy`):**
    - Configura `wasm-unsafe-eval` para autorizar a compilação e execução do WebAssembly do Tesseract no ambiente da extensão.

#### 2. [background.js](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/background.js)
Atua como o "cérebro" e orquestrador de eventos em segundo plano. Ele não tem acesso direto ao DOM da página nem à interface do popup, mas coordena a comunicação entre eles.
*   **Sistema de Logs (`LogManager`):** Classe estática centralizadora de auditoria. Armazena logs de todos os componentes no `chrome.storage.local` limitando-os a 500 entradas para evitar estouro de armazenamento.
*   **Gerenciador de Ciclo de Vida do Offscreen (`setupOffscreenDocument`):** Cria dinamicamente o documento offscreen quando necessário, utilizando controle de concorrência baseada em Promises para evitar a criação de múltiplos documentos duplicados em requisições rápidas.
*   **Roteador de Mensagens (`chrome.runtime.onMessage`):**
    - Recebe `LOG_EVENT` de outros scripts e chama o `LogManager`.
    - Recebe `translate_image` do Content Script, ativa o Offscreen Document se ele estiver inativo e despacha a requisição de OCR para ele, retornando a resposta assíncrona ao emissor.
*   **Inicialização (`onInstalled`):** Configura valores padrão de tradução (`mode: 'manual'`, `sourceLang: 'eng'`, `targetLang: 'pt'`) na primeira instalação.

---

### 📁 Componente Popup (`popup/`)
Interface gráfica de configurações exibida ao usuário ao clicar no ícone da extensão.

#### 1. [popup/popup.html](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/popup/popup.html)
Estrutura visual contendo:
*   Seleção do modo de tradução (Manual por clique ou Automático via scroll/carregamento).
*   Seleção de idioma de origem (Inglês, Japonês, Espanhol, Coreano, Chinês).
*   Seleção de idioma de destino (Português, Inglês, Espanhol).
*   Botão de ação "Traduzir Página Agora" (ocultado caso o modo seja configurado como automático).
*   Controles utilitários para baixar logs de diagnóstico e limpar o histórico de logs.

#### 2. [popup/popup.js](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/popup/popup.js)
Controla o comportamento dinâmico da interface de configuração.
*   Carrega as configurações salvas do armazenamento local (`chrome.storage.local`) e preenche os campos do formulário ao ser aberto.
*   Salva automaticamente quaisquer alterações nas configurações de volta para o `chrome.storage.local`.
*   Envia uma mensagem de notificação (`settings_changed`) para a aba ativa para que o Content Script se adapte imediatamente às novas configurações (ativando ou desativando o `MutationObserver`).
*   Dispara o evento `translate_page_now` na aba ativa quando o usuário clica no botão de tradução manual.
*   Coleta e exporta os logs formatados em um arquivo `.txt` para download do usuário ou limpa o histórico de armazenamento de logs.

#### 3. [popup/popup.css](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/popup/popup.css)
Define o visual da janela pop-up, aplicando um design limpo, tipografia moderna (Segoe UI) e cores padrões de acessibilidade (azul institucional do Chrome `#1a73e8`, vermelho `#dc3545` para ações destrutivas).

---

### 📁 Componente Content Script (`content/`)
Script injetado diretamente no contexto da página web onde o usuário está navegando.

#### 1. [content/content.js](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/content/content.js)
Gerencia a manipulação do DOM e a detecção de imagens para tradução.
*   **Gerenciador de Estado:** Mantém sincronizado em memória o modo atual (`currentMode`) e os idiomas selecionados.
*   **Tradução Automática (`MutationObserver`):**
    - Quando ativado, monitora adições de elementos no DOM (ex: novas imagens carregadas via scroll/infinite scroll).
    - Dispara o processamento para cada tag `<img>` recém-injetada ou detectada.
*   **Processamento de Imagens (`processImage`):**
    - Garante que a imagem esteja totalmente carregada na página (`onload`) antes de analisar suas dimensões.
    - Aplica um filtro de tamanho: imagens com largura ou altura menores que 100px são descartadas (evita tentar traduzir avatares, ícones, banners publicitários ou espaçadores).
    - Utiliza conjuntos em memória (`processedImages` e `processingImages`) para evitar o reprocessamento de imagens já traduzidas ou que estejam atualmente em fila de processamento (evitando loops infinitos).
    - Envia o link bruto (`img.src`) para o background realizar o processamento sem ferir restrições de CORS locais.
*   **Criação de Overlays (`createOverlays`):**
    - Obtém as dimensões atuais renderizadas da imagem na tela (`getBoundingClientRect()`) e calcula as proporções matemáticas (`scaleX` e `scaleY`) em relação às dimensões naturais originais (`naturalWidth`, `naturalHeight`).
    - Para cada bloco de texto traduzido, calcula sua posição absoluta correspondente em pixels em relação à viewport, incluindo o scroll da página (`window.scrollX` e `window.scrollY`).
    - Cria elementos HTML `<div>` estilizados e os anexa ao corpo da página (`document.body`) cobrindo precisamente o balão de fala original da imagem.

#### 2. [content/content.css](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/content/content.css)
Estiliza os balões (overlays) injetados de tradução.
*   Define posicionamento absoluto (`position: absolute`) e índice Z máximo (`z-index: 2147483647`) para garantir que o texto traduzido flutue exatamente acima das imagens originais e de qualquer outro elemento da página.
*   Define um fundo branco opaco com 95% de opacidade (`rgba(255, 255, 255, 0.95)`), bordas arredondadas e sombra suave para garantir que a tradução seja legível independentemente da arte por trás.
*   Usa flexbox para centralizar o texto vertical e horizontalmente e ativa quebras automáticas de linha (`word-wrap: break-word`) para que palavras longas não quebrem a estrutura do balão.

---

### 📁 Componente Offscreen (`offscreen/`)
Documento invisível executado em segundo plano e projetado especificamente para burlar limitações do Manifest V3, como a incapacidade de rodar Web Workers de alto desempenho e realizar requisições com bypass de CORS.

#### 1. [offscreen/offscreen.html](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/offscreen/offscreen.html)
Uma página HTML estática minimalista que apenas carrega a biblioteca local Tesseract (`lib/tesseract.min.js`) e o script lógico [offscreen.js](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/offscreen/offscreen.js).

#### 2. [offscreen/offscreen.js](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/offscreen/offscreen.js)
Executa a lógica pesada de OCR e Tradução.
*   **Gerenciador de Ciclo de Vida do Worker Tesseract (`getWorker`):**
    - Mantém uma única instância persistente (`tesseractWorker`) em memória global.
    - Se a imagem enviada requer o mesmo idioma do worker ativo, reaproveita-o instantaneamente. Isso reduz o tempo de OCR subsequente de ~4 segundos para menos de 500ms.
    - Se o idioma mudar, finaliza o worker anterior (`tesseractWorker.terminate()`) e inicializa um novo com os modelos do novo idioma.
    - Configura a análise estrutural como `PSM 11` (Sparse Text - Texto Esparso), ideal para encontrar balões de falas aleatórios pela imagem fora de uma ordem padrão de leitura ocidental.
*   **Bypass de CORS & Conversão Canvas:**
    - Faz o download nativo do recurso (`fetch(imageUrl)`), obtendo um `Blob` sob as permissões ilimitadas do contexto de extensão.
    - Carrega esse blob em um objeto `Image` em memória e desenha-o em um elemento `<canvas>` virtual criado dinamicamente. Esse passo é fundamental para garantir a decodificação correta de formatos que o Leptonica (motor C++ sob o Tesseract) não interpreta nativamente (ex: WebP, SVG e imagens progressivas).
*   **Detecção de Texto (OCR):**
    - Roda `worker.recognize(canvas)`, extraindo o array estruturado de parágrafos detectados (`data.paragraphs`).
    - Filtra ruídos espúrios (despreza caixas contendo menos de 3 caracteres).
*   **Tradução dos Textos (`translateTexts`):**
    - Mapeia o código de idioma de 3 caracteres do Tesseract (ex: `eng`, `jpn`, `por`) para o código de 2 caracteres suportado pelo tradutor (ex: `en`, `ja`, `pt`).
    - Executa requisições HTTP individuais à API gratuita e não oficial do Google Translate (`translate.googleapis.com`), extraindo os textos traduzidos do JSON aninhado retornado.
*   **Unificação de Dados:**
    - Mescla as coordenadas geográficas de localização (`bbox`) com os respectivos textos traduzidos e devolve a lista consolidada para o script de background.

---

### 📁 Pasta de Bibliotecas (`lib/`)
Contem a biblioteca do motor Tesseract.js de forma 100% autônoma e local. Isso permite que a extensão cumpra com os requisitos de segurança rigorosos da Google Chrome Web Store, impedindo o download de scripts ou Web Workers remotos em tempo de execução.

*   [tesseract.min.js](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/lib/tesseract.min.js): A biblioteca principal Tesseract que gerencia a interface pública e a comunicação com o worker.
*   [worker.min.js](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/lib/worker.min.js): Script do Web Worker em segundo plano que executa as tarefas pesadas de imagem de forma não concorrente com a thread UI da extensão.
*   [tesseract-core.wasm.js](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/lib/tesseract-core.wasm.js): A compilação em WebAssembly (WASM) do motor de OCR Tesseract original (escrito em C++), fornecendo desempenho nativo no navegador do usuário.

---

## 🔄 Fluxo de Processamento de uma Imagem

Para entender como a extensão opera em tempo real, veja o passo a passo de uma tradução:

```
1. [Página do Mangá] Injeção do Content Script na aba ativa.
2. [Página do Mangá] Imagem é detectada (no carregamento ou via MutationObserver).
3. [Content Script] 'processImage' é chamada, verifica as dimensões e adiciona no set de bloqueio de concorrência.
4. [Content Script] Envia mensagem 'translate_image' com a URL da imagem (ex: CDN externo).
5. [Background Worker] Recebe a mensagem, inicializa o Offscreen Document se necessário e repassa os parâmetros.
6. [Offscreen Doc] Executa um fetch(url) da imagem contornando o CORS.
7. [Offscreen Doc] Desenha a imagem no Canvas e aciona o Worker persistente do Tesseract.
8. [Offscreen Doc] Tesseract realiza o OCR, detectando os blocos de texto e suas respectivas posições (BBox).
9. [Offscreen Doc] Envia requisições de tradução para a API do Google Translate para cada bloco de texto.
10. [Offscreen Doc] Consolida os resultados e envia de volta ao Background, que os repassa ao Content Script.
11. [Content Script] Recebe os dados de tradução e calcula as posições com base no tamanho atual da imagem na tela.
12. [Content Script] Injeta as <div> overlays sobrepondo os balões de falas originais.
```

---

## 🛠️ Logs e Sistema de Diagnóstico

Como as extensões MV3 possuem contextos altamente isolados, o Manga Translator possui um **sistema centralizador de logs** que facilita muito a depuração de bugs:

1. Qualquer script (`content.js`, `popup.js`, `offscreen.js`) pode chamar a função `sendToLog` enviando mensagens categorizadas por severidade (`INFO`, `WARN`, `DEBUG`, `ERROR`).
2. Essa função despacha uma mensagem via IPC (`LOG_EVENT`) para o [background.js](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/background.js).
3. O [background.js](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/background.js) grava o log formatado no console do próprio Service Worker e o armazena no `chrome.storage.local`.
4. O usuário ou desenvolvedor pode abrir o popup e clicar em **"Baixar Logs de Diagnóstico"** para extrair um histórico completo da execução em formato de texto, contendo cronometragem de OCR, erros de CORS, problemas de comunicação, etc.
