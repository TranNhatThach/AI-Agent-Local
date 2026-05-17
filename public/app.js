
// 1. Initialize Markdown-It Parser with Highlight.js
const md = window.markdownit({
  html: false, // Security: Escape HTML tags
  linkify: true,
  typographer: true,
  highlight: function (str, lang) {
    if (lang && hljs.getLanguage(lang)) {
      try {
        return hljs.highlight(str, { language: lang, ignoreIllegals: true }).value;
      } catch (__) { }
    }
    return md.utils.escapeHtml(str);
  }
});

// App State
let state = {
  activeChatId: null,
  chats: {}, // format: { chatId: { title: "", messages: [] } }
  settings: {
    provider: 'ollama',
    apiBaseUrl: 'http://localhost:11434',
    apiKey: '',
    model: '',
    temperature: 0.7,
    maxTokens: 2048,
    systemPrompt: 'You are a helpful, professional, and friendly AI assistant. Answer concisely.'
  },
  useRag: false, // Track RAG state
  isGenerating: false,
  abortController: null,
  speechRecognition: null
};

// System Prompt Presets
const promptPresets = {
  assistant: 'You are a helpful, professional, and friendly AI assistant. Answer concisely and clearly.',
  coder: 'You are a senior full-stack software engineer and system architect. Write extremely clean, robust, and commented code. Prefer modern conventions, modular structures, and absolute best practices.',
  creative: 'You are a Pulitzer Prize-winning novelist and creative writer. Use evocative descriptions, rich narrative structures, and deep sensory metaphors.',
  tutor: 'You are an encouraging academic educator. Explain complex subjects in simple terms, using real-world analogies, step-by-step breakdowns, and quiz questions to test understanding.'
};

// ==========================================================================
// DECORATING CODE BLOCKS WITH TOKYO-NIGHT HEADERS & COPY BUTTONS
// ==========================================================================
function decorateCodeBlocks(htmlContent) {
  const tempDiv = document.createElement('div');
  tempDiv.innerHTML = htmlContent;

  const preBlocks = tempDiv.querySelectorAll('pre');
  preBlocks.forEach((pre) => {
    if (pre.parentElement.classList.contains('code-block-wrapper')) return;

    const code = pre.querySelector('code');
    const classes = code ? code.className.split(' ') : [];
    let lang = 'code';

    classes.forEach((cls) => {
      if (cls.startsWith('language-')) {
        lang = cls.replace('language-', '');
      }
    });

    const wrapper = document.createElement('div');
    wrapper.className = 'code-block-wrapper';

    const header = document.createElement('div');
    header.className = 'code-block-header';
    header.innerHTML = `
      <span class="code-block-lang">${lang}</span>
      <button class="copy-code-btn" type="button">
        <i data-lucide="copy"></i>
        <span>Copy</span>
      </button>
    `;

    pre.parentNode.insertBefore(wrapper, pre);
    wrapper.appendChild(header);
    wrapper.appendChild(pre);
  });

  return tempDiv.innerHTML;
}

function attachCopyListeners() {
  document.querySelectorAll('.copy-code-btn').forEach((btn) => {
    btn.onclick = async () => {
      const codeBlock = btn.closest('.code-block-wrapper').querySelector('pre code');
      if (!codeBlock) return;

      try {
        await navigator.clipboard.writeText(codeBlock.innerText);
        const icon = btn.querySelector('i');
        const text = btn.querySelector('span');

        btn.classList.add('success');
        text.innerText = 'Copied!';
        if (icon) icon.setAttribute('data-lucide', 'check');
        lucide.createIcons();

        setTimeout(() => {
          btn.classList.remove('success');
          text.innerText = 'Copy';
          if (icon) icon.setAttribute('data-lucide', 'copy');
          lucide.createIcons();
        }, 2000);
      } catch (err) {
        showToast('Failed to copy text', 'error');
      }
    };
  });
}

// ==========================================================================
// TOAST NOTIFICATION UTILITY
// ==========================================================================
function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;

  let iconName = 'info';
  if (type === 'success') iconName = 'check-circle';
  if (type === 'error') iconName = 'alert-triangle';

  toast.innerHTML = `
    <i data-lucide="${iconName}"></i>
    <span>${message}</span>
  `;

  container.appendChild(toast);
  lucide.createIcons();

  setTimeout(() => {
    toast.style.animation = 'slide-in-toast 0.3s cubic-bezier(0.16, 1, 0.3, 1) reverse forwards';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

// ==========================================================================
// INITIALIZATION AND STORAGE SYNCS (SERVER PERSISTENCE FIRST)
// ==========================================================================
document.addEventListener('DOMContentLoaded', async () => {
  loadSettings();
  initDOM();
  await loadChatsFromServer(); // Load permanent server chats
  checkConnection(true); // Initial connection test & model pull
  setupSpeechRecognition();
  loadRagFilesList(); // Load RAG file listings
  lucide.createIcons();
});

function loadSettings() {
  const savedSettings = localStorage.getItem('aether_settings');
  if (savedSettings) {
    try {
      state.settings = { ...state.settings, ...JSON.parse(savedSettings) };
    } catch (e) {
      console.error('Failed to parse settings', e);
    }
  }

  // Load RAG toggle status
  const savedRag = localStorage.getItem('aether_use_rag');
  if (savedRag) {
    state.useRag = savedRag === 'true';
    const ragBtn = document.getElementById('ragToggleBtn');
    if (state.useRag && ragBtn) ragBtn.classList.add('active');
  }
}

// Load chats from Server Database (SQLite alternate)
async function loadChatsFromServer() {
  try {
    const response = await fetch('/api/db/chats');
    const data = await response.json();
    if (data.success) {
      state.chats = data.chats || {};

      const savedActiveId = localStorage.getItem('aether_active_chat_id');
      if (savedActiveId && state.chats[savedActiveId]) {
        state.activeChatId = savedActiveId;
      } else {
        const keys = Object.keys(state.chats);
        if (keys.length > 0) {
          state.activeChatId = keys[0];
        } else {
          await createNewChat();
          return;
        }
      }
      renderHistoryList();
      renderChatMessages();
    } else {
      throw new Error(data.message);
    }
  } catch (error) {
    console.warn('Failed to load chats from server database. Falling back to local storage cache.', error);
    loadChatsFallback();
  }
}

function loadChatsFallback() {
  const savedChats = localStorage.getItem('aether_chats');
  const savedActiveId = localStorage.getItem('aether_active_chat_id');

  if (savedChats) {
    try {
      state.chats = JSON.parse(savedChats);
    } catch (e) {
      console.error('Failed to parse chats fallback', e);
    }
  }

  if (savedActiveId && state.chats[savedActiveId]) {
    state.activeChatId = savedActiveId;
  } else {
    const chatKeys = Object.keys(state.chats);
    if (chatKeys.length > 0) {
      state.activeChatId = chatKeys[0];
    } else {
      createNewChat();
    }
  }
  renderHistoryList();
  renderChatMessages();
}

// Save specific chat thread to server DB
async function saveChatToServer(chatId) {
  const chat = state.chats[chatId];
  if (!chat) return;

  try {
    await fetch('/api/db/chats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: chatId,
        title: chat.title,
        messages: chat.messages
      })
    });
  } catch (error) {
    console.error('Failed to save chat to server DB:', error);
  }

  // Backup cache in browser localstorage
  localStorage.setItem('aether_chats', JSON.stringify(state.chats));
  localStorage.setItem('aether_active_chat_id', state.activeChatId);
}

