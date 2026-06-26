let currentMode = 'manual';
let currentSourceLang = 'eng';
let currentTargetLang = 'pt';

// --- SISTEMA DE LOGS ---
function sendToLog(level, source, message, data = null) {
  chrome.runtime.sendMessage({
    action: 'LOG_EVENT',
    level: level,
    source: source,
    message: message,
    data: data
  }).catch(() => {}); // Ignore if background is not ready
}

// Load initial settings
chrome.storage.local.get(['mode', 'sourceLang', 'targetLang'], (result) => {
  if (result.mode) currentMode = result.mode;
  if (result.sourceLang) currentSourceLang = result.sourceLang;
  if (result.targetLang) currentTargetLang = result.targetLang;
  
  if (currentMode === 'automatic') {
    startAutomaticTranslation();
  }
});

// Listen for setting changes or manual triggers
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'settings_changed') {
    currentMode = message.mode;
    currentSourceLang = message.sourceLang;
    currentTargetLang = message.targetLang;
    
    if (currentMode === 'automatic') {
      startAutomaticTranslation();
    } else {
      stopAutomaticTranslation();
    }
  } else if (message.action === 'translate_page_now') {
    translateAllVisibleImages();
  }
});

// --- Automatic Detection ---
let observer = null;

function startAutomaticTranslation() {
  if (observer) return;
  
  // Translate existing images first
  translateAllVisibleImages();
  
  // Observe for new images
  observer = new MutationObserver((mutations) => {
    mutations.forEach(mutation => {
      mutation.addedNodes.forEach(node => {
        if (node.tagName === 'IMG') {
          processImage(node);
        } else if (node.querySelectorAll) {
          const imgs = node.querySelectorAll('img');
          imgs.forEach(img => processImage(img));
        }
      });
    });
  });
  
  observer.observe(document.body, { childList: true, subtree: true });
}

function stopAutomaticTranslation() {
  if (observer) {
    observer.disconnect();
    observer = null;
  }
}

function translateAllVisibleImages() {
  const images = document.querySelectorAll('img');
  images.forEach(img => processImage(img));
}

// --- Image Processing ---
const processedImages = new Set();
const processingImages = new Set(); // Prevent concurrent processing of the same image

async function processImage(img) {
  // Prevent double or concurrent processing
  if (processedImages.has(img) || processingImages.has(img)) return;
  
  processingImages.add(img);

  try {
    // Ensure image is loaded to get dimensions
    if (!img.complete || img.naturalWidth === 0) {
      await new Promise(resolve => {
        img.onload = resolve;
        img.onerror = resolve; // Just resolve, we'll fail the size check
      });
    }

    sendToLog('INFO', 'Content Script', 'Iniciando extração da imagem', { src: img.src });

    // Filter tiny images or icons (customize as needed)
    if (img.naturalWidth < 100 || img.naturalHeight < 100) {
      sendToLog('WARN', 'Content Script', 'Imagem ignorada por ser muito pequena', { width: img.naturalWidth, height: img.naturalHeight });
      processingImages.delete(img);
      return;
    }

    chrome.runtime.sendMessage({
      action: 'translate_image',
      imageUrl: img.src,
      sourceLang: currentSourceLang,
      targetLang: currentTargetLang
    }, (response) => {
      processingImages.delete(img); // Remove from concurrent lock
      
      if (chrome.runtime.lastError) {
        sendToLog('ERROR', 'Content Script', 'Falha no envio da mensagem', chrome.runtime.lastError.message);
        return;
      }

      if (response && response.success && response.data && response.data.translatedBlocks) {
        sendToLog('INFO', 'Content Script', 'Tradução recebida com sucesso', { blocos: response.data.translatedBlocks.length });
        processedImages.add(img);
        createOverlays(img, response.data.translatedBlocks);
      } else if (response && !response.success) {
        sendToLog('ERROR', 'Content Script', 'Erro retornado pela tradução', response.error);
      } else {
        sendToLog('WARN', 'Content Script', 'Resposta inválida recebida', response);
      }
    });
  } catch (err) {
    processingImages.delete(img);
    sendToLog('ERROR', 'Content Script', 'Erro inesperado ao processar imagem', err.toString());
  }
}



// --- Overlay Creation ---
function createOverlays(img, blocks) {
  // Wrap image in a relative container if it isn't already, or place absolute overlays 
  // based on image offset. The safest approach is absolute positioning on the page.
  
  const imgRect = img.getBoundingClientRect();
  const scaleX = imgRect.width / img.naturalWidth;
  const scaleY = imgRect.height / img.naturalHeight;

  blocks.forEach(block => {
    if (!block.translatedText || block.translatedText.trim() === '') return;
    
    // block.bbox = {x0, y0, x1, y1} from original image scale
    const x0 = block.bbox.x0 * scaleX;
    const y0 = block.bbox.y0 * scaleY;
    const width = (block.bbox.x1 - block.bbox.x0) * scaleX;
    const height = (block.bbox.y1 - block.bbox.y0) * scaleY;

    const overlay = document.createElement('div');
    overlay.className = 'manga-translator-overlay';
    
    // Position absolute relative to the page document
    overlay.style.left = (imgRect.left + window.scrollX + x0) + 'px';
    overlay.style.top = (imgRect.top + window.scrollY + y0) + 'px';
    overlay.style.width = width + 'px';
    overlay.style.height = height + 'px';
    
    overlay.textContent = block.translatedText;
    
    document.body.appendChild(overlay);
  });
}

// Handle window resize (recalculate positions ideally, but for MVP we leave as is or remove)
