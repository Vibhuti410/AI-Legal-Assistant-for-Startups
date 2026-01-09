// contract-review.js — Updated to robustly handle n8n output in data.output (plain text or stringified JSON)
(function() {
    'use strict';

    // Initialize Supabase (unchanged)
    const { createClient } = supabase;
    const supabaseClient = createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);

    // DOM Elements (unchanged)
    const uploadBtn = document.getElementById('upload-document-btn');
    const fileInput = document.getElementById('file-input');
    const documentStatus = document.getElementById('document-status');
    const documentName = document.getElementById('document-name');
    const documentSize = document.getElementById('document-size');
    const removeDocBtn = document.getElementById('remove-document-btn');
    const contractMessages = document.getElementById('contract-messages');
    const emptyState = document.getElementById('empty-state');
    const contractTextarea = document.getElementById('contract-textarea');
    const contractSendBtn = document.getElementById('contract-send');
    const loadingOverlay = document.getElementById('loading-overlay');
    const loadingText = document.getElementById('loading-text');

    // State (unchanged)
    let currentDocument = null;
    let documentAnalysis = null;
    let conversationHistory = [];

    // Initialize
    init();

    function init() {
        setupEventListeners();
        checkAuth();
        setupTextareaAutoResize();
    }

    function setupEventListeners() {
        // Upload button
        uploadBtn.addEventListener('click', () => fileInput.click());
        
        // File input change
        fileInput.addEventListener('change', handleFileUpload);
        
        // Remove document
        removeDocBtn.addEventListener('click', removeDocument);
        
        // Send message
        contractSendBtn.addEventListener('click', sendMessage);
        
        // Textarea enter key
        contractTextarea.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
            }
        });
        
        // Enable/disable send button based on textarea content
        contractTextarea.addEventListener('input', () => {
            const hasText = contractTextarea.value.trim().length > 0;
            contractSendBtn.disabled = !hasText || !currentDocument;
        });

        // Profile dropdown
        const profileTrigger = document.getElementById('profile-trigger');
        const userProfileNav = document.getElementById('user-profile-nav');
        const logoutButton = document.getElementById('logout-button');

        if (profileTrigger) {
            profileTrigger.addEventListener('click', (e) => {
                e.stopPropagation();
                userProfileNav.classList.toggle('active');
            });
        }

        document.addEventListener('click', () => {
            if (userProfileNav) userProfileNav.classList.remove('active');
        });

        if (logoutButton) {
            logoutButton.addEventListener('click', async () => {
                await supabaseClient.auth.signOut();
                localStorage.removeItem('supabase_access_token');
                window.location.href = 'index.html';
            });
        }
    }

    async function checkAuth() {
        const token = localStorage.getItem('supabase_access_token');
        if (!token) return;

        try {
            // try current supabase method; fallback if libs differ
            let userResponse = null;
            if (typeof supabaseClient.auth.getUser === 'function') {
                userResponse = await supabaseClient.auth.getUser(token).catch(()=>null);
                // supabase-js v2 returns { data: { user } }
                if (userResponse && userResponse.data && userResponse.data.user) {
                    updateProfileUI(userResponse.data.user);
                    return;
                }
            }
            // fallback: try without token
            const { data, error } = await supabaseClient.auth.getUser().catch(()=>({data:null,error:true}));
            if (data && data.user) {
                updateProfileUI(data.user);
            }
        } catch (e) {
            console.error('Auth check error:', e);
        }
    }

    function updateProfileUI(user) {
        const authNavButton = document.getElementById('auth-nav-button');
        const userProfileNav = document.getElementById('user-profile-nav');
        const profileName = document.getElementById('profile-name');
        const profileAvatar = document.getElementById('profile-avatar');

        if (userProfileNav) {
            userProfileNav.style.display = 'inline-block';
        }

        const displayName = (user.user_metadata && user.user_metadata.full_name) ? user.user_metadata.full_name : (user.email || 'User');
        const initials = displayName.split(' ').map(n => n[0]).join('').toUpperCase().substring(0, 2);

        if (profileName) profileName.textContent = displayName.split(' ')[0];
        if (profileAvatar) profileAvatar.textContent = initials;
    }

    function setupTextareaAutoResize() {
        contractTextarea.addEventListener('input', function() {
            this.style.height = 'auto';
            this.style.height = Math.min(this.scrollHeight, 120) + 'px';
        });
    }

    /* ---------- NEW helper: getUserId ---------- */
    async function getUserId() {
        try {
            // First try supabase auth
            if (supabaseClient && typeof supabaseClient.auth !== 'undefined' && typeof supabaseClient.auth.getUser === 'function') {
                const res = await supabaseClient.auth.getUser().catch(()=>null);
                if (res && res.data && res.data.user && res.data.user.id) return res.data.user.id;
            }
            // Try v1 style (some setups store user in localStorage token)
            const token = localStorage.getItem('supabase_access_token');
            if (!token) return null;
            // If the token is a JWT, try to parse sub
            try {
                const parts = token.split('.');
                if (parts.length >= 2) {
                    const payload = JSON.parse(atob(parts[1]));
                    if (payload && payload.sub) return payload.sub;
                }
            } catch (e) { /* ignore parse errors */ }
            return null;
        } catch (e) {
            console.warn('getUserId error', e);
            return null;
        }
    }

    async function handleFileUpload(event) {
        const file = event.target.files[0];
        if (!file) return;

        // Validate file type
        const allowedTypes = [
            'application/pdf',
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'text/plain'
        ];

        if (!allowedTypes.includes(file.type)) {
            alert('Please upload a PDF, DOC, DOCX, or TXT file.');
            return;
        }

        // Validate file size (max 10MB)
        const maxSize = 10 * 1024 * 1024;
        if (file.size > maxSize) {
            alert('File size must be less than 10MB.');
            return;
        }

        currentDocument = file;
        updateDocumentStatus(file);
        await analyzeDocument(file);
    }

    function updateDocumentStatus(file) {
        documentName.textContent = file.name;
        documentSize.textContent = formatFileSize(file.size);
        documentStatus.style.display = 'flex';
        
        // Enable chat input
        contractTextarea.disabled = false;
        contractTextarea.placeholder = 'Ask questions about your document...';
        
        // Hide empty state
        if (emptyState) {
            emptyState.style.display = 'none';
        }
    }

    function formatFileSize(bytes) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
    }

    /* ---------- analyzeDocument: send file + user id to n8n (robust receive) ---------- */
    async function analyzeDocument(file) {
        showLoading('Analyzing your document...');

        try {
            // Create FormData
            const formData = new FormData();

            // Append file using the 'files' key — your n8n webhook expects binaryPropertyName 'files'
            // (If your workflow accepts other keys, keeping 'files' is safe.)
            formData.append('files', file, file.name);

            // Also append 'document' for compatibility (some earlier versions expected it)
            formData.append('document', file, file.name);

            // Add user id so n8n can use memoryBufferWindow sessionKey or user-specific processing
            const uid = await getUserId();
            if (uid) {
                formData.append('user_id', uid);
                formData.append('userid', uid); // match naming used in your n8n sessionKey expression
            }

            // Send to n8n webhook
            const webhookUrl = window.N8N_CONTRACT_REVIEW_WEBHOOK || window.N8N_CONTRACT_WEBHOOK;
            if (!webhookUrl) throw new Error('n8n webhook URL is not configured.');

            const response = await fetch(webhookUrl, {
                method: 'POST',
                body: formData
            });

            if (!response.ok) {
                const t = await response.text().catch(()=>null);
                throw new Error(t || 'Failed to analyze document (non-200 from n8n).');
            }

            // parse response
            let data = null;
            const contentType = response.headers.get('content-type') || '';
            if (contentType.includes('application/json')) {
                data = await response.json().catch(()=>null);
            } else {
                const text = await response.text().catch(()=>null);
                // try parse
                try {
                    data = JSON.parse(text);
                } catch (e) {
                    data = { output: text };
                }
            }

            // If data is an object and has 'output' which is a string, normalize it
            data = normalizeAgentResponse(data);

            // Save analysis data
            documentAnalysis = data;
            hideLoading();

            // Display the complete raw output from n8n in chat interface
            const rawOutput = extractRawOutput(data);
            addBotMessage(rawOutput);

        } catch (error) {
            console.error('Analysis error:', error);
            hideLoading();
            alert('Failed to analyze document. Please check your n8n workflow and try again.\n\nError: ' + error.message);
            
            // Remove the uploaded document since analysis failed
            removeDocument();
        }
    }

    /**
     * normalizeAgentResponse
     * - Accepts the raw n8n response (could be:
     *    { output: "string" } OR
     *    { output: "{\"summary\":\"...\",\"risks\":[...]}"} (stringified JSON)
     *    OR structured { summary: "...", clauses: [...], risks:[...] }
     * - Returns an object with keys: { summary, overview, clauses, risks, raw, document_id, status }
     */
    function normalizeAgentResponse(resp) {
        let out = {
            summary: '',
            overview: '',
            clauses: [],
            risks: [],
            raw: '',
            document_id: null,
            status: 'error'
        };

        if (!resp) return out;

        // If resp is a string, treat it as raw text
        if (typeof resp === 'string') {
            out.raw = resp;
            out.summary = resp;
            out.overview = resp.split('\n\n')[0] || resp;
            out.status = 'completed';
            return out;
        }

        // If resp is an object and already has structured fields, map them
        if (typeof resp === 'object') {
            // If it has top-level summary/overview/clauses/risks, use them
            if (resp.summary || resp.overview || resp.clauses || resp.risks) {
                out.summary = resp.summary || resp.overview || '';
                out.overview = resp.overview || resp.summary || '';
                out.clauses = Array.isArray(resp.clauses) ? resp.clauses : (resp.clause_list || []);
                out.risks = Array.isArray(resp.risks) ? resp.risks : (resp.identified_risks || []);
                out.document_id = resp.document_id || resp.id || null;
                out.raw = JSON.stringify(resp, null, 2);
                out.status = resp.status || 'completed';
                return out;
            }

            // If it contains 'output' field (string), attempt to parse it
            if (resp.output && typeof resp.output === 'string') {
                // Try parse 'output' as JSON
                try {
                    const maybe = JSON.parse(resp.output);
                    // If parsed to an object, re-run normalization on that object
                    return normalizeAgentResponse(maybe);
                } catch (e) {
                    // Not JSON: treat output as human-readable text
                    out.raw = resp.output;
                    out.summary = resp.output;
                    out.overview = resp.output.split('\n\n')[0] || resp.output;
                    out.status = resp.status || 'completed';
                    return out;
                }
            }

            // If it contains other common fields
            if (resp.result || resp.response || resp.payload) {
                const alt = resp.result || resp.response || resp.payload;
                if (typeof alt === 'string') {
                    out.raw = alt;
                    out.summary = alt;
                    out.overview = alt.split('\n\n')[0] || alt;
                    out.status = 'completed';
                    return out;
                } else if (typeof alt === 'object') {
                    return normalizeAgentResponse(alt);
                }
            }

            // As a last resort, stringify entire resp into raw
            out.raw = JSON.stringify(resp, null, 2);
            out.summary = out.raw;
            out.overview = out.raw.split('\n\n')[0] || out.raw;
            out.status = 'completed';
            return out;
        }

        // fallback
        out.raw = String(resp);
        out.summary = out.raw;
        out.overview = out.raw.split('\n\n')[0] || out.raw;
        out.status = 'completed';
        return out;
    }

    /**
     * extractRawOutput
     * - Extracts the complete raw text output from n8n response
     * - Returns the text as-is for display in chat
     */
    function extractRawOutput(data) {
        // If data has a 'raw' field, use it
        if (data && data.raw) {
            return data.raw;
        }
        
        // If data has 'output' field (string), use it
        if (data && data.output && typeof data.output === 'string') {
            return data.output;
        }
        
        // If data has 'summary' or 'overview', use it
        if (data && (data.summary || data.overview)) {
            return data.summary || data.overview;
        }
        
        // If data has 'response' or 'message', use it
        if (data && (data.response || data.message)) {
            return data.response || data.message;
        }
        
        // If data is a string itself, return it
        if (typeof data === 'string') {
            return data;
        }
        
        // Last resort: stringify the entire object
        if (data && typeof data === 'object') {
            return JSON.stringify(data, null, 2);
        }
        
        return 'Document analysis completed. Feel free to ask questions!';
    }

    function removeDocument() {
        currentDocument = null;
        documentAnalysis = null;
        conversationHistory = [];

        // Reset UI
        documentStatus.style.display = 'none';
        contractMessages.innerHTML = '';
        
        // Show empty state
        const emptyStateHTML = `
            <div class="empty-state" id="empty-state">
                <svg width="64" height="64" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
                    <line x1="9" y1="9" x2="15" y2="9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
                    <line x1="9" y1="13" x2="15" y2="13" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
                <h3>Upload a document to start</h3>
                <p>Once you upload a legal document, you can ask questions and get AI-powered insights about its contents.</p>
            </div>
        `;
        contractMessages.innerHTML = emptyStateHTML;

        // Disable chat input
        contractTextarea.disabled = true;
        contractTextarea.value = '';
        contractTextarea.placeholder = 'Upload a document first...';
        contractSendBtn.disabled = true;

        // Reset file input
        fileInput.value = '';
    }

    /* ---------- sendMessage: robustly handle n8n chat replies ---------- */
    async function sendMessage() {
        const message = contractTextarea.value.trim();
        if (!message || !currentDocument) return;

        // Add user message
        addUserMessage(message);
        
        // Clear textarea
        contractTextarea.value = '';
        contractTextarea.style.height = 'auto';
        contractSendBtn.disabled = true;

        // Add to conversation history
        conversationHistory.push({
            role: 'user',
            content: message
        });

        // Show typing indicator
        const typingId = addTypingIndicator();

        try {
            // Build payload — include user id so n8n memory can link sessions
            const uid = await getUserId();

            const payload = {
                message: message,
                documentName: currentDocument.name,
                analysis: documentAnalysis, // Optional: you may wish to send only document id if you store analysis on server
                history: conversationHistory
            };
            if (uid) {
                payload.user_id = uid;
                payload.userid = uid;
            }

            // Send to n8n webhook (chat webhook is same endpoint here)
            const response = await fetch(window.N8N_CONTRACT_CHAT_WEBHOOK, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(payload)
            });

            if (!response.ok) {
                const t = await response.text().catch(()=>null);
                throw new Error(t || 'Failed to get response');
            }

            // parse response (handle either JSON or text)
            let data = null;
            const contentType = response.headers.get('content-type') || '';
            if (contentType.includes('application/json')) {
                data = await response.json().catch(()=>null);
            } else {
                const text = await response.text().catch(()=>null);
                // try parse
                try { data = JSON.parse(text); } catch (e) { data = { output: text }; }
            }

            // Normalize possible output
            data = normalizeAgentResponse(data);

            // Remove typing indicator
            removeTypingIndicator(typingId);
            
            // Add bot response - extract raw output from n8n
            const botText = extractRawOutput(data);
            addBotMessage(botText);
            
            // Add to conversation history
            conversationHistory.push({
                role: 'assistant',
                content: botText
            });

        } catch (error) {
            console.error('Chat error:', error);
            removeTypingIndicator(typingId);
            
            // Show error message
            addBotMessage('Sorry, I encountered an error processing your question. Please check your n8n workflow and try again.\n\nError: ' + error.message);
        }
    }

    function addUserMessage(text) {
        const messageDiv = document.createElement('div');
        messageDiv.className = 'message user-message';
        messageDiv.innerHTML = `
            <div class="message-avatar">YOU</div>
            <div class="message-content">
                <p>${escapeHtml(text)}</p>
            </div>
        `;
        contractMessages.appendChild(messageDiv);
        scrollToBottom();
    }

    function addBotMessage(text) {
        const messageDiv = document.createElement('div');
        messageDiv.className = 'message bot-message';
        
        // Format the text with proper spacing:
        // 1. Preserve existing line breaks
        // 2. Add extra spacing for double line breaks (paragraphs)
        // 3. Keep HTML tags intact
        let formattedText = text
            .replace(/\n\n\n+/g, '\n\n')  // Replace 3+ newlines with 2
            .replace(/\n\n/g, '<br><br>')  // Double newlines = paragraph breaks
            .replace(/\n/g, '<br>');        // Single newlines = line breaks
        
        messageDiv.innerHTML = `
            <div class="message-avatar">AI</div>
            <div class="message-content">
                <div style="white-space: pre-wrap; line-height: 1.6;">${formattedText}</div>
            </div>
        `;
        contractMessages.appendChild(messageDiv);
        scrollToBottom();
    }

    function addTypingIndicator() {
        const typingId = 'typing-' + Date.now();
        const messageDiv = document.createElement('div');
        messageDiv.className = 'message bot-message';
        messageDiv.id = typingId;
        messageDiv.innerHTML = `
            <div class="message-avatar">AI</div>
            <div class="message-content">
                <p><em>Typing...</em></p>
            </div>
        `;
        contractMessages.appendChild(messageDiv);
        scrollToBottom();
        return typingId;
    }

    function removeTypingIndicator(typingId) {
        const element = document.getElementById(typingId);
        if (element) {
            element.remove();
        }
    }

    function scrollToBottom() {
        contractMessages.scrollTop = contractMessages.scrollHeight;
    }

    function showLoading(text = 'Processing...') {
        loadingText.textContent = text;
        loadingOverlay.style.display = 'flex';
    }

    function hideLoading() {
        loadingOverlay.style.display = 'none';
    }

    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

})();
