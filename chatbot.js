// chatbot.js - Professional AI Legal Copilot Chat Interface
// n8n webhook integration with Supabase authentication

// ========== Configuration ==========
const SUPABASE_URL = window.SUPABASE_URL;
const SUPABASE_ANON_KEY = window.SUPABASE_ANON_KEY;
const N8N_CHAT_WEBHOOK = window.N8N_CHAT_WEBHOOK || "http://localhost:5678/webhook/40ffff54-5a43-4d9c-9f2f-5b1a63d138b2";
const N8N_UPLOAD_WEBHOOK = window.N8N_UPLOAD_WEBHOOK || "http://localhost:5678/webhook/upload";
const N8N_CONVERSATIONS_WEBHOOK = window.N8N_CONVERSATIONS_WEBHOOK || "http://localhost:5678/webhook/conversations";
const N8N_HANDOFF_WEBHOOK = window.N8N_HANDOFF_WEBHOOK || "http://localhost:5678/webhook/handoff";

// Initialize Supabase client
const supabaseClient = (typeof supabase !== 'undefined' && supabase.createClient)
  ? supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

// ========== Authentication & User Management ==========
async function getCurrentUserId() {
  try {
    // Try Supabase client session first
    if (supabaseClient) {
      const { data: { session }, error } = await supabaseClient.auth.getSession();
      if (!error && session && session.user) {
        return session.user.id;
      }
    }

    // Fallback: Try stored access token
    const accessToken = localStorage.getItem('supabase_access_token');
    if (accessToken && SUPABASE_URL) {
      try {
        const resp = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
          method: 'GET',
          headers: {
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${accessToken}`
          }
        });

        if (resp.ok) {
          const userData = await resp.json().catch(() => null);
          const user = userData?.user || userData;
          if (user && user.id) return user.id;
        }
      } catch (err) {
        console.warn('Error fetching user from token:', err);
      }
    }

    return null;
  } catch (err) {
    console.error('Error getting user ID:', err);
    return null;
  }
}

async function getAuthToken() {
  try {
    if (supabaseClient) {
      const { data: { session } } = await supabaseClient.auth.getSession();
      if (session?.access_token) return session.access_token;
    }
    return localStorage.getItem('supabase_access_token');
  } catch (err) {
    return localStorage.getItem('supabase_access_token');
  }
}

async function updateProfileUI() {
  const token = await getAuthToken();
  if (!token) return;

  try {
    const resp = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      method: 'GET',
      headers: { 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${token}` }
    });

    if (!resp.ok) return;

    const user = await resp.json().catch(() => null);
    const userObj = user && (user.user || user);
    const displayName = (userObj?.user_metadata?.full_name) || (userObj?.email) || 'User';

    const profileName = document.getElementById('profile-name');
    const profileAvatar = document.getElementById('profile-avatar');
    const userProfileNav = document.getElementById('user-profile-nav');

    if (profileName) profileName.textContent = displayName.split(' ')[0] || displayName;
    if (profileAvatar) {
      const initials = displayName.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) || 'U';
      profileAvatar.textContent = initials;
    }
    if (userProfileNav) userProfileNav.style.display = 'inline-block';
  } catch (e) {
    console.error('Error updating profile UI:', e);
  }
}

