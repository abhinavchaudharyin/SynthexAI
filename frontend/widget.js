// ========= CONFIG =========
// Local testing -> backend on port 8000. Deployed -> same origin (Nginx proxies to the backend).
// If your Nginx serves the API somewhere else, just hardcode the URL here.
const IS_LOCAL = ['localhost', '127.0.0.1', ''].includes(location.hostname);
const API_BASE = IS_LOCAL ? 'http://127.0.0.1:8000' : '';
const TOTAL_MODELS = 3; // GPT-OSS, Qwen, Gemini

let conversationHistory = [];
let isProcessing = false;
let isFull = false;
let isRecording = false;
let mediaRecorder = null;
let audioChunks = [];
let uploadedImageDataUrl = null;
let uploadedImageFile = null;
let currentController = null;

const widgetEl = document.getElementById('widget');
const headerEl = document.getElementById('widgetHeader');
const messagesEl = document.getElementById('messages');
const WELCOME_HTML = messagesEl.innerHTML; // restored on "New chat"

const isMobile = () => window.innerWidth <= 600;

// Open links from answers in a new tab
if (window.DOMPurify) {
  DOMPurify.addHook('afterSanitizeAttributes', node => {
    if (node.tagName === 'A') {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
  });
}

// ========= OPEN / CLOSE =========
// mode: 'floating' (default) or 'full'
function openChat(mode = 'floating') {
  widgetEl.classList.add('open');
  document.getElementById('floatBtn').style.display = 'none';
  setFull(mode === 'full');
  document.getElementById('queryInput').focus();
}

function closeChat() {
  widgetEl.classList.remove('open');
  document.getElementById('floatBtn').style.display = 'flex';
}

// ========= FLOATING POSITION + DRAGGING =========
let dragging = false;
let dragOffset = { x: 0, y: 0 };

function clearInlinePosition() {
  ['left', 'top', 'right', 'bottom'].forEach(p => (widgetEl.style[p] = ''));
}

function setPosition(left, top) {
  const r = widgetEl.getBoundingClientRect();
  left = Math.min(Math.max(0, left), Math.max(0, window.innerWidth - r.width));
  top = Math.min(Math.max(0, top), Math.max(0, window.innerHeight - r.height));
  widgetEl.style.left = left + 'px';
  widgetEl.style.top = top + 'px';
  widgetEl.style.right = 'auto';
  widgetEl.style.bottom = 'auto';
  return { left, top };
}

function placeWidget() {
  if (isMobile() || isFull) { clearInlinePosition(); return; }
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem('synthex_pos') || 'null'); } catch {}
  const r = widgetEl.getBoundingClientRect();
  const left = saved ? saved.left : window.innerWidth - r.width - 24;
  const top = saved ? saved.top : window.innerHeight - r.height - 24;
  setPosition(left, top);
}

headerEl.addEventListener('pointerdown', e => {
  if (isFull || isMobile() || e.target.closest('.ctrl-btn')) return;
  const r = widgetEl.getBoundingClientRect();
  dragOffset = { x: e.clientX - r.left, y: e.clientY - r.top };
  dragging = true;
  widgetEl.classList.add('dragging');
  headerEl.setPointerCapture(e.pointerId);
});

headerEl.addEventListener('pointermove', e => {
  if (!dragging) return;
  setPosition(e.clientX - dragOffset.x, e.clientY - dragOffset.y);
});

function endDrag() {
  if (!dragging) return;
  dragging = false;
  widgetEl.classList.remove('dragging');
  const r = widgetEl.getBoundingClientRect();
  try { sessionStorage.setItem('synthex_pos', JSON.stringify({ left: r.left, top: r.top })); } catch {}
}
headerEl.addEventListener('pointerup', endDrag);
headerEl.addEventListener('pointercancel', endDrag);

window.addEventListener('resize', () => {
  if (widgetEl.classList.contains('open')) placeWidget();
});

// ========= FULL PAGE TOGGLE =========
const ICON_EXPAND = '<path d="M8 3H5a2 2 0 00-2 2v3m18 0V5a2 2 0 00-2-2h-3m0 18h3a2 2 0 002-2v-3M3 16v3a2 2 0 002 2h3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
const ICON_COLLAPSE = '<path d="M8 3v3a2 2 0 01-2 2H3m18 0h-3a2 2 0 01-2-2V3m0 18v-3a2 2 0 012-2h3M3 16h3a2 2 0 012 2v3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';

