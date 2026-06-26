document.addEventListener('DOMContentLoaded', () => {
  const modeSelect = document.getElementById('mode');
  const sourceLangSelect = document.getElementById('sourceLang');
  const targetLangSelect = document.getElementById('targetLang');
  const translateBtn = document.getElementById('translateBtn');
  const statusDiv = document.getElementById('status');
  const downloadLogsBtn = document.getElementById('downloadLogsBtn');
  const clearLogsBtn = document.getElementById('clearLogsBtn');

  // Load saved settings
  chrome.storage.local.get(['mode', 'sourceLang', 'targetLang'], (result) => {
    if (result.mode) modeSelect.value = result.mode;
    if (result.sourceLang) sourceLangSelect.value = result.sourceLang;
    if (result.targetLang) targetLangSelect.value = result.targetLang;
    
    updateButtonVisibility();
  });

  // Save settings on change
  const saveSettings = () => {
    const settings = {
      mode: modeSelect.value,
      sourceLang: sourceLangSelect.value,
      targetLang: targetLangSelect.value
    };
    
    chrome.storage.local.set(settings, () => {
      showStatus('Configurações salvas!');
      updateButtonVisibility();
      
      // Notify content script of changes
      chrome.tabs.query({active: true, currentWindow: true}, function(tabs) {
        if (tabs[0]) {
          chrome.tabs.sendMessage(tabs[0].id, {
            action: 'settings_changed',
            ...settings
          }).catch(() => {}); // ignore error if content script not injected
        }
      });
    });
  };

  modeSelect.addEventListener('change', saveSettings);
  sourceLangSelect.addEventListener('change', saveSettings);
  targetLangSelect.addEventListener('change', saveSettings);

  function updateButtonVisibility() {
    if (modeSelect.value === 'automatic') {
      translateBtn.style.display = 'none';
    } else {
      translateBtn.style.display = 'block';
    }
  }

  function showStatus(msg) {
    statusDiv.textContent = msg;
    setTimeout(() => { statusDiv.textContent = ''; }, 2000);
  }

  translateBtn.addEventListener('click', () => {
    chrome.tabs.query({active: true, currentWindow: true}, function(tabs) {
      if (tabs[0]) {
        chrome.tabs.sendMessage(tabs[0].id, {
          action: 'translate_page_now'
        }).then(() => {
          showStatus('Tradução iniciada!');
        }).catch(() => {
          showStatus('Erro: Atualize a página.');
        });
      }
    });
  });

  // --- LÓGICA DE LOGS ---
  downloadLogsBtn.addEventListener('click', () => {
    chrome.storage.local.get(['logs'], (result) => {
      const logs = result.logs || [];
      if (logs.length === 0) {
        showStatus('Nenhum log encontrado.');
        return;
      }

      const logText = logs.join('\n');
      const blob = new Blob([logText], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      
      const a = document.createElement('a');
      a.href = url;
      a.download = `manga-translator-logs-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`;
      a.click();
      
      URL.revokeObjectURL(url);
      showStatus('Logs baixados!');
    });
  });

  clearLogsBtn.addEventListener('click', () => {
    chrome.storage.local.set({ logs: [] }, () => {
      showStatus('Logs apagados!');
    });
  });
});
