// --- SISTEMA DE LOGS ---
function sendToLog(level, source, message, data = null) {
  chrome.runtime.sendMessage({
    action: 'LOG_EVENT',
    level: level,
    source: source,
    message: message,
    data: data
  }).catch(() => {});
}

// Listen for messages from the background script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.target === 'offscreen' && message.action === 'process_ocr') {
    handleOcrAndTranslate(message.imageUrl, message.sourceLang, message.targetLang)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ error: error.toString() }));
    return true; // Keep the message channel open for async response
  }
});

let tesseractWorker = null;
let currentWorkerLang = null;

async function getWorker(sourceLang) {
  if (tesseractWorker && currentWorkerLang === sourceLang) {
    return tesseractWorker;
  }

  if (tesseractWorker) {
    sendToLog('INFO', 'Offscreen', 'Encerrando worker antigo por troca de idioma');
    await tesseractWorker.terminate();
    tesseractWorker = null;
  }

  const startWorkerTime = performance.now();
  tesseractWorker = await Tesseract.createWorker(sourceLang, 1, {
    workerPath: chrome.runtime.getURL('lib/worker.min.js'),
    corePath: chrome.runtime.getURL('lib/tesseract-core.wasm.js'),
    workerBlobURL: false,
    logger: m => {
      // Ignorar logs frequentes de OCR puro para não spammar, mas mostrar progresso de inicialização
      if (m.status === 'recognizing text') return;
      sendToLog('DEBUG', 'Tesseract', m.status, Math.round(m.progress * 100) + '%');
    }
  });
  const durationWorker = performance.now() - startWorkerTime;
  sendToLog('DEBUG', 'Offscreen', 'Worker do Tesseract inicializado', { durationMs: durationWorker, lang: sourceLang });
  
  await tesseractWorker.setParameters({
    tessedit_pageseg_mode: '11' // PSM 11: Sparse text. Find as much text as possible in no particular order.
  });

  currentWorkerLang = sourceLang;
  return tesseractWorker;
}

async function handleOcrAndTranslate(imageUrl, sourceLang, targetLang) {
  try {
    // 2.2 Fetch Nativo: bypass CORS natively in offscreen
    const response = await fetch(imageUrl);
    if (!response.ok) throw new Error('Fetch failed with status ' + response.status);
    const imageBlob = await response.blob();
    sendToLog('INFO', 'Offscreen', 'Fetch nativo da imagem concluído', { sizeBytes: imageBlob.size });

    // Converter para Canvas para evitar erros de formato não suportado (ex: WebP, SVG) pelo Leptonica/Tesseract
    const img = new Image();
    img.src = URL.createObjectURL(imageBlob);
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('Falha ao decodificar imagem no navegador'));
    });
    
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    URL.revokeObjectURL(img.src);

    // 1. Run OCR using Tesseract.js with persistent worker
    const worker = await getWorker(sourceLang);
    const startOcrTime = performance.now();
    const { data } = await worker.recognize(canvas);
    const durationOcr = performance.now() - startOcrTime;
    const paragraphs = data.paragraphs || [];
    sendToLog('DEBUG', 'Offscreen', 'OCR concluído', { durationMs: durationOcr, blocksEncontrados: paragraphs.length });
    // Worker is no longer terminated here, kept alive for next images

    // 2. Extract texts and bounding boxes
    const textsToTranslate = [];
    const blockData = [];

    if (paragraphs.length === 0) {
      return { translatedBlocks: [] };
    }

    paragraphs.forEach(block => {
      // Basic filtering for empty text
      const text = block.text.trim();
      // Filter out paragraphs that are too short (probably noise)
      if (text.length > 2) {
        textsToTranslate.push(text);
        blockData.push({
          bbox: block.bbox, // {x0, y0, x1, y1}
          originalText: text
        });
      }
    });

    sendToLog('DEBUG', 'Offscreen', 'Texto extraído pelo OCR', { 
      blocosComTexto: textsToTranslate.length, 
      textos: textsToTranslate 
    });

    if (textsToTranslate.length === 0) {
      return { translatedBlocks: [] };
    }

    // 3. Translate the extracted texts
    const translatedTexts = await translateTexts(textsToTranslate, sourceLang, targetLang);

    // 4. Combine bounding boxes with translated text
    const resultBlocks = blockData.map((block, index) => {
      return {
        ...block,
        translatedText: translatedTexts[index] || ''
      };
    });

    return { translatedBlocks: resultBlocks };

  } catch (error) {
    sendToLog('ERROR', 'Offscreen', 'Erro durante OCR/Translate', error.toString());
    throw error;
  }
}

// Function to call the free Google Translate API
async function translateTexts(texts, sourceLang, targetLang) {
  // Dicionário de Idiomas: Tesseract (3 letras) -> Google Translate (2 letras)
  const langMap = {
    'eng': 'en',
    'jpn': 'ja',
    'spa': 'es',
    'kor': 'ko',
    'chi_sim': 'zh-CN',
    'chi_tra': 'zh-TW',
    'fra': 'fr',
    'deu': 'de',
    'ita': 'it',
    'rus': 'ru',
    'por': 'pt'
  };
  
  const translations = [];
  
  // Fase 3.2 e 3.3: Mapeamento dinâmico e idioma de destino dinâmico
  const gTranslateSource = langMap[sourceLang] || sourceLang;
  const gTranslateTarget = langMap[targetLang] || targetLang; // Se vier 'pt', continua 'pt'

  for (const text of texts) {
    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${gTranslateSource}&tl=${gTranslateTarget}&dt=t&q=${encodeURIComponent(text)}`;
      const response = await fetch(url);
      const data = await response.json();
      
      // The response structure is deeply nested arrays.
      // data[0] contains array of sentences translated.
      let translated = '';
      if (data && data[0]) {
        data[0].forEach(sentenceObj => {
          if (sentenceObj[0]) translated += sentenceObj[0];
        });
      }
      translations.push(translated.trim());
    } catch (e) {
      sendToLog('ERROR', 'Offscreen', 'Falha na tradução pelo Google', { text, error: e.toString() });
      translations.push("Translation Error");
    }
  }

  return translations;
}
