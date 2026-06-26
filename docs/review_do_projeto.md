# Revisão do Projeto: Manga Translator (Deep Dive Técnico & UX)

Este relatório detalha a análise técnica e as propostas de refatoração para a extensão **Manga Translator** (Manifest V3), visando resolver bugs bloqueantes e elevar o nível estético do produto para um padrão Premium.

---

## 🔍 Parte 1: Problemas Críticos Encontrados & Soluções

### 1. Bloqueio de CORS na Extração da Imagem (Tainted Canvas)
> [!CAUTION]
> **Severidade: Bloqueante (Impede o funcionamento básico)**
*   **O que ocorre:** No arquivo `content/content.js`, a extensão desenha a imagem em um elemento `<canvas>` para obter a representação em Base64. Em páginas de mangá reais, as imagens vêm de domínios (CDNs) diferentes da página atual, acionando o bloqueio de CORS do navegador (`SecurityError`).
*   **A Solução Recomendada:** Como a extensão possui a permissão de host `"<all_urls>"` no `manifest.json`, requisições HTTP feitas no contexto do Service Worker ou do Offscreen Document ignoram restrições de CORS.
    - Envie apenas o **URL original** (`img.src`) para o background.
    - No script `offscreen/offscreen.js`, faça um `fetch(imageUrl)` com tipo `blob` e passe esse `blob` diretamente para a função `worker.recognize()`.

### 2. Condição de Corrida (Race Condition) no Offscreen Document
> [!WARNING]
> **Severidade: Média-Alta**
*   **O que ocorre:** O carregamento automático de múltiplas imagens dispara requisições concorrentes para `setupOffscreenDocument` no `background.js`. Como a criação do documento é assíncrona, o Chrome tenta criar várias instâncias concorrentes, resultando em erro no console.
*   **A Solução Recomendada:** Utilizar um controle de Promise global para serializar a criação:
    ```javascript
    let creatingOffscreenPromise = null;
    async function setupOffscreenDocument(path) {
      if (creatingOffscreenPromise) {
        await creatingOffscreenPromise;
        return;
      }
      // ... verificação de contexts existentes ...
      creatingOffscreenPromise = chrome.offscreen.createDocument({ ... });
      await creatingOffscreenPromise;
      creatingOffscreenPromise = null;
    }
    ```

### 3. Loop Infinito de Imagens Bloqueadas (Estado de "Processed")
> [!WARNING]
> **Severidade: Média**
*   **O que ocorre:** No arquivo `content/content.js`, a imagem é imediatamente adicionada ao conjunto `processedImages` antes de verificar as dimensões reais ou antes do sucesso da conversão em Base64.
*   **Por que o código atual falha:** 
    1. Se a imagem estiver no processo de carregamento (lazy loading) e as dimensões temporárias forem `img.width < 100`, ela será descartada permanentemente.
    2. Se a conversão em canvas falhar (por CORS), a imagem nunca mais será reavaliada.
*   **A Solução Recomendada:** Apenas adicionar a imagem ao `processedImages` após obter sucesso na requisição de tradução ou, no mínimo, após o carregamento completo e verificação de tamanho válido.

### 4. Instanciação Ineficiente do Tesseract.js
> [!IMPORTANT]
> **Severidade: Otimização de Performance Crítica**
*   **O que ocorre:** No arquivo `offscreen/offscreen.js`, para cada imagem individual processada, o código inicializa um novo worker (`Tesseract.createWorker`) e o finaliza (`worker.terminate()`) logo em seguida.
*   **Impacto de Performance:** Criar um worker, carregar o arquivo WebAssembly e carregar o arquivo `.traineddata` do idioma leva cerca de **2 a 5 segundos** e consome muita memória/CPU. Fazer isso para 10 ou 15 imagens em uma página causará lentidão crítica no navegador do usuário.
*   **A Solução Recomendada:** Manter uma instância persistente do `worker` no escopo global de `offscreen/offscreen.js` e apenas re-inicializá-lo ou alterar o idioma de entrada se houver uma mudança nas configurações da extensão.

### 5. Incompatibilidade e Mapeamento Incorreto de Idiomas
> [!WARNING]
> **Severidade: Média**
*   **O que ocorre:**
    1. **Mapeamento de Idioma de Origem (OCR):** No arquivo `offscreen/offscreen.js`, apenas `eng` e `jpn` são mapeados para a API de tradução. Idiomas como `spa` (espanhol), `chi_sim` (chinês) e `kor` (coreano) são enviados diretamente como `sl=spa`, `sl=chi_sim` ou `sl=kor` para o Google Translate, que espera `es`, `zh-CN` e `ko`, causando falha na tradução.
    2. **Filtro de Idioma de Destino:** Há a linha `const gTranslateTarget = targetLang === 'pt' ? 'pt' : 'en';`. Isso força a tradução a ser apenas para Português ou Inglês. Se o usuário escolher Espanhol (`es`) no popup, a extensão traduzirá para o Inglês (`en`).