// Create a new thread
async function createNewChat() {
  const id = 'chat_' + Date.now();
  state.chats[id] = {
    title: 'New Conversation',
    messages: []
  };
  state.activeChatId = id;

  // Persist immediately to server
  await saveChatToServer(id);

  const messagesList = document.getElementById('messagesList');
  if (messagesList) {
    renderHistoryList();
    renderChatMessages();
  }
}

// ==========================================================================
// DOM COMPONENT EVENTS AND BINDINGS
// ==========================================================================
function initDOM() {
  // Sidebar Toggles
  const sidebar = document.getElementById('sidebar');
  const sidebarToggleBtn = document.getElementById('sidebarToggleBtn');
  const sidebarCloseBtn = document.getElementById('sidebarCloseBtn');

  sidebarToggleBtn.onclick = () => {
    sidebar.classList.toggle('active');
    sidebar.classList.remove('collapsed');
  };

  sidebarCloseBtn.onclick = () => {
    sidebar.classList.remove('active');
  };

  // Settings Slide Drawer
  const settingsPanel = document.getElementById('settingsPanel');
  const settingsBackdrop = document.getElementById('settingsBackdrop');
  const openSettingsBtn = document.getElementById('openSettingsBtn');
  const closeSettingsBtn = document.getElementById('closeSettingsBtn');
  const footerSettingsBtn = document.getElementById('footerSettingsBtn');

  const openSettings = () => {
    populateSettingsForm();
    settingsPanel.classList.add('active');
    settingsBackdrop.classList.add('active');
  };

  const closeSettings = () => {
    settingsPanel.classList.remove('active');
    settingsBackdrop.classList.remove('active');
  };

  openSettingsBtn.onclick = openSettings;
  footerSettingsBtn.onclick = openSettings;
  closeSettingsBtn.onclick = closeSettings;
  settingsBackdrop.onclick = closeSettings;

  // Tab buttons click actions
  const tabButtons = document.querySelectorAll('.tab-btn');
  tabButtons.forEach(btn => {
    btn.onclick = () => {
      tabButtons.forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));

      btn.classList.add('active');
      const panelId = btn.getAttribute('data-tab');
      document.getElementById(panelId).classList.add('active');

      // Load files if they switched to RAG tab
      if (panelId === 'rag-tab') {
        loadRagFilesList();
      }
    };
  });

  // Provider Choice Card Actions
  const providerCards = document.querySelectorAll('.provider-card');
  providerCards.forEach(card => {
    card.onclick = () => {
      providerCards.forEach(c => c.classList.remove('active'));
      card.classList.add('active');

      const radio = card.querySelector('input');
      radio.checked = true;
      toggleProviderFormFields(radio.value);
    };
  });

  // Settings Value Display updates
  const tempSlider = document.getElementById('settingsTemperature');
  const tempDisplay = document.getElementById('tempValDisplay');
  tempSlider.oninput = () => {
    tempDisplay.innerText = tempSlider.value;
  };

  document.getElementById('newChatBtn').onclick = async () => {
    await createNewChat();
    if (window.innerWidth <= 900) {
      sidebar.classList.remove('active');
    }
  };

  document.getElementById('saveSettingsBtn').onclick = () => {
    saveSettingsForm();
    closeSettings();
    showToast('Settings saved successfully!', 'success');
  };

  document.getElementById('resetSettingsBtn').onclick = () => {
    if (confirm('Are you sure you want to restore default configurations?')) {
      resetSettingsToDefaults();
    }
  };

  document.getElementById('testConnBtn').onclick = () => {
    testConnectionFromForm();
  };

  document.getElementById('quickStatusBtn').onclick = () => {
    checkConnection(false);
  };

  // Quick Preset Personas Dropdown
  const quickSystemPreset = document.getElementById('quickSystemPreset');
  quickSystemPreset.onchange = () => {
    const val = quickSystemPreset.value;
    if (promptPresets[val]) {
      state.settings.systemPrompt = promptPresets[val];
      saveSettingsToDisk();
      document.getElementById('settingsSystemPrompt').value = promptPresets[val];
      showToast(`AI Preset changed to "${quickSystemPreset.options[quickSystemPreset.selectedIndex].text}"`, 'info');
    }
  };

  // Bottom controls
  document.getElementById('clearChatBtn').onclick = async () => {
    if (confirm('Clear all messages in this conversation thread? This cannot be undone.')) {
      state.chats[state.activeChatId].messages = [];
      await saveChatToServer(state.activeChatId);
      renderChatMessages();
      showToast('Conversation cleared', 'info');
    }
  };

  document.getElementById('stopGenerationBtn').onclick = () => {
    if (state.isGenerating && state.abortController) {
      state.abortController.abort();
      state.isGenerating = false;
      toggleGeneratingUI(false);
      showToast('Generation halted', 'info');
    }
  };

  // RAG Input Toggle Trigger
  const ragToggleBtn = document.getElementById('ragToggleBtn');
  ragToggleBtn.onclick = () => {
    state.useRag = !state.useRag;
    localStorage.setItem('aether_use_rag', state.useRag);

    if (state.useRag) {
      ragToggleBtn.classList.add('active');
      showToast('T-Cube Reasoning RAG Context Enabled!', 'success');
    } else {
      ragToggleBtn.classList.remove('active');
      showToast('T-Cube Reasoning RAG Context Disabled', 'info');
    }
    updateEngineIndicators();
  };

  // Input Box styling & send events
  const chatInput = document.getElementById('chatInput');
  chatInput.oninput = () => {
    chatInput.style.height = 'auto';
    chatInput.style.height = (chatInput.scrollHeight - 12) + 'px';
  };

  chatInput.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  document.getElementById('sendBtn').onclick = sendMessage;

  // Initialize RAG Drag and Drop Files Setup
  setupRagUploadZone();
}