// ========== UI Helper Functions ==========
function formatMessageContent(content) {
  if (!content && content !== 0) return '';
  let formatted = String(content).replace(/\r\n/g, '\n').replace(/\n/g, '<br>');
  formatted = formatted.replace(/(<br>\s*){2,}/g, '</p><p>');
  formatted = '<p>' + formatted + '</p>';
  formatted = formatted.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  formatted = formatted.replace(/\*(.*?)\*/g, '<em>$1</em>');
  formatted = formatted.replace(/^[\s]*[-•*]\s+(.+)$/gm, '<li>$1</li>');
  formatted = formatted.replace(/(<li>.*<\/li>)/s, '<ul>$1</ul>');
  formatted = formatted.replace(/^[\s]*\d+\.\s+(.+)$/gm, '<li>$1</li>');
  formatted = formatted.replace(/^###\s+(.+)$/gm, '<h3>$1</h3>');
  formatted = formatted.replace(/^##\s+(.+)$/gm, '<h2>$1</h2>');
  formatted = formatted.replace(/^#\s+(.+)$/gm, '<h1>$1</h1>');
  formatted = formatted.replace(/`([^`]+)`/g, '<code>$1</code>');
  return formatted;
}

function plainTextFromContent(content) {
  let html = formatMessageContent(content || '');
  html = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li>\s*/gi, '\n• ')
    .replace(/<\/(ul|ol)>/gi, '\n')
    .replace(/<p\b[^>]*>/gi, '\n\n')
    .replace(/<\/p>/gi, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');

  const temp = document.createElement('div');
  temp.innerHTML = html;
  const text = temp.textContent || temp.innerText || '';
  return text.replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function downloadMessagePDF(text) {
  try {
    const { jsPDF } = window.jspdf || {};
    if (!jsPDF) {
      console.error('jsPDF library not loaded');
      return;
    }

    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const margin = 48;
    const pageHeight = doc.internal.pageSize.getHeight();
    const pageWidth = doc.internal.pageSize.getWidth();
    const maxWidth = pageWidth - margin * 2;
    const lineHeight = 18;

    const cleaned = (text || '')
      .replace(/\r\n/g, '\n')
      .split(/\n{2,}/g)
      .map(para => para.trim())
      .filter(Boolean);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(12);

    let cursorY = margin;

    cleaned.forEach((para, paraIdx) => {
      const lines = doc.splitTextToSize(para, maxWidth);
      lines.forEach(line => {
        if (cursorY > pageHeight - margin) {
          doc.addPage();
          cursorY = margin;
        }
        doc.text(line, margin, cursorY, { lineHeightFactor: 1.4 });
        cursorY += lineHeight;
      });

      // extra spacing between paragraphs
      cursorY += lineHeight / 2;

      if (paraIdx < cleaned.length - 1 && cursorY > pageHeight - margin) {
        doc.addPage();
        cursorY = margin;
      }
    });

    doc.save(`ai-legal-response-${Date.now()}.pdf`);
  } catch (err) {
    console.error('Failed to download PDF:', err);
  }
}

function getCurrentTime() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function pageShowLoading() {
  const el = document.getElementById('loading-overlay');
  if (el) el.classList.add('active');
}

function pageHideLoading() {
  const el = document.getElementById('loading-overlay');
  if (el) el.classList.remove('active');
}

function addMessageToDom(content, isUser = false, sources = [], confidence = null) {
  const chatbotMessages = document.getElementById('chatbot-messages');
  if (!chatbotMessages) return;

  const messageDiv = document.createElement('div');
  messageDiv.className = `message ${isUser ? 'user-message' : 'bot-message'}`;
  messageDiv.setAttribute('role', isUser ? 'user' : 'assistant');

  const avatar = document.createElement('div');
  avatar.className = 'message-avatar';
  avatar.textContent = isUser ? 'You' : 'AI';
  avatar.setAttribute('aria-label', isUser ? 'User message' : 'Assistant message');

  const messageContent = document.createElement('div');
  messageContent.className = 'message-content';
  messageContent.innerHTML = formatMessageContent(content);

  const messageTime = document.createElement('div');
  messageTime.className = 'message-time';
  messageTime.textContent = getCurrentTime();

  messageContent.appendChild(messageTime);

  // Add confidence badge for assistant messages
  if (!isUser && confidence !== null) {
    const confidenceBadge = document.createElement('div');
    confidenceBadge.className = `confidence-badge confidence-${confidence < 0.5 ? 'low' : confidence < 0.8 ? 'med' : 'high'}`;
    confidenceBadge.textContent = confidence < 0.5 ? 'Low Confidence' : confidence < 0.8 ? 'Medium Confidence' : 'High Confidence';
    messageContent.appendChild(confidenceBadge);
  }

  // Add citations/sources for assistant messages
  if (!isUser && sources && sources.length > 0) {
    const citationsDiv = document.createElement('div');
    citationsDiv.className = 'citations-container';
    const citationsTitle = document.createElement('div');
    citationsTitle.className = 'citations-title';
    citationsTitle.textContent = `📚 Sources (${sources.length})`;
    citationsTitle.setAttribute('role', 'button');
    citationsTitle.setAttribute('aria-expanded', 'false');
    citationsTitle.setAttribute('tabindex', '0');

    const citationsList = document.createElement('div');
    citationsList.className = 'citations-list';
    citationsList.style.display = 'none';

    sources.forEach((source, idx) => {
      const citationItem = document.createElement('div');
      citationItem.className = 'citation-item';
      citationItem.innerHTML = `
        <div class="citation-header">
          <strong>${source.title || `Source ${idx + 1}`}</strong>
          <span class="citation-type">${source.type || 'document'}</span>
        </div>
        <div class="citation-snippet">${source.snippet || ''}</div>
        ${source.url ? `<a href="${source.url}" target="_blank" class="citation-link">View source →</a>` : ''}
      `;
      citationsList.appendChild(citationItem);
    });

    citationsTitle.addEventListener('click', () => {
      const isExpanded = citationsTitle.getAttribute('aria-expanded') === 'true';
      citationsList.style.display = isExpanded ? 'none' : 'block';
      citationsTitle.setAttribute('aria-expanded', !isExpanded);
    });

    citationsTitle.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        citationsTitle.click();
      }
    });

    citationsDiv.appendChild(citationsTitle);
    citationsDiv.appendChild(citationsList);
    messageContent.appendChild(citationsDiv);
  }

  if (!isUser) {
    const downloadBtn = document.createElement('button');
    downloadBtn.className = 'message-download';
    downloadBtn.type = 'button';
    downloadBtn.textContent = 'Download PDF';
    const plainText = plainTextFromContent(content);
    downloadBtn.addEventListener('click', () => downloadMessagePDF(plainText));
    messageContent.appendChild(downloadBtn);
  }

  messageDiv.appendChild(avatar);
  messageDiv.appendChild(messageContent);
  chatbotMessages.appendChild(messageDiv);
  chatbotMessages.scrollTop = chatbotMessages.scrollHeight;
}

// ========== n8n Webhook Integration ==========
async function sendChatMessage(message, conversationId = null, attachments = [], metadata = {}) {
  const webhookUrl = N8N_CHAT_WEBHOOK;
  const userId = await getCurrentUserId();
  const authToken = await getAuthToken();

  if (!webhookUrl) {
    const errMsg = 'Chat webhook URL not configured.';
    console.error(errMsg);
    addMessageToDom(errMsg, false);
    return { ok: false, error: new Error(errMsg) };
  }

  const headers = { 'Content-Type': 'application/json' };
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }

  const payload = {
    user_id: userId,
    conversation_id: conversationId || localStorage.getItem('current_conversation_id') || null,
    message: message,
    attachments: attachments,
    metadata: metadata
  };

  console.log('Sending to n8n:', payload);

  try {
    const resp = await fetch(webhookUrl, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(payload)
    });

    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      throw new Error(`HTTP ${resp.status}: ${text || resp.statusText}`);
    }

    // Handle streaming or JSON response
    const contentType = resp.headers.get('content-type') || '';
    let data = null;

    if (contentType.includes('application/json')) {
      try {
        data = await resp.json();
      } catch (e) {
        const text = await resp.text();
        data = text;
      }
    } else if (contentType.includes('text/event-stream') || contentType.includes('text/plain')) {
      // Handle streaming response
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let streamedText = '';
      let conversationId = null;
      let sources = [];
      let confidence = null;

      // Create a message element for streaming
      const messageDiv = document.createElement('div');
      messageDiv.className = 'message bot-message streaming';
      const avatar = document.createElement('div');
      avatar.className = 'message-avatar';
      avatar.textContent = 'AI';
      const messageContent = document.createElement('div');
      messageContent.className = 'message-content';
      const chatbotMessages = document.getElementById('chatbot-messages');
      chatbotMessages.appendChild(messageDiv);
      messageDiv.appendChild(avatar);
      messageDiv.appendChild(messageContent);

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split('\n');

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const json = JSON.parse(line.slice(6));
              if (json.text) {
                streamedText += json.text;
                messageContent.innerHTML = formatMessageContent(streamedText);
                chatbotMessages.scrollTop = chatbotMessages.scrollHeight;
              }
              if (json.conversation_id) conversationId = json.conversation_id;
              if (json.sources) sources = json.sources;
              if (json.confidence_score !== undefined) confidence = json.confidence_score;
            } catch (e) {
              // Plain text streaming
              streamedText += line.replace('data: ', '');
              messageContent.innerHTML = formatMessageContent(streamedText);
              chatbotMessages.scrollTop = chatbotMessages.scrollHeight;
            }
          } else if (line.trim()) {
            streamedText += line;
            messageContent.innerHTML = formatMessageContent(streamedText);
            chatbotMessages.scrollTop = chatbotMessages.scrollHeight;
          }
        }
      }

      messageDiv.classList.remove('streaming');
      const messageTime = document.createElement('div');
      messageTime.className = 'message-time';
      messageTime.textContent = getCurrentTime();
      messageContent.appendChild(messageTime);

      if (confidence !== null) {
        const confidenceBadge = document.createElement('div');
        confidenceBadge.className = `confidence-badge confidence-${confidence < 0.5 ? 'low' : confidence < 0.8 ? 'med' : 'high'}`;
        confidenceBadge.textContent = confidence < 0.5 ? 'Low Confidence' : confidence < 0.8 ? 'Medium Confidence' : 'High Confidence';
        messageContent.appendChild(confidenceBadge);
      }

      if (sources && sources.length > 0) {
        const citationsDiv = document.createElement('div');
        citationsDiv.className = 'citations-container';
        const citationsTitle = document.createElement('div');
        citationsTitle.className = 'citations-title';
        citationsTitle.textContent = `📚 Sources (${sources.length})`;
        citationsTitle.setAttribute('role', 'button');
        citationsTitle.setAttribute('aria-expanded', 'false');
        citationsTitle.setAttribute('tabindex', '0');

        const citationsList = document.createElement('div');
        citationsList.className = 'citations-list';
        citationsList.style.display = 'none';

        sources.forEach((source, idx) => {
          const citationItem = document.createElement('div');
          citationItem.className = 'citation-item';
          citationItem.innerHTML = `
            <div class="citation-header">
              <strong>${source.title || `Source ${idx + 1}`}</strong>
              <span class="citation-type">${source.type || 'document'}</span>
            </div>
            <div class="citation-snippet">${source.snippet || ''}</div>
            ${source.url ? `<a href="${source.url}" target="_blank" class="citation-link">View source →</a>` : ''}
          `;
          citationsList.appendChild(citationItem);
        });

        citationsTitle.addEventListener('click', () => {
          const isExpanded = citationsTitle.getAttribute('aria-expanded') === 'true';
          citationsList.style.display = isExpanded ? 'none' : 'block';
          citationsTitle.setAttribute('aria-expanded', !isExpanded);
        });

        citationsDiv.appendChild(citationsTitle);
        citationsDiv.appendChild(citationsList);
        messageContent.appendChild(citationsDiv);
      }

      const downloadBtn = document.createElement('button');
      downloadBtn.className = 'message-download';
      downloadBtn.type = 'button';
      downloadBtn.textContent = 'Download PDF';
      downloadBtn.addEventListener('click', () => downloadMessagePDF(streamedText));
      messageContent.appendChild(downloadBtn);

      if (conversationId) {
        localStorage.setItem('current_conversation_id', conversationId);
      }

      pageHideLoading();
      return { ok: true, response: streamedText, raw: { conversation_id: conversationId, sources, confidence_score: confidence } };
    } else {
      const text = await resp.text();
      data = text;
    }

    // Handle JSON response
    console.log('Response from n8n:', data);

    let responseText = '';
    let sources = [];
    let confidence = null;
    let conversationId = null;

    if (typeof data === 'string') {
      responseText = data.trim();
    } else if (Array.isArray(data)) {
      const firstItem = data[0];
      if (typeof firstItem === 'string') {
        responseText = firstItem;
      } else if (firstItem && typeof firstItem === 'object') {
        responseText = firstItem.assistant_text || firstItem.response || firstItem.message || firstItem.text || '';
        sources = firstItem.sources || [];
        confidence = firstItem.confidence_score || null;
        conversationId = firstItem.conversation_id || null;
      }
    } else if (data && typeof data === 'object') {
      responseText = data.assistant_text || data.response || data.message || data.text || data.answer || data.output || '';
      sources = data.sources || [];
      confidence = data.confidence_score !== undefined ? data.confidence_score : null;
      conversationId = data.conversation_id || null;
    }

    if (conversationId) {
      localStorage.setItem('current_conversation_id', conversationId);
    }

    if (!responseText || responseText === 'null' || responseText === 'undefined') {
      responseText = 'No response from assistant';
    }

    pageHideLoading();
    addMessageToDom(responseText.trim(), false, sources, confidence);
    return { ok: true, response: responseText, raw: data };
  } catch (err) {
    pageHideLoading();
    console.error('Error connecting to n8n webhook:', err);
    const msg = err.message || String(err);

    if (msg.includes('Failed to fetch')) {
      addMessageToDom('Unable to connect to the AI assistant. Make sure n8n is running and webhook URL is correct.', false);
    } else {
      addMessageToDom(`Error: ${msg}`, false);
    }
    return { ok: false, error: err };
  }
}

// ========== Chat History Management ==========
const LS_CHATS = 'legalcopilot_chats_v1';
const LS_ACTIVE = 'legalcopilot_active_chat_v1';

function loadChats() {
  try {
    return JSON.parse(localStorage.getItem(LS_CHATS) || '[]');
  } catch (_) {
    return [];
  }
}

function saveChats(chats) {
  localStorage.setItem(LS_CHATS, JSON.stringify(chats));
}

function getActiveId() {
  return localStorage.getItem(LS_ACTIVE) || null;
}

function setActiveId(id) {
  localStorage.setItem(LS_ACTIVE, id || '');
}

function activeChat() {
  const id = getActiveId();
  return loadChats().find(c => c.id === id) || null;
}

function ensureActive() {
  let chats = loadChats();
  if (!chats.length) {
    const id = crypto.randomUUID();
    const chat = { id, title: 'New chat', messages: [], timestamp: Date.now() };
    chats = [chat];
    saveChats(chats);
    setActiveId(id);
  }
  return activeChat();
}

function renderChatList() {
  const chatList = document.getElementById('chat-list');
  if (!chatList) return;

  chatList.innerHTML = '';
  const chats = loadChats().sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  const activeId = getActiveId();

  chats.forEach(c => {
    const li = document.createElement('li');
    li.className = 'chat-list-item' + (c.id === activeId ? ' active' : '');
    li.setAttribute('role', 'button');
    li.setAttribute('tabindex', '0');

    const t = document.createElement('span');
    t.className = 'chat-list-title';
    t.textContent = c.title || 'Untitled';

    const actions = document.createElement('div');
    actions.className = 'chat-list-actions';

    const del = document.createElement('button');
    del.title = 'Delete conversation';
    del.textContent = '🗑';
    del.setAttribute('aria-label', 'Delete conversation');
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      if (confirm('Delete this conversation?')) {
        let arr = loadChats().filter(x => x.id !== c.id);
        if (!arr.length) {
          const id = crypto.randomUUID();
          arr = [{ id, title: 'New chat', messages: [], timestamp: Date.now() }];
          setActiveId(id);
        } else if (getActiveId() === c.id) {
          setActiveId(arr[0].id);
        }
        saveChats(arr);
        renderChatList();
        loadActiveIntoDom();
      }
    });

    actions.appendChild(del);
    li.appendChild(t);
    li.appendChild(actions);
    li.addEventListener('click', () => {
      setActiveId(c.id);
      renderChatList();
      loadActiveIntoDom();
    });
    li.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        li.click();
      }
    });
    chatList.appendChild(li);
  });
}

function loadActiveIntoDom() {
  const area = document.getElementById('chatbot-messages');
  if (!area) return;

  area.innerHTML = '';
  const chat = ensureActive();
  const titleEl = document.getElementById('conversation-title');
  if (titleEl) titleEl.textContent = chat.title || 'AI Legal Assistant';

  (chat.messages || []).forEach(m => {
    addMessageToDom(m.text, m.role === 'user', m.sources || [], m.confidence || null);
  });
}

function appendToActive(role, text, sources = [], confidence = null) {
  const chats = loadChats();
  const id = getActiveId();
  const idx = chats.findIndex(c => c.id === id);

  if (idx >= 0) {
    chats[idx].messages.push({ role, text, sources, confidence, t: Date.now() });
    chats[idx].timestamp = Date.now();
    if (!chats[idx].title || chats[idx].title === 'New chat') {
      if (role === 'user' && text) {
        chats[idx].title = text.slice(0, 30) || 'New chat';
      }
    }
    saveChats(chats);
    renderChatList();
  }
}

function startNewChat(seedTitle) {
  const chats = loadChats();
  const id = crypto.randomUUID();
  chats.unshift({ id, title: seedTitle || 'New chat', messages: [], timestamp: Date.now() });
  saveChats(chats);
  setActiveId(id);
  localStorage.removeItem('current_conversation_id');
  renderChatList();
  loadActiveIntoDom();
}

function renameActive() {
  const chats = loadChats();
  const id = getActiveId();
  const idx = chats.findIndex(c => c.id === id);
  if (idx < 0) return;

  const next = prompt('Rename conversation', chats[idx].title || 'Conversation');
  if (next && next.trim()) {
    chats[idx].title = next.trim();
    saveChats(chats);
    renderChatList();
    const titleEl = document.getElementById('conversation-title');
    if (titleEl) titleEl.textContent = next.trim();
  }
}

// ========== DOM Ready: Initialize UI ==========
document.addEventListener('DOMContentLoaded', () => {
  const chatbotInput = document.getElementById('chatbot-textarea') || document.getElementById('chatbot-input');
  const chatbotSend = document.getElementById('chatbot-send');
  const newChatBtn = document.getElementById('btn-new-chat');
  const clearAllBtn = document.getElementById('sidebar-clear');
  const collapseBtn = document.getElementById('btn-collapse-sidebar');
  const sidebar = document.getElementById('chat-sidebar');
  const renameBtn = document.getElementById('rename-chat');
  const darkToggle = document.getElementById('dark-toggle');
  const logoutBtn = document.getElementById('logout-button');
  const profileTrigger = document.getElementById('profile-trigger');
  const profileMenu = document.getElementById('profile-menu');

  // Initialize chat history
  ensureActive();
  renderChatList();
  loadActiveIntoDom();

  // Update profile UI
  updateProfileUI();

  // Sidebar controls
  if (newChatBtn) {
    newChatBtn.addEventListener('click', () => startNewChat());
    newChatBtn.setAttribute('aria-label', 'Start new chat');
  }

  if (clearAllBtn) {
    clearAllBtn.addEventListener('click', () => {
      if (confirm('Clear all conversations?')) {
        saveChats([]);
        setActiveId('');
        startNewChat();
      }
    });
  }

  if (collapseBtn && sidebar) {
    collapseBtn.addEventListener('click', () => {
      sidebar.classList.toggle('collapsed');
      collapseBtn.setAttribute('aria-expanded', sidebar.classList.contains('collapsed') ? 'false' : 'true');
    });
  }

  // Right panel collapse
  const rightPanel = document.getElementById('right-panel');
  const collapseRightBtn = document.getElementById('btn-collapse-right');
  if (collapseRightBtn && rightPanel) {
    collapseRightBtn.addEventListener('click', () => {
      rightPanel.classList.toggle('collapsed');
      collapseRightBtn.setAttribute('aria-expanded', rightPanel.classList.contains('collapsed') ? 'false' : 'true');
    });
  }

  if (renameBtn) {
    renameBtn.addEventListener('click', renameActive);
  }

  // Theme toggle
  if (darkToggle) {
    darkToggle.addEventListener('click', () => {
      document.body.classList.toggle('dark');
      localStorage.setItem('theme', document.body.classList.contains('dark') ? 'dark' : 'light');
    });
    // Load saved theme
    if (localStorage.getItem('theme') === 'dark') {
      document.body.classList.add('dark');
    }
  }

  // Profile dropdown
  if (profileTrigger && profileMenu) {
    profileTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      profileMenu.classList.toggle('open');
      profileTrigger.setAttribute('aria-expanded', profileMenu.classList.contains('open') ? 'true' : 'false');
    });
    document.addEventListener('click', (e) => {
      if (!profileTrigger.contains(e.target) && !profileMenu.contains(e.target)) {
        profileMenu.classList.remove('open');
        profileTrigger.setAttribute('aria-expanded', 'false');
      }
    });
  }

  // Logout
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      if (supabaseClient) {
        await supabaseClient.auth.signOut();
      }
      localStorage.removeItem('supabase_access_token');
      localStorage.removeItem('current_conversation_id');
      window.location.href = 'index.html';
    });
  }

  // Textarea auto-resize and send button state
  if (chatbotInput && chatbotSend) {
    chatbotInput.addEventListener('input', function () {
      chatbotSend.disabled = !this.value.trim();
      if (this.tagName === 'TEXTAREA') {
        this.style.height = 'auto';
        const max = 200;
        this.style.height = Math.min(this.scrollHeight, max) + 'px';
      }
    });
  }

  // Send message handler
  async function handleSendClick() {
    const input = document.getElementById('chatbot-textarea') || document.getElementById('chatbot-input');
    if (!input) return;

    const rawMessage = input.value.trim();
    if (!rawMessage) return;

    // Add user message to UI and history
    addMessageToDom(rawMessage, true);
    appendToActive('user', rawMessage);
    input.value = '';
    if (chatbotSend) chatbotSend.disabled = true;
    if (input.tagName === 'TEXTAREA') input.style.height = 'auto';
    pageShowLoading();

    // Get conversation ID
    const conversationId = localStorage.getItem('current_conversation_id') || getActiveId();

    // Send to n8n
    const resp = await sendChatMessage(rawMessage, conversationId);
    if (resp && resp.ok && resp.response) {
      appendToActive('assistant', resp.response, resp.raw?.sources || [], resp.raw?.confidence_score || null);
    }

    if (chatbotSend) chatbotSend.disabled = false;
    input.focus();
  }

  // Send button and Enter key
  if (chatbotSend) {
    chatbotSend.addEventListener('click', handleSendClick);
    chatbotSend.setAttribute('aria-label', 'Send message');
  }

  if (chatbotInput) {
    chatbotInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSendClick();
      }
    });
    chatbotInput.setAttribute('aria-label', 'Type your message');
    chatbotInput.focus();
  }

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    // Ctrl/Cmd+K for new chat
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
      e.preventDefault();
      startNewChat();
    }
    // / to focus input
    if (e.key === '/' && !chatbotInput?.matches(':focus')) {
      e.preventDefault();
      chatbotInput?.focus();
    }
  });

  // Welcome message
  setTimeout(() => {
    const chat = ensureActive();
    if (!chat.messages || chat.messages.length === 0) {
      addMessageToDom("Welcome! I'm your AI Legal Assistant. How can I help you with your startup's legal questions today?", false);
    }
  }, 700);
});

// Expose API for testing
window.chatbotAPI = {
  sendMessage: (msg) => {
    const input = document.getElementById('chatbot-textarea') || document.getElementById('chatbot-input');
    if (input) {
      input.value = msg;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const sendBtn = document.getElementById('chatbot-send');
      if (sendBtn) sendBtn.click();
    }
  },
  addMessage: addMessageToDom,
  sendChatMessage,
  getCurrentUserId
};