function toggleFullPage() {
  setFull(!isFull);
}

function setFull(full) {
  isFull = full;
  widgetEl.classList.toggle('full', isFull);
  document.getElementById('expandIcon').innerHTML = isFull ? ICON_COLLAPSE : ICON_EXPAND;
  document.getElementById('expandBtn').title = isFull ? 'Back to floating window' : 'Full page';
  placeWidget();
  scrollToBottom();
}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && isFull) toggleFullPage();
});

// ========= NEW CHAT / STOP =========
function newChat() {
  if (currentController) currentController.abort();
  conversationHistory = [];
  messagesEl.innerHTML = WELCOME_HTML;
  hideSources();
  resetChips();
  removeImage();
  document.getElementById('confidenceBadge').style.display = 'none';
  document.getElementById('lastModelInfo').textContent = '';
  showProcessing(false);
  setBusy(false);
  setStatus('All systems online');
}

function stopGenerating() {
  if (currentController) currentController.abort();
}

function setBusy(busy) {
  isProcessing = busy;
  document.getElementById('sendBtn').style.display = busy ? 'none' : 'flex';
  document.getElementById('stopBtn').style.display = busy ? 'flex' : 'none';
}

// ========= SEND QUERY =========
async function sendQuery() {
  const input = document.getElementById('queryInput');
  const query = input.value.trim();
  if (!query && !uploadedImageDataUrl) return;
  if (isProcessing) return;

  setBusy(true);
  input.value = '';
  autoResize(input);

  if (uploadedImageDataUrl && uploadedImageFile) {
    appendUserMessage(query || 'Extract text from this image', uploadedImageDataUrl);
    const ocrText = await doOCR();
    const finalQuery = ocrText ? `${query ? query + '\n\n' : ''}Image content: ${ocrText}` : query;
    removeImage();
    await processQuery(finalQuery || 'Describe this image');
  } else {
    appendUserMessage(query);
    await processQuery(query);
  }
}

async function doOCR() {
  try {
    const formData = new FormData();
    formData.append('image', uploadedImageFile);
    const res = await fetch(`${API_BASE}/ocr`, { method: 'POST', body: formData });
    const data = await res.json();
    return data.success ? data.text : '';
  } catch {
    return '';
  }
}