function saveSettingsToDisk() {
  localStorage.setItem('aether_settings', JSON.stringify(state.settings));
}

// Toggle URL / Key inputs based on active provider card
function toggleProviderFormFields(provider) {
  const baseUrlGroup = document.getElementById('baseUrlGroup');
  const apiKeyGroup = document.getElementById('apiKeyGroup');
  const customModelGroup = document.getElementById('customModelInputGroup');
  const ollamaGuide = document.getElementById('ollamaGuideCard');
  const lmStudioGuide = document.getElementById('lmStudioGuideCard');

  const baseUrlInput = document.getElementById('settingsBaseUrl');

  if (provider === 'ollama') {
    baseUrlGroup.style.display = 'block';
    baseUrlInput.placeholder = 'http://localhost:11434';
    apiKeyGroup.style.display = 'none';
    customModelGroup.style.display = 'none';
    ollamaGuide.style.display = 'block';
    if (lmStudioGuide) lmStudioGuide.style.display = 'none';
  } else if (provider === 'openai' || provider === 'gemini') {
    baseUrlGroup.style.display = 'none';
    apiKeyGroup.style.display = 'block';
    customModelGroup.style.display = 'block';
    ollamaGuide.style.display = 'none';
    if (lmStudioGuide) lmStudioGuide.style.display = 'none';
  } else if (provider === 'custom') {
    baseUrlGroup.style.display = 'block';
    baseUrlInput.placeholder = 'e.g. http://localhost:8080/v1';
    apiKeyGroup.style.display = 'block';
    customModelGroup.style.display = 'block';
    ollamaGuide.style.display = 'none';
    if (lmStudioGuide) lmStudioGuide.style.display = 'block';
  }
}

// Password Key visibility toggler
const apiKeyVisibilityBtn = document.getElementById('apiKeyVisibilityBtn');
const keyInput = document.getElementById('settingsApiKey');
if (apiKeyVisibilityBtn && keyInput) {
  apiKeyVisibilityBtn.onclick = () => {
    const isPass = keyInput.type === 'password';
    keyInput.type = isPass ? 'text' : 'password';
    apiKeyVisibilityBtn.innerHTML = `<i data-lucide="${isPass ? 'eye-off' : 'eye'}"></i>`;
    lucide.createIcons();
  };
}

// ==========================================================================
// PRE-POPULATE & BIND FORM DATA
// ==========================================================================
function populateSettingsForm() {
  const s = state.settings;

  document.querySelectorAll('.provider-card').forEach(card => {
    const radio = card.querySelector('input');
    if (radio.value === s.provider) {
      card.classList.add('active');
      radio.checked = true;
    } else {
      card.classList.remove('active');
    }
  });

  document.getElementById('settingsBaseUrl').value = s.apiBaseUrl || '';
  document.getElementById('settingsApiKey').value = s.apiKey || '';

  document.getElementById('settingsTemperature').value = s.temperature;
  document.getElementById('tempValDisplay').innerText = s.temperature;
  document.getElementById('settingsMaxTokens').value = s.maxTokens;
  document.getElementById('settingsSystemPrompt').value = s.systemPrompt;

  toggleProviderFormFields(s.provider);
  populateModelsDropdown();
}

function saveSettingsForm() {
  const provider = document.querySelector('input[name="provider-choice"]:checked').value;
  const apiBaseUrl = document.getElementById('settingsBaseUrl').value.trim();
  const apiKey = document.getElementById('settingsApiKey').value.trim();
  const modelSelect = document.getElementById('settingsModel');
  const temp = parseFloat(document.getElementById('settingsTemperature').value);
  const maxTokens = parseInt(document.getElementById('settingsMaxTokens').value);
  const systemPrompt = document.getElementById('settingsSystemPrompt').value.trim();

  let selectedModel = modelSelect.value;
  if (provider !== 'ollama') {
    selectedModel = document.getElementById('settingsCustomModelName').value.trim();
  }

  state.settings = {
    provider,
    apiBaseUrl: provider === 'ollama' && !apiBaseUrl ? 'http://localhost:11434' : apiBaseUrl,
    apiKey,
    model: selectedModel,
    temperature: temp,
    maxTokens,
    systemPrompt
  };

  saveSettingsToDisk();
  updateEngineIndicators();
  checkConnection(false);
}

