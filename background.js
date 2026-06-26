const OFFSCREEN_DOCUMENT_PATH = 'offscreen/offscreen.html';

// --- SISTEMA DE LOGS ---
class LogManager {
  static MAX_LOGS = 500;

  static async addLog(level, source, message, data = null) {
    const timestamp = new Date().toISOString();
    let dataStr = '';
    if (data) {
      try {
        dataStr = typeof data === 'object' ? JSON.stringify(data) : String(data);
      } catch (e) {
        dataStr = '[Unserializable Data]';
      }
    }
    
    const logEntry = `[${timestamp}] [${level}] [${source}] - ${message} ${dataStr ? '| Data: ' + dataStr : ''}`;
    
    // Log directly to console as well for immediate debugging in the background view
    if (level === 'ERROR') console.error(logEntry);
    else if (level === 'WARN') console.warn(logEntry);
    else if (level === 'DEBUG') console.debug(logEntry);
    else console.log(logEntry);

    chrome.storage.local.get(['logs'], (result) => {
      let logs = result.logs || [];
      logs.push(logEntry);
      
      if (logs.length > this.MAX_LOGS) {
        logs = logs.slice(logs.length - this.MAX_LOGS);
      }
      
      chrome.storage.local.set({ logs });
    });
  }
}

let creatingOffscreenPromise = null;

async function setupOffscreenDocument(path) {
  const offscreenUrl = chrome.runtime.getURL(path);
  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [offscreenUrl]
  });

  if (existingContexts.length > 0) {
    return;
  }

  if (creatingOffscreenPromise) {
    await creatingOffscreenPromise;
  } else {
    creatingOffscreenPromise = chrome.offscreen.createDocument({
      url: path,
      reasons: ['WORKERS'],
      justification: 'To run Tesseract.js in a Web Worker for OCR processing.'
    });
    await creatingOffscreenPromise;
    creatingOffscreenPromise = null;
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'LOG_EVENT') {
    LogManager.addLog(message.level, message.source, message.message, message.data);
    return false; // synchronous, no response needed
  }

  if (message.action === 'translate_image') {
    (async () => {
      try {
        await setupOffscreenDocument(OFFSCREEN_DOCUMENT_PATH);
        
        // Pass the image and settings to the offscreen document
        const response = await chrome.runtime.sendMessage({
          target: 'offscreen',
          action: 'process_ocr',
          imageUrl: message.imageUrl,
          sourceLang: message.sourceLang,
          targetLang: message.targetLang
        });
        
        sendResponse({ success: true, data: response });
      } catch (error) {
        LogManager.addLog('ERROR', 'Background', 'Error during OCR/Translation:', error.message);
        sendResponse({ success: false, error: error.message });
      }
    })();
    return true; // Indicates async response
  }
});

// Initialize default settings on install
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(['mode', 'sourceLang', 'targetLang'], (result) => {
    if (!result.mode) {
      chrome.storage.local.set({
        mode: 'manual',
        sourceLang: 'eng',
        targetLang: 'pt'
      });
    }
  });
});