async function processQuery(query) {
  showProcessing(true);
  setStatus('Thinking...');
  currentController = new AbortController();
  const signal = currentController.signal;

  let typingId = null;
  let bubble = null;
  let metaEl = null;
  let msgDiv = null;
  let fullText = '';
  let metaData = null;
  let modelAnswers = null;

  try {
    await animateStep(1, 'Checking guardrails...');
    await sleep(400);
    await animateStep(2, 'Searching web...');
    await sleep(500);
    await animateStep(3, 'Consulting GPT-OSS · Qwen · Gemini...');
    setChipActive(['chip-groq', 'chip-qwen', 'chip-gemini', 'chip-search']);

    typingId = showTyping();

    const res = await fetch(`${API_BASE}/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query,
        user_id: 'user_' + getSessionId(),
        history: conversationHistory
      }),
      signal
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);

    await animateStep(4, 'Synthesizing answer...');
    removeTyping(typingId);
    typingId = null;
    showProcessing(false);

    msgDiv = document.createElement('div');
    msgDiv.className = 'msg ai';
    msgDiv.innerHTML = `
      <div class="msg-role">SynthexAI</div>
      <div class="msg-bubble md"></div>
      <div class="msg-meta"></div>
    `;
    messagesEl.appendChild(msgDiv);
    bubble = msgDiv.querySelector('.msg-bubble');
    metaEl = msgDiv.querySelector('.msg-meta');

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop(); // keep the incomplete last line

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const jsonStr = line.slice(6).trim();
        if (!jsonStr) continue;

        let data;
        try { data = JSON.parse(jsonStr); } catch { continue; }

        if (data.type === 'meta') {
          metaData = data;
          modelAnswers = data.model_answers || null; // optional, see backend note
          updateChips(data.models_used, data.models_skipped);
          showConfidence(data.models_used);
          if (data.sources && data.sources.length > 0) showSources(data.sources);
          else hideSources();
          updateFooter(data.models_used, data.models_skipped);

        } else if (data.type === 'token') {
          fullText += data.text;
          renderInto(bubble, fullText);
          scrollToBottom();

        } else if (data.type === 'done') {
          finishAnswer(query, fullText, msgDiv, metaEl, metaData, modelAnswers, false);
          setStatus('All systems online');
        }
      }
    }

  } catch (err) {
    if (typingId) removeTyping(typingId);
    showProcessing(false);

    if (err.name === 'AbortError') {
      // User pressed Stop (or started a new chat)
      if (bubble && fullText) {
        finishAnswer(query, fullText, msgDiv, metaEl, metaData, modelAnswers, true);
      }
      setStatus('Stopped');
      resetChips();
    } else {
      appendAIMessage('⚠️ Could not connect to the SynthexAI backend. Make sure the server is running.', [], []);
      setStatus('Connection error');
      resetChips();
    }
  } finally {
    currentController = null;
    setBusy(false);
    document.getElementById('queryInput').focus();
  }
}

// Saves history, fills the meta row (model tags, copy button) and the per-model panel
function finishAnswer(query, fullText, msgDiv, metaEl, metaData, modelAnswers, stopped) {
  if (!fullText) return;
  conversationHistory.push({ role: 'user', content: query });
  conversationHistory.push({ role: 'assistant', content: fullText });

  metaEl.innerHTML = '';

  const tags = document.createElement('div');
  tags.className = 'msg-model-tag';
  ((metaData && metaData.models_used) || []).forEach(m => {
    const t = document.createElement('span');
    t.className = 'model-tag';
    t.textContent = m;
    tags.appendChild(t);
  });
  metaEl.appendChild(tags);

  if (metaData && metaData.models_skipped && metaData.models_skipped.length > 0) {
    const s = document.createElement('span');
    s.textContent = ` · skipped: ${metaData.models_skipped.join(', ')}`;
    metaEl.appendChild(s);
  }
  if (stopped) {
    const s = document.createElement('span');
    s.textContent = ' · stopped';
    metaEl.appendChild(s);
  }

  const copy = document.createElement('button');
  copy.className = 'meta-btn';
  copy.type = 'button';
  copy.textContent = 'Copy answer';
  copy.onclick = async () => {
    await copyText(fullText);
    copy.textContent = 'Copied';
    setTimeout(() => (copy.textContent = 'Copy answer'), 1500);
  };
  metaEl.appendChild(copy);

  const details = buildModelDetails(modelAnswers);
  if (details) msgDiv.appendChild(details);
  scrollToBottom();
}

// "What each model said" panel (shows only if the backend sends model_answers)
function buildModelDetails(answers) {
  if (!Array.isArray(answers) || answers.length === 0) return null;
  const d = document.createElement('details');
  d.className = 'model-details';

  const s = document.createElement('summary');
  s.textContent = `See what each model said (${answers.length})`;
  d.appendChild(s);

  answers.forEach(a => {
    const item = document.createElement('div');
    item.className = 'model-answer';

    const head = document.createElement('div');
    head.className = 'model-answer-head';
    head.textContent = (a.model || 'Model') + (a.success === false ? ' — failed' : '');

    const body = document.createElement('div');
    body.className = 'model-answer-body md';
    if (a.success === false) body.textContent = String(a.reason || 'No answer').slice(0, 140);
    else renderInto(body, a.answer || '');

    item.appendChild(head);
    item.appendChild(body);
    d.appendChild(item);
  });
  return d;
}

function sendSuggestion(text) {
  document.getElementById('queryInput').value = text;
  sendQuery();
}

// ========= MARKDOWN =========
function renderMarkdown(text) {
  if (window.marked && window.DOMPurify) {
    try {
      return DOMPurify.sanitize(marked.parse(text, { gfm: true, breaks: true }));
    } catch (e) { /* fall through to the simple formatter */ }
  }
  return formatAnswer(text);
}

function renderInto(el, text) {
  el.innerHTML = renderMarkdown(text);
  enhanceCode(el);
}

function enhanceCode(container) {
  container.querySelectorAll('pre').forEach(pre => {
    if (pre.parentElement.classList.contains('code-wrap')) return;
    const wrap = document.createElement('div');
    wrap.className = 'code-wrap';
    pre.parentNode.insertBefore(wrap, pre);
    wrap.appendChild(pre);

    const btn = document.createElement('button');
    btn.className = 'copy-btn';
    btn.type = 'button';
    btn.textContent = 'Copy';
    btn.onclick = async () => {
      await copyText(pre.innerText);
      btn.textContent = 'Copied';
      setTimeout(() => (btn.textContent = 'Copy'), 1500);
    };
    wrap.appendChild(btn);
  });
}

// Works on plain http (EC2 IP) too, where navigator.clipboard is unavailable
async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {}
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); } catch {}
  ta.remove();
}

// ========= MESSAGES =========
function appendUserMessage(text, imageDataUrl = null) {
  const div = document.createElement('div');
  div.className = 'msg user';

  const imgHtml = imageDataUrl
    ? `<img class="msg-image" src="${imageDataUrl}" alt="uploaded"/>`
    : '';

  div.innerHTML = `
    <div class="msg-role">You</div>
    ${imgHtml}
    <div class="msg-bubble">${escapeHtml(text)}</div>
  `;
  messagesEl.appendChild(div);
  scrollToBottom();
}

function appendAIMessage(text, modelsUsed = [], modelsSkipped = []) {
  const div = document.createElement('div');
  div.className = 'msg ai';

  const modelTags = (modelsUsed || []).map(m => `<span class="model-tag">${escapeHtml(m)}</span>`).join('');
  const skippedText = modelsSkipped && modelsSkipped.length > 0
    ? ` · skipped: ${escapeHtml(modelsSkipped.join(', '))}`
    : '';

  div.innerHTML = `
    <div class="msg-role">SynthexAI</div>
    <div class="msg-bubble md"></div>
    <div class="msg-meta">
      <div class="msg-model-tag">${modelTags}</div>
      <span>${skippedText}</span>
    </div>
  `;
  renderInto(div.querySelector('.msg-bubble'), text);
  messagesEl.appendChild(div);
  scrollToBottom();
}

function showTyping() {
  const div = document.createElement('div');
  div.className = 'msg ai';
  const id = 'typing_' + Date.now();
  div.id = id;
  div.innerHTML = `
    <div class="msg-role">SynthexAI</div>
    <div class="typing-indicator">
      <div class="typing-dot"></div><div class="typing-dot"></div><div class="typing-dot"></div>
    </div>
  `;
  messagesEl.appendChild(div);
  scrollToBottom();
  return id;
}

function removeTyping(id) {
  const el = document.getElementById(id);
  if (el) el.remove();
}

// ========= PROCESSING STEPS =========
function showProcessing(show) {
  document.getElementById('processingBar').style.display = show ? 'block' : 'none';
  if (show) {
    for (let i = 1; i <= 4; i++) {
      const step = document.getElementById('step' + i);
      step.classList.remove('active', 'done');
      step.querySelector('.proc-dot').classList.remove('active', 'done');
    }
  }
}

async function animateStep(stepNum, text) {
  if (stepNum > 1) {
    const prev = document.getElementById('step' + (stepNum - 1));
    prev.classList.remove('active');
    prev.classList.add('done');
    prev.querySelector('.proc-dot').classList.remove('active');
    prev.querySelector('.proc-dot').classList.add('done');
  }
  const step = document.getElementById('step' + stepNum);
  step.classList.add('active');
  step.querySelector('.proc-dot').classList.add('active');
  document.getElementById('step' + stepNum + 'text').textContent = text;
}

// ========= MODEL CHIPS =========
const ALL_CHIPS = ['chip-groq', 'chip-qwen', 'chip-gemini', 'chip-search'];

// Matches whatever name the backend sends, e.g. "Groq (GPT-OSS 120B)", "Groq (Qwen 27B)", "Gemini"
function chipFor(name) {
  const n = String(name).toLowerCase();
  if (n.includes('qwen')) return 'chip-qwen';
  if (n.includes('gemini')) return 'chip-gemini';
  if (n.includes('gpt-oss') || n.includes('groq')) return 'chip-groq';
  return null;
}

function setChipActive(ids) {
  ALL_CHIPS.forEach(id => (document.getElementById(id).className = 'model-chip'));
  ids.forEach(id => document.getElementById(id)?.classList.add('active'));
}

function updateChips(used, skipped) {
  ALL_CHIPS.forEach(id => (document.getElementById(id).className = 'model-chip'));
  (used || []).forEach(m => { const id = chipFor(m); if (id) document.getElementById(id).classList.add('used'); });
  (skipped || []).forEach(m => { const id = chipFor(m); if (id) document.getElementById(id).classList.add('skipped'); });
  document.getElementById('chip-search').classList.add('used');
}

function resetChips() {
  ALL_CHIPS.forEach(id => (document.getElementById(id).className = 'model-chip'));
}

function showConfidence(modelsUsed) {
  const badge = document.getElementById('confidenceBadge');
  if (!modelsUsed || modelsUsed.length === 0) { badge.style.display = 'none'; return; }
  document.getElementById('confidenceVal').textContent = `${modelsUsed.length}/${TOTAL_MODELS}`;
  badge.style.display = 'flex';
}

// ========= SOURCES =========
function showSources(sources) {
  const panel = document.getElementById('sourcesPanel');
  const list = document.getElementById('sourcesList');
  list.innerHTML = '';
  sources.slice(0, 4).forEach(s => {
    if (!/^https?:\/\//i.test(s.url || '')) return; // only allow http(s) links
    const a = document.createElement('a');
    a.className = 'source-link';
    a.href = s.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = s.title || s.url;
    list.appendChild(a);
  });
  panel.style.display = list.children.length ? 'block' : 'none';
}

function hideSources() {
  document.getElementById('sourcesPanel').style.display = 'none';
}

// ========= VOICE INPUT =========
async function toggleVoice() {
  if (isRecording) stopRecording();
  else startRecording();
}

async function startRecording() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    mediaRecorder = new MediaRecorder(stream);
    audioChunks = [];

    mediaRecorder.ondataavailable = e => audioChunks.push(e.data);
    mediaRecorder.onstop = async () => {
      const type = mediaRecorder.mimeType || 'audio/webm';
      const blob = new Blob(audioChunks, { type });
      await transcribeAudio(blob, type);
      stream.getTracks().forEach(t => t.stop());
    };

    mediaRecorder.start();
    isRecording = true;
    document.getElementById('micBtn').classList.add('recording');
    setStatus('Recording...');
  } catch (err) {
    setStatus('Microphone access denied');
  }
}

function stopRecording() {
  if (mediaRecorder && isRecording) {
    mediaRecorder.stop();
    isRecording = false;
    document.getElementById('micBtn').classList.remove('recording');
    setStatus('Processing voice...');
  }
}

async function transcribeAudio(blob, type) {
  try {
    // Browsers record webm/ogg/mp4, not wav — send the real extension so Whisper reads it correctly
    const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
    const formData = new FormData();
    formData.append('audio', blob, `recording.${ext}`);
    const res = await fetch(`${API_BASE}/voice-input`, { method: 'POST', body: formData });
    const data = await res.json();
    if (data.success && data.text) {
      const input = document.getElementById('queryInput');
      input.value = data.text;
      autoResize(input);
      setStatus('Voice transcribed');
    } else {
      setStatus('Could not transcribe — try again');
    }
  } catch {
    setStatus('Voice transcription failed');
  }
}

// ========= IMAGE UPLOAD =========
function triggerImageUpload() {
  document.getElementById('imageInput').click();
}

function handleImageUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  uploadedImageFile = file;

  const reader = new FileReader();
  reader.onload = e => {
    uploadedImageDataUrl = e.target.result; // full data URL, correct mime type included
    document.getElementById('previewImg').src = uploadedImageDataUrl;
    document.getElementById('imagePreview').style.display = 'flex';
  };
  reader.readAsDataURL(file);
}

function removeImage() {
  uploadedImageDataUrl = null;
  uploadedImageFile = null;
  document.getElementById('imagePreview').style.display = 'none';
  document.getElementById('imageInput').value = '';
}

// ========= UI HELPERS =========
function setStatus(text) {
  document.getElementById('statusText').innerHTML = `<span class="status-dot"></span>${escapeHtml(text)}`;
}

function updateFooter(used, skipped) {
  const el = document.getElementById('lastModelInfo');
  if (!used || used.length === 0) { el.textContent = ''; return; }
  el.textContent = `Used: ${used.join(' · ')}${skipped && skipped.length ? ' · Skipped: ' + skipped.join(', ') : ''}`;
}

function scrollToBottom() {
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function handleKey(event) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    sendQuery();
  }
}

function autoResize(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 120) + 'px';
}

// Simple fallback formatter (used only if marked/DOMPurify failed to load)
function formatAnswer(text) {
  return escapeHtml(text)
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/`(.*?)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br>');
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getSessionId() {
  let id = null;
  try { id = sessionStorage.getItem('synthex_session'); } catch {}
  if (!id) {
    id = Math.random().toString(36).slice(2);
    try { sessionStorage.setItem('synthex_session', id); } catch {}
  }
  return id;
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}