function resetSettingsToDefaults() {
  state.settings = {
    provider: 'ollama',
    apiBaseUrl: 'http://localhost:11434',
    apiKey: '',
    model: '',
    temperature: 0.7,
    maxTokens: 2048,
    systemPrompt: 'You are a helpful, professional, and friendly AI assistant. Answer concisely.'
  };
  saveSettingsToDisk();
  populateSettingsForm();
  updateEngineIndicators();
  showToast('Settings reset to system defaults', 'info');
}

function updateEngineIndicators() {
  const s = state.settings;
  const engineText = document.getElementById('engineIndicatorText');
  const headerModelBadge = document.getElementById('headerModelBadge');
  const headerProviderBadge = document.getElementById('headerProviderBadge');

  headerProviderBadge.innerText = s.provider;
  headerModelBadge.innerText = s.model || 'no model selected';

  let label = '';
  const ragStatus = state.useRag ? ' | RAG: ACTIVE' : ' | RAG: Off';

  if (s.provider === 'ollama') {
    label = `Offline Engine | Provider: Ollama | Model: ${s.model || 'None'} | Temp: ${s.temperature}${ragStatus}`;
  } else if (s.provider === 'openai') {
    label = `Cloud Engine | Provider: OpenAI | Model: ${s.model || 'None'} | Temp: ${s.temperature}${ragStatus}`;
  } else if (s.provider === 'gemini') {
    label = `Cloud Engine | Provider: Google Gemini | Model: ${s.model || 'None'} | Temp: ${s.temperature}${ragStatus}`;
  } else {
    label = `Custom Engine | Endpoint: ${s.apiBaseUrl || 'None'} | Model: ${s.model || 'None'}${ragStatus}`;
  }

  engineText.innerText = label;
}

// Populates active models select box
async function populateModelsDropdown() {
  const modelSelect = document.getElementById('settingsModel');
  const customModelGroup = document.getElementById('customModelInputGroup');
  const customModelInput = document.getElementById('settingsCustomModelName');

  modelSelect.innerHTML = '';

  if (state.settings.provider === 'ollama') {
    customModelGroup.style.display = 'none';
    modelSelect.disabled = true;

    const optionLoading = document.createElement('option');
    optionLoading.text = 'Scanning local Ollama models...';
    modelSelect.add(optionLoading);

    try {
      const response = await fetch('/api/ollama-models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: state.settings.apiBaseUrl })
      });
      const data = await response.json();

      modelSelect.innerHTML = '';
      modelSelect.disabled = false;

      if (data.success && data.models.length > 0) {
        data.models.forEach(m => {
          const opt = document.createElement('option');
          opt.value = m.name;
          opt.text = `${m.name} (${(m.size / (1024 * 1024 * 1024)).toFixed(2)} GB)`;
          if (m.name === state.settings.model) {
            opt.selected = true;
          }
          modelSelect.add(opt);
        });

        if (!state.settings.model) {
          state.settings.model = data.models[0].name;
          saveSettingsToDisk();
          updateEngineIndicators();
        }
      } else {
        const optErr = document.createElement('option');
        optErr.text = 'No models pulled! run "ollama run <model>"';
        modelSelect.add(optErr);
      }
    } catch (error) {
      modelSelect.innerHTML = '';
      modelSelect.disabled = false;
      const optErr = document.createElement('option');
      optErr.text = 'Ollama offline. Start Ollama App.';
      modelSelect.add(optErr);
    }
  } else {
    customModelGroup.style.display = 'block';
    customModelInput.value = state.settings.model || '';

    let suggestions = [];
    if (state.settings.provider === 'openai') {
      suggestions = ['gpt-4o', 'gpt-4o-mini', 'gpt-4', 'gpt-3.5-turbo'];
      suggestions.forEach(m => {
        const opt = document.createElement('option');
        opt.value = m;
        opt.text = m;
        if (m === state.settings.model) opt.selected = true;
        modelSelect.add(opt);
      });
    } else if (state.settings.provider === 'gemini') {
      suggestions = ['gemini-1.5-flash', 'gemini-1.5-pro', 'gemini-2.0-flash-exp'];
      suggestions.forEach(m => {
        const opt = document.createElement('option');
        opt.value = m;
        opt.text = m;
        if (m === state.settings.model) opt.selected = true;
        modelSelect.add(opt);
      });
    } else if (state.settings.provider === 'custom') {
      // For custom provider, try scanning loaded models dynamically (like LM Studio)
      modelSelect.disabled = true;
      const optLoading = document.createElement('option');
      optLoading.text = 'Scanning custom models...';
      modelSelect.add(optLoading);

      try {
        const response = await fetch('/api/custom-models', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: state.settings.apiBaseUrl, apiKey: state.settings.apiKey })
        });
        const data = await response.json();
        modelSelect.innerHTML = '';
        modelSelect.disabled = false;

        if (data.success && data.models.length > 0) {
          data.models.forEach(m => {
            const opt = document.createElement('option');
            opt.value = m.id;
            opt.text = m.id;
            if (m.id === state.settings.model) opt.selected = true;
            modelSelect.add(opt);
          });
          if (!state.settings.model) {
            state.settings.model = data.models[0].id;
            customModelInput.value = state.settings.model;
            saveSettingsToDisk();
            updateEngineIndicators();
          }
        } else {
          const optFallback = document.createElement('option');
          optFallback.value = 'custom-model';
          optFallback.text = 'custom-model';
          modelSelect.add(optFallback);
        }
      } catch (error) {
        modelSelect.innerHTML = '';
        modelSelect.disabled = false;
        const optErr = document.createElement('option');
        optErr.value = 'custom-model';
        optErr.text = 'Failed to connect. Use manual input.';
        modelSelect.add(optErr);
      }
    }

    const optManual = document.createElement('option');
    optManual.value = 'manual';
    optManual.text = 'Manual input (Write in field below)';
    modelSelect.add(optManual);

    modelSelect.onchange = () => {
      if (modelSelect.value !== 'manual') {
        customModelInput.value = modelSelect.value;
      }
    };
  }
}

