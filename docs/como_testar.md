# Guia de Testes da Extensão Manga Translator

Este guia detalha o passo a passo para carregar, testar e depurar (debugar) a extensão **Manga Translator** localmente no seu navegador.

---

## 🛠️ Passo 1: Como Carregar a Extensão no Navegador

Como esta extensão é desenvolvida usando arquivos locais (sem empacotamento `.crx`), você precisa carregá-la em modo de desenvolvedor.

1. Abra o navegador Google Chrome (ou qualquer navegador baseado no Chromium, como Brave, Edge, Opera).
2. Na barra de endereços, acesse:
   ```text
   chrome://extensions/
   ```
3. No canto superior direito da página, ative a opção **"Modo do desenvolvedor"** (Developer Mode).
4. No canto superior esquerdo, clique no botão **"Carregar sem compactação"** (Load unpacked).
5. Na janela de seleção de pastas, escolha a pasta raiz do projeto:
   ```text
   D:\projetos\plugin de tradução
   ```
6. O card da extensão **Manga Translator** deverá aparecer na tela.

---

## 🔬 Passo 2: Como Testar a Extensão na Prática

Você pode testar a extensão utilizando tanto imagens locais quanto páginas da web.

### Cenário A: Testando o Modo Manual
1. Clique no ícone de extensões no seu navegador (ícone de peça de quebra-cabeça) e fixe o **Manga Translator** na barra de ferramentas.
2. Clique no ícone da extensão para abrir o popup.
3. Escolha **"Manual (Botão)"** no campo "Modo de Tradução".
4. Defina os idiomas:
   - Idioma Origem: `Inglês (eng)`
   - Idioma Destino: `Português`
5. Abra uma página que contenha uma imagem de teste com texto em inglês (por exemplo, uma página de mangá ou um meme com texto legível).
6. Clique no ícone da extensão e depois no botão azul **"Traduzir Página Agora"**.
7. Verifique se o texto original na imagem é substituído por uma caixa de texto (overlay) com a tradução em português.

### Cenário B: Testando o Modo Automático
1. Abra o popup da extensão e altere o "Modo de Tradução" para **"Automático"**.
2. Atualize a página de testes ou acesse uma nova página com imagens de mangá.
3. A tradução deve iniciar de forma automática sem que você precise clicar em nenhum botão.

---

## 🐛 Passo 3: Como Depurar e Ver Logs (Debugging)

Como a extensão é dividida em três ambientes isolados, cada parte gera logs em locais diferentes. Aqui está como encontrar cada um:

### 1. Depurando o Content Script (Visualização na Página)
*   **Onde roda:** Diretamente na aba onde você lê o mangá ([content.js](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/content/content.js)).
*   **Como abrir os logs:**
    1. Na aba do site que você está testando, pressione `F12` (ou clique com o botão direito -> **Inspecionar**).
    2. Vá para a aba **Console**.
    3. Todos os erros de manipulação de imagem e criação dos overlays aparecerão aqui.

### 2. Depurando o Background Service Worker
*   **Onde roda:** Em segundo plano no navegador ([background.js](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/background.js)).
*   **Como abrir os logs:**
    1. Vá em `chrome://extensions/`.
    2. Procure o card da extensão Manga Translator.
    3. Clique no link azul escrito **"service worker"** ao lado de "Inspecionar visualizações".
    4. Uma nova janela do DevTools se abrirá. Toda a comunicação de mensagens e orquestração do offscreen será exibida no console dessa nova janela.

### 3. Depurando o Offscreen Document (Tesseract OCR)
*   **Onde roda:** Em um processo oculto para executar o Web Worker do Tesseract ([offscreen.js](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/offscreen/offscreen.js)).
*   **Como abrir os logs:**
    1. Com a extensão ativa e processando, abra uma nova aba e acesse:
       ```text
       chrome://inspect/#pages
       ```
    2. Na seção **Pages**, procure uma URL que comece com `chrome-extension://.../offscreen/offscreen.html`.
    3. Clique em **"inspect"** abaixo dela.
    4. Esta janela mostrará o log detalhado de carregamento de idiomas do Tesseract e chamadas de tradução.

### 4. Depurando o Popup
*   **Onde roda:** Na pequena interface flutuante ao clicar no ícone ([popup.js](file:///d:/projetos/plugin%20de%20tradu%C3%A7%C3%A3o/popup/popup.js)).
*   **Como abrir os logs:**
    1. Clique com o botão direito no ícone do Manga Translator na barra de ferramentas.
    2. Selecione **"Inspecionar pop-up"** (Inspect popup).
    3. A janela DevTools específica da interface de opções será aberta.

---

## ⚠️ O que verificar nos testes (Bugs Conhecidos para Validar)

Ao testar a versão atual do código, preste atenção aos seguintes comportamentos:

1. **Erro de CORS (Tainted Canvas):**
   - Ao testar em sites reais, inspecione o **Console da Página (F12)**. 
   - Se aparecer o erro `SecurityError: Failed to execute 'toDataURL' on 'HTMLCanvasElement'`, confirma-se que o bloqueio de CORS está ativo.
2. **Estouro de Texto (Falta de responsividade):**
   - Verifique se textos muito longos traduzidos estão cabendo dentro da área da imagem ou se estão extrapolando a caixa do overlay.
3. **Lentidão Inicial (Tesseract Load):**
   - Na primeira tradução de imagem de uma sessão, marque quantos segundos demora. O console do Offscreen deve mostrar o download dos modelos de linguagem. As imagens subsequentes deveriam ser mais rápidas caso o worker seja mantido na memória.
