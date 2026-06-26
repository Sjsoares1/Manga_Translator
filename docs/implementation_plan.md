# Extensão de Tradução para Mangás/Quadrinhos

Este documento detalha o plano de implementação para a extensão de navegador (Manifest V3) que traduz textos em imagens de mangás e quadrinhos.

## Arquitetura Geral

A extensão será dividida em três componentes principais:
1. **Manifest V3 (`manifest.json`)**: Configuração de permissões (`activeTab`, `scripting`, `storage`) e declaração do background worker e content scripts.
2. **Background Service Worker (`background.js`)**: Gerenciará as chamadas externas para APIs de OCR e Tradução. Isso evita problemas de CORS e mantém a segurança das credenciais (se usadas).
3. **Content Script (`content.js` e `content.css`)**: Injetado nas páginas alvo. Será responsável por detectar imagens (via `MutationObserver`), enviar comandos ao background para processamento, e criar os overlays (`div`s posicionadas absolutamente) com os textos traduzidos.

## Resposta à sua pergunta (Abordagem de OCR)

> Qual abordagem você acha melhor explorarmos primeiro para a leitura do texto: rodar uma biblioteca como o Tesseract.js diretamente no navegador ou conectar com uma API em nuvem?

**Recomendação para o MVP**: Eu recomendo começarmos com a integração de uma **API em nuvem (ex: Google Cloud Vision API ou uma API genérica mockada temporariamente)** se o foco for qualidade imediata. 
**Por que?** Mangás e quadrinhos frequentemente possuem fontes estilizadas, textos na vertical (especialmente idiomas asiáticos) e fundos complexos. O Tesseract.js no navegador sofre bastante com isso, além de exigir o download de modelos pesados para cada idioma detectado e consumir muita CPU (o que pode travar abas com dezenas de imagens).

**Porém, se a prioridade for não depender de cartões de crédito ou chaves no momento zero**, podemos implementar com **Tesseract.js** (rodando em um Web Worker no background) para validar o fluxo principal (detecção de imagem -> bounding boxes -> overlay), cientes de que a precisão não será perfeita inicialmente.

## Open Questions

> [!IMPORTANT]
> Precisamos definir qual caminho seguir para o OCR e Tradução antes de codar a parte pesada:
> 1. **OCR**: Você prefere iniciar com Tesseract.js (100% gratuito/client-side, menor precisão) ou usar uma chave de API do Google Cloud Vision/OCR.space (maior precisão, exige chave)?
R- nao tenho nenhum chave api teria que ser de forma gratuita.
> 2. **Tradução**: Para a tradução, utilizaremos a API gratuita (não oficial) do Google Translate ou você possui alguma chave específica (DeepL, Google Cloud)?
R- nao tenho nenhum chave api teria que ser de forma gratuita.
> 3. **Ativação**: A extensão deve traduzir as imagens automaticamente assim que aparecerem na tela (via MutationObserver) ou deve ter um botão na interface (popup/menu de contexto) para o usuário iniciar a tradução da página manualmente?
R-  quero que nas configuraçoes do plugin tenha a opção de escolha se vai ser por um botao ou se vai ser automatico, e também queria que tivesse a opção de escolher os idiomas de origem e destino.

## Proposed Changes

### Estrutura do Projeto

#### [NEW] manifest.json
Arquivo de configuração do Manifest V3, declarando permissões, `background.js` e `content.js`.

#### [NEW] background.js
Service worker responsável por:
- Escutar mensagens enviadas pelo `content.js`.
- Orquestrar a chamada para a ferramenta de OCR (recebendo coordenadas e textos originais).
- Orquestrar a chamada para a API de Tradução.
- Devolver a resposta processada para o `content.js`.

#### [NEW] content/content.js
Script injetado na página, que vai:
- Encontrar as imagens na tela.
- Observar novas imagens carregadas por AJAX (via `MutationObserver`).
- Solicitar a tradução ao `background.js`.
- Renderizar os "balões virtuais" (`div`s com position absolute e background) por cima do texto original nas coordenadas exatas informadas.

#### [NEW] content/content.css
Estilos dos overlays de tradução para garantir que fiquem bem formatados, centralizados (flexbox), com fonte responsiva e com um visual agradável (fundo branco ou dinâmico).

#### [NEW] popup/popup.html & popup/popup.js (Opcional para MVP)
Interface simples ao clicar no ícone da extensão para ligar/desligar o modo de tradução automática.

## Verification Plan

### Testes Manuais
- Instalar a extensão no Chrome via `chrome://extensions` (Load unpacked).
- Abrir um site de mangá (ex: um capítulo em inglês).
- Verificar se o script detecta a imagem e cria o overlay corretamente.
- Inspecionar elementos para garantir que as divs estão sendo sobrepostas nas posições relativas (x, y, largura, altura) retornadas pelo mock ou API.
- Testar o scroll da página carregando novas imagens via lazy load para garantir que o `MutationObserver` captura os novos elementos.