// ==========================================================================
// API CONNECTION DIAGNOSTICS
// ==========================================================================
async function checkConnection(isInitial = false) {
  const statusIndicator = document.getElementById('statusIndicator');
  const statusLabel = document.getElementById('statusLabel');
  const s = state.settings;

  if (isInitial) {
    statusIndicator.className = 'status-indicator';
    statusLabel.innerText = 'Initializing connectivity...';
  }

  try {
    const response = await fetch('/api/test-connection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: s.provider,
        apiBaseUrl: s.apiBaseUrl,
        apiKey: s.apiKey,
        model: s.model
      })
    });

    const data = await response.json();
    if (data.success) {
      statusIndicator.className = 'status-indicator online';
      statusLabel.innerText = `${s.provider.toUpperCase()}: Active`;
      if (!isInitial) showToast(`Connected to ${s.provider.toUpperCase()} successfully!`, 'success');

      if (isInitial || s.provider === 'ollama') {
        populateModelsDropdown();
      }
    } else {
      throw new Error(data.message);
    }
  } catch (error) {
    statusIndicator.className = 'status-indicator offline';
    statusLabel.innerText = `${s.provider.toUpperCase()}: Disconnected`;
    if (!isInitial) showToast(`Connection failed: ${error.message}`, 'error');
  }

  updateEngineIndicators();
}

async function testConnectionFromForm() {
  const provider = document.querySelector('input[name="provider-choice"]:checked').value;
  const apiBaseUrl = document.getElementById('settingsBaseUrl').value.trim();
  const apiKey = document.getElementById('settingsApiKey').value.trim();

  showToast('Running diagnostic test...', 'info');

  try {
    const response = await fetch('/api/test-connection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider,
        apiBaseUrl: provider === 'ollama' && !apiBaseUrl ? 'http://localhost:11434' : apiBaseUrl,
        apiKey,
      })
    });

    const data = await response.json();
    if (data.success) {
      showToast(`Test success: ${data.message}`, 'success');
    } else {
      throw new Error(data.message);
    }
  } catch (error) {
    showToast(`Test failed: ${error.message}`, 'error');
  }
}

// ==========================================================================
// RENDER COMPONENT METHODS
// ==========================================================================
function renderHistoryList() {
  const list = document.getElementById('historyList');
  list.innerHTML = '';

  Object.keys(state.chats)
    .sort((a, b) => b.split('_')[1] - a.split('_')[1])
    .forEach((id) => {
      const chat = state.chats[id];
      const activeClass = id === state.activeChatId ? 'active' : '';

      const item = document.createElement('div');
      item.className = `history-item ${activeClass}`;
      item.onclick = (e) => {
        if (e.target.closest('.history-action-btn')) return;
        selectChat(id);
      };

      item.innerHTML = `
        <i data-lucide="message-square"></i>
        <span class="history-title" title="${chat.title}">${chat.title}</span>
        <div class="history-actions">
          <button class="history-action-btn edit-btn" title="Rename Thread">
            <i data-lucide="edit-3"></i>
          </button>
          <button class="history-action-btn delete-btn" title="Delete Thread">
            <i data-lucide="trash-2"></i>
          </button>
        </div>
      `;

      const editBtn = item.querySelector('.edit-btn');
      editBtn.onclick = (e) => {
        e.stopPropagation();
        renameChatThread(id);
      };

      const delBtn = item.querySelector('.delete-btn');
      delBtn.onclick = (e) => {
        e.stopPropagation();
        deleteChatThread(id);
      };

      list.appendChild(item);
    });

  lucide.createIcons();
}

function selectChat(id) {
  state.activeChatId = id;
  localStorage.setItem('aether_active_chat_id', id);
  renderHistoryList();
  renderChatMessages();
}

async function renameChatThread(id) {
  const currentTitle = state.chats[id].title;
  const newTitle = prompt('Enter a new title for this conversation:', currentTitle);
  if (newTitle && newTitle.trim()) {
    state.chats[id].title = newTitle.trim();

    // Save to server DB
    await saveChatToServer(id);

    renderHistoryList();
    if (id === state.activeChatId) {
      document.getElementById('chatTitleDisplay').innerText = newTitle.trim();
    }
  }
}

async function deleteChatThread(id) {
  if (confirm(`Delete the thread "${state.chats[id].title}" permanently?`)) {
    // Call server DELETE
    try {
      await fetch(`/api/db/chats/${id}`, { method: 'DELETE' });
    } catch (e) {
      console.error('Failed to delete chat thread in server DB:', e);
    }

    delete state.chats[id];

    if (state.activeChatId === id) {
      const remainingIds = Object.keys(state.chats);
      if (remainingIds.length > 0) {
        state.activeChatId = remainingIds[0];
      } else {
        await createNewChat();
        return;
      }
    }

    // Update local cache
    localStorage.setItem('aether_chats', JSON.stringify(state.chats));
    localStorage.setItem('aether_active_chat_id', state.activeChatId);

    renderHistoryList();
    renderChatMessages();
    showToast('Conversation deleted', 'info');
  }
}

function renderChatMessages() {
  const messagesList = document.getElementById('messagesList');
  const welcomeScreen = document.getElementById('welcomeScreen');
  const activeChat = state.chats[state.activeChatId];

  if (!activeChat) return;

  document.getElementById('chatTitleDisplay').innerText = activeChat.title;

  if (!activeChat.messages || activeChat.messages.length === 0) {
    messagesList.innerHTML = '';
    welcomeScreen.style.display = 'flex';
    document.getElementById('regenerateBtn').style.display = 'none';
    return;
  }

  welcomeScreen.style.display = 'none';
  messagesList.innerHTML = '';

  activeChat.messages.forEach((msg, idx) => {
    renderMessageBubble(msg, idx);
  });

  const lastMsg = activeChat.messages[activeChat.messages.length - 1];
  if (lastMsg && lastMsg.role === 'assistant') {
    document.getElementById('regenerateBtn').style.display = 'flex';
  } else {
    document.getElementById('regenerateBtn').style.display = 'none';
  }

  scrollStageToBottom();
}

