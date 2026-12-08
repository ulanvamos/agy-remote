(() => {
  "use strict";

  const STORAGE_KEY = "agy_remote_settings_v2";
  const DEFAULT_SETTINGS = {
    bridgeUrl: "http://127.0.0.1:8787",
    token: "",
    termMode: "agy",
    termFontSize: 13,
    auxTab: "terminal",
    auxOpen: false,
  };

  const MODE_LABELS = {
    auto: "Auto",
    "accept-edits": "Accept Edits",
    plan: "Plan",
    yolo: "YOLO",
  };

  const EFFORT_LABELS = {
    "": "",
    low: "Low",
    medium: "Medium",
    high: "High",
  };

  const COPY_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
  const RETRY_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>`;
  const CODE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`;
  const TERM_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>`;

  const state = {
    settings: loadSettings(),
    connected: false,
    bridgeHome: "/data/data/com.termux/files/home",
    config: { agyBin: "agy", model: "", effort: "high", mode: "auto", skipPermissions: false, extraFlags: "" },
    models: [],
    projects: [],
    sessions: [],
    automations: [],
    activeProjectId: null,
    activeSessionId: null,
    activeSession: null,
    searchQuery: "",
    showAllSessions: false,
    streaming: {},
    chatWs: null,
    reconnectTimer: null,
    termWs: null,
    term: null,
    fitAddon: null,
    currentFilesPath: "",
    previewFilePath: "",
  };

  const el = {
    app: document.getElementById("app"),
    backdrop: document.getElementById("drawer-backdrop"),
    convList: document.getElementById("conversation-list"),
    searchWrap: document.getElementById("sidebar-search-wrap"),
    searchInput: document.getElementById("sidebar-search-input"),
    activeWorkspaceLabel: document.getElementById("sidebar-active-workspace"),
    sidebarConnDot: document.getElementById("sidebar-conn-dot"),
    topbarTitle: document.getElementById("topbar-session-title"),
    statusPill: document.getElementById("status-pill"),
    statusSpinner: document.getElementById("status-spinner"),
    statusText: document.getElementById("status-pill-text"),
    chatMessages: document.getElementById("chat-messages"),
    promptInput: document.getElementById("prompt-input"),
    btnSend: document.getElementById("btn-send"),
    sendArrow: document.getElementById("send-icon-arrow"),
    sendStop: document.getElementById("send-icon-stop"),
    composerModelLabel: document.getElementById("composer-model-label"),
    composerEffortBadge: document.getElementById("composer-effort-badge"),
    composerModeLabel: document.getElementById("composer-mode-label"),
    plusPopover: document.getElementById("plus-popover"),
    modelPopover: document.getElementById("model-popover"),
    modePopover: document.getElementById("mode-popover"),
    morePopover: document.getElementById("more-popover"),
    modelList: document.getElementById("model-list"),
    termContainer: document.getElementById("terminal-container"),
    changesBadge: document.getElementById("aux-changes-badge"),
    changesSummary: document.getElementById("changes-summary-text"),
    changesList: document.getElementById("changes-file-list"),
    diffViewer: document.getElementById("diff-viewer"),
    filesPathLabel: document.getElementById("files-current-path"),
    filesList: document.getElementById("workspace-files-list"),
    filePreviewBox: document.getElementById("file-preview-box"),
    filePreviewName: document.getElementById("file-preview-name"),
    filePreviewCode: document.getElementById("file-preview-code"),
    pluginsContent: document.getElementById("plugins-content"),
    toast: document.getElementById("toast"),
    settingsDialog: document.getElementById("settings-dialog"),
    projectDialog: document.getElementById("project-dialog"),
    automationsDialog: document.getElementById("automations-dialog"),
  };

  function nativeBridge() { return window.AndroidBridge || null; }
  function haptic() { try { nativeBridge()?.hapticTick?.(); } catch (_) {} }

  function loadSettings() {
    try {
      const fromNative = nativeBridge()?.loadSettings?.();
      if (fromNative) return { ...DEFAULT_SETTINGS, ...JSON.parse(fromNative) };
    } catch (_) {}
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch (_) {}
    if (location.protocol.startsWith("http") && location.hostname !== "appassets.androidplatform.net") {
      return { ...DEFAULT_SETTINGS, bridgeUrl: location.origin };
    }
    return { ...DEFAULT_SETTINGS };
  }

  function saveSettings() {
    const s = JSON.stringify(state.settings);
    try { localStorage.setItem(STORAGE_KEY, s); } catch (_) {}
    try { nativeBridge()?.saveSettings?.(s); } catch (_) {}
  }

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove("is-visible"), 1900);
  }

  function copyText(text) {
    haptic();
    if (nativeBridge()?.copyToClipboard) {
      nativeBridge().copyToClipboard(text);
      showToast("Kopyalandı");
      return;
    }
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast("Kopyalandı")).catch(() => {});
    }
  }

  function apiBase() { return (state.settings.bridgeUrl || "http://127.0.0.1:8787").replace(/\/+$/, ""); }
  function wsBase() { return apiBase().replace(/^http:/i, "ws:").replace(/^https:/i, "wss:"); }

  async function api(path, opts = {}) {
    const headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
    if (state.settings.token) headers["Authorization"] = `Bearer ${state.settings.token}`;
    const resp = await fetch(apiBase() + path, { ...opts, headers });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return resp.json();
  }

  function setConnUI(online, label, isErr = false) {
    el.sidebarConnDot.className = "conn-dot " + (online ? "is-online" : "is-offline");
    const sDot = document.getElementById("settings-bridge-dot");
    const sLbl = document.getElementById("settings-bridge-label");
    const sSub = document.getElementById("settings-bridge-sub");
    if (sDot) {
      sDot.className = "conn-dot " + (online ? "is-online" : "is-offline");
      sLbl.textContent = online ? "Termux Köprüsü Bağlı" : "Bağlantı Kurulamadı";
      sSub.textContent = apiBase();
    }
    if (online) {
      el.statusPill.hidden = true;
    } else {
      el.statusPill.hidden = false;
      el.statusText.textContent = label || "Termux Başlat";
      el.statusPill.classList.toggle("is-error", isErr);
      el.statusSpinner.classList.toggle("is-dot", isErr);
    }
  }

  function closeAllPopovers() {
    el.plusPopover.hidden = true;
    el.modelPopover.hidden = true;
    el.modePopover.hidden = true;
    el.morePopover.hidden = true;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatRelTime(ts) {
    if (!ts) return "";
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return "now";
    const m = Math.floor(diffSec / 60);
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h`;
    return `${Math.floor(h / 24)}d`;
  }

  function formatDuration(ms) {
    const s = Math.max(1, Math.round((ms || 1000) / 1000));
    if (s < 60) return `${s}s`;
    return `${Math.floor(s / 60)}m ${s % 60}s`;
  }

  // -------------------------------------------------------------------------
  // Initial Sync & WebSocket
  // -------------------------------------------------------------------------

  async function syncAll() {
    setConnUI(false, "Connecting", false);
    try {
      const health = await api("/api/health");
      state.connected = true;
      if (health.home) state.bridgeHome = health.home;

      const data = await api("/api/state");
      state.config = { ...state.config, ...(data.config || {}) };
      state.projects = data.projects || [];
      state.sessions = data.sessions || [];
      state.automations = data.automations || [];

      if (!state.activeProjectId || !state.projects.some((p) => p.id === state.activeProjectId)) {
        state.activeProjectId = state.projects[0]?.id || null;
      }
      if (!state.activeSessionId || !state.sessions.some((s) => s.id === state.activeSessionId)) {
        state.activeSessionId = state.sessions[0]?.id || null;
      }

      updateComposerControls();
      renderWorkspaceLabel();
      renderSidebar();

      if (state.activeSessionId) {
        await loadSession(state.activeSessionId);
      } else {
        state.activeSession = null;
        renderChat();
      }

      setConnUI(true);
      connectChatWs();
      refreshModels(false);
      refreshGitChanges();
    } catch (_) {
      state.connected = false;
      setConnUI(false, "Termux Bağlı Değil · Başlat", true);
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = setTimeout(() => { if (!state.connected) syncAll(); }, 3500);
    }
  }

  function connectChatWs() {
    if (state.chatWs && (state.chatWs.readyState === WebSocket.OPEN || state.chatWs.readyState === WebSocket.CONNECTING)) return;
    const q = state.settings.token ? `?token=${encodeURIComponent(state.settings.token)}` : "";
    const ws = new WebSocket(`${wsBase()}/ws/chat${q}`);
    state.chatWs = ws;
    ws.onopen = () => { state.connected = true; setConnUI(true); };
    ws.onmessage = (ev) => {
      try { handleChatEvent(JSON.parse(ev.data)); } catch (_) {}
    };
    ws.onclose = () => {
      state.chatWs = null;
      state.connected = false;
      setConnUI(false, "Connecting", false);
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = setTimeout(() => { if (!state.connected) syncAll(); }, 3500);
    };
  }

  function handleChatEvent(ev) {
    const sid = ev.sessionId;
    if (ev.type === "turn_start") {
      const s = state.sessions.find((x) => x.id === sid);
      if (s) { s.status = "running"; if (ev.title) s.title = ev.title; s.updatedAt = Date.now(); }
      if (state.activeSession && state.activeSession.id === sid) {
        if (ev.title) { state.activeSession.title = ev.title; el.topbarTitle.textContent = ev.title; }
        if (!state.activeSession.messages.some((m) => m.id === ev.userMessage.id)) {
          state.activeSession.messages.push(ev.userMessage);
        }
      }
      state.streaming[sid] = {
        assistantId: ev.assistantId,
        text: "",
        thoughts: "",
        toolCalls: [],
        startedAt: Date.now(),
        timer: setInterval(() => { if (state.activeSessionId === sid) updateStreamingTimerUI(sid); }, 500),
      };
      renderSidebar();
      if (state.activeSessionId === sid) { renderChat(); updateSendButton(); }
    } else if (ev.type === "delta") {
      const st = state.streaming[sid];
      if (st) {
        st.text += ev.text || "";
        if (state.activeSessionId === sid) updateStreamingBodyUI(sid);
      }
    } else if (ev.type === "thought") {
      const st = state.streaming[sid];
      if (st) {
        st.thoughts += ev.text || "";
        if (state.activeSessionId === sid) updateStreamingTraceUI(sid);
      }
    } else if (ev.type === "tool_call") {
      const st = state.streaming[sid];
      if (st && ev.tool) {
        st.toolCalls.push(ev.tool);
        if (state.activeSessionId === sid) updateStreamingTraceUI(sid);
      }
    } else if (ev.type === "turn_done") {
      const st = state.streaming[sid];
      if (st?.timer) clearInterval(st.timer);
      delete state.streaming[sid];
      const s = state.sessions.find((x) => x.id === sid);
      if (s) {
        s.status = "idle";
        s.updatedAt = Date.now();
        if (sid !== state.activeSessionId) s.unread = true;
      }
      if (state.activeSession && state.activeSession.id === sid && ev.message) {
        state.activeSession.messages.push(ev.message);
        renderChat();
        updateSendButton();
      }
      renderSidebar();
      refreshGitChanges();

      if (document.hidden && ev.message) {
        try {
          const preview = (ev.message.text || "Yanıt hazır").replace(/[#`*_]/g, "").slice(0, 120);
          nativeBridge()?.notifyTurnComplete?.(ev.title || "Antigravity", preview);
        } catch (_) {}
      }
    }
  }

  // -------------------------------------------------------------------------
  // Models, Effort & Mode Picker (Composer Controls)
  // -------------------------------------------------------------------------

  function prettifyModel(id) {
    if (!id) return "Default Model";
    return id.replace(/^models\//, "");
  }

  function updateComposerControls() {
    el.composerModelLabel.textContent = prettifyModel(state.config.model);
    const eff = EFFORT_LABELS[state.config.effort || ""] || "";
    el.composerEffortBadge.textContent = eff;
    el.composerEffortBadge.hidden = !eff;

    const modeKey = state.config.skipPermissions ? "yolo" : (state.config.mode || "auto");
    el.composerModeLabel.textContent = MODE_LABELS[modeKey] || "Auto";

    document.querySelectorAll(".effort-opt").forEach((b) => {
      b.classList.toggle("is-active", (b.dataset.effort || "") === (state.config.effort || ""));
    });
    document.querySelectorAll(".mode-choice").forEach((b) => {
      b.classList.toggle("is-selected", b.dataset.mode === modeKey);
    });
  }

  async function refreshModels(showNotice = false) {
    try {
      const res = await api("/api/models");
      state.models = Array.isArray(res.models) ? res.models : [];
      renderModelList();
      if (showNotice) showToast(`${state.models.length} model yüklendi`);
    } catch (_) {
      renderModelList();
    }
  }

  function renderModelList() {
    const items = [
      { id: "", label: "Default (CLI Varsayılanı)", description: "agy ayarlarındaki aktif model" },
      ...state.models,
    ];
    el.modelList.innerHTML = "";
    for (const m of items) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "popover-item" + ((state.config.model || "") === m.id ? " is-selected" : "");
      btn.innerHTML = `
        <span>
          <strong>${escapeHtml(m.label || m.id)}</strong>
          ${m.description ? `<small>${escapeHtml(m.description)}</small>` : ""}
        </span>
        ${(state.config.model || "") === m.id ? '<span style="color:#60a5fa">✓</span>' : ""}
      `;
      btn.addEventListener("click", () => selectModel(m.id));
      el.modelList.appendChild(btn);
    }
  }

  async function selectModel(modelId) {
    haptic();
    state.config.model = modelId;
    updateComposerControls();
    renderModelList();
    el.modelPopover.hidden = true;
    try {
      await api("/api/config", { method: "POST", body: JSON.stringify({ model: modelId }) });
      showToast(`Model: ${prettifyModel(modelId)}`);
    } catch (_) {}
  }

  async function selectEffort(effort) {
    haptic();
    state.config.effort = effort;
    updateComposerControls();
    try {
      await api("/api/config", { method: "POST", body: JSON.stringify({ effort }) });
    } catch (_) {}
  }

  async function selectMode(mode) {
    haptic();
    const skip = mode === "yolo";
    state.config.mode = mode;
    state.config.skipPermissions = skip;
    updateComposerControls();
    el.modePopover.hidden = true;
    try {
      await api("/api/config", { method: "POST", body: JSON.stringify({ mode, skipPermissions: skip }) });
      showToast(`Mod: ${MODE_LABELS[mode] || mode}`);
    } catch (_) {}
  }

  // -------------------------------------------------------------------------
  // Sidebar (Unread / Idle grouping like Antigravity 2.0)
  // -------------------------------------------------------------------------

  function renderWorkspaceLabel() {
    const proj = state.projects.find((p) => p.id === state.activeProjectId) || state.projects[0];
    el.activeWorkspaceLabel.textContent = proj ? proj.name : "home";
  }

  function renderSidebar() {
    const q = state.searchQuery.trim().toLowerCase();
    const filtered = state.sessions.filter((s) => !q || (s.title || "").toLowerCase().includes(q));

    const unread = filtered.filter((s) => s.unread || s.status === "running" || state.streaming[s.id]);
    const idle = filtered.filter((s) => !unread.includes(s));

    const frag = document.createDocumentFragment();

    const addSection = (label, list, limit = null) => {
      if (list.length === 0) return;
      const head = document.createElement("div");
      head.className = "conv-section-label";
      head.textContent = label;
      frag.appendChild(head);

      const visible = limit && !state.showAllSessions ? list.slice(0, limit) : list;
      for (const s of visible) {
        const isRunning = s.status === "running" || Boolean(state.streaming[s.id]);
        const row = document.createElement("div");
        row.className =
          "conv-row" +
          (s.id === state.activeSessionId ? " is-active" : "") +
          (isRunning ? " is-running" : "");

        row.innerHTML = `
          <span class="conv-title">${escapeHtml(s.title || "New Conversation")}</span>
          ${isRunning || s.unread ? '<span class="conv-dot"></span>' : `<span class="conv-age">${formatRelTime(s.updatedAt)}</span>`}
        `;
        row.addEventListener("click", () => {
          haptic();
          loadSession(s.id);
          closeMobileDrawers();
        });
        frag.appendChild(row);
      }

      if (limit && !state.showAllSessions && list.length > limit) {
        const more = document.createElement("button");
        more.type = "button";
        more.className = "show-more-btn";
        more.textContent = `Show ${list.length - limit} More`;
        more.addEventListener("click", () => { state.showAllSessions = true; renderSidebar(); });
        frag.appendChild(more);
      }
    };

    addSection("Unread", unread);
    addSection("Idle", idle, 8);

    el.convList.innerHTML = "";
    el.convList.appendChild(frag);
  }

  async function loadSession(sessionId) {
    state.activeSessionId = sessionId;
    try {
      const sess = await api(`/api/sessions/${encodeURIComponent(sessionId)}`);
      state.activeSession = sess;
      state.activeProjectId = sess.projectId;
      const sum = state.sessions.find((x) => x.id === sessionId);
      if (sum && sum.unread) {
        sum.unread = false;
        api(`/api/sessions/${encodeURIComponent(sessionId)}`, { method: "PATCH", body: JSON.stringify({ unread: false }) }).catch(() => {});
      }
      el.topbarTitle.textContent = sess.title || "New Conversation";
      renderWorkspaceLabel();
      renderSidebar();
      renderChat();
      updateSendButton();
      refreshGitChanges();
    } catch (_) {
      showToast("Sohbet yüklenemedi");
    }
  }

  // -------------------------------------------------------------------------
  // Markdown & Clean Antigravity 2.0 Chat Stream (NO "Antigravity" header!)
  // -------------------------------------------------------------------------

  function renderInline(text) {
    let out = escapeHtml(text);
    out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
    out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener" style="color:#60a5fa">$1</a>');
    return out;
  }

  function renderMarkdown(md) {
    const src = String(md || "");
    const blocks = src.split(/```/);
    let html = "";
    blocks.forEach((chunk, idx) => {
      if (idx % 2 === 1) {
        const nl = chunk.indexOf("\n");
        const lang = nl > -1 ? chunk.slice(0, nl).trim() : "";
        const code = nl > -1 ? chunk.slice(nl + 1) : chunk;
        const encoded = encodeURIComponent(code);
        const isShell = /^(bash|sh|zsh|shell|cmd|powershell)$/i.test(lang);
        html += `
          <div class="code-block">
            <div class="code-block-head">
              <span>${escapeHtml(lang || "code")}</span>
              <div class="code-head-actions">
                ${isShell ? `<button type="button" class="code-action-btn" data-run-code="${encoded}" title="Terminalde çalıştır">${TERM_SVG}</button>` : ""}
                <button type="button" class="code-action-btn" data-copy-code="${encoded}" title="Kopyala">${COPY_SVG}</button>
              </div>
            </div>
            <pre><code>${escapeHtml(code)}</code></pre>
          </div>
        `;
      } else {
        const lines = chunk.split(/\r?\n/);
        let inUl = false, inOl = false;
        const closeLists = () => {
          if (inUl) { html += "</ul>"; inUl = false; }
          if (inOl) { html += "</ol>"; inOl = false; }
        };
        for (const line of lines) {
          const t = line.trim();
          if (!t) { closeLists(); continue; }
          const h = t.match(/^(#{1,3})\s+(.*)$/);
          const ul = t.match(/^[-*•]\s+(.*)$/);
          const ol = t.match(/^\d+\.\s+(.*)$/);
          if (h) { closeLists(); html += `<p><strong>${renderInline(h[2])}</strong></p>`; }
          else if (ul) { if (inOl) { html += "</ol>"; inOl = false; } if (!inUl) { html += "<ul>"; inUl = true; } html += `<li>${renderInline(ul[1])}</li>`; }
          else if (ol) { if (inUl) { html += "</ul>"; inUl = false; } if (!inOl) { html += "<ol>"; inOl = true; } html += `<li>${renderInline(ol[1])}</li>`; }
          else { closeLists(); html += `<p>${renderInline(t)}</p>`; }
        }
        closeLists();
      }
    });
    return html;
  }

  function renderChat() {
    const sess = state.activeSession;
    const stream = sess ? state.streaming[sess.id] : null;
    const msgs = sess?.messages || [];

    if (!sess || (msgs.length === 0 && !stream)) {
      el.chatMessages.innerHTML = `
        <div class="empty-state">
          <div class="empty-mark">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M5 19L12 4l7 15"/><path d="M8.5 14h7"/>
            </svg>
          </div>
          <h2>Ne üzerinde çalışalım?</h2>
          <p>Modelini alttan seç, mesajını yaz veya sağ üstten canlı Termux terminalini aç.</p>
          <div class="suggestion-row">
            <button type="button" class="suggestion-chip" data-prompt="Bu projeyi analiz et ve yapısını özetle">Projeyi analiz et</button>
            <button type="button" class="suggestion-chip" data-prompt="git status ve son değişiklikleri özetle">Git durumuna bak</button>
            <button type="button" class="suggestion-chip" data-open-aux="terminal">Canlı Terminal (PTY)</button>
          </div>
        </div>
      `;
      el.chatMessages.querySelectorAll("[data-prompt]").forEach((b) => {
        b.addEventListener("click", () => { el.promptInput.value = b.dataset.prompt; autoSizePrompt(); sendPrompt(); });
      });
      el.chatMessages.querySelectorAll("[data-open-aux]").forEach((b) => {
        b.addEventListener("click", () => openAuxPane(b.dataset.openAux));
      });
      return;
    }

    const frag = document.createDocumentFragment();
    for (const m of msgs) frag.appendChild(createMessageNode(m, false));
    if (stream) {
      frag.appendChild(createMessageNode({
        id: stream.assistantId,
        role: "assistant",
        text: stream.text,
        thoughts: stream.thoughts,
        toolCalls: stream.toolCalls,
        workedMs: Date.now() - stream.startedAt,
        createdAt: stream.startedAt,
      }, true));
    }
    el.chatMessages.innerHTML = "";
    el.chatMessages.appendChild(frag);
    el.chatMessages.scrollTop = el.chatMessages.scrollHeight;
  }

  function createMessageNode(m, isStreaming) {
    const row = document.createElement("div");
    row.className = "msg-row";
    row.dataset.msgId = m.id;

    if (m.role === "user") {
      row.classList.add("msg-user-wrap");
      const bubble = document.createElement("div");
      bubble.className = "msg-user-bubble";
      bubble.textContent = m.text;
      row.appendChild(bubble);

      const foot = document.createElement("div");
      foot.className = "msg-footer";
      foot.innerHTML = `
        <span>${formatRelTime(m.createdAt)}</span>
        <button type="button" class="msg-footer-btn" data-copy-user title="Kopyala">${COPY_SVG}</button>
        <button type="button" class="msg-footer-btn" data-resend-user title="Tekrar gönder">${RETRY_SVG}</button>
      `;
      foot.querySelector("[data-copy-user]").addEventListener("click", () => copyText(m.text));
      foot.querySelector("[data-resend-user]").addEventListener("click", () => {
        el.promptInput.value = m.text;
        autoSizePrompt();
        el.promptInput.focus();
      });
      row.appendChild(foot);
      return row;
    }

    // Assistant reply: NO "Antigravity" header! Pure Antigravity 2.0 style:
    row.classList.add("msg-assistant");
    const hasTrace = Boolean((m.thoughts && m.thoughts.trim()) || (m.toolCalls && m.toolCalls.length));
    const thoughtLabel = isStreaming
      ? `Thinking for ${formatDuration(m.workedMs)}…`
      : `Thought for ${formatDuration(m.workedMs)}`;

    const diffBarHtml = m.diffSummary && m.diffSummary.filesChanged > 0
      ? `<div class="diff-summary-bar">
           <div class="diff-summary-left">
             <span>${m.diffSummary.filesChanged} file${m.diffSummary.filesChanged > 1 ? "s" : ""} changed</span>
             <span class="diff-add">+${m.diffSummary.insertions}</span>
             <span class="diff-del">-${m.diffSummary.deletions}</span>
           </div>
           <button type="button" class="review-btn" data-open-review>Review</button>
         </div>`
      : "";

    row.innerHTML = `
      <button type="button" class="thought-toggle" data-role="worked">
        <span>${thoughtLabel} ${hasTrace ? "›" : ""}</span>
      </button>
      <div class="trace-drawer" data-role="trace" ${hasTrace && isStreaming ? "" : "hidden"}>
        ${renderTraceHtml(m.toolCalls, m.thoughts)}
      </div>
      <div class="agent-body" data-role="body">
        ${m.text ? renderMarkdown(m.text) : (isStreaming ? '<p style="color:#71717a">Yanıt oluşturuluyor…</p>' : "")}
      </div>
      ${diffBarHtml}
      ${
        isStreaming
          ? ""
          : `<div class="msg-footer">
               <button type="button" class="msg-footer-btn" data-action="copy" title="Kopyala">${COPY_SVG}</button>
               <button type="button" class="msg-footer-btn" data-action="raw" title="Ham metin">${CODE_SVG}</button>
               <span>${formatRelTime(m.createdAt)}</span>
             </div>`
      }
    `;

    const workedBtn = row.querySelector('[data-role="worked"]');
    const traceEl = row.querySelector('[data-role="trace"]');
    if (hasTrace) {
      workedBtn.addEventListener("click", () => { traceEl.hidden = !traceEl.hidden; });
    }

    row.querySelectorAll("[data-copy-code]").forEach((btn) => {
      btn.addEventListener("click", () => copyText(decodeURIComponent(btn.dataset.copyCode)));
    });
    row.querySelectorAll("[data-run-code]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cmd = decodeURIComponent(btn.dataset.runCode).trim();
        openAuxPane("terminal");
        setTimeout(() => sendTerminalKey(cmd + "\r"), 350);
        showToast("Terminalde çalıştırıldı");
      });
    });

    const revBtn = row.querySelector("[data-open-review]");
    if (revBtn) revBtn.addEventListener("click", () => openAuxPane("changes"));

    const copyBtn = row.querySelector('[data-action="copy"]');
    if (copyBtn) copyBtn.addEventListener("click", () => copyText(m.text || ""));

    const rawBtn = row.querySelector('[data-action="raw"]');
    if (rawBtn) {
      let rawMode = false;
      rawBtn.addEventListener("click", () => {
        rawMode = !rawMode;
        const body = row.querySelector('[data-role="body"]');
        body.innerHTML = rawMode
          ? `<pre style="white-space:pre-wrap;font-family:var(--font-mono);font-size:12.5px;margin:0;color:#d4d4d8">${escapeHtml(m.text || "")}</pre>`
          : renderMarkdown(m.text || "");
      });
    }

    return row;
  }

  function renderTraceHtml(toolCalls, thoughts) {
    let html = "";
    if (Array.isArray(toolCalls)) {
      for (const tc of toolCalls) html += `<div class="trace-tool">⚡ ${escapeHtml(tc.name || "tool")}</div>`;
    }
    if (thoughts) html += `<div class="trace-thought">${escapeHtml(thoughts)}</div>`;
    return html;
  }

  function updateStreamingTimerUI(sid) {
    const st = state.streaming[sid];
    if (!st) return;
    const node = el.chatMessages.querySelector(`[data-msg-id="${st.assistantId}"] [data-role="worked"] span`);
    if (node) node.textContent = `Thinking for ${formatDuration(Date.now() - st.startedAt)}…`;
  }

  function updateStreamingBodyUI(sid) {
    const st = state.streaming[sid];
    if (!st) return;
    const body = el.chatMessages.querySelector(`[data-msg-id="${st.assistantId}"] [data-role="body"]`);
    if (body) {
      body.innerHTML = renderMarkdown(st.text);
      el.chatMessages.scrollTop = el.chatMessages.scrollHeight;
    }
  }

  function updateStreamingTraceUI(sid) {
    const st = state.streaming[sid];
    if (!st) return;
    const trace = el.chatMessages.querySelector(`[data-msg-id="${st.assistantId}"] [data-role="trace"]`);
    if (trace) { trace.innerHTML = renderTraceHtml(st.toolCalls, st.thoughts); trace.hidden = false; }
  }

  // -------------------------------------------------------------------------
  // Chat Actions
  // -------------------------------------------------------------------------

  async function createNewChat() {
    haptic();
    const pid = state.activeProjectId || state.projects[0]?.id || "";
    try {
      const sess = await api("/api/sessions", { method: "POST", body: JSON.stringify({ projectId: pid, title: "New Conversation" }) });
      state.sessions.unshift({
        id: sess.id, projectId: sess.projectId, title: sess.title, status: "idle", unread: false, updatedAt: sess.updatedAt, messageCount: 0,
      });
      await loadSession(sess.id);
      closeMobileDrawers();
      el.promptInput.focus();
    } catch (_) {
      showToast("Termux köprüsü bağlı değil");
    }
  }

  function isCurrentRunning() { return Boolean(state.activeSessionId && state.streaming[state.activeSessionId]); }

  function updateSendButton() {
    const running = isCurrentRunning();
    const hasText = el.promptInput.value.trim().length > 0;
    el.btnSend.classList.toggle("is-running", running);
    el.btnSend.classList.toggle("has-text", !running && hasText);
    el.sendArrow.hidden = running;
    el.sendStop.hidden = !running;
  }

  async function sendPrompt() {
    if (isCurrentRunning()) {
      haptic();
      await api(`/api/sessions/${encodeURIComponent(state.activeSessionId)}/cancel`, { method: "POST" }).catch(() => {});
      showToast("Durduruldu");
      return;
    }
    const prompt = el.promptInput.value.trim();
    if (!prompt) return;
    if (!state.connected) { showToast("Önce Termux köprüsünü başlat"); openSettingsDialog(); return; }
    haptic();
    if (!state.activeSessionId) await createNewChat();
    if (!state.activeSessionId) return;

    el.promptInput.value = "";
    autoSizePrompt();
    try {
      await api(`/api/sessions/${encodeURIComponent(state.activeSessionId)}/chat`, {
        method: "POST",
        body: JSON.stringify({ prompt }),
      });
    } catch (_) { showToast("Gönderilemedi"); }
  }

  function autoSizePrompt() {
    el.promptInput.style.height = "auto";
    el.promptInput.style.height = Math.min(el.promptInput.scrollHeight, 160) + "px";
    updateSendButton();
  }

  // -------------------------------------------------------------------------
  // Right Auxiliary Pane: Terminal, Changes (Git Diff), Files, Plugins
  // -------------------------------------------------------------------------

  function openAuxPane(tabName = null) {
    if (tabName) state.settings.auxTab = tabName;
    state.settings.auxOpen = true;
    saveSettings();
    el.app.classList.add("aux-open");
    if (window.innerWidth <= 1020) el.backdrop.hidden = false;
    selectAuxTab(state.settings.auxTab || "terminal");
  }

  function closeAuxPane() {
    state.settings.auxOpen = false;
    saveSettings();
    el.app.classList.remove("aux-open");
    if (!el.app.classList.contains("sidebar-open")) el.backdrop.hidden = true;
  }

  function selectAuxTab(tab) {
    state.settings.auxTab = tab;
    saveSettings();
    document.querySelectorAll(".aux-tab").forEach((b) => b.classList.toggle("is-active", b.dataset.auxTab === tab));
    document.querySelectorAll(".aux-view").forEach((v) => v.classList.toggle("is-active", v.id === `aux-view-${tab}`));

    if (tab === "terminal") { ensureTerminalConnected(false); setTimeout(fitTerminal, 100); }
    else if (tab === "changes") refreshGitChanges();
    else if (tab === "files") {
      const proj = state.projects.find((p) => p.id === state.activeProjectId) || state.projects[0];
      loadWorkspaceFiles(state.currentFilesPath || proj?.path || state.bridgeHome);
    } else if (tab === "plugins") refreshPlugins();
  }

  // Terminal PTY
  function initTerminalWidget() {
    if (state.term) return;
    const TermCtor = typeof window.Terminal === "function" ? window.Terminal : window.Terminal?.Terminal;
    const FitCtor = typeof window.FitAddon === "function" ? window.FitAddon : window.FitAddon?.FitAddon;
    state.term = new TermCtor({
      cursorBlink: true,
      fontSize: state.settings.termFontSize || 13,
      fontFamily: '"JetBrains Mono", "Fira Code", ui-monospace, monospace',
      theme: { background: "#09090b", foreground: "#ececf1", cursor: "#3b82f6" },
      scrollback: 3000,
    });
    if (FitCtor) { state.fitAddon = new FitCtor(); state.term.loadAddon(state.fitAddon); }
    state.term.open(el.termContainer);
    fitTerminal();
    state.term.onData((data) => {
      if (state.termWs && state.termWs.readyState === WebSocket.OPEN) {
        state.termWs.send(JSON.stringify({ type: "input", data }));
      }
    });
    window.addEventListener("resize", fitTerminal);
  }

  function fitTerminal() {
    if (!state.term) return;
    try { state.fitAddon?.fit?.(); } catch (_) {}
    if (state.termWs && state.termWs.readyState === WebSocket.OPEN) {
      state.termWs.send(JSON.stringify({ type: "resize", cols: state.term.cols || 80, rows: state.term.rows || 26 }));
    }
  }

  function ensureTerminalConnected(forceRestart = false) {
    initTerminalWidget();
    if (state.termWs && state.termWs.readyState === WebSocket.OPEN && !forceRestart) { fitTerminal(); return; }
    if (state.termWs) { try { state.termWs.close(); } catch (_) {} state.termWs = null; }
    const pid = state.activeProjectId || state.projects[0]?.id || "";
    const params = new URLSearchParams({
      id: `term-${pid || "main"}`,
      projectId: pid,
      mode: state.settings.termMode || "agy",
      cols: String(state.term?.cols || 80),
      rows: String(state.term?.rows || 26),
      restart: forceRestart ? "1" : "0",
    });
    if (state.settings.token) params.set("token", state.settings.token);
    if (forceRestart && state.term?.clear) state.term.clear();
    const ws = new WebSocket(`${wsBase()}/ws/terminal?${params.toString()}`);
    state.termWs = ws;
    ws.onopen = () => setTimeout(fitTerminal, 120);
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === "output" && msg.data) state.term.write(msg.data);
        else if (msg.type === "exit") state.term.write(`\r\n\x1b[90m[Oturum kapandı (${msg.code}) — ↻ ile yeniden başlat]\x1b[0m\r\n`);
      } catch (_) {}
    };
  }

  function sendTerminalKey(rawSeq) {
    haptic();
    const decoded = rawSeq
      .replace(/\\x1b/g, "\x1b").replace(/\\x03/g, "\x03").replace(/\\x04/g, "\x04")
      .replace(/\\t/g, "\t").replace(/\\r/g, "\r");
    if (state.termWs && state.termWs.readyState === WebSocket.OPEN) {
      state.termWs.send(JSON.stringify({ type: "input", data: decoded }));
    }
    state.term?.focus?.();
  }

  // Git Changes / Diff Review
  async function refreshGitChanges() {
    if (!state.connected) return;
    const pid = state.activeProjectId || "";
    try {
      const res = await api(`/api/git/status?projectId=${encodeURIComponent(pid)}`);
      const count = res.filesChanged || 0;
      el.changesBadge.textContent = String(count);
      el.changesBadge.hidden = count === 0;
      if (!res.isRepo) {
        el.changesSummary.textContent = "Bu klasör bir Git reposu değil";
        el.changesList.innerHTML = '<div style="color:#71717a;padding:12px;font-size:13px">Git deposu bulunamadı.</div>';
        el.diffViewer.hidden = true;
        return;
      }
      el.changesSummary.innerHTML = `${count} dosya · <span class="diff-add">+${res.insertions}</span> <span class="diff-del">-${res.deletions}</span>`;
      el.changesList.innerHTML = "";
      if (count === 0) {
        el.changesList.innerHTML = '<div style="color:#71717a;padding:12px;font-size:13px">Temiz çalışma alanı — değişiklik yok.</div>';
        el.diffViewer.hidden = true;
        return;
      }
      for (const f of res.files) {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "file-row";
        row.innerHTML = `
          <span class="file-row-name mono">${escapeHtml(f.path)}</span>
          <span><span class="diff-add">+${f.insertions}</span> <span class="diff-del">-${f.deletions}</span></span>
        `;
        row.addEventListener("click", () => loadFileDiff(f.path));
        el.changesList.appendChild(row);
      }
    } catch (_) {}
  }

  async function loadFileDiff(filePath) {
    const pid = state.activeProjectId || "";
    el.diffViewer.hidden = false;
    el.diffViewer.textContent = "Diff yükleniyor…";
    try {
      const res = await api(`/api/git/diff?projectId=${encodeURIComponent(pid)}&file=${encodeURIComponent(filePath)}`);
      const lines = (res.diff || "(Diff boş — yeni veya untracked dosya olabilir)").split("\n");
      el.diffViewer.innerHTML = lines.map((l) => {
        const esc = escapeHtml(l);
        if (l.startsWith("+") && !l.startsWith("+++")) return `<span class="diff-line-add">${esc}</span>`;
        if (l.startsWith("-") && !l.startsWith("---")) return `<span class="diff-line-del">${esc}</span>`;
        if (l.startsWith("@@")) return `<span class="diff-line-hunk">${esc}</span>`;
        return `<span>${esc}</span>\n`;
      }).join("");
    } catch (e) {
      el.diffViewer.textContent = e.message;
    }
  }

  // Workspace Files
  async function loadWorkspaceFiles(dirPath) {
    state.currentFilesPath = dirPath;
    el.filesPathLabel.textContent = dirPath;
    el.filesList.innerHTML = '<div style="color:#71717a;padding:10px">Yükleniyor…</div>';
    try {
      const res = await api(`/api/fs/list?path=${encodeURIComponent(dirPath)}&includeFiles=1`);
      state.currentFilesPath = res.path;
      el.filesPathLabel.textContent = res.path;
      el.filesList.innerHTML = "";
      for (const d of res.dirs || []) {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "file-row";
        row.innerHTML = `<span class="file-row-name">📁 ${escapeHtml(d.name)}</span>`;
        row.addEventListener("click", () => loadWorkspaceFiles(d.path));
        el.filesList.appendChild(row);
      }
      for (const f of res.files || []) {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "file-row";
        row.innerHTML = `<span class="file-row-name mono">📄 ${escapeHtml(f.name)}</span>`;
        row.addEventListener("click", () => previewWorkspaceFile(f.path));
        el.filesList.appendChild(row);
      }
    } catch (e) {
      el.filesList.innerHTML = `<div style="color:#f87171;padding:10px">${escapeHtml(e.message)}</div>`;
    }
  }

  async function previewWorkspaceFile(filePath) {
    state.previewFilePath = filePath;
    el.filePreviewBox.hidden = false;
    el.filePreviewName.textContent = filePath.split("/").pop();
    el.filePreviewCode.textContent = "Yükleniyor…";
    try {
      const res = await api(`/api/fs/read?path=${encodeURIComponent(filePath)}`);
      el.filePreviewCode.textContent = res.content || "";
    } catch (e) {
      el.filePreviewCode.textContent = e.message;
    }
  }

  // Plugins & MCP
  async function refreshPlugins() {
    el.pluginsContent.innerHTML = '<div style="color:#71717a;padding:12px">Termux agy eklentileri okunuyor…</div>';
    try {
      const res = await api("/api/plugins");
      el.pluginsContent.innerHTML = `
        <div class="plugins-block"><h3>MCP Servers (agy mcp list)</h3><pre>${escapeHtml(res.mcp || "(Kayıtlı MCP yok)")}</pre></div>
        <div class="plugins-block"><h3>Plugins (agy plugin list)</h3><pre>${escapeHtml(res.plugins || "(Yüklü eklenti yok)")}</pre></div>
        <div class="plugins-block"><h3>Agents (agy agents)</h3><pre>${escapeHtml(res.agents || "(Özel ajan yok)")}</pre></div>
      `;
    } catch (e) {
      el.pluginsContent.innerHTML = `<div style="color:#f87171;padding:12px">${escapeHtml(e.message)}</div>`;
    }
  }

  // Automations
  function openAutomationsDialog() {
    const list = document.getElementById("automations-list");
    list.innerHTML = "";
    for (const a of state.automations) {
      const row = document.createElement("div");
      row.className = "auto-item";
      row.innerHTML = `
        <div class="auto-item-info">
          <div class="auto-item-title">${escapeHtml(a.title)}</div>
          <div class="auto-item-prompt">${escapeHtml(a.prompt)}</div>
        </div>
        <button type="button" class="primary-btn" style="padding:6px 12px;font-size:12.5px">Çalıştır</button>
      `;
      row.querySelector("button").addEventListener("click", () => {
        el.automationsDialog.close();
        el.promptInput.value = a.prompt;
        autoSizePrompt();
        sendPrompt();
      });
      list.appendChild(row);
    }
    el.automationsDialog.showModal();
  }

  // Workspace Modal
  function openProjectDialog() {
    const saved = document.getElementById("saved-projects-list");
    saved.innerHTML = "";
    for (const p of state.projects) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "file-row";
      row.innerHTML = `<span class="file-row-name"><strong>${escapeHtml(p.name)}</strong><br><small class="mono" style="color:#71717a">${escapeHtml(p.path)}</small></span>${p.id === state.activeProjectId ? '<span style="color:#60a5fa">✓</span>' : ""}`;
      row.addEventListener("click", () => {
        state.activeProjectId = p.id;
        state.currentFilesPath = p.path;
        renderWorkspaceLabel();
        refreshGitChanges();
        el.projectDialog.close();
        showToast(`Workspace: ${p.name}`);
      });
      saved.appendChild(row);
    }
    document.getElementById("proj-path-input").value = state.bridgeHome;
    el.projectDialog.showModal();
    browseProjectDir(state.bridgeHome);
  }

  async function browseProjectDir(path) {
    const box = document.getElementById("dir-browser-list");
    box.innerHTML = '<div style="color:#71717a;font-size:12.5px">Yükleniyor…</div>';
    try {
      const res = await api(`/api/fs/list?path=${encodeURIComponent(path)}`);
      document.getElementById("proj-path-input").value = res.path;
      box.innerHTML = "";
      if (res.parent) {
        const up = document.createElement("button");
        up.type = "button"; up.className = "file-row"; up.textContent = "⬆ .. (Üst klasör)";
        up.addEventListener("click", () => browseProjectDir(res.parent));
        box.appendChild(up);
      }
      for (const d of res.dirs || []) {
        const b = document.createElement("button");
        b.type = "button"; b.className = "file-row"; b.textContent = `📁 ${d.name}`;
        b.addEventListener("click", () => browseProjectDir(d.path));
        box.appendChild(b);
      }
    } catch (_) {}
  }

  function openSettingsDialog() {
    document.getElementById("cfg-bridge-url").value = state.settings.bridgeUrl;
    document.getElementById("cfg-bridge-token").value = state.settings.token || "";
    document.getElementById("cfg-agy-bin").value = state.config.agyBin || "agy";
    document.getElementById("cfg-extra-flags").value = state.config.extraFlags || "";
    setConnUI(state.connected);
    el.settingsDialog.showModal();
  }

  function closeMobileDrawers() {
    el.app.classList.remove("sidebar-open");
    if (window.innerWidth <= 1020) el.app.classList.remove("aux-open");
    el.backdrop.hidden = true;
  }

  // Native Voice Callback
  window.__onAndroidVoiceResult = (transcript) => {
    if (!transcript) return;
    el.promptInput.value = el.promptInput.value ? `${el.promptInput.value} ${transcript}` : transcript;
    autoSizePrompt();
    el.promptInput.focus();
  };

  function startVoice() {
    haptic();
    if (nativeBridge()?.startVoiceInput) { nativeBridge().startVoiceInput(); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { showToast("Sesli giriş desteklenmiyor"); return; }
    const r = new SR();
    r.lang = "tr-TR";
    r.onresult = (e) => window.__onAndroidVoiceResult(e.results?.[0]?.[0]?.transcript || "");
    r.start();
    showToast("Dinleniyor…");
  }

  function triggerStartBridge() {
    haptic();
    if (nativeBridge()?.startTermuxBridge) {
      nativeBridge().startTermuxBridge();
      showToast("Termux köprüsü başlatılıyor…");
      setTimeout(syncAll, 1800);
    } else {
      showToast("Termux içinde: agy-bridge start");
    }
  }

  // -------------------------------------------------------------------------
  // Event Wiring
  // -------------------------------------------------------------------------

  document.getElementById("btn-sidebar-open").addEventListener("click", () => {
    if (window.innerWidth > 840) {
      el.app.classList.toggle("sidebar-collapsed");
      setTimeout(fitTerminal, 120);
    } else {
      el.app.classList.add("sidebar-open");
      el.backdrop.hidden = false;
    }
  });
  document.getElementById("btn-sidebar-collapse").addEventListener("click", () => {
    if (window.innerWidth > 840) el.app.classList.add("sidebar-collapsed");
    else closeMobileDrawers();
    setTimeout(fitTerminal, 120);
  });
  el.backdrop.addEventListener("click", closeMobileDrawers);

  document.getElementById("btn-search-toggle").addEventListener("click", () => {
    el.searchWrap.hidden = !el.searchWrap.hidden;
    if (!el.searchWrap.hidden) el.searchInput.focus();
    else { el.searchInput.value = ""; state.searchQuery = ""; renderSidebar(); }
  });
  el.searchInput.addEventListener("input", () => { state.searchQuery = el.searchInput.value; renderSidebar(); });

  document.getElementById("btn-new-chat").addEventListener("click", createNewChat);
  document.getElementById("nav-automations").addEventListener("click", () => { closeMobileDrawers(); openAutomationsDialog(); });
  document.getElementById("nav-plugins").addEventListener("click", () => { closeMobileDrawers(); openAuxPane("plugins"); });
  document.getElementById("btn-workspace-picker").addEventListener("click", openProjectDialog);
  document.getElementById("btn-add-project").addEventListener("click", openProjectDialog);
  document.getElementById("btn-open-settings").addEventListener("click", openSettingsDialog);
  el.statusPill.addEventListener("click", triggerStartBridge);

  document.getElementById("btn-toggle-terminal").addEventListener("click", () => {
    haptic();
    if (el.app.classList.contains("aux-open") && state.settings.auxTab === "terminal") closeAuxPane();
    else openAuxPane("terminal");
  });
  document.getElementById("btn-toggle-aux").addEventListener("click", () => {
    haptic();
    if (el.app.classList.contains("aux-open")) closeAuxPane();
    else openAuxPane(state.settings.auxTab || "changes");
  });
  document.getElementById("btn-close-aux").addEventListener("click", closeAuxPane);

  document.querySelectorAll(".aux-tab").forEach((b) => {
    b.addEventListener("click", () => { haptic(); selectAuxTab(b.dataset.auxTab); });
  });

  // Topbar rename & more menu
  const renameCurrent = async () => {
    if (!state.activeSession) return;
    const next = prompt("Yeni sohbet başlığı:", state.activeSession.title || "");
    if (!next || !next.trim()) return;
    try {
      await api(`/api/sessions/${encodeURIComponent(state.activeSession.id)}`, {
        method: "PATCH", body: JSON.stringify({ title: next.trim() }),
      });
      state.activeSession.title = next.trim();
      const s = state.sessions.find((x) => x.id === state.activeSession.id);
      if (s) s.title = next.trim();
      el.topbarTitle.textContent = next.trim();
      renderSidebar();
    } catch (_) {}
  };
  document.getElementById("btn-rename-title").addEventListener("click", renameCurrent);

  document.getElementById("btn-more-menu").addEventListener("click", (e) => {
    e.stopPropagation();
    const wasHidden = el.morePopover.hidden;
    closeAllPopovers();
    el.morePopover.hidden = !wasHidden;
  });

  el.morePopover.querySelectorAll("[data-more]").forEach((b) => {
    b.addEventListener("click", async () => {
      const act = b.dataset.more;
      closeAllPopovers();
      if (act === "rename") renameCurrent();
      else if (act === "changes") openAuxPane("changes");
      else if (act === "start-bridge") triggerStartBridge();
      else if (act === "open-termux") nativeBridge()?.openTermux?.();
      else if (act === "delete-chat" && state.activeSessionId) {
        await api(`/api/sessions/${encodeURIComponent(state.activeSessionId)}`, { method: "DELETE" }).catch(() => {});
        state.sessions = state.sessions.filter((s) => s.id !== state.activeSessionId);
        state.activeSessionId = state.sessions[0]?.id || null;
        if (state.activeSessionId) await loadSession(state.activeSessionId);
        else { state.activeSession = null; renderChat(); }
        renderSidebar();
      }
    });
  });

  // Composer Popovers (+, Model, Mode)
  document.getElementById("btn-plus").addEventListener("click", (e) => {
    e.stopPropagation(); haptic();
    const wasHidden = el.plusPopover.hidden;
    closeAllPopovers();
    el.plusPopover.hidden = !wasHidden;
  });
  document.getElementById("btn-model-picker").addEventListener("click", (e) => {
    e.stopPropagation(); haptic();
    const wasHidden = el.modelPopover.hidden;
    closeAllPopovers();
    el.modelPopover.hidden = !wasHidden;
    if (!el.modelPopover.hidden) renderModelList();
  });
  document.getElementById("btn-mode-picker").addEventListener("click", (e) => {
    e.stopPropagation(); haptic();
    const wasHidden = el.modePopover.hidden;
    closeAllPopovers();
    el.modePopover.hidden = !wasHidden;
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".popover-menu") && !e.target.closest(".composer-pill-btn") && !e.target.closest("#btn-plus") && !e.target.closest("#btn-more-menu")) {
      closeAllPopovers();
    }
  });

  el.plusPopover.querySelectorAll("[data-insert]").forEach((b) => {
    b.addEventListener("click", () => {
      el.promptInput.value = b.dataset.insert + el.promptInput.value;
      closeAllPopovers(); autoSizePrompt(); el.promptInput.focus();
    });
  });
  el.plusPopover.querySelectorAll("[data-plus]").forEach((b) => {
    b.addEventListener("click", () => {
      closeAllPopovers();
      if (b.dataset.plus === "attach-file") openAuxPane("files");
      else if (b.dataset.plus === "open-terminal") openAuxPane("terminal");
      else if (b.dataset.plus === "start-bridge") triggerStartBridge();
    });
  });

  document.getElementById("btn-refresh-models").addEventListener("click", () => refreshModels(true));
  document.querySelectorAll(".effort-opt").forEach((b) => {
    b.addEventListener("click", () => selectEffort(b.dataset.effort || ""));
  });
  document.getElementById("btn-apply-custom-model").addEventListener("click", () => {
    const val = document.getElementById("custom-model-input").value.trim();
    if (val) { selectModel(val); document.getElementById("custom-model-input").value = ""; }
  });
  document.querySelectorAll(".mode-choice").forEach((b) => {
    b.addEventListener("click", () => selectMode(b.dataset.mode));
  });

  // Composer Input & Send
  el.promptInput.addEventListener("input", autoSizePrompt);
  el.promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && window.innerWidth >= 768) { e.preventDefault(); sendPrompt(); }
  });
  el.btnSend.addEventListener("click", sendPrompt);
  document.getElementById("btn-mic").addEventListener("click", startVoice);

  // Terminal Controls
  document.querySelectorAll("[data-term-mode]").forEach((b) => {
    b.addEventListener("click", () => {
      haptic();
      document.querySelectorAll("[data-term-mode]").forEach((x) => x.classList.remove("is-active"));
      b.classList.add("is-active");
      state.settings.termMode = b.dataset.termMode;
      saveSettings();
      ensureTerminalConnected(true);
    });
  });
  document.getElementById("btn-term-restart").addEventListener("click", () => { haptic(); ensureTerminalConnected(true); });
  document.getElementById("btn-term-font-down").addEventListener("click", () => {
    state.settings.termFontSize = Math.max(10, (state.settings.termFontSize || 13) - 1);
    saveSettings(); if (state.term?.options) state.term.options.fontSize = state.settings.termFontSize; fitTerminal();
  });
  document.getElementById("btn-term-font-up").addEventListener("click", () => {
    state.settings.termFontSize = Math.min(22, (state.settings.termFontSize || 13) + 1);
    saveSettings(); if (state.term?.options) state.term.options.fontSize = state.settings.termFontSize; fitTerminal();
  });
  document.querySelectorAll(".tkey").forEach((b) => b.addEventListener("click", () => sendTerminalKey(b.dataset.seq)));

  // Aux Panel Actions
  document.getElementById("btn-refresh-changes").addEventListener("click", refreshGitChanges);
  document.getElementById("btn-refresh-plugins").addEventListener("click", refreshPlugins);
  document.getElementById("btn-files-up").addEventListener("click", () => {
    const parts = (state.currentFilesPath || "").split("/").filter(Boolean);
    if (parts.length > 1) loadWorkspaceFiles("/" + parts.slice(0, -1).join("/"));
  });
  document.getElementById("btn-close-file-preview").addEventListener("click", () => { el.filePreviewBox.hidden = true; });
  document.getElementById("btn-attach-preview-file").addEventListener("click", () => {
    if (!state.previewFilePath) return;
    el.promptInput.value = (el.promptInput.value ? el.promptInput.value + " " : "") + `@${state.previewFilePath} `;
    autoSizePrompt();
    if (window.innerWidth <= 1020) closeAuxPane();
    el.promptInput.focus();
    showToast("Dosya prompta eklendi");
  });

  // Dialogs
  document.querySelectorAll("[data-close-dialog]").forEach((b) => {
    b.addEventListener("click", () => document.getElementById(b.dataset.closeDialog)?.close());
  });
  document.getElementById("btn-termux-start").addEventListener("click", triggerStartBridge);
  document.getElementById("btn-termux-stop").addEventListener("click", () => { nativeBridge()?.stopTermuxBridge?.(); showToast("Durduruldu"); });
  document.getElementById("btn-termux-open").addEventListener("click", () => nativeBridge()?.openTermux?.());

  document.getElementById("settings-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    state.settings.bridgeUrl = document.getElementById("cfg-bridge-url").value.trim() || "http://127.0.0.1:8787";
    state.settings.token = document.getElementById("cfg-bridge-token").value.trim();
    saveSettings();
    const cfgPatch = {
      agyBin: document.getElementById("cfg-agy-bin").value.trim() || "agy",
      extraFlags: document.getElementById("cfg-extra-flags").value.trim(),
    };
    try { state.config = await api("/api/config", { method: "POST", body: JSON.stringify(cfgPatch) }); } catch (_) {}
    el.settingsDialog.close();
    if (state.chatWs) { try { state.chatWs.close(); } catch (_) {} }
    await syncAll();
    showToast("Ayarlar kaydedildi");
  });

  document.getElementById("btn-browse-dir").addEventListener("click", () => {
    browseProjectDir(document.getElementById("proj-path-input").value.trim() || state.bridgeHome);
  });
  document.getElementById("project-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const p = document.getElementById("proj-path-input").value.trim();
    if (!p) return;
    try {
      const proj = await api("/api/projects", { method: "POST", body: JSON.stringify({ path: p }) });
      if (!state.projects.some((x) => x.id === proj.id)) state.projects.push(proj);
      state.activeProjectId = proj.id;
      renderWorkspaceLabel();
      el.projectDialog.close();
      showToast(`Eklendi: ${proj.name}`);
    } catch (_) { showToast("Klasör eklenemedi"); }
  });

  document.getElementById("add-automation-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = document.getElementById("auto-title-input").value.trim();
    const promptVal = document.getElementById("auto-prompt-input").value.trim();
    if (!title || !promptVal) return;
    try {
      const item = await api("/api/automations", { method: "POST", body: JSON.stringify({ title, prompt: promptVal }) });
      state.automations.push(item);
      document.getElementById("auto-title-input").value = "";
      document.getElementById("auto-prompt-input").value = "";
      openAutomationsDialog();
    } catch (_) {}
  });

  // Boot
  updateComposerControls();
  if (state.settings.auxOpen && window.innerWidth > 1020) {
    openAuxPane(state.settings.auxTab || "terminal");
  }
  syncAll();
})();
