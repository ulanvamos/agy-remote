(() => {
  "use strict";

  const STORAGE_KEY = "agy_remote_settings_v1";
  const DEFAULT_SETTINGS = {
    bridgeUrl: "http://127.0.0.1:8787",
    token: "",
    viewMode: "chat",
    termMode: "agy",
    termFontSize: 14,
  };

  // Rainbow-ringed Antigravity SVG emblem (matching Screenshot 2)
  const ANTIGRAVITY_LOGO_SVG = `
    <svg class="agent-logo" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="agyRing" x1="2" y1="2" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#EA4335"/>
          <stop offset="28%" stop-color="#FBBC05"/>
          <stop offset="62%" stop-color="#34A853"/>
          <stop offset="100%" stop-color="#4285F4"/>
        </linearGradient>
      </defs>
      <circle cx="16" cy="16" r="13.5" stroke="url(#agyRing)" stroke-width="2.4"/>
      <path d="M11.5 22L16 9.5L20.5 22M13.3 17.8H18.7" stroke="#E5E7EB" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  `;

  const COPY_ICON_SVG = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <rect x="9" y="9" width="11" height="11" rx="2"/>
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
    </svg>
  `;

  const state = {
    settings: loadSettings(),
    connected: false,
    ptySupported: true,
    bridgeHome: "/data/data/com.termux/files/home",
    config: { agyBin: "agy", model: "", effort: "medium", mode: "accept-edits", skipPermissions: false },
    projects: [],
    sessions: [],
    collapsedProjects: new Set(),
    activeSessionId: null,
    activeSession: null,
    streaming: {}, // sessionId -> { assistantId, text, thoughts, toolCalls, startedAt, timer }
    chatWs: null,
    chatReconnectTimer: null,
    termWs: null,
    term: null,
    fitAddon: null,
    termConnected: false,
  };

  const el = {
    app: document.getElementById("app"),
    sidebar: document.getElementById("sidebar"),
    backdrop: document.getElementById("sidebar-backdrop"),
    projectTree: document.getElementById("project-tree"),
    topbarTitle: document.getElementById("topbar-session-title"),
    topbarSub: document.getElementById("topbar-project-name"),
    statusWrap: document.getElementById("status-pill-wrap"),
    statusPill: document.getElementById("status-pill"),
    statusSpinner: document.getElementById("status-spinner"),
    statusText: document.getElementById("status-pill-text"),
    chatMessages: document.getElementById("chat-messages"),
    promptInput: document.getElementById("prompt-input"),
    btnSend: document.getElementById("btn-send"),
    sendArrow: document.getElementById("send-icon-arrow"),
    sendStop: document.getElementById("send-icon-stop"),
    btnPlus: document.getElementById("btn-plus"),
    btnMic: document.getElementById("btn-mic"),
    quickMenu: document.getElementById("quick-menu"),
    termContainer: document.getElementById("terminal-container"),
    toast: document.getElementById("toast"),
    settingsDialog: document.getElementById("settings-dialog"),
    projectDialog: document.getElementById("project-dialog"),
  };

  function nativeBridge() {
    return window.AndroidBridge || null;
  }

  function haptic() {
    try {
      nativeBridge()?.hapticTick?.();
    } catch (_) {}
  }

  function loadSettings() {
    try {
      const fromNative = nativeBridge()?.loadSettings?.();
      if (fromNative) {
        return { ...DEFAULT_SETTINGS, ...JSON.parse(fromNative) };
      }
    } catch (_) {}
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch (_) {}
    // If served directly from bridge server, default to current origin
    if (location.protocol.startsWith("http") && location.hostname !== "appassets.androidplatform.net") {
      return { ...DEFAULT_SETTINGS, bridgeUrl: location.origin };
    }
    return { ...DEFAULT_SETTINGS };
  }

  function saveSettings() {
    const serialized = JSON.stringify(state.settings);
    try { localStorage.setItem(STORAGE_KEY, serialized); } catch (_) {}
    try { nativeBridge()?.saveSettings?.(serialized); } catch (_) {}
  }

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove("is-visible"), 1800);
  }

  function copyText(text) {
    haptic();
    if (nativeBridge()?.copyToClipboard) {
      nativeBridge().copyToClipboard(text);
      showToast("Copied");
      return;
    }
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast("Copied")).catch(() => fallbackCopy(text));
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); showToast("Copied"); } catch (_) {}
    ta.remove();
  }

  // -------------------------------------------------------------------------
  // HTTP & WebSocket helpers
  // -------------------------------------------------------------------------

  function apiBase() {
    return (state.settings.bridgeUrl || "http://127.0.0.1:8787").replace(/\/+$/, "");
  }

  function wsBase() {
    return apiBase().replace(/^http:/i, "ws:").replace(/^https:/i, "wss:");
  }

  function authHeaders() {
    const h = { "Content-Type": "application/json" };
    if (state.settings.token) {
      h["Authorization"] = `Bearer ${state.settings.token}`;
    }
    return h;
  }

  async function api(path, opts = {}) {
    const resp = await fetch(apiBase() + path, {
      ...opts,
      headers: { ...authHeaders(), ...(opts.headers || {}) },
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => resp.statusText);
      throw new Error(`HTTP ${resp.status}: ${txt}`);
    }
    return resp.json();
  }

  function setStatusPill(visible, text, isError = false) {
    el.statusWrap.classList.toggle("is-hidden", !visible);
    el.statusText.textContent = text;
    el.statusPill.classList.toggle("is-error", isError);
    el.statusSpinner.classList.toggle("is-dot", isError);
  }

  async function syncAll() {
    setStatusPill(true, "Connecting", false);
    try {
      const health = await api("/api/health");
      state.connected = true;
      state.ptySupported = health.ptySupported !== false;
      if (health.home) state.bridgeHome = health.home;

      const data = await api("/api/state");
      state.config = data.config || state.config;
      state.projects = data.projects || [];
      state.sessions = data.sessions || [];

      if (!state.activeSessionId || !state.sessions.some((s) => s.id === state.activeSessionId)) {
        state.activeSessionId = state.sessions[0]?.id || null;
      }

      if (state.activeSessionId) {
        await loadSession(state.activeSessionId);
      } else {
        state.activeSession = null;
        renderChat();
      }

      renderSidebar();
      updateSettingsStatusUI(true);
      setStatusPill(false, "Connected");
      connectChatWs();
      if (state.settings.viewMode !== "chat") {
        ensureTerminalConnected();
      }
    } catch (err) {
      state.connected = false;
      updateSettingsStatusUI(false);
      setStatusPill(true, "Termux Bağlı Değil · Başlat", true);
      scheduleReconnect();
    }
  }

  function scheduleReconnect() {
    clearTimeout(state.chatReconnectTimer);
    state.chatReconnectTimer = setTimeout(() => {
      if (!state.connected) syncAll();
    }, 3500);
  }

  async function loadSession(sessionId) {
    state.activeSessionId = sessionId;
    try {
      const sess = await api(`/api/sessions/${encodeURIComponent(sessionId)}`);
      state.activeSession = sess;
      const proj = state.projects.find((p) => p.id === sess.projectId);
      el.topbarTitle.textContent = sess.title || "New Chat";
      el.topbarSub.textContent = proj ? proj.name : "termux";
      renderSidebar();
      renderChat();
      updateSendButton();
    } catch (err) {
      showToast("Oturum yüklenemedi");
    }
  }

  function connectChatWs() {
    if (state.chatWs && (state.chatWs.readyState === WebSocket.OPEN || state.chatWs.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const tokenQ = state.settings.token ? `?token=${encodeURIComponent(state.settings.token)}` : "";
    const ws = new WebSocket(`${wsBase()}/ws/chat${tokenQ}`);
    state.chatWs = ws;

    ws.onopen = () => {
      state.connected = true;
      setStatusPill(false, "");
    };

    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (_) { return; }
      handleChatEvent(msg);
    };

    ws.onclose = () => {
      state.chatWs = null;
      state.connected = false;
      setStatusPill(true, "Connecting", false);
      scheduleReconnect();
    };
  }

  function handleChatEvent(ev) {
    const sid = ev.sessionId;
    if (ev.type === "turn_start") {
      const s = state.sessions.find((x) => x.id === sid);
      if (s) {
        s.status = "running";
        if (ev.title) s.title = ev.title;
      }
      if (state.activeSession && state.activeSession.id === sid) {
        if (ev.title) {
          state.activeSession.title = ev.title;
          el.topbarTitle.textContent = ev.title;
        }
        if (!state.activeSession.messages.some((m) => m.id === ev.userMessage.id)) {
          state.activeSession.messages.push(ev.userMessage);
        }
      }
      const streamObj = {
        assistantId: ev.assistantId,
        text: "",
        thoughts: "",
        toolCalls: [],
        startedAt: Date.now(),
        timer: setInterval(() => {
          if (state.activeSessionId === sid) updateStreamingTimerUI(sid);
        }, 500),
      };
      state.streaming[sid] = streamObj;
      renderSidebar();
      if (state.activeSessionId === sid) {
        renderChat();
        updateSendButton();
      }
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
      if (s) s.status = "idle";

      if (state.activeSession && state.activeSession.id === sid && ev.message) {
        state.activeSession.messages.push(ev.message);
        renderChat();
        updateSendButton();
      }
      renderSidebar();

      if (document.hidden && ev.message) {
        try {
          const preview = (ev.message.text || "Yanıt hazır").replace(/[#`*_]/g, "").slice(0, 120);
          nativeBridge()?.notifyTurnComplete?.(ev.title || "Antigravity", preview);
        } catch (_) {}
      }
    }
  }

  // -------------------------------------------------------------------------
  // Safe Markdown Renderer (XSS-safe HTML escaping + fenced code blocks)
  // -------------------------------------------------------------------------

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderInline(text) {
    let out = escapeHtml(text);
    out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
    out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener" style="color:#3898ff">$1</a>');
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
        html += `
          <div class="code-block">
            <div class="code-block-head">
              <span>${escapeHtml(lang || "code")}</span>
              <button type="button" class="code-copy-btn" data-copy-code="${encoded}">Copy</button>
            </div>
            <pre><code>${escapeHtml(code)}</code></pre>
          </div>
        `;
      } else {
        const lines = chunk.split(/\r?\n/);
        let inUl = false;
        let inOl = false;
        const closeLists = () => {
          if (inUl) { html += "</ul>"; inUl = false; }
          if (inOl) { html += "</ol>"; inOl = false; }
        };
        for (const line of lines) {
          const t = line.trim();
          if (!t) { closeLists(); continue; }
          const ulMatch = t.match(/^[-*•]\s+(.*)$/);
          const olMatch = t.match(/^\d+\.\s+(.*)$/);
          const hMatch = t.match(/^(#{1,3})\s+(.*)$/);
          if (hMatch) {
            closeLists();
            html += `<p><strong>${renderInline(hMatch[2])}</strong></p>`;
          } else if (ulMatch) {
            if (inOl) { html += "</ol>"; inOl = false; }
            if (!inUl) { html += "<ul>"; inUl = true; }
            html += `<li>${renderInline(ulMatch[1])}</li>`;
          } else if (olMatch) {
            if (inUl) { html += "</ul>"; inUl = false; }
            if (!inOl) { html += "<ol>"; inOl = true; }
            html += `<li>${renderInline(olMatch[1])}</li>`;
          } else {
            closeLists();
            html += `<p>${renderInline(t)}</p>`;
          }
        }
        closeLists();
      }
    });
    return html;
  }

  function formatDuration(ms) {
    const sec = Math.max(1, Math.round((ms || 1000) / 1000));
    if (sec < 60) return `${sec}s`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}m ${s}s`;
  }

  // -------------------------------------------------------------------------
  // Render Sidebar & Chat
  // -------------------------------------------------------------------------

  function renderSidebar() {
    const frag = document.createDocumentFragment();
    for (const proj of state.projects) {
      const group = document.createElement("div");
      group.className = "project-group" + (state.collapsedProjects.has(proj.id) ? " is-collapsed" : "");

      const row = document.createElement("button");
      row.type = "button";
      row.className = "project-row";
      row.innerHTML = `
        <svg class="project-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M19.35 10.04A7.49 7.49 0 0 0 12 4C9.11 4 6.6 5.64 5.35 8.04A5.994 5.994 0 0 0 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96z"/>
        </svg>
        <span class="project-name">${escapeHtml(proj.name)}</span>
        <svg class="project-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="6 9 12 15 18 9"/>
        </svg>
      `;
      row.addEventListener("click", () => {
        if (state.collapsedProjects.has(proj.id)) state.collapsedProjects.delete(proj.id);
        else state.collapsedProjects.add(proj.id);
        renderSidebar();
      });
      group.appendChild(row);

      const list = document.createElement("div");
      list.className = "session-list";
      const projSessions = state.sessions.filter((s) => s.projectId === proj.id);

      for (const s of projSessions) {
        const item = document.createElement("div");
        const isRunning = s.status === "running" || Boolean(state.streaming[s.id]);
        item.className =
          "session-item" +
          (s.id === state.activeSessionId ? " is-active" : "") +
          (isRunning ? " is-running" : "");

        item.innerHTML = `
          <span class="session-dot"></span>
          <span class="session-title">${escapeHtml(s.title || "New Chat")}</span>
          <button type="button" class="session-del" title="Sil" aria-label="Sohbeti sil">×</button>
        `;

        item.addEventListener("click", (e) => {
          if (e.target.closest(".session-del")) return;
          haptic();
          loadSession(s.id);
          closeSidebarDrawer();
        });

        item.querySelector(".session-del").addEventListener("click", async (e) => {
          e.stopPropagation();
          await deleteSession(s.id);
        });

        list.appendChild(item);
      }

      group.appendChild(list);
      frag.appendChild(group);
    }

    el.projectTree.innerHTML = "";
    el.projectTree.appendChild(frag);
  }

  function renderChat() {
    const sess = state.activeSession;
    const stream = sess ? state.streaming[sess.id] : null;
    const msgs = sess?.messages || [];

    if (!sess || (msgs.length === 0 && !stream)) {
      el.chatMessages.innerHTML = `
        <div class="empty-state">
          <div class="empty-logo">${ANTIGRAVITY_LOGO_SVG.replace('class="agent-logo"', 'style="width:52px;height:52px"')}</div>
          <h2>Antigravity Termux Remote</h2>
          <p>Termux üzerindeki <code>agy</code> ajanını dokunmatik sohbet veya canlı terminal (PTY) ile yönet.</p>
          <div class="empty-suggestions">
            <button type="button" class="suggestion-pill" data-prompt="Bu projeyi analiz et ve özetle">Projeyi özetle</button>
            <button type="button" class="suggestion-pill" data-prompt="git status ve son değişiklikleri kontrol et">Git durumuna bak</button>
            <button type="button" class="suggestion-pill" data-action="open-terminal">Canlı agy TUI aç</button>
          </div>
        </div>
      `;
      el.chatMessages.querySelectorAll("[data-prompt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          el.promptInput.value = btn.dataset.prompt;
          autoSizePrompt();
          sendPrompt();
        });
      });
      el.chatMessages.querySelectorAll('[data-action="open-terminal"]').forEach((btn) => {
        btn.addEventListener("click", () => setViewMode("terminal"));
      });
      return;
    }

    const frag = document.createDocumentFragment();
    for (const m of msgs) {
      frag.appendChild(createMessageNode(m, false));
    }
    if (stream) {
      frag.appendChild(
        createMessageNode(
          {
            id: stream.assistantId,
            role: "assistant",
            text: stream.text,
            thoughts: stream.thoughts,
            toolCalls: stream.toolCalls,
            workedMs: Date.now() - stream.startedAt,
          },
          true
        )
      );
    }

    el.chatMessages.innerHTML = "";
    el.chatMessages.appendChild(frag);
    scrollChatBottom();
  }

  function createMessageNode(m, isStreaming) {
    const row = document.createElement("div");
    row.className = "msg-row";
    row.dataset.msgId = m.id;

    if (m.role === "user") {
      row.classList.add("msg-user");
      const bubble = document.createElement("div");
      bubble.className = "msg-user-bubble";
      bubble.textContent = m.text;
      row.appendChild(bubble);
      return row;
    }

    row.classList.add("msg-assistant");
    const hasTrace = Boolean((m.thoughts && m.thoughts.trim()) || (m.toolCalls && m.toolCalls.length));
    const workedLabel = isStreaming
      ? `Working for ${formatDuration(m.workedMs)}…`
      : `Worked for ${formatDuration(m.workedMs)}`;

    row.innerHTML = `
      <div class="agent-header">
        ${ANTIGRAVITY_LOGO_SVG}
        <span class="agent-name">Antigravity</span>
      </div>
      <button type="button" class="worked-line ${hasTrace ? "is-clickable" : ""}" data-role="worked">
        <span>${workedLabel}${hasTrace ? " ▾" : ""}</span>
      </button>
      <div class="trace-drawer" data-role="trace" ${hasTrace && isStreaming ? "" : "hidden"}>
        ${renderTraceHtml(m.toolCalls, m.thoughts)}
      </div>
      <div class="agent-body" data-role="body">
        ${m.text ? renderMarkdown(m.text) : (isStreaming ? '<p style="color:#6c6c70">Yanıt bekleniyor…</p>' : "")}
      </div>
      ${
        isStreaming
          ? ""
          : `<div class="agent-actions">
              <button type="button" class="action-icon-btn" data-action="copy" title="Kopyala" aria-label="Kopyala">${COPY_ICON_SVG}</button>
              <button type="button" class="action-icon-btn" data-action="raw" title="Ham metin" aria-label="Ham metin">A|</button>
            </div>`
      }
    `;

    const workedBtn = row.querySelector('[data-role="worked"]');
    const traceEl = row.querySelector('[data-role="trace"]');
    if (hasTrace) {
      workedBtn.addEventListener("click", () => {
        traceEl.hidden = !traceEl.hidden;
      });
    }

    row.querySelectorAll("[data-copy-code]").forEach((btn) => {
      btn.addEventListener("click", () => copyText(decodeURIComponent(btn.dataset.copyCode)));
    });

    const copyBtn = row.querySelector('[data-action="copy"]');
    if (copyBtn) copyBtn.addEventListener("click", () => copyText(m.text || ""));

    const rawBtn = row.querySelector('[data-action="raw"]');
    if (rawBtn) {
      let showingRaw = false;
      rawBtn.addEventListener("click", () => {
        const bodyEl = row.querySelector('[data-role="body"]');
        showingRaw = !showingRaw;
        if (showingRaw) {
          bodyEl.innerHTML = `<pre style="white-space:pre-wrap;font-family:var(--font-mono);font-size:13px;margin:0;color:#d4d4d8">${escapeHtml(m.text || "")}</pre>`;
        } else {
          bodyEl.innerHTML = renderMarkdown(m.text || "");
        }
      });
    }

    return row;
  }

  function renderTraceHtml(toolCalls, thoughts) {
    let html = "";
    if (Array.isArray(toolCalls)) {
      for (const tc of toolCalls) {
        html += `<div class="trace-tool">⚡ ${escapeHtml(tc.name || "tool")}</div>`;
      }
    }
    if (thoughts) {
      html += `<div class="trace-thought">${escapeHtml(thoughts)}</div>`;
    }
    return html;
  }

  function updateStreamingTimerUI(sid) {
    const st = state.streaming[sid];
    if (!st) return;
    const node = el.chatMessages.querySelector(`[data-msg-id="${st.assistantId}"] [data-role="worked"] span`);
    if (node) {
      const hasTrace = Boolean(st.thoughts || st.toolCalls.length);
      node.textContent = `Working for ${formatDuration(Date.now() - st.startedAt)}…${hasTrace ? " ▾" : ""}`;
    }
  }

  function updateStreamingBodyUI(sid) {
    const st = state.streaming[sid];
    if (!st) return;
    const body = el.chatMessages.querySelector(`[data-msg-id="${st.assistantId}"] [data-role="body"]`);
    if (body) {
      body.innerHTML = renderMarkdown(st.text);
      scrollChatBottom();
    }
  }

  function updateStreamingTraceUI(sid) {
    const st = state.streaming[sid];
    if (!st) return;
    const row = el.chatMessages.querySelector(`[data-msg-id="${st.assistantId}"]`);
    if (!row) return;
    const trace = row.querySelector('[data-role="trace"]');
    const worked = row.querySelector('[data-role="worked"]');
    if (trace) {
      trace.innerHTML = renderTraceHtml(st.toolCalls, st.thoughts);
      trace.hidden = false;
    }
    if (worked) worked.classList.add("is-clickable");
  }

  function scrollChatBottom() {
    el.chatMessages.scrollTop = el.chatMessages.scrollHeight;
  }

  // -------------------------------------------------------------------------
  // Chat Actions
  // -------------------------------------------------------------------------

  async function createNewChat() {
    haptic();
    const activeProjId = state.activeSession?.projectId || state.projects[0]?.id || "";
    try {
      const sess = await api("/api/sessions", {
        method: "POST",
        body: JSON.stringify({ projectId: activeProjId, title: "New Chat" }),
      });
      state.sessions.unshift({
        id: sess.id,
        projectId: sess.projectId,
        title: sess.title,
        status: "idle",
        updatedAt: sess.updatedAt,
        messageCount: 0,
      });
      state.activeSessionId = sess.id;
      state.activeSession = sess;
      renderSidebar();
      await loadSession(sess.id);
      closeSidebarDrawer();
      if (state.settings.viewMode === "terminal") setViewMode("chat");
      el.promptInput.focus();
    } catch (_) {
      showToast("Önce Termux köprüsünü başlat");
    }
  }

  async function deleteSession(sid) {
    try {
      await api(`/api/sessions/${encodeURIComponent(sid)}`, { method: "DELETE" });
      state.sessions = state.sessions.filter((s) => s.id !== sid);
      if (state.activeSessionId === sid) {
        state.activeSessionId = state.sessions[0]?.id || null;
        if (state.activeSessionId) await loadSession(state.activeSessionId);
        else { state.activeSession = null; renderChat(); }
      }
      renderSidebar();
    } catch (_) {
      showToast("Silinemedi");
    }
  }

  function isCurrentRunning() {
    return Boolean(state.activeSessionId && state.streaming[state.activeSessionId]);
  }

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
    if (!state.connected) {
      showToast("Termux köprüsü bağlı değil");
      openSettingsDialog();
      return;
    }

    haptic();
    if (!state.activeSessionId) {
      await createNewChat();
    }
    if (!state.activeSessionId) return;

    el.promptInput.value = "";
    autoSizePrompt();
    updateSendButton();

    try {
      await api(`/api/sessions/${encodeURIComponent(state.activeSessionId)}/chat`, {
        method: "POST",
        body: JSON.stringify({ prompt }),
      });
    } catch (err) {
      showToast("Gönderilemedi");
    }
  }

  function autoSizePrompt() {
    el.promptInput.style.height = "auto";
    el.promptInput.style.height = Math.min(el.promptInput.scrollHeight, 150) + "px";
    updateSendButton();
  }

  // -------------------------------------------------------------------------
  // Live Terminal (PTY + xterm.js)
  // -------------------------------------------------------------------------

  function initTerminalWidget() {
    if (state.term) return;
    const TermCtor = typeof window.Terminal === "function" ? window.Terminal : window.Terminal?.Terminal;
    const FitCtor = typeof window.FitAddon === "function" ? window.FitAddon : window.FitAddon?.FitAddon;
    state.term = new TermCtor({
      cursorBlink: true,
      fontSize: state.settings.termFontSize || 14,
      fontFamily: '"JetBrains Mono", "Fira Code", ui-monospace, monospace',
      theme: {
        background: "#000000",
        foreground: "#f5f5f7",
        cursor: "#0a84ff",
        selectionBackground: "rgba(10, 132, 255, 0.35)",
      },
      scrollback: 3000,
    });
    if (FitCtor) {
      state.fitAddon = new FitCtor();
      state.term.loadAddon(state.fitAddon);
    }
    state.term.open(el.termContainer);
    fitTerminal();

    state.term.onData((data) => {
      if (state.termWs && state.termWs.readyState === WebSocket.OPEN) {
        state.termWs.send(JSON.stringify({ type: "input", data }));
      }
    });

    window.addEventListener("resize", () => fitTerminal());
  }

  function fitTerminal() {
    if (!state.term) return;
    try { state.fitAddon?.fit?.(); } catch (_) {}
    if (state.termWs && state.termWs.readyState === WebSocket.OPEN) {
      state.termWs.send(
        JSON.stringify({ type: "resize", cols: state.term.cols || 90, rows: state.term.rows || 28 })
      );
    }
  }

  function ensureTerminalConnected(forceRestart = false) {
    initTerminalWidget();
    if (state.termWs && state.termWs.readyState === WebSocket.OPEN && !forceRestart) {
      fitTerminal();
      return;
    }
    if (state.termWs) {
      try { state.termWs.close(); } catch (_) {}
      state.termWs = null;
    }
    const projId = state.activeSession?.projectId || state.projects[0]?.id || "";
    const cols = state.term?.cols || 90;
    const rows = state.term?.rows || 28;
    const params = new URLSearchParams({
      id: `term-${projId || "main"}`,
      projectId: projId,
      mode: state.settings.termMode || "agy",
      cols: String(cols),
      rows: String(rows),
      restart: forceRestart ? "1" : "0",
    });
    if (state.settings.token) params.set("token", state.settings.token);

    if (forceRestart && state.term?.clear) state.term.clear();
    const ws = new WebSocket(`${wsBase()}/ws/terminal?${params.toString()}`);
    state.termWs = ws;

    ws.onopen = () => {
      state.termConnected = true;
      setTimeout(fitTerminal, 120);
    };

    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (_) { return; }
      if (msg.type === "output" && msg.data) {
        state.term.write(msg.data);
      } else if (msg.type === "exit") {
        state.term.write(`\r\n\x1b[90m[Oturum kapandı (kod ${msg.code}) — ↻ ile yeniden başlat]\x1b[0m\r\n`);
      }
    };

    ws.onclose = () => {
      state.termConnected = false;
    };
  }

  function sendTerminalKey(rawSeq) {
    haptic();
    const decoded = rawSeq
      .replace(/\\x1b/g, "\x1b")
      .replace(/\\x03/g, "\x03")
      .replace(/\\x04/g, "\x04")
      .replace(/\\t/g, "\t")
      .replace(/\\r/g, "\r");
    if (state.termWs && state.termWs.readyState === WebSocket.OPEN) {
      state.termWs.send(JSON.stringify({ type: "input", data: decoded }));
    }
    state.term?.focus?.();
  }

  // -------------------------------------------------------------------------
  // View Mode, Drawer, Settings & Project Modals
  // -------------------------------------------------------------------------

  function setViewMode(mode) {
    if (mode === "split" && window.innerWidth < 960) mode = "chat";
    state.settings.viewMode = mode;
    saveSettings();
    el.app.classList.remove("view-chat", "view-terminal", "view-split");
    el.app.classList.add(`view-${mode}`);

    document.querySelectorAll(".mode-pill-btn").forEach((b) => {
      const active = b.dataset.view === mode;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-selected", String(active));
    });

    if (mode === "terminal" || mode === "split") {
      ensureTerminalConnected(false);
      setTimeout(fitTerminal, 80);
    }
    closeSidebarDrawer();
  }

  function openSidebarDrawer() {
    if (window.innerWidth >= 860) {
      el.app.classList.toggle("sidebar-collapsed");
      setTimeout(fitTerminal, 120);
      return;
    }
    el.app.classList.add("sidebar-open");
    el.backdrop.hidden = false;
  }

  function closeSidebarDrawer() {
    el.app.classList.remove("sidebar-open");
    el.backdrop.hidden = true;
  }

  function updateSettingsStatusUI(online) {
    const dot = document.getElementById("settings-bridge-dot");
    const lbl = document.getElementById("settings-bridge-label");
    const sub = document.getElementById("settings-bridge-sub");
    if (!dot) return;
    dot.className = "status-dot " + (online ? "is-online" : "is-offline");
    lbl.textContent = online ? "Termux Köprüsü Bağlı" : "Bağlantı Kurulamadı";
    sub.textContent = apiBase();
  }

  function openSettingsDialog() {
    document.getElementById("cfg-bridge-url").value = state.settings.bridgeUrl;
    document.getElementById("cfg-bridge-token").value = state.settings.token || "";
    document.getElementById("cfg-agy-bin").value = state.config.agyBin || "agy";
    document.getElementById("cfg-model").value = state.config.model || "";
    document.getElementById("cfg-effort").value = state.config.effort || "medium";
    document.getElementById("cfg-mode").value = state.config.mode || "accept-edits";
    document.getElementById("cfg-skip-perms").checked = Boolean(state.config.skipPermissions);
    updateSettingsStatusUI(state.connected);
    el.settingsDialog.showModal();
  }

  async function browseDir(path) {
    const listEl = document.getElementById("dir-browser-list");
    listEl.innerHTML = '<div style="color:#8e8e93;font-size:13px">Yükleniyor…</div>';
    try {
      const res = await api(`/api/fs/list?path=${encodeURIComponent(path)}`);
      document.getElementById("proj-path-input").value = res.path;
      listEl.innerHTML = "";
      if (res.parent) {
        const up = document.createElement("button");
        up.type = "button";
        up.className = "dir-item";
        up.textContent = "⬆ .. (Üst klasör)";
        up.addEventListener("click", () => browseDir(res.parent));
        listEl.appendChild(up);
      }
      for (const d of res.dirs || []) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "dir-item";
        b.textContent = `📁 ${d.name}`;
        b.addEventListener("click", () => browseDir(d.path));
        listEl.appendChild(b);
      }
      if ((res.dirs || []).length === 0) {
        listEl.innerHTML += '<div style="color:#6c6c70;font-size:12.5px;padding:6px">Alt klasör yok</div>';
      }
    } catch (err) {
      listEl.innerHTML = `<div style="color:#ff6961;font-size:12.5px">${escapeHtml(err.message)}</div>`;
    }
  }

  // Native Voice Input Hook (called back from Android MainActivity.kt)
  window.__onAndroidVoiceResult = (transcript) => {
    if (!transcript) return;
    const cur = el.promptInput.value;
    el.promptInput.value = cur ? `${cur} ${transcript}` : transcript;
    autoSizePrompt();
    el.promptInput.focus();
  };

  function startVoice() {
    haptic();
    if (nativeBridge()?.startVoiceInput) {
      nativeBridge().startVoiceInput();
      return;
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      showToast("Sesli giriş desteklenmiyor");
      return;
    }
    const rec = new SR();
    rec.lang = "tr-TR";
    rec.onresult = (e) => {
      const txt = e.results?.[0]?.[0]?.transcript || "";
      window.__onAndroidVoiceResult(txt);
    };
    rec.start();
    showToast("Dinleniyor…");
  }

  function triggerStartTermuxBridge() {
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

  document.getElementById("btn-sidebar-open").addEventListener("click", openSidebarDrawer);
  document.getElementById("btn-sidebar-close").addEventListener("click", closeSidebarDrawer);
  el.backdrop.addEventListener("click", closeSidebarDrawer);

  document.getElementById("btn-new-chat").addEventListener("click", createNewChat);
  document.getElementById("btn-open-settings").addEventListener("click", openSettingsDialog);
  document.getElementById("btn-close-settings").addEventListener("click", () => el.settingsDialog.close());
  document.getElementById("btn-cancel-settings").addEventListener("click", () => el.settingsDialog.close());

  document.getElementById("btn-termux-start").addEventListener("click", triggerStartTermuxBridge);
  document.getElementById("btn-termux-stop").addEventListener("click", () => {
    haptic();
    nativeBridge()?.stopTermuxBridge?.();
    showToast("Durdurma komutu gönderildi");
  });
  document.getElementById("btn-termux-open").addEventListener("click", () => {
    haptic();
    nativeBridge()?.openTermux?.();
  });

  el.statusPill.addEventListener("click", () => {
    if (!state.connected) triggerStartTermuxBridge();
    else syncAll();
  });

  document.getElementById("btn-quick-toggle-view").addEventListener("click", () => {
    haptic();
    setViewMode(state.settings.viewMode === "terminal" ? "chat" : "terminal");
  });

  document.querySelectorAll(".mode-pill-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      haptic();
      setViewMode(btn.dataset.view);
    });
  });

  // Composer events
  el.promptInput.addEventListener("input", autoSizePrompt);
  el.promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && window.innerWidth >= 768) {
      e.preventDefault();
      sendPrompt();
    }
  });
  el.btnSend.addEventListener("click", sendPrompt);
  el.btnMic.addEventListener("click", startVoice);

  el.btnPlus.addEventListener("click", (e) => {
    e.stopPropagation();
    haptic();
    el.quickMenu.hidden = !el.quickMenu.hidden;
    el.quickMenu.querySelectorAll(".mode-opt").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.mode === state.config.mode);
    });
  });

  document.addEventListener("click", (e) => {
    if (!el.quickMenu.hidden && !e.target.closest("#quick-menu") && !e.target.closest("#btn-plus")) {
      el.quickMenu.hidden = true;
    }
  });

  el.quickMenu.querySelectorAll("[data-insert]").forEach((btn) => {
    btn.addEventListener("click", () => {
      el.promptInput.value = btn.dataset.insert + el.promptInput.value;
      el.quickMenu.hidden = true;
      autoSizePrompt();
      el.promptInput.focus();
    });
  });

  el.quickMenu.querySelectorAll("[data-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      el.quickMenu.hidden = true;
      if (btn.dataset.action === "open-terminal") setViewMode("terminal");
      if (btn.dataset.action === "start-bridge") triggerStartTermuxBridge();
    });
  });

  el.quickMenu.querySelectorAll(".mode-opt").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.config.mode = btn.dataset.mode;
      el.quickMenu.hidden = true;
      try {
        await api("/api/config", { method: "POST", body: JSON.stringify({ mode: btn.dataset.mode }) });
        showToast(`Mod: ${btn.textContent}`);
      } catch (_) {}
    });
  });

  // Settings Save
  document.getElementById("settings-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    state.settings.bridgeUrl = document.getElementById("cfg-bridge-url").value.trim() || "http://127.0.0.1:8787";
    state.settings.token = document.getElementById("cfg-bridge-token").value.trim();
    saveSettings();

    const newCfg = {
      agyBin: document.getElementById("cfg-agy-bin").value.trim() || "agy",
      model: document.getElementById("cfg-model").value.trim(),
      effort: document.getElementById("cfg-effort").value,
      mode: document.getElementById("cfg-mode").value,
      skipPermissions: document.getElementById("cfg-skip-perms").checked,
    };

    try {
      state.config = await api("/api/config", { method: "POST", body: JSON.stringify(newCfg) });
    } catch (_) {}

    el.settingsDialog.close();
    if (state.chatWs) { try { state.chatWs.close(); } catch (_) {} }
    await syncAll();
    showToast("Ayarlar kaydedildi");
  });

  // Add Project Dialog
  document.getElementById("btn-add-project").addEventListener("click", () => {
    document.getElementById("proj-path-input").value = state.bridgeHome;
    document.getElementById("proj-name-input").value = "";
    el.projectDialog.showModal();
    browseDir(state.bridgeHome);
  });
  document.getElementById("btn-close-project").addEventListener("click", () => el.projectDialog.close());
  document.getElementById("btn-cancel-project").addEventListener("click", () => el.projectDialog.close());
  document.getElementById("btn-browse-dir").addEventListener("click", () => {
    browseDir(document.getElementById("proj-path-input").value.trim() || state.bridgeHome);
  });
  document.getElementById("project-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const p = document.getElementById("proj-path-input").value.trim();
    const n = document.getElementById("proj-name-input").value.trim();
    if (!p) return;
    try {
      const proj = await api("/api/projects", { method: "POST", body: JSON.stringify({ path: p, name: n || undefined }) });
      if (!state.projects.some((x) => x.id === proj.id)) state.projects.push(proj);
      const sess = await api("/api/sessions", { method: "POST", body: JSON.stringify({ projectId: proj.id, title: "New Chat" }) });
      state.sessions.unshift({
        id: sess.id, projectId: sess.projectId, title: sess.title, status: "idle", updatedAt: sess.updatedAt, messageCount: 0,
      });
      el.projectDialog.close();
      await loadSession(sess.id);
      showToast("Proje eklendi");
    } catch (err) {
      showToast("Proje eklenemedi");
    }
  });

  // Terminal toolbar
  document.querySelectorAll(".term-mode-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      haptic();
      document.querySelectorAll(".term-mode-chip").forEach((c) => c.classList.remove("is-active"));
      chip.classList.add("is-active");
      state.settings.termMode = chip.dataset.termMode;
      saveSettings();
      ensureTerminalConnected(true);
    });
  });

  document.getElementById("btn-term-restart").addEventListener("click", () => {
    haptic();
    ensureTerminalConnected(true);
    showToast("Terminal yeniden başlatıldı");
  });

  document.getElementById("btn-term-font-down").addEventListener("click", () => {
    state.settings.termFontSize = Math.max(10, (state.settings.termFontSize || 14) - 1);
    saveSettings();
    if (state.term?.options) state.term.options.fontSize = state.settings.termFontSize;
    fitTerminal();
  });

  document.getElementById("btn-term-font-up").addEventListener("click", () => {
    state.settings.termFontSize = Math.min(24, (state.settings.termFontSize || 14) + 1);
    saveSettings();
    if (state.term?.options) state.term.options.fontSize = state.settings.termFontSize;
    fitTerminal();
  });

  document.querySelectorAll(".tkey").forEach((btn) => {
    btn.addEventListener("click", () => sendTerminalKey(btn.dataset.seq));
  });

  // Boot
  setViewMode(state.settings.viewMode || "chat");
  syncAll();
})();