function renderMessageBubble(msg, idx) {
  const messagesList = document.getElementById('messagesList');

  const row = document.createElement('div');
  const isUser = msg.role === 'user';
  row.className = `message-row ${isUser ? 'user-row' : 'ai-row'}`;
  if (msg.isError) row.classList.add('error-row');

  const htmlContent = isUser ? md.utils.escapeHtml(msg.content) : decorateCodeBlocks(md.render(msg.content));
  const avatarIcon = isUser ? '<i data-lucide="user"></i>' : '<i data-lucide="bot"></i>';

  row.innerHTML = `
    <div class="message-avatar">${avatarIcon}</div>
    <div class="message-bubble">${htmlContent}</div>
  `;

  // Draw referenced RAG sources if present on message
  if (!isUser && msg.sources && msg.sources.length > 0) {
    let sourcesHtml = `
      <div class="sources-container">
        <div class="sources-header"><i data-lucide="layers"></i> Referenced ${msg.sources.length} sources</div>
        <div class="sources-list">
    `;
    msg.sources.forEach(src => {
      const percentage = src.score && src.score > 0 && src.score <= 1
        ? `(${Math.round(src.score * 100)}% match)`
        : src.score && src.score > 1
          ? `(${src.score} hits)`
          : '';
      sourcesHtml += `<span class="source-badge" title="Retrieved Chunk Context:\n\n${src.text.slice(0, 200)}...">${src.file} ${percentage}</span>`;
    });
    sourcesHtml += `</div></div>`;
    row.querySelector('.message-bubble').innerHTML += sourcesHtml;
  }

  messagesList.appendChild(row);
  attachCopyListeners();
  lucide.createIcons();
}

function scrollStageToBottom() {
  const stage = document.getElementById('messageStage');
  stage.scrollTop = stage.scrollHeight;
}

window.sendStarterPrompt = function (text) {
  const input = document.getElementById('chatInput');
  input.value = text;
  input.style.height = 'auto';
  input.style.height = (input.scrollHeight - 12) + 'px';
  sendMessage();
};

// ==========================================================================
// CHAT MESSAGE ROUTER & STREAM READER
// ==========================================================================
async function sendMessage() {
  if (state.isGenerating) return;

  const chatInput = document.getElementById('chatInput');
  const prompt = chatInput.value.trim();

  if (!prompt) return;

  if (!state.settings.model) {
    showToast('Cannot send prompt. Please select a model inside settings first.', 'error');
    return;
  }

  const activeChat = state.chats[state.activeChatId];

  if (activeChat.messages.length === 0) {
    activeChat.title = prompt.length > 25 ? prompt.slice(0, 25) + '...' : prompt;
  }

  const userMsg = { role: 'user', content: prompt };
  activeChat.messages.push(userMsg);

  await saveChatToServer(state.activeChatId);

  chatInput.value = '';
  chatInput.style.height = 'auto';

  renderChatMessages();

  await executeAIRequest(activeChat.messages);
}

