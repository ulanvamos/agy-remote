(() => {
  "use strict";

  const STORAGE_KEY = "agy_remote_settings_v3";
  const DEFAULT_SETTINGS = {
    bridgeUrl: "http://127.0.0.1:8787",
    token: "",
    termMode: "agy",
    termFontSize: 13,
    auxTab: "terminal",
    auxOpen: false,
    auxWidth: 420,
    keepAwake: false,
  };

  const MODE_LABELS = {
    auto: "Auto",
    "accept-edits": "Accept Edits",
    plan: "Plan",
    yolo: "YOLO",
  };

  const EFFORT_LABELS = { "": "", low: "Low", medium: "Medium", high: "High" };

  const SLASH_COMMANDS = [
    { cmd: "/plan ", desc: "Önce adım adım plan hazırla" },
    { cmd: "/compact", desc: "Bağlamı özetleyip sadeleştir" },
    { cmd: "/help", desc: "CLI yardım komutları" },
    { cmd: "/model ", desc: "Model bilgisini göster / değiştir" },
    { cmd: "/clear", desc: "Mevcut sohbeti temizle" },
    { cmd: "/review ", desc: "Kod değişikliklerini incele" },
    { cmd: "/test ", desc: "Proje testlerini çalıştır" },
  ];

  const COPY_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
  const RETRY_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>`;
  const CODE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`;
  const SHARE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>`;
  const TERM_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>`;

  const state = {
    settings: loadSettings(),
    connected: false,
    bridgeVersion: "",
    bridgeHome: "/data/data/com.termux/files/home",
    config: { agyBin: "agy", model: "", effort: "high", mode: "auto", skipPermissions: false, extraFlags: "" },
    models: [],
    projects: [],
    sessions: [],
    automations: [],
    workspaceFilesCache: [],
    attachments: [], // { path, name, previewUrl }
    activeProjectId: null,
    activeSessionId: null,
    activeSession: null,
    searchQuery: "",
    showAllSessions: false,
    streaming: {},
    chatWs: null,
    reconnectTimer: null,
    autoBootAttempted: false,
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
    branchTag: document.getElementById("sidebar-branch-tag"),
    sidebarConnDot: document.getElementById("sidebar-conn-dot"),
    topbarTitle: document.getElementById("topbar-session-title"),
    statusPill: document.getElementById("status-pill"),
    statusSpinner: document.getElementById("status-spinner"),
    statusText: document.getElementById("status-pill-text"),
    minimap: document.getElementById("turn-minimap"),
    chatMessages: document.getElementById("chat-messages"),
    scrollBottomBtn: document.getElementById("btn-scroll-bottom"),
    promptInput: document.getElementById("prompt-input"),
    attachmentsBar: document.getElementById("composer-attachments"),
    hiddenFileInput: document.getElementById("hidden-file-input"),
    btnSend: document.getElementById("btn-send"),
    sendArrow: document.getElementById("send-icon-arrow"),
    sendStop: document.getElementById("send-icon-stop"),
    composerModelLabel: document.getElementById("composer-model-label"),
    composerEffortBadge: document.getElementById("composer-effort-badge"),
    composerModeLabel: document.getElementById("composer-mode-label"),
    autoPopover: document.getElementById("autocomplete-popover"),
    plusPopover: document.getElementById("plus-popover"),
    modelPopover: document.getElementById("model-popover"),
    modePopover: document.getElementById("mode-popover"),
    morePopover: document.getElementById("more-popover"),
    modelList: document.getElementById("model-list"),
    auxPane: document.getElementById("aux-pane"),
    auxResizer: document.getElementById("aux-resizer"),
    termContainer: document.getElementById("terminal-container"),
    changesBadge: document.getElementById("aux-changes-badge"),
    changesSummary: document.getElementById("changes-summary-text"),
    gitCommitBar: document.getElementById("git-commit-bar"),
    gitCommitMsg: document.getElementById("git-commit-msg"),
    changesList: document.getElementById("changes-file-list"),
    diffViewer: document.getElementById("diff-viewer"),
    filesPathLabel: document.getElementById("files-current-path"),
    filesList: document.getElementById("workspace-files-list"),
    filePreviewBox: document.getElementById("file-preview-box"),
    filePreviewName: document.getElementById("file-preview-name"),
    filePreviewCode: document.getElementById("file-preview-code"),
    pluginsContent: document.getElementById("plugins-content"),
    toast: document.getElementById("toast"),
    renameDialog: document.getElementById("rename-dialog"),
    settingsDialog: document.getElementById("settings-dialog"),
    projectDialog: document.getElementById("project-dialog"),
    automationsDialog: document.getElementById("automations-dialog"),
    wizardDialog: document.getElementById("wizard-dialog"),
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
    toastTimer = setTimeout(() => el.toast.classList.remove("is-visible"), 2000);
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

  function shareText(title, text) {
    haptic();
    if (nativeBridge()?.shareText) {
      nativeBridge().shareText(title, text);
    } else {
      copyText(text);
    }
  }

  function apiBase() { return (state.settings.bridgeUrl || "http://127.0.0.1:8787").replace(/\/+$/, ""); }
  function wsBase() { return apiBase().replace(/^http:/i, "ws:").replace(/^https:/i, "wss:"); }

  async function api(path, opts = {}) {
    const headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
    if (state.settings.token) headers["Authorization"] = `Bearer ${state.settings.token}`;
    const resp = await fetch(apiBase() + path, { ...opts, headers });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => resp.statusText);
      throw new Error(txt || `HTTP ${resp.status}`);
    }
    return resp.json();
  }

  function setConnUI(online, label, isErr = false) {
    el.sidebarConnDot.className = "conn-dot " + (online ? "is-online" : "is-offline");
    const sDot = document.getElementById("settings-bridge-dot");
    const sLbl = document.getElementById("settings-bridge-label");
    const sSub = document.getElementById("settings-bridge-sub");
    if (sDot) {
      sDot.className = "conn-dot " + (online ? "is-online" : "is-offline");
      sLbl.textContent = online
        ? `Termux Köprüsü Bağlı${state.bridgeVersion ? ` (v${state.bridgeVersion})` : ""}`
        : "Arka Plan Köprüsü Bekleniyor";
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
    updateTermuxPermissionBanner();
  }

  function updateTermuxPermissionBanner() {
    const banner = document.getElementById("termux-perm-banner");
    if (!banner || !nativeBridge()?.getTermuxPermissionStatus) return;
    try {
      const st = JSON.parse(nativeBridge().getTermuxPermissionStatus());
      if (!st.termuxInstalled) {
        banner.hidden = false;
        banner.innerHTML = "<span>Termux yüklü değil</span>";
      } else if (!st.runCommandGranted) {
        banner.hidden = false;
        banner.innerHTML = `<span>Otomatik arka plan başlatma için Termux izni gerekli</span><button type="button" class="mini-apply-btn" id="btn-req-termux-perm">İzin Ver</button>`;
        banner.querySelector("#btn-req-termux-perm").addEventListener("click", () => {
          nativeBridge().requestTermuxPermission();
        });
      } else {
        banner.hidden = true;
      }
    } catch (_) {}
  }

  function closeAllPopovers() {
    el.plusPopover.hidden = true;
    el.modelPopover.hidden = true;
    el.modePopover.hidden = true;
    el.morePopover.hidden = true;
    el.autoPopover.hidden = true;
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

  // Called by MainActivity.kt as soon as silent background Termux boot finishes
  window.__onAndroidBridgeReady = () => {
    syncAll();
    if (el.wizardDialog.open) refreshWizardState();
  };

  window.__onAndroidAppResume = () => {
    if (!state.connected || el.wizardDialog.open) {
      syncAll();
      if (el.wizardDialog.open) refreshWizardState();
    }
  };

  // -------------------------------------------------------------------------
  // Interactive 4-Step Termux Setup Wizard
  // -------------------------------------------------------------------------

  const BOOTSTRAP_UNLOCK_CMD =
    'mkdir -p ~/.termux ~/agy-remote/termux-bridge && echo "allow-external-apps = true" >> ~/.termux/termux.properties && termux-reload-settings && curl -fsSL https://raw.githubusercontent.com/ulanvamos/agy-remote/main/termux-bridge/agy_bridge.py -o ~/agy-remote/termux-bridge/agy_bridge.py && curl -fsSL https://raw.githubusercontent.com/ulanvamos/agy-remote/main/termux-bridge/install.sh -o ~/agy-remote/termux-bridge/install.sh && bash ~/agy-remote/termux-bridge/install.sh && (command -v agy >/dev/null 2>&1 || [ -x "$HOME/.local/bin/agy" ] || (curl -fsSL https://antigravity.google/cli/install.sh | bash)) && agy-bridge restart';

  let wizardDismissed = false;
  let wizardPollTimer = null;

  async function refreshWizardState() {
    let termuxInstalled = true;
    let permGranted = true;
    if (nativeBridge()?.getTermuxPermissionStatus) {
      try {
        const st = JSON.parse(nativeBridge().getTermuxPermissionStatus());
        termuxInstalled = Boolean(st.termuxInstalled);
        permGranted = Boolean(st.runCommandGranted);
      } catch (_) {}
    }

    let bridgeUp = false;
    let agyFound = false;
    try {
      const h = await api("/api/health");
      bridgeUp = Boolean(h.ok);
      agyFound = Boolean(h.agyFound);
    } catch (_) {}

    const setStep = (id, badgeId, num, done, active) => {
      const box = document.getElementById(id);
      const badge = document.getElementById(badgeId);
      box.classList.toggle("is-done", done);
      box.classList.toggle("is-active", !done && active);
      badge.textContent = done ? "✓" : String(num);
    };

    // Step 1: Termux
    setStep("wiz-step-termux", "wiz-badge-termux", 1, termuxInstalled, !termuxInstalled);
    document.getElementById("wiz-desc-termux").textContent = termuxInstalled
      ? "Termux kurulu ve hazır."
      : "Termux bulunamadı. Resmi GitHub APK sürümünü indirip kur (Play Store sürümü eskidir).";
    document.getElementById("btn-wiz-download-termux").hidden = termuxInstalled;

    // Step 2: Permission
    setStep("wiz-step-perm", "wiz-badge-perm", 2, termuxInstalled && permGranted, termuxInstalled && !permGranted);
    document.getElementById("wiz-desc-perm").textContent = permGranted
      ? "Arka plan çalıştırma izni verildi."
      : "Termux'u hiç açmadan arka planda çalıştırabilmek için izin ver.";
    document.getElementById("btn-wiz-req-perm").hidden = !termuxInstalled || permGranted;

    // Step 3: Bridge
    const canInstallBridge = termuxInstalled && permGranted;
    setStep("wiz-step-bridge", "wiz-badge-bridge", 3, bridgeUp, canInstallBridge && !bridgeUp);
    document.getElementById("wiz-desc-bridge").textContent = bridgeUp
      ? "agy-bridge arka planda aktif ve bağlı!"
      : "Tek dokunuşla Python + agy-bridge arka planda otomatik kurulup başlatılır.";
    const btnAuto = document.getElementById("btn-wiz-auto-install");
    btnAuto.hidden = bridgeUp;
    btnAuto.disabled = !canInstallBridge;
    if (bridgeUp) document.getElementById("wiz-unlock-box").hidden = true;

    // Step 4: agy CLI
    setStep("wiz-step-agy", "wiz-badge-agy", 4, bridgeUp && agyFound, bridgeUp && !agyFound);
    document.getElementById("wiz-desc-agy").textContent = !bridgeUp
      ? "Köprü bağlandığında otomatik kontrol edilir."
      : agyFound
        ? "Antigravity CLI (agy) kurulu! Henüz giriş yapmadıysan 'Giriş Yap' ile uygulama içi terminalden oturum açabilirsin."
        : "agy henüz kurulu değil — tek dokunuşla resmi Android sürümünü otomatik indirip kuralım.";
    document.getElementById("btn-wiz-install-agy").hidden = !(bridgeUp && !agyFound);
    document.getElementById("btn-wiz-open-term").hidden = !bridgeUp;

    const allReady = bridgeUp && agyFound;
    document.getElementById("btn-wiz-done").hidden = !bridgeUp;
    if (allReady && el.wizardDialog.open) {
      clearInterval(wizardPollTimer);
    }
  }

  function openWizard() {
    if (!el.wizardDialog.open) el.wizardDialog.showModal();
    refreshWizardState();
  }

  // -------------------------------------------------------------------------
  // Sync & WebSocket
  // -------------------------------------------------------------------------

  async function syncAll() {
    setConnUI(false, "Bağlanıyor…", false);
    try {
      const health = await api("/api/health");
      state.connected = true;
      state.bridgeVersion = health.version || "";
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
      preloadWorkspaceFiles();
    } catch (_) {
      state.connected = false;
      // Silently try auto-starting Termux in background once on startup
      if (!state.autoBootAttempted && nativeBridge()?.startTermuxBridge && apiBase().includes("127.0.0.1")) {
        state.autoBootAttempted = true;
        setConnUI(false, "Termux arka planda başlatılıyor…", false);
        setTimeout(() => {
          if (!state.connected && !wizardDismissed && nativeBridge()) {
            openWizard();
          }
        }, 3200);
      } else {
        setConnUI(false, "Termux Başlat", true);
        if (!wizardDismissed && nativeBridge() && apiBase().includes("127.0.0.1")) {
          try {
            const st = JSON.parse(nativeBridge().getTermuxPermissionStatus());
            if (!st.termuxInstalled || !st.runCommandGranted) openWizard();
          } catch (_) {}
        }
      }
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = setTimeout(() => { if (!state.connected) syncAll(); }, 3000);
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
      setConnUI(false, "Yeniden bağlanıyor…", false);
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = setTimeout(() => { if (!state.connected) syncAll(); }, 3000);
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
  // Model, Effort & Mode Picker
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
  // Sidebar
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
      preloadWorkspaceFiles();
    } catch (_) {
      showToast("Sohbet yüklenemedi");
    }
  }

  // -------------------------------------------------------------------------
  // Rich Markdown Renderer (Tables, Blockquotes, Checklists, Headings, Code)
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
        let inUl = false, inOl = false, i = 0;
        const closeLists = () => {
          if (inUl) { html += "</ul>"; inUl = false; }
          if (inOl) { html += "</ol>"; inOl = false; }
        };

        while (i < lines.length) {
          const t = lines[i].trim();
          if (!t) { closeLists(); i++; continue; }

          // Markdown table detection
          if (t.startsWith("|") && t.endsWith("|") && i + 1 < lines.length && /^\|[\s:|-]+\|$/.test(lines[i + 1].trim())) {
            closeLists();
            const headers = t.slice(1, -1).split("|").map((c) => c.trim());
            i += 2;
            const rows = [];
            while (i < lines.length && lines[i].trim().startsWith("|")) {
              rows.push(lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
              i++;
            }
            html += `<div class="md-table-wrap"><table class="md-table"><thead><tr>${headers.map((h) => `<th>${renderInline(h)}</th>`).join("")}</tr></thead><tbody>`;
            for (const r of rows) {
              html += `<tr>${r.map((c) => `<td>${renderInline(c)}</td>`).join("")}</tr>`;
            }
            html += `</tbody></table></div>`;
            continue;
          }

          if (/^---+$|^\*\*\*+$/.test(t)) { closeLists(); html += "<hr>"; i++; continue; }
          if (t.startsWith("> ")) {
            closeLists();
            const quoteLines = [];
            while (i < lines.length && lines[i].trim().startsWith("> ")) {
              quoteLines.push(lines[i].trim().slice(2));
              i++;
            }
            html += `<blockquote>${quoteLines.map(renderInline).join("<br>")}</blockquote>`;
            continue;
          }

          const h = t.match(/^(#{1,3})\s+(.*)$/);
          const chk = t.match(/^[-*]\s+\[([ xX])\]\s+(.*)$/);
          const ul = t.match(/^[-*•]\s+(.*)$/);
          const ol = t.match(/^\d+\.\s+(.*)$/);

          if (h) {
            closeLists();
            const lvl = h[1].length;
            html += `<h${lvl}>${renderInline(h[2])}</h${lvl}>`;
          } else if (chk) {
            if (inOl) { html += "</ol>"; inOl = false; }
            if (!inUl) { html += "<ul>"; inUl = true; }
            const done = chk[1].toLowerCase() === "x";
            html += `<li class="md-check"><span class="md-check-box ${done ? "is-done" : ""}">${done ? "✓" : ""}</span><span>${renderInline(chk[2])}</span></li>`;
          } else if (ul) {
            if (inOl) { html += "</ol>"; inOl = false; }
            if (!inUl) { html += "<ul>"; inUl = true; }
            html += `<li>${renderInline(ul[1])}</li>`;
          } else if (ol) {
            if (inUl) { html += "</ul>"; inUl = false; }
            if (!inOl) { html += "<ol>"; inOl = true; }
            html += `<li>${renderInline(ol[1])}</li>`;
          } else {
            closeLists();
            html += `<p>${renderInline(t)}</p>`;
          }
          i++;
        }
        closeLists();
      }
    });
    return html;
  }

  // -------------------------------------------------------------------------
  // Chat Render & Minimap Dots
  // -------------------------------------------------------------------------

  function renderMinimap(msgs) {
    if (!msgs || msgs.length < 2) {
      el.minimap.innerHTML = "";
      return;
    }
    el.minimap.innerHTML = "";
    const userMsgs = msgs.filter((m) => m.role === "user");
    userMsgs.forEach((m, idx) => {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = "minimap-dot" + (idx === userMsgs.length - 1 ? " is-active" : "");
      dot.title = (m.text || "").slice(0, 40);
      dot.addEventListener("click", () => {
        const target = el.chatMessages.querySelector(`[data-msg-id="${m.id}"]`);
        target?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      el.minimap.appendChild(dot);
    });
  }

  function renderChat() {
    const sess = state.activeSession;
    const stream = sess ? state.streaming[sess.id] : null;
    const msgs = sess?.messages || [];
    renderMinimap(msgs);

    if (!sess || (msgs.length === 0 && !stream)) {
      el.chatMessages.innerHTML = `
        <div class="empty-state">
          <div class="empty-mark">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M5 19L12 4l7 15"/><path d="M8.5 14h7"/>
            </svg>
          </div>
          <h2>Ne üzerinde çalışalım?</h2>
          <p>Modelini alttan seç, <code>/</code> komut veya <code>@</code> dosya ekle, ya da sağ üstten canlı Termux terminalini aç.</p>
          <div class="suggestion-row">
            <button type="button" class="suggestion-chip" data-prompt="Bu projeyi analiz et ve yapısını özetle">Projeyi analiz et</button>
            <button type="button" class="suggestion-chip" data-prompt="git status ve son değişiklikleri özetle">Git durumuna bak</button>
            <button type="button" class="suggestion-chip" data-open-aux="terminal">Canlı Terminal (PTY)</button>
            <button type="button" class="suggestion-chip" data-open-aux="changes">Değişiklikleri İncele</button>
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
    for (let i = 0; i < msgs.length; i++) {
      frag.appendChild(createMessageNode(msgs[i], false, i === msgs.length - 1));
    }
    if (stream) {
      frag.appendChild(createMessageNode({
        id: stream.assistantId,
        role: "assistant",
        text: stream.text,
        thoughts: stream.thoughts,
        toolCalls: stream.toolCalls,
        workedMs: Date.now() - stream.startedAt,
        createdAt: stream.startedAt,
      }, true, true));
    }
    el.chatMessages.innerHTML = "";
    el.chatMessages.appendChild(frag);
    el.chatMessages.scrollTop = el.chatMessages.scrollHeight;
    el.scrollBottomBtn.hidden = true;
  }

  function createMessageNode(m, isStreaming, isLast) {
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
        <button type="button" class="msg-footer-btn" data-resend-user title="Düzenle / Tekrar gönder">${RETRY_SVG}</button>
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

    // Pure Antigravity 2.0 Assistant Reply (NO "Antigravity" header!)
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

    const modelBadge = m.modelUsed ? `<span class="model-used-tag">${escapeHtml(prettifyModel(m.modelUsed))}</span>` : "";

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
               <button type="button" class="msg-footer-btn" data-action="share" title="Paylaş">${SHARE_SVG}</button>
               ${isLast ? `<button type="button" class="msg-footer-btn" data-action="retry" title="Yeniden üret">${RETRY_SVG}</button>` : ""}
               <span>${formatRelTime(m.createdAt)}</span>
               ${modelBadge}
             </div>`
      }
    `;

    const workedBtn = row.querySelector('[data-role="worked"]');
    const traceEl = row.querySelector('[data-role="trace"]');
    if (hasTrace) workedBtn.addEventListener("click", () => { traceEl.hidden = !traceEl.hidden; });

    row.querySelectorAll("[data-copy-code]").forEach((b) => {
      b.addEventListener("click", () => copyText(decodeURIComponent(b.dataset.copyCode)));
    });
    row.querySelectorAll("[data-run-code]").forEach((b) => {
      b.addEventListener("click", () => {
        const cmd = decodeURIComponent(b.dataset.runCode).trim();
        openAuxPane("terminal");
        setTimeout(() => sendTerminalKey(cmd + "\r"), 350);
        showToast("Terminalde çalıştırıldı");
      });
    });

    const revBtn = row.querySelector("[data-open-review]");
    if (revBtn) revBtn.addEventListener("click", () => openAuxPane("changes"));

    row.querySelector('[data-action="copy"]')?.addEventListener("click", () => copyText(m.text || ""));
    row.querySelector('[data-action="share"]')?.addEventListener("click", () => shareText(state.activeSession?.title || "Antigravity", m.text || ""));
    row.querySelector('[data-action="retry"]')?.addEventListener("click", () => {
      const msgs = state.activeSession?.messages || [];
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (msgs[i].role === "user") {
          el.promptInput.value = msgs[i].text;
          autoSizePrompt();
          sendPrompt();
          break;
        }
      }
    });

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
  // Attachments, Slash & @File Autocomplete
  // -------------------------------------------------------------------------

  function renderAttachments() {
    if (state.attachments.length === 0) {
      el.attachmentsBar.hidden = true;
      el.attachmentsBar.innerHTML = "";
      return;
    }
    el.attachmentsBar.hidden = false;
    el.attachmentsBar.innerHTML = "";
    state.attachments.forEach((att, idx) => {
      const chip = document.createElement("div");
      chip.className = "attach-chip";
      chip.innerHTML = `
        ${att.previewUrl ? `<img src="${att.previewUrl}" alt="">` : "<span>📎</span>"}
        <span class="mono">${escapeHtml(att.name)}</span>
        <button type="button" aria-label="Kaldır">×</button>
      `;
      chip.querySelector("button").addEventListener("click", () => {
        state.attachments.splice(idx, 1);
        renderAttachments();
        updateSendButton();
      });
      el.attachmentsBar.appendChild(chip);
    });
  }

  async function handleFileUpload(file) {
    if (!file) return;
    if (!state.connected) { showToast("Önce köprüye bağlan"); return; }
    showToast("Yükleniyor…");
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = String(reader.result || "");
        const res = await api("/api/uploads", {
          method: "POST",
          body: JSON.stringify({ name: file.name, dataBase64: dataUrl }),
        });
        state.attachments.push({
          path: res.path,
          name: file.name,
          previewUrl: file.type.startsWith("image/") ? dataUrl : "",
        });
        renderAttachments();
        updateSendButton();
        showToast(`Eklendi: ${file.name}`);
      } catch (e) {
        showToast("Yükleme başarısız");
      }
    };
    reader.readAsDataURL(file);
  }

  async function preloadWorkspaceFiles() {
    if (!state.connected) return;
    const proj = state.projects.find((p) => p.id === state.activeProjectId) || state.projects[0];
    if (!proj) return;
    try {
      const res = await api(`/api/fs/list?path=${encodeURIComponent(proj.path)}&includeFiles=1`);
      state.workspaceFilesCache = [...(res.files || []), ...(res.dirs || [])];
    } catch (_) {}
  }

  function updateAutocomplete() {
    const val = el.promptInput.value;
    // Slash autocomplete at start
    if (val.startsWith("/") && !val.includes(" ")) {
      const q = val.toLowerCase();
      const matches = SLASH_COMMANDS.filter((c) => c.cmd.toLowerCase().startsWith(q));
      if (matches.length > 0) {
        el.autoPopover.innerHTML = `<div class="popover-head">Slash Komutları</div>`;
        for (const m of matches) {
          const b = document.createElement("button");
          b.type = "button"; b.className = "popover-item";
          b.innerHTML = `<span><strong class="mono">${escapeHtml(m.cmd.trim())}</strong><small>${escapeHtml(m.desc)}</small></span>`;
          b.addEventListener("click", () => {
            el.promptInput.value = m.cmd;
            el.autoPopover.hidden = true;
            autoSizePrompt();
            el.promptInput.focus();
          });
          el.autoPopover.appendChild(b);
        }
        el.autoPopover.hidden = false;
        return;
      }
    }

    // @file autocomplete
    const atMatch = val.match(/(?:^|\s)@([^\s]*)$/);
    if (atMatch && state.workspaceFilesCache.length > 0) {
      const q = atMatch[1].toLowerCase();
      const matches = state.workspaceFilesCache.filter((f) => f.name.toLowerCase().includes(q)).slice(0, 8);
      if (matches.length > 0) {
        el.autoPopover.innerHTML = `<div class="popover-head">Çalışma Alanı Dosyaları</div>`;
        for (const f of matches) {
          const b = document.createElement("button");
          b.type = "button"; b.className = "popover-item";
          b.innerHTML = `<span class="mono">${escapeHtml(f.name)}</span><small class="mono">${escapeHtml(f.path.split("/").slice(-2).join("/"))}</small>`;
          b.addEventListener("click", () => {
            el.promptInput.value = val.slice(0, val.length - atMatch[1].length) + f.path + " ";
            el.autoPopover.hidden = true;
            autoSizePrompt();
            el.promptInput.focus();
          });
          el.autoPopover.appendChild(b);
        }
        el.autoPopover.hidden = false;
        return;
      }
    }

    el.autoPopover.hidden = true;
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
    } catch (_) { showToast("Termux köprüsü bağlı değil"); }
  }

  function isCurrentRunning() { return Boolean(state.activeSessionId && state.streaming[state.activeSessionId]); }

  function updateSendButton() {
    const running = isCurrentRunning();
    const hasContent = el.promptInput.value.trim().length > 0 || state.attachments.length > 0;
    el.btnSend.classList.toggle("is-running", running);
    el.btnSend.classList.toggle("has-text", !running && hasContent);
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

    let prompt = el.promptInput.value.trim();
    if (state.attachments.length > 0) {
      const refs = state.attachments.map((a) => `Ek dosya: ${a.path}`).join("\n");
      prompt = prompt ? `${prompt}\n\n${refs}` : refs;
    }
    if (!prompt) return;

    if (prompt === "/clear" && state.activeSessionId) {
      el.promptInput.value = "";
      autoSizePrompt();
      await clearCurrentChat();
      return;
    }

    if (!state.connected) { showToast("Termux arka planda başlatılıyor…"); triggerStartBridge(); return; }
    haptic();
    if (!state.activeSessionId) await createNewChat();
    if (!state.activeSessionId) return;

    el.promptInput.value = "";
    state.attachments = [];
    renderAttachments();
    el.autoPopover.hidden = true;
    autoSizePrompt();

    try {
      await api(`/api/sessions/${encodeURIComponent(state.activeSessionId)}/chat`, {
        method: "POST",
        body: JSON.stringify({ prompt }),
      });
    } catch (_) { showToast("Gönderilemedi"); }
  }

  async function clearCurrentChat() {
    if (!state.activeSessionId) return;
    await api(`/api/sessions/${encodeURIComponent(state.activeSessionId)}`, {
      method: "PATCH",
      body: JSON.stringify({ clearMessages: true }),
    }).catch(() => {});
    if (state.activeSession) { state.activeSession.messages = []; renderChat(); }
    showToast("Sohbet temizlendi");
  }

  function exportCurrentChat() {
    if (!state.activeSession) return;
    const title = state.activeSession.title || "Antigravity Sohbet";
    const lines = [`# ${title}\n`];
    for (const m of state.activeSession.messages || []) {
      lines.push(m.role === "user" ? `## Kullanıcı\n${m.text}\n` : `## Asistan\n${m.text}\n`);
    }
    shareText(title, lines.join("\n"));
  }

  function autoSizePrompt() {
    el.promptInput.style.height = "auto";
    el.promptInput.style.height = Math.min(el.promptInput.scrollHeight, 165) + "px";
    updateSendButton();
  }

  // -------------------------------------------------------------------------
  // Right Auxiliary Pane + Touch Resizer
  // -------------------------------------------------------------------------

  function applyAuxWidth() {
    if (window.innerWidth > 1020) {
      el.auxPane.style.width = `${state.settings.auxWidth || 420}px`;
    } else {
      el.auxPane.style.width = "";
    }
  }

  function openAuxPane(tabName = null) {
    if (tabName) state.settings.auxTab = tabName;
    state.settings.auxOpen = true;
    saveSettings();
    applyAuxWidth();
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

  // Touch & Pointer Split-Pane Resizer
  (() => {
    let dragging = false;
    el.auxResizer.addEventListener("pointerdown", (e) => {
      dragging = true;
      el.auxResizer.classList.add("is-dragging");
      el.auxResizer.setPointerCapture(e.pointerId);
    });
    el.auxResizer.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const w = Math.max(300, Math.min(window.innerWidth * 0.62, window.innerWidth - e.clientX));
      state.settings.auxWidth = Math.round(w);
      el.auxPane.style.width = `${state.settings.auxWidth}px`;
      fitTerminal();
    });
    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      el.auxResizer.classList.remove("is-dragging");
      saveSettings();
      fitTerminal();
    };
    el.auxResizer.addEventListener("pointerup", endDrag);
    el.auxResizer.addEventListener("pointercancel", endDrag);
  })();

  // Terminal PTY
  function initTerminalWidget() {
    if (state.term) return;
    const TermCtor = typeof window.Terminal === "function" ? window.Terminal : window.Terminal?.Terminal;
    const FitCtor = typeof window.FitAddon === "function" ? window.FitAddon : window.FitAddon?.FitAddon;
    state.term = new TermCtor({
      cursorBlink: true,
      fontSize: state.settings.termFontSize || 13,
      fontFamily: '"JetBrains Mono", "Fira Code", ui-monospace, monospace',
      theme: { background: "#08080a", foreground: "#ededf2", cursor: "#3b82f6" },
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
    window.addEventListener("resize", () => { applyAuxWidth(); fitTerminal(); });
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

  // Git Changes, Diff, Commit & Push
  async function refreshGitChanges() {
    if (!state.connected) return;
    const pid = state.activeProjectId || "";
    try {
      const res = await api(`/api/git/status?projectId=${encodeURIComponent(pid)}`);
      const count = res.filesChanged || 0;
      el.changesBadge.textContent = String(count);
      el.changesBadge.hidden = count === 0;

      if (res.isRepo && res.branch) {
        el.branchTag.textContent = res.branch;
        el.branchTag.hidden = false;
      } else {
        el.branchTag.hidden = true;
      }

      if (!res.isRepo) {
        el.changesSummary.textContent = "Bu klasör bir Git reposu değil";
        el.gitCommitBar.hidden = true;
        el.changesList.innerHTML = '<div style="color:#71717a;padding:12px;font-size:13px">Git deposu bulunamadı.</div>';
        el.diffViewer.hidden = true;
        return;
      }

      el.changesSummary.innerHTML = `⎇ <strong>${escapeHtml(res.branch || "HEAD")}</strong> · ${count} dosya · <span class="diff-add">+${res.insertions}</span> <span class="diff-del">-${res.deletions}</span>`;
      el.gitCommitBar.hidden = count === 0;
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
          <span class="git-status-pill">${escapeHtml(f.status)}</span>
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
      const lines = (res.diff || "(Diff boş)").split("\n");
      el.diffViewer.innerHTML = lines.map((l) => {
        const esc = escapeHtml(l);
        if (l.startsWith("+") && !l.startsWith("+++")) return `<span class="diff-line-add">${esc}</span>`;
        if (l.startsWith("-") && !l.startsWith("---")) return `<span class="diff-line-del">${esc}</span>`;
        if (l.startsWith("@@")) return `<span class="diff-line-hunk">${esc}</span>`;
        return `<span>${esc}</span>\n`;
      }).join("");
    } catch (e) { el.diffViewer.textContent = e.message; }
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
        row.type = "button"; row.className = "file-row";
        row.innerHTML = `<span class="file-row-name">📁 ${escapeHtml(d.name)}</span>`;
        row.addEventListener("click", () => loadWorkspaceFiles(d.path));
        el.filesList.appendChild(row);
      }
      for (const f of res.files || []) {
        const row = document.createElement("button");
        row.type = "button"; row.className = "file-row";
        row.innerHTML = `<span class="file-row-name mono">📄 ${escapeHtml(f.name)}</span>`;
        row.addEventListener("click", () => previewWorkspaceFile(f.path));
        el.filesList.appendChild(row);
      }
    } catch (e) { el.filesList.innerHTML = `<div style="color:#f87171;padding:10px">${escapeHtml(e.message)}</div>`; }
  }

  async function previewWorkspaceFile(filePath) {
    state.previewFilePath = filePath;
    el.filePreviewBox.hidden = false;
    el.filePreviewName.textContent = filePath.split("/").pop();
    el.filePreviewCode.textContent = "Yükleniyor…";
    try {
      const res = await api(`/api/fs/read?path=${encodeURIComponent(filePath)}`);
      el.filePreviewCode.textContent = res.content || "";
    } catch (e) { el.filePreviewCode.textContent = e.message; }
  }

  async function refreshPlugins() {
    el.pluginsContent.innerHTML = '<div style="color:#71717a;padding:12px">Termux agy eklentileri okunuyor…</div>';
    try {
      const res = await api("/api/plugins");
      el.pluginsContent.innerHTML = `
        <div class="plugins-block"><h3>MCP Servers (agy mcp list)</h3><pre>${escapeHtml(res.mcp || "(Kayıtlı MCP yok)")}</pre></div>
        <div class="plugins-block"><h3>Plugins (agy plugin list)</h3><pre>${escapeHtml(res.plugins || "(Yüklü eklenti yok)")}</pre></div>
        <div class="plugins-block"><h3>Agents (agy agents)</h3><pre>${escapeHtml(res.agents || "(Özel ajan yok)")}</pre></div>
      `;
    } catch (e) { el.pluginsContent.innerHTML = `<div style="color:#f87171;padding:12px">${escapeHtml(e.message)}</div>`; }
  }

  // Automations Modal (Run & Delete)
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
        <button type="button" class="primary-btn" data-run style="padding:6px 11px;font-size:12px">Çalıştır</button>
        <button type="button" class="icon-btn icon-btn-sm" data-del title="Sil" style="color:#f87171">×</button>
      `;
      row.querySelector("[data-run]").addEventListener("click", () => {
        el.automationsDialog.close();
        el.promptInput.value = a.prompt;
        autoSizePrompt();
        sendPrompt();
      });
      row.querySelector("[data-del]").addEventListener("click", async () => {
        await api(`/api/automations/${encodeURIComponent(a.id)}`, { method: "DELETE" }).catch(() => {});
        state.automations = state.automations.filter((x) => x.id !== a.id);
        openAutomationsDialog();
      });
      list.appendChild(row);
    }
    el.automationsDialog.showModal();
  }

  // Workspaces Modal (Switch, Browse & Delete)
  function openProjectDialog() {
    const saved = document.getElementById("saved-projects-list");
    saved.innerHTML = "";
    for (const p of state.projects) {
      const row = document.createElement("div");
      row.className = "file-row";
      row.innerHTML = `
        <span class="file-row-name"><strong>${escapeHtml(p.name)}</strong><br><small class="mono" style="color:#71717a">${escapeHtml(p.path)}</small></span>
        ${p.id === state.activeProjectId ? '<span style="color:#60a5fa;font-weight:700">✓</span>' : ""}
        ${state.projects.length > 1 ? '<button type="button" class="icon-btn icon-btn-sm" data-del-proj style="color:#f87171">×</button>' : ""}
      `;
      row.addEventListener("click", (e) => {
        if (e.target.closest("[data-del-proj]")) return;
        state.activeProjectId = p.id;
        state.currentFilesPath = p.path;
        renderWorkspaceLabel();
        refreshGitChanges();
        preloadWorkspaceFiles();
        el.projectDialog.close();
        showToast(`Workspace: ${p.name}`);
      });
      row.querySelector("[data-del-proj]")?.addEventListener("click", async (e) => {
        e.stopPropagation();
        await api(`/api/projects/${encodeURIComponent(p.id)}`, { method: "DELETE" }).catch(() => {});
        state.projects = state.projects.filter((x) => x.id !== p.id);
        if (state.activeProjectId === p.id) state.activeProjectId = state.projects[0]?.id || null;
        renderWorkspaceLabel();
        openProjectDialog();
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
    document.getElementById("cfg-keep-awake").checked = Boolean(state.settings.keepAwake);
    setConnUI(state.connected);
    el.settingsDialog.showModal();
  }

  function openRenameDialog() {
    if (!state.activeSession) return;
    document.getElementById("rename-input").value = state.activeSession.title || "";
    el.renameDialog.showModal();
  }

  function closeMobileDrawers() {
    el.app.classList.remove("sidebar-open");
    if (window.innerWidth <= 1020) el.app.classList.remove("aux-open");
    el.backdrop.hidden = true;
  }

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
      showToast("Termux arka planda başlatılıyor…");
      setTimeout(syncAll, 1600);
    } else {
      showToast("Termux içinde: agy-bridge start");
    }
  }

  // -------------------------------------------------------------------------
  // Event Wiring
  // -------------------------------------------------------------------------

  el.chatMessages.addEventListener("scroll", () => {
    const dist = el.chatMessages.scrollHeight - el.chatMessages.scrollTop - el.chatMessages.clientHeight;
    el.scrollBottomBtn.hidden = dist < 140;
  });
  el.scrollBottomBtn.addEventListener("click", () => {
    el.chatMessages.scrollTop = el.chatMessages.scrollHeight;
  });

  document.getElementById("btn-sidebar-open").addEventListener("click", () => {
    if (window.innerWidth > 840) { el.app.classList.toggle("sidebar-collapsed"); setTimeout(fitTerminal, 120); }
    else { el.app.classList.add("sidebar-open"); el.backdrop.hidden = false; }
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
  document.querySelectorAll(".aux-tab").forEach((b) => b.addEventListener("click", () => { haptic(); selectAuxTab(b.dataset.auxTab); }));

  document.getElementById("btn-rename-title").addEventListener("click", openRenameDialog);
  document.getElementById("rename-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const next = document.getElementById("rename-input").value.trim();
    if (!next || !state.activeSession) return;
    await api(`/api/sessions/${encodeURIComponent(state.activeSession.id)}`, {
      method: "PATCH", body: JSON.stringify({ title: next }),
    }).catch(() => {});
    state.activeSession.title = next;
    const s = state.sessions.find((x) => x.id === state.activeSession.id);
    if (s) s.title = next;
    el.topbarTitle.textContent = next;
    renderSidebar();
    el.renameDialog.close();
  });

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
      if (act === "rename") openRenameDialog();
      else if (act === "export") exportCurrentChat();
      else if (act === "changes") openAuxPane("changes");
      else if (act === "start-bridge") triggerStartBridge();
      else if (act === "clear-chat") await clearCurrentChat();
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

  // Composer Popovers & File Input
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
      if (b.dataset.plus === "upload-file") el.hiddenFileInput.click();
      else if (b.dataset.plus === "attach-file") openAuxPane("files");
      else if (b.dataset.plus === "open-terminal") openAuxPane("terminal");
      else if (b.dataset.plus === "start-bridge") triggerStartBridge();
    });
  });
  el.hiddenFileInput.addEventListener("change", () => {
    const f = el.hiddenFileInput.files?.[0];
    el.hiddenFileInput.value = "";
    if (f) handleFileUpload(f);
  });

  document.getElementById("btn-refresh-models").addEventListener("click", () => refreshModels(true));
  document.querySelectorAll(".effort-opt").forEach((b) => b.addEventListener("click", () => selectEffort(b.dataset.effort || "")));
  document.getElementById("btn-apply-custom-model").addEventListener("click", () => {
    const val = document.getElementById("custom-model-input").value.trim();
    if (val) { selectModel(val); document.getElementById("custom-model-input").value = ""; }
  });
  document.querySelectorAll(".mode-choice").forEach((b) => b.addEventListener("click", () => selectMode(b.dataset.mode)));

  el.promptInput.addEventListener("input", () => { autoSizePrompt(); updateAutocomplete(); });
  el.promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && window.innerWidth >= 768) { e.preventDefault(); sendPrompt(); }
  });
  el.btnSend.addEventListener("click", sendPrompt);
  document.getElementById("btn-mic").addEventListener("click", startVoice);

  // Git Commit & Push
  document.getElementById("btn-git-commit").addEventListener("click", async () => {
    const msg = el.gitCommitMsg.value.trim();
    if (!msg) { showToast("Commit mesajı yaz"); return; }
    haptic();
    try {
      await api("/api/git/commit", { method: "POST", body: JSON.stringify({ projectId: state.activeProjectId || "", message: msg }) });
      el.gitCommitMsg.value = "";
      showToast("Commit başarılı!");
      refreshGitChanges();
    } catch (e) { showToast("Commit hatası"); }
  });
  document.getElementById("btn-git-push").addEventListener("click", async () => {
    haptic();
    showToast("Push gönderiliyor…");
    try {
      await api("/api/git/push", { method: "POST", body: JSON.stringify({ projectId: state.activeProjectId || "" }) });
      showToast("Push tamamlandı!");
    } catch (e) { showToast("Push başarısız"); }
  });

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

  // Aux Panel Buttons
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

  // Settings & Dialogs
  document.querySelectorAll("[data-close-dialog]").forEach((b) => {
    b.addEventListener("click", () => document.getElementById(b.dataset.closeDialog)?.close());
  });
  document.getElementById("btn-termux-start").addEventListener("click", triggerStartBridge);
  document.getElementById("btn-termux-autoinstall").addEventListener("click", () => {
    haptic();
    if (nativeBridge()?.autoInstallBridge) {
      nativeBridge().autoInstallBridge();
      showToast("Termux arka planda kurulum/güncelleme başlattı (~10 sn)…");
      setTimeout(syncAll, 6000);
    } else {
      showToast("Bu özellik Android APK içinde çalışır");
    }
  });
  document.getElementById("btn-open-wizard").addEventListener("click", () => {
    el.settingsDialog.close();
    openWizard();
  });

  // Setup Wizard Buttons
  document.getElementById("btn-wiz-download-termux").addEventListener("click", () => {
    haptic();
    if (nativeBridge()?.openTermuxDownloadPage) nativeBridge().openTermuxDownloadPage();
    else window.open("https://github.com/termux/termux-app/releases/latest", "_blank");
  });

  document.getElementById("btn-wiz-req-perm").addEventListener("click", () => {
    haptic();
    nativeBridge()?.requestTermuxPermission?.();
    setTimeout(refreshWizardState, 1200);
  });

  document.getElementById("btn-wiz-auto-install").addEventListener("click", () => {
    haptic();
    const btn = document.getElementById("btn-wiz-auto-install");
    const desc = document.getElementById("wiz-desc-bridge");
    btn.disabled = true;
    btn.textContent = "Kuruluyor…";
    desc.textContent = "Termux arka planda köprüyü kurup başlatıyor (~10 sn)…";

    const dispatched = nativeBridge()?.autoInstallBridge ? nativeBridge().autoInstallBridge() : false;
    let tries = 0;
    clearInterval(wizardPollTimer);
    wizardPollTimer = setInterval(async () => {
      tries++;
      try {
        const h = await api("/api/health");
        if (h.ok) {
          clearInterval(wizardPollTimer);
          btn.disabled = false;
          btn.textContent = "Otomatik Kur";
          await syncAll();
          await refreshWizardState();
          showToast("Köprü başarıyla kuruldu ve bağlandı!");
          return;
        }
      } catch (_) {}
      if (!dispatched || tries >= 10) {
        clearInterval(wizardPollTimer);
        btn.disabled = false;
        btn.textContent = "Tekrar Dene";
        desc.textContent = "Termux ilk kurulum kilidi açık olabilir — alttaki tek dokunuşla kilidi aç:";
        document.getElementById("wiz-unlock-box").hidden = false;
      }
    }, 1500);
  });

  document.getElementById("btn-wiz-unlock-termux").addEventListener("click", () => {
    haptic();
    copyText(BOOTSTRAP_UNLOCK_CMD);
    showToast("Komut kopyalandı — Termux açılıyor, yapıştırıp Enter'a bas!");
    setTimeout(() => nativeBridge()?.openTermux?.(), 350);
  });

  document.getElementById("btn-wiz-install-agy").addEventListener("click", async () => {
    haptic();
    const btn = document.getElementById("btn-wiz-install-agy");
    const desc = document.getElementById("wiz-desc-agy");
    const logEl = document.getElementById("wiz-agy-log");
    btn.disabled = true;
    btn.textContent = "Kuruluyor…";
    desc.textContent = "Resmi Antigravity CLI (agy) indiriliyor ve kuruluyor…";
    logEl.hidden = false;
    logEl.textContent = "curl -fsSL https://antigravity.google/cli/install.sh | bash ...";
    try {
      const res = await api("/api/install-agy", { method: "POST" });
      logEl.textContent = res.output || "Kurulum tamamlandı.";
      await syncAll();
      await refreshWizardState();
      if (res.agyFound) showToast("agy başarıyla kuruldu!");
    } catch (e) {
      logEl.textContent = "Hata: " + e.message;
      showToast("Kurulum hatası — logu kontrol et");
    } finally {
      btn.disabled = false;
      btn.textContent = "agy Kur";
    }
  });

  document.getElementById("btn-wiz-open-term").addEventListener("click", () => {
    el.wizardDialog.close();
    state.settings.termMode = "agy";
    saveSettings();
    openAuxPane("terminal");
  });

  document.getElementById("btn-wiz-recheck").addEventListener("click", async () => {
    haptic();
    await syncAll();
    await refreshWizardState();
  });

  document.getElementById("btn-wiz-skip").addEventListener("click", () => {
    wizardDismissed = true;
    clearInterval(wizardPollTimer);
    el.wizardDialog.close();
  });

  document.getElementById("btn-wiz-done").addEventListener("click", () => {
    wizardDismissed = true;
    clearInterval(wizardPollTimer);
    el.wizardDialog.close();
  });

  document.getElementById("btn-termux-stop").addEventListener("click", () => { nativeBridge()?.stopTermuxBridge?.(); showToast("Durduruldu"); });
  document.getElementById("btn-termux-open").addEventListener("click", () => nativeBridge()?.openTermux?.());

  document.getElementById("settings-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    state.settings.bridgeUrl = document.getElementById("cfg-bridge-url").value.trim() || "http://127.0.0.1:8787";
    state.settings.token = document.getElementById("cfg-bridge-token").value.trim();
    state.settings.keepAwake = document.getElementById("cfg-keep-awake").checked;
    saveSettings();
    try { nativeBridge()?.keepScreenOn?.(state.settings.keepAwake); } catch (_) {}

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
      preloadWorkspaceFiles();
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
  try { nativeBridge()?.keepScreenOn?.(Boolean(state.settings.keepAwake)); } catch (_) {}
  updateComposerControls();
  if (state.settings.auxOpen && window.innerWidth > 1020) {
    openAuxPane(state.settings.auxTab || "terminal");
  }
  syncAll();
})();