*   **A Solução Recomendada:** Substituir o mapeamento simplificado por um dicionário completo e enviar a tradução baseada diretamente nas configurações do popup.

### 6. Falta de Limpeza e Acúmulo de Overlays
> [!NOTE]
> **Severidade: Baixa-Média**
*   **O que ocorre:** A extensão cria elementos overlay na página via `document.body.appendChild(overlay)`, mas nunca os remove.
*   **A Solução Recomendada:** Implementar uma função `clearOverlays()` e executá-la sempre que uma nova tradução manual for solicitada ou as configurações forem alteradas.

---

## 🧠 Parte 2: Deep Dive em OCR, Tradução e MV3

### 7. OCR Vertical para Japonês/Coreano (PSM do Tesseract)
> [!IMPORTANT]
> **Severidade: Alta para Mangás Japoneses**
*   **O problema:** Mangás originais japoneses e quadrinhos asiáticos usam escrita vertical da direita para a esquerda. O Tesseract.js, por padrão, assume orientação de texto horizontal (`PSM.AUTO`).
*   **A Solução:** Configurar dinamicamente o parâmetro de orientação do Tesseract. Quando o idioma selecionado for Japonês (`jpn`) ou Coreano (`kor`), definir o Page Segmentation Mode (PSM) para vertical:
    ```javascript
    await worker.setParameters({
      tessedit_pageseg_mode: '5', // 5 = SINGLE_BLOCK_VERT_TEXT ou 1 = AUTO_OSD
    });
    ```

### 8. Permissões de Recursos no Web Worker (MV3 Security)
> [!WARNING]
> **Severidade: Média (Potencial quebra em produção)**
*   **O problema:** O Tesseract roda dentro de um Web Worker instanciado a partir do Offscreen Document. O navegador pode bloquear o carregamento do arquivo local `tesseract-core.wasm.js` ou do `worker.min.js` por restrições de segurança de contexto isolado.
*   **A Solução:** Declarar explicitamente estes arquivos na seção `web_accessible_resources` do `manifest.json`:
    ```json
    "web_accessible_resources": [
      {
        "resources": ["lib/tesseract-core.wasm.js", "lib/worker.min.js"],
        "matches": ["<all_urls>"]
      }
    ]
    ```

### 9. Pré-processamento de Imagens para Aumento de Precisão
> [!TIP]
> **Recomendação de Performance e Qualidade**
*   **O problema:** Imagens de mangá costumam ter fundos cinzas, retículas ou fontes muito pequenas. O Tesseract puro tem baixa precisão nesses cenários.
*   **A Solução:** Utilizar um canvas oculto dentro do próprio Offscreen Document para pré-processar as imagens antes do OCR:
    1. **Redimensionamento (Upscaling):** Redimensionar a imagem em 2x (fontes pequenas ficam nítidas).
    2. **Binarização (Threshold):** Converter para tons de cinza e aplicar limiarização (threshold) para transformar o fundo em branco puro e as letras em preto puro.

---

## 🎨 Parte 3: UX & Interface Premium (Estilização e Alinhamento)

### 10. Alinhamento Dinâmico (Resize e Layout Shifts)
*   **O problema:** Atualmente, os overlays em `content/content.js` são posicionados de forma absoluta baseados nas coordenadas iniciais da imagem. Se a janela for redimensionada ou o layout mudar, eles ficarão desalinhados.
*   **A Solução:** 
    - **Abordagem Wrapper:** Envolver a imagem em um contêiner `div` com `position: relative` e injetar as divs de tradução dentro dele.
    - **Abordagem ResizeObserver:** Utilizar um `ResizeObserver` para reposicionar as caixas dinamicamente sempre que as dimensões ou coordenadas da imagem mudarem.

### 11. Escalonamento Dinâmico de Fontes
*   **O problema:** O tamanho da fonte do overlay está fixado em `14px` em `content/content.css`. Textos em balões minúsculos estouram a borda, enquanto textos em balões gigantes ficam desproporcionais.
*   **A Solução:** Calcular o tamanho da fonte dinamicamente com base na altura (`height`) do retângulo delimitador (`bbox`):
    ```javascript
    const calculatedFontSize = Math.max(10, Math.min(24, height * 0.28));
    overlay.style.fontSize = `${calculatedFontSize}px`;
    ```

### 12. Estilo de Typesetting de Quadrinhos (Visual Premium)
*   Para criar um efeito profissional similar aos mangás traduzidos oficialmente:
    - **Tipografia:** Usar uma fonte Comic moderna (como `Comic Neue`) importada do Google Fonts.
    - **Modo Texto Transparente:** Em vez de uma caixa branca sólida, oferecer a opção de "Texto Vazado" (fundo transparente, texto preto com contorno branco espesso via CSS `text-shadow`).

```css
.manga-translator-overlay-transparent {
  position: absolute;
  color: black;
  font-family: 'Comic Neue', sans-serif;
  font-weight: bold;
  text-shadow: 
    -2px -2px 0 #fff,  
     2px -2px 0 #fff,
    -2px  2px 0 #fff,
     2px  2px 0 #fff;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: center;
}
```