// Execute prompt streaming requests
async function executeAIRequest(messages) {
  state.isGenerating = true;
  toggleGeneratingUI(true);

  state.abortController = new AbortController();

  const loadingStatusText = document.getElementById('loadingStatusText');
  loadingStatusText.innerText = state.useRag
    ? `Searching Local Vector Database for context...`
    : `Connecting to ${state.settings.model}...`;

  const messagesList = document.getElementById('messagesList');
  const aiRow = document.createElement('div');
  aiRow.className = 'message-row ai-row';
  aiRow.innerHTML = `
    <div class="message-avatar"><i data-lucide="bot"></i></div>
    <div class="message-bubble typing-glow"></div>
  `;
  messagesList.appendChild(aiRow);
  lucide.createIcons();
  scrollStageToBottom();

  const bubbleContent = aiRow.querySelector('.message-bubble');
  let fullResponseText = '';
  let responseSources = []; // Store streamed citation files

  try {
    const s = state.settings;
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: s.provider,
        model: s.model,
        messages: messages,
        temperature: s.temperature,
        maxTokens: s.maxTokens,
        systemPrompt: s.systemPrompt,
        apiBaseUrl: s.apiBaseUrl,
        apiKey: s.apiKey,
        useRag: state.useRag // Send RAG state toggle
      }),
      signal: state.abortController.signal
    });

    if (!response.ok) {
      throw new Error(`HTTP Error Status: ${response.status}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    document.getElementById('loadingCapsule').style.display = 'none';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split('\n\n');
      buffer = events.pop();

      for (const rawEvent of events) {
        if (rawEvent.trim() === '') continue;

        const lines = rawEvent.split('\n');
        let eventType = '';
        let eventData = '';

        for (const line of lines) {
          if (line.startsWith('event: ')) {
            eventType = line.slice(7).trim();
          } else if (line.startsWith('data: ')) {
            eventData = line.slice(6).trim();
          }
        }

        // Intercept RAG source matches streamed initially
        if (eventType === 'sources' && eventData) {
          try {
            responseSources = JSON.parse(eventData);

            // Draw a temporary sources citation header to show immediate progress
            bubbleContent.innerHTML = `<p style="font-size:0.8rem; color:var(--color-accent); font-family:var(--font-mono); margin-bottom:8px;"><i data-lucide="database" class="spin-icon"></i> Local context correlation loaded...</p>`;
            lucide.createIcons();
          } catch (e) {
            console.error('Sources parsing failed:', e);
          }
        }
        else if (eventType === 'message' && eventData) {
          try {
            const parsed = JSON.parse(eventData);
            if (parsed.content) {
              fullResponseText += parsed.content;

              // Render incremental markdown tokens
              bubbleContent.innerHTML = decorateCodeBlocks(md.render(fullResponseText));

              // Append sources live at bottom of bubble if present
              if (responseSources.length > 0) {
                let sourcesHtml = `
                  <div class="sources-container">
                    <div class="sources-header"><i data-lucide="layers"></i> Referenced ${responseSources.length} sources</div>
                    <div class="sources-list">
                `;
                responseSources.forEach(src => {
                  const percentage = src.score && src.score > 0 && src.score <= 1
                    ? `(${Math.round(src.score * 100)}% match)`
                    : src.score && src.score > 1
                      ? `(${src.score} hits)`
                      : '';
                  sourcesHtml += `<span class="source-badge" title="Source segment:\n\n${src.text.slice(0, 150)}...">${src.file} ${percentage}</span>`;
                });
                sourcesHtml += `</div></div>`;
                bubbleContent.innerHTML += sourcesHtml;
              }

              attachCopyListeners();
              scrollStageToBottom();
            }
          } catch (e) {
            console.error('Failed to parse SSE JSON:', e);
          }
        }
        else if (eventType === 'error' && eventData) {
          const parsed = JSON.parse(eventData);
          throw new Error(parsed.message || 'Stream error');
        }
      }
    }

    bubbleContent.classList.remove('typing-glow');

    // Save AI response with sources citation array
    const aiMsg = {
      role: 'assistant',
      content: fullResponseText,
      sources: responseSources
    };
    state.chats[state.activeChatId].messages.push(aiMsg);

    // Persist to SQLite alternate server database
    await saveChatToServer(state.activeChatId);

    renderChatMessages();

  } catch (error) {
    if (error.name === 'AbortError') {
      bubbleContent.classList.remove('typing-glow');
      const aiMsg = { role: 'assistant', content: fullResponseText + ' *[Generation paused]*', sources: responseSources };
      state.chats[state.activeChatId].messages.push(aiMsg);
      await saveChatToServer(state.activeChatId);
      renderChatMessages();
    } else {
      console.error('Streaming fail:', error);
      bubbleContent.innerHTML = `<p style="color: var(--color-red); font-weight:600;"><i data-lucide="alert-triangle"></i> Stream Error</p><p style="color: var(--text-muted); font-size:0.85rem; margin-top:5px;">${error.message}</p>`;
      bubbleContent.closest('.message-row').classList.add('error-row');
      lucide.createIcons();

      const aiMsg = { role: 'assistant', content: `[Stream Error]: ${error.message}`, isError: true };
      state.chats[state.activeChatId].messages.push(aiMsg);
      await saveChatToServer(state.activeChatId);
    }
  } finally {
    state.isGenerating = false;
    state.abortController = null;
    toggleGeneratingUI(false);
  }
}

function toggleGeneratingUI(isGen) {
  const sendBtn = document.getElementById('sendBtn');
  const voiceBtn = document.getElementById('voiceBtn');
  const ragToggleBtn = document.getElementById('ragToggleBtn');
  const loader = document.getElementById('loadingCapsule');
  const stopBtn = document.getElementById('stopGenerationBtn');
  const clearBtn = document.getElementById('clearChatBtn');
  const regenBtn = document.getElementById('regenerateBtn');

  if (isGen) {
    sendBtn.disabled = true;
    sendBtn.style.opacity = '0.5';
    voiceBtn.disabled = true;
    ragToggleBtn.disabled = true;
    loader.style.display = 'flex';
    stopBtn.style.display = 'flex';
    clearBtn.style.display = 'none';
    if (regenBtn) regenBtn.style.display = 'none';
  } else {
    sendBtn.disabled = false;
    sendBtn.style.opacity = '1';
    voiceBtn.disabled = false;
    ragToggleBtn.disabled = false;
    loader.style.display = 'none';
    stopBtn.style.display = 'none';
    clearBtn.style.display = 'flex';

    const activeChat = state.chats[state.activeChatId];
    if (activeChat && activeChat.messages.length > 0) {
      const lastMsg = activeChat.messages[activeChat.messages.length - 1];
      if (lastMsg && lastMsg.role === 'assistant') {
        if (regenBtn) regenBtn.style.display = 'flex';
      }
    }
  }
}

const regenerateBtn = document.getElementById('regenerateBtn');
if (regenerateBtn) {
  regenerateBtn.onclick = async () => {
    const activeChat = state.chats[state.activeChatId];
    if (activeChat.messages.length < 2) return;

    const lastMsg = activeChat.messages[activeChat.messages.length - 1];
    if (lastMsg && lastMsg.role === 'assistant') {
      activeChat.messages.pop();
      await saveChatToServer(state.activeChatId);
      renderChatMessages();
      await executeAIRequest(activeChat.messages);
    }
  };
}

// ==========================================================================
// VOICE RECOGNITION (SPEECH-TO-TEXT) USING WEB SPEECH API
// ==========================================================================
function setupSpeechRecognition() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  if (!SpeechRecognition) {
    console.warn('Speech Recognition API not supported in this browser.');
    return;
  }

  const recognition = new SpeechRecognition();
  recognition.continuous = false;
  recognition.interimResults = false;
  recognition.lang = 'en-US';

  state.speechRecognition = recognition;

  const voiceBtn = document.getElementById('voiceBtn');
  const chatInput = document.getElementById('chatInput');
  let isRecording = false;

  voiceBtn.onclick = () => {
    if (isRecording) {
      recognition.stop();
    } else {
      isRecording = true;
      voiceBtn.classList.add('active');
      voiceBtn.innerHTML = '<i data-lucide="mic-off"></i>';
      lucide.createIcons();
      showToast('Listening... Speak clearly.', 'info');

      recognition.start();
    }
  };

  recognition.onresult = (event) => {
    const transcript = event.results[0][0].transcript;
    if (transcript) {
      chatInput.value = (chatInput.value + ' ' + transcript).trim();
      chatInput.dispatchEvent(new Event('input'));
    }
  };

  recognition.onerror = (e) => {
    console.error('Speech Recognition Error:', e);
    showToast(`Speech Error: ${e.error}`, 'error');
    resetVoiceBtn();
  };

  recognition.onend = () => {
    resetVoiceBtn();
  };

  function resetVoiceBtn() {
    isRecording = false;
    voiceBtn.classList.remove('active');
    voiceBtn.innerHTML = '<i data-lucide="mic"></i>';
    lucide.createIcons();
  }
}

// ==========================================================================
// KNOWLEDGE BASE (RAG) MANAGEMENT METHODS
// ==========================================================================
async function loadRagFilesList() {
  const listContainer = document.getElementById('ragFilesList');
  const countSpan = document.getElementById('ragFilesCount');
  const emptyState = document.getElementById('ragEmptyState');

  if (!listContainer) return;

  try {
    const response = await fetch('/api/rag/files');
    const data = await response.json();

    if (data.success) {
      const files = data.files || {};
      const fileNames = Object.keys(files);

      countSpan.innerText = fileNames.length;
      listContainer.innerHTML = '';

      if (fileNames.length === 0) {
        listContainer.appendChild(emptyState);
        return;
      }

      fileNames.forEach(name => {
        const file = files[name];
        const sizeKB = (file.size / 1024).toFixed(1);

        const card = document.createElement('div');
        card.className = 'rag-file-card';
        card.innerHTML = `
          <div class="rag-file-info">
            <span class="rag-file-name" title="${name}">${name}</span>
            <div class="rag-file-meta">
              <span>Size: ${sizeKB} KB</span>
              <span>Chunks: ${file.chunkCount}</span>
            </div>
          </div>
          <button class="icon-btn delete-file-btn" title="Delete document from index" data-name="${name}">
            <i data-lucide="trash-2"></i>
          </button>
        `;

        // Attach Delete Action
        card.querySelector('.delete-file-btn').onclick = async (e) => {
          e.stopPropagation();
          await removeRagFile(name);
        };

        listContainer.appendChild(card);
      });

      lucide.createIcons();
    }
  } catch (error) {
    console.error('Failed to load knowledge files:', error);
  }
}

// Drag over upload zones
function setupRagUploadZone() {
  const zone = document.getElementById('ragUploadZone');
  const fileInput = document.getElementById('ragFileInput');
  const browseBtn = document.getElementById('ragBrowseBtn');

  if (!zone) return;

  browseBtn.onclick = () => fileInput.click();

  fileInput.onchange = async () => {
    if (fileInput.files.length > 0) {
      await processUploadedFile(fileInput.files[0]);
    }
  };

  // Drag over effects
  zone.ondragover = (e) => {
    e.preventDefault();
    zone.classList.add('dragover');
  };

  zone.ondragleave = () => {
    zone.classList.remove('dragover');
  };

  zone.ondrop = async (e) => {
    e.preventDefault();
    zone.classList.remove('dragover');

    if (e.dataTransfer.files.length > 0) {
      await processUploadedFile(e.dataTransfer.files[0]);
    }
  };
}

// Xử lý đọc tệp tin tải lên và chuyển dữ liệu tới server
async function processUploadedFile(file) {
  const allowedExtensions = ['.txt', '.md', '.json', '.csv', '.pdf', '.docx'];
  const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();

  if (!allowedExtensions.includes(ext)) {
    showToast('Định dạng tệp không hợp lệ. Vui lòng tải các file .txt, .md, .csv, .pdf hoặc .docx.', 'error');
    return;
  }

  showToast(`Đang đọc tệp "${file.name}"...`, 'info');

  const reader = new FileReader();
  reader.onload = async (e) => {
    let payload = {
      fileName: file.name,
      config: state.settings
    };

    if (ext === '.pdf' || ext === '.docx') {
      // Đọc tệp nhị phân dưới dạng DataURL và trích xuất chuỗi Base64
      const base64Data = e.target.result.split(',')[1];
      if (!base64Data) {
        showToast('Nội dung tệp rỗng hoặc không đọc được.', 'error');
        return;
      }
      payload.fileBase64 = base64Data;
    } else {
      // Đọc các định dạng tệp văn bản thông thường
      const text = e.target.result;
      if (!text.trim()) {
        showToast('Tệp tải lên hoàn toàn rỗng.', 'error');
        return;
      }
      payload.fileText = text;
    }

    showToast(`Đang xử lý phân đoạn và nhúng Vector T³... vui lòng đợi.`, 'info');

    try {
      const response = await fetch('/api/rag/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await response.json();
      if (data.success) {
        showToast(`Tài liệu "${file.name}" đã được phân thành ${data.chunks} mảnh và lập chỉ mục thành công!`, 'success');
        await loadRagFilesList(); // Cập nhật lại danh sách quản lý tệp RAG
      } else {
        throw new Error(data.message);
      }
    } catch (err) {
      showToast(`Lỗi đồng bộ RAG: ${err.message}`, 'error');
    }
  };

  reader.onerror = () => showToast('Đọc tệp tin thất bại', 'error');

  // Kích hoạt bộ đọc phù hợp theo đuôi định dạng tệp
  if (ext === '.pdf' || ext === '.docx') {
    reader.readAsDataURL(file); // Đọc dạng nhị phân base64
  } else {
    reader.readAsText(file); // Đọc dạng text thông thường
  }
}

// Wipes a RAG document
async function removeRagFile(fileName) {
  if (confirm(`Remove the document "${fileName}" and all its chunk vectors from Knowledge Base index?`)) {
    try {
      showToast('Wiping document vectors...', 'info');
      const response = await fetch('/api/rag/files', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName })
      });

      const data = await response.json();
      if (data.success) {
        showToast('Document wiped out successfully.', 'success');
        await loadRagFilesList();
      } else {
        throw new Error(data.message);
      }
    } catch (err) {
      showToast(`Delete failed: ${err.message}`, 'error');
    }
  }
}
