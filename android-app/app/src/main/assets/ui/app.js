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
    auxWidth: 410,
    keepAwake: false,
  };

  const MODE_LABELS = {
    auto: "Auto",
    "accept-edits": "Accept Edits",
    plan: "Plan",
    yolo: "YOLO",
  };

  const EFFORT_LABELS = { "": "", low: "Low", medium: "Med", high: "High", xhigh: "XHigh" };
  const REVERT_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>`;

  const SLASH_COMMANDS = [
    { cmd: "/plan ", desc: "Create a step-by-step plan first" },
    { cmd: "/compact", desc: "Summarize context to save tokens" },
    { cmd: "/help", desc: "Show CLI help commands" },
    { cmd: "/model ", desc: "Inspect or switch model" },
    { cmd: "/clear", desc: "Clear current conversation" },
    { cmd: "/review ", desc: "Review recent code changes" },
    { cmd: "/test ", desc: "Run project tests" },
  ];

  const COPY_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
  const RETRY_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>`;
  const SHARE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>`;
  const TERM_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>`;

  const BOOTSTRAP_UNLOCK_CMD =
    'mkdir -p ~/.termux ~/agy-remote/termux-bridge && echo "allow-external-apps = true" >> ~/.termux/termux.properties && termux-reload-settings && curl -fsSL https://raw.githubusercontent.com/ulanvamos/agy-remote/main/termux-bridge/agy_bridge.py -o ~/agy-remote/termux-bridge/agy_bridge.py && curl -fsSL https://raw.githubusercontent.com/ulanvamos/agy-remote/main/termux-bridge/install.sh -o ~/agy-remote/termux-bridge/install.sh && bash ~/agy-remote/termux-bridge/install.sh && (command -v agy >/dev/null 2>&1 || [ -x "$HOME/.local/bin/agy" ] || (curl -fsSL https://antigravity.google/cli/install.sh | bash)) && agy-bridge restart';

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
    attachments: [],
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
    authSignedIn: null,
    authAccount: "",
    authUrl: "",
    authPromptDismissed: false,
  };

  const el = {
    app: document.getElementById("app"),
    backdrop: document.getElementById("drawer-backdrop"),
    popoverBackdrop: document.getElementById("popover-backdrop"),
    convList: document.getElementById("conversation-list"),
    searchWrap: document.getElementById("sidebar-search-wrap"),
    searchInput: document.getElementById("sidebar-search-input"),
    activeWorkspaceLabel: document.getElementById("sidebar-active-workspace"),
    branchTag: document.getElementById("sidebar-branch-tag"),
    sidebarConnDot: document.getElementById("sidebar-conn-dot"),
    topbarTitle: document.getElementById("topbar-session-title"),
    topbarProject: document.getElementById("topbar-project-name"),
    statusPillWrap: document.getElementById("status-pill-wrap"),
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
    authDialog: document.getElementById("auth-dialog"),
    deviceDialog: document.getElementById("device-dialog"),
    previewDialog: document.getElementById("preview-dialog"),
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
      navigator.clipboard.writeText(text).then(() => showToast("Copied")).catch(() => {});
    }
  }

  function shareText(title, text) {
    haptic();
    if (nativeBridge()?.shareText) nativeBridge().shareText(title, text);
    else copyText(text);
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
    el.sidebarConnDot.className = "conn-dot-badge " + (online ? "is-online" : "is-offline");
    const sDot = document.getElementById("settings-bridge-dot");
    const sLbl = document.getElementById("settings-bridge-label");
    const sSub = document.getElementById("settings-bridge-sub");
    if (sDot) {
      sDot.className = "conn-dot " + (online ? "is-online" : "is-offline");
      sLbl.textContent = online
        ? `Connected${state.bridgeVersion ? ` (v${state.bridgeVersion})` : ""}`
        : "Disconnected";
      sSub.textContent = apiBase();
    }
    if (online) {
      el.statusPillWrap.hidden = true;
    } else {
      el.statusPillWrap.hidden = false;
      el.statusText.textContent = label || "Connecting";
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
        banner.innerHTML = "<span>Termux is not installed</span>";
      } else if (!st.runCommandGranted) {
        banner.hidden = false;
        banner.innerHTML = `<span>Background permission required</span><button type="button" class="mini-apply-btn" id="btn-req-termux-perm">Allow</button>`;
        banner.querySelector("#btn-req-termux-perm").addEventListener("click", () => {
          nativeBridge().requestTermuxPermission();
        });
      } else {
        banner.hidden = true;
      }
    } catch (_) {}
  }

  function syncPopoverBackdrop() {
    const anySheet =
      !el.plusPopover.hidden ||
      !el.modelPopover.hidden ||
      !el.modePopover.hidden ||
      !el.morePopover.hidden;
    if (el.popoverBackdrop) {
      el.popoverBackdrop.hidden = !(anySheet && window.innerWidth <= 640);
    }
  }

  function closeAllPopovers() {
    el.plusPopover.hidden = true;
    el.modelPopover.hidden = true;
    el.modePopover.hidden = true;
    el.morePopover.hidden = true;
    el.autoPopover.hidden = true;
    if (el.popoverBackdrop) el.popoverBackdrop.hidden = true;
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
  // Clean 4-Step Setup Wizard (Zero raw logs)
  // -------------------------------------------------------------------------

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
    let signedIn = Boolean(state.authSignedIn);
    try {
      const h = await api("/api/health");
      bridgeUp = Boolean(h.ok);
      agyFound = Boolean(h.agyFound);
      if (bridgeUp && agyFound) {
        const a = await api("/api/auth/status").catch(() => null);
        if (a && typeof a.signedIn === "boolean") {
          signedIn = a.signedIn;
          state.authSignedIn = a.signedIn;
          state.authAccount = a.account || "";
          renderAuthUI();
        }
      }
    } catch (_) {}

    const setStep = (id, badgeId, num, done, active) => {
      const box = document.getElementById(id);
      const badge = document.getElementById(badgeId);
      box.classList.toggle("is-done", done);
      box.classList.toggle("is-active", !done && active);
      badge.textContent = done ? "✓" : String(num);
    };

    setStep("wiz-step-termux", "wiz-badge-termux", 1, termuxInstalled, !termuxInstalled);
    document.getElementById("wiz-desc-termux").textContent = termuxInstalled
      ? "Installed"
      : "Download the official GitHub APK";
    document.getElementById("btn-wiz-download-termux").hidden = termuxInstalled;

    setStep("wiz-step-perm", "wiz-badge-perm", 2, termuxInstalled && permGranted, termuxInstalled && !permGranted);
    document.getElementById("wiz-desc-perm").textContent = permGranted
      ? "Granted"
      : "Allow silent background runs";
    document.getElementById("btn-wiz-req-perm").hidden = !termuxInstalled || permGranted;

    const canInstallBridge = termuxInstalled && permGranted;
    setStep("wiz-step-bridge", "wiz-badge-bridge", 3, bridgeUp, canInstallBridge && !bridgeUp);
    document.getElementById("wiz-desc-bridge").textContent = bridgeUp
      ? "Running in background"
      : "Installs and starts automatically";
    const btnAuto = document.getElementById("btn-wiz-auto-install");
    btnAuto.hidden = bridgeUp;
    btnAuto.disabled = !canInstallBridge;
    if (bridgeUp) document.getElementById("wiz-unlock-box").hidden = true;

    setStep("wiz-step-agy", "wiz-badge-agy", 4, bridgeUp && agyFound && signedIn, bridgeUp && (!agyFound || !signedIn));
    document.getElementById("wiz-desc-agy").textContent = !bridgeUp
      ? "Checked once service connects"
      : !agyFound
        ? "Install automatically with one tap"
        : signedIn
          ? (state.authAccount ? `Signed in (${state.authAccount})` : "Installed & signed in")
          : "Installed — sign in with Google";
    document.getElementById("btn-wiz-install-agy").hidden = !(bridgeUp && !agyFound);
    document.getElementById("btn-wiz-open-term").hidden = !(bridgeUp && agyFound && !signedIn);

    document.getElementById("btn-wiz-done").hidden = !bridgeUp;
    if (bridgeUp && agyFound && signedIn && el.wizardDialog.open) {
      clearInterval(wizardPollTimer);
    }
  }

  function openWizard() {
    if (!el.wizardDialog.open) el.wizardDialog.showModal();
    refreshWizardState();
  }

  // -------------------------------------------------------------------------
  // Google Sign-In Flow (Antigravity OAuth)
  // -------------------------------------------------------------------------

  function openExternal(url) {
    if (!url) return;
    if (nativeBridge()?.openExternalUrl) {
      nativeBridge().openExternalUrl(url);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }

  function setAuthStatusMsg(msg, kind = "") {
    const node = document.getElementById("auth-status-msg");
    if (!node) return;
    node.textContent = msg || "";
    node.className = "auth-status-msg" + (kind ? ` is-${kind}` : "");
  }

  function renderAuthUI() {
    const lbl = document.getElementById("settings-auth-status");
    const btnIn = document.getElementById("btn-settings-google-auth");
    const btnOut = document.getElementById("btn-settings-google-logout");
    if (lbl && btnIn && btnOut) {
      if (!state.connected) {
        lbl.textContent = "Connect service first";
        btnIn.hidden = true;
        btnOut.hidden = true;
      } else if (state.authSignedIn === true) {
        lbl.textContent = state.authAccount ? `Signed in as ${state.authAccount}` : "Signed in with Google";
        btnIn.hidden = true;
        btnOut.hidden = false;
      } else if (state.authSignedIn === false) {
        lbl.textContent = "Not signed in";
        btnIn.hidden = false;
        btnOut.hidden = true;
      } else {
        lbl.textContent = "Checking sign-in...";
        btnIn.hidden = false;
        btnOut.hidden = true;
      }
    }
    if (!state.activeSession || (state.activeSession.messages || []).length === 0) {
      renderChat();
    }
  }

  async function checkAuthStatus(force = false, autoPrompt = false) {
    if (!state.connected) return null;
    try {
      const res = await api(`/api/auth/status${force ? "?refresh=1" : ""}`);
      state.authSignedIn = Boolean(res.signedIn);
      state.authAccount = res.account || "";
      if (res.pending && res.authUrl) state.authUrl = res.authUrl;
      renderAuthUI();
      if (
        autoPrompt &&
        res.agyFound &&
        !res.signedIn &&
        !state.authPromptDismissed &&
        !el.wizardDialog.open &&
        !el.authDialog.open
      ) {
        openAuthDialog();
      }
      return res;
    } catch (_) {
      return null;
    }
  }

  function openAuthDialog() {
    const codeStep = document.getElementById("auth-code-step");
    const codeInput = document.getElementById("auth-code-input");
    const btnGoogle = document.getElementById("btn-google-signin");
    const btnGcp = document.getElementById("btn-gcp-signin");
    const btnLabel = document.getElementById("btn-google-signin-label");
    btnGoogle.disabled = false;
    btnGcp.disabled = false;
    btnLabel.textContent = "Continue with Google";
    codeStep.hidden = !state.authUrl;
    codeInput.value = "";
    setAuthStatusMsg("");
    if (!el.authDialog.open) el.authDialog.showModal();
  }

  async function startGoogleSignIn(method = "google") {
    haptic();
    const btnGoogle = document.getElementById("btn-google-signin");
    const btnGcp = document.getElementById("btn-gcp-signin");
    const btnLabel = document.getElementById("btn-google-signin-label");
    const codeStep = document.getElementById("auth-code-step");
    btnGoogle.disabled = true;
    btnGcp.disabled = true;
    btnLabel.textContent = "Preparing Google sign-in...";
    setAuthStatusMsg("Starting secure sign-in session...");
    try {
      const res = await api("/api/auth/start", {
        method: "POST",
        body: JSON.stringify({ method }),
      });
      if (res.alreadySignedIn || res.signedIn) {
        state.authSignedIn = true;
        state.authAccount = res.account || "";
        state.authUrl = "";
        renderAuthUI();
        if (el.authDialog.open) el.authDialog.close();
        showToast("Already signed in");
        refreshModels(false);
        return;
      }
      if (res.authUrl) {
        state.authUrl = res.authUrl;
        codeStep.hidden = false;
        setAuthStatusMsg("Opening browser... Paste the code here when done.");
        openExternal(res.authUrl);
        setTimeout(() => document.getElementById("auth-code-input")?.focus(), 400);
      } else {
        setAuthStatusMsg(res.error || "Could not start Google sign-in.", "error");
      }
    } catch (err) {
      setAuthStatusMsg("Update background service in Settings, then try again.", "error");
    } finally {
      btnGoogle.disabled = false;
      btnGcp.disabled = false;
      btnLabel.textContent = "Continue with Google";
    }
  }

  async function pasteAuthCode() {
    haptic();
    let text = "";
    try {
      if (nativeBridge()?.readClipboard) text = nativeBridge().readClipboard() || "";
      else if (navigator.clipboard?.readText) text = await navigator.clipboard.readText();
    } catch (_) {}
    text = (text || "").trim();
    if (!text) {
      showToast("Clipboard is empty");
      return;
    }
    const input = document.getElementById("auth-code-input");
    input.value = text;
    input.focus();
  }

  async function submitAuthCode() {
    haptic();
    const input = document.getElementById("auth-code-input");
    const btn = document.getElementById("btn-auth-submit");
    const code = (input.value || "").trim();
    if (!code) {
      setAuthStatusMsg("Paste the authorization code from your browser.", "error");
      input.focus();
      return;
    }
    btn.disabled = true;
    btn.textContent = "Signing in...";
    setAuthStatusMsg("Verifying with Antigravity...");
    try {
      const res = await api("/api/auth/code", {
        method: "POST",
        body: JSON.stringify({ code }),
      });
      if (res.signedIn || res.ok) {
        state.authSignedIn = true;
        state.authAccount = res.account || "";
        state.authUrl = "";
        setAuthStatusMsg("Signed in!", "ok");
        renderAuthUI();
        showToast("Signed in with Google");
        setTimeout(() => {
          if (el.authDialog.open) el.authDialog.close();
          refreshModels(false);
          if (el.wizardDialog.open) refreshWizardState();
        }, 450);
      } else {
        setAuthStatusMsg(res.error || "Verification failed. Please retry.", "error");
      }
    } catch (err) {
      let msg = "Verification failed. Please check the code and retry.";
      try {
        const parsed = JSON.parse(err.message);
        if (parsed.error) msg = parsed.error;
      } catch (_) {}
      setAuthStatusMsg(msg, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "Complete Sign In";
    }
  }

  async function signOutGoogle() {
    haptic();
    const btn = document.getElementById("btn-settings-google-logout");
    btn.disabled = true;
    btn.textContent = "Signing out...";
    try {
      await api("/api/auth/logout", { method: "POST" });
      state.authSignedIn = false;
      state.authAccount = "";
      state.models = [];
      renderAuthUI();
      renderModelList();
      showToast("Signed out");
    } catch (_) {
      showToast("Sign out failed");
    } finally {
      btn.disabled = false;
      btn.textContent = "Sign out";
    }
  }

  // -------------------------------------------------------------------------
  // Sync & WebSocket
  // -------------------------------------------------------------------------

  async function syncAll() {
    setConnUI(false, "Connecting", false);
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

      if (state.activeSessionId) await loadSession(state.activeSessionId);
      else { state.activeSession = null; renderChat(); }

      setConnUI(true);
      connectChatWs();
      refreshModels(false);
      refreshGitChanges();
      preloadWorkspaceFiles();
      if (health.agyFound) checkAuthStatus(false, true);
    } catch (_) {
      state.connected = false;
      if (!state.autoBootAttempted && nativeBridge()?.startTermuxBridge && apiBase().includes("127.0.0.1")) {
        state.autoBootAttempted = true;
        setConnUI(false, "Starting service...", false);
        setTimeout(() => {
          if (!state.connected && !wizardDismissed && nativeBridge()) openWizard();
        }, 3200);
      } else {
        setConnUI(false, "Offline · Tap to start", true);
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
    ws.onmessage = (ev) => { try { handleChatEvent(JSON.parse(ev.data)); } catch (_) {} };
    ws.onclose = () => {
      state.chatWs = null;
      state.connected = false;
      setConnUI(false, "Reconnecting...", false);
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
        thinkingTokens: 0,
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
    } else if (ev.type === "tool_result") {
      const st = state.streaming[sid];
      if (st) {
        let matched = null;
        if (ev.stepIndex != null) {
          for (let i = st.toolCalls.length - 1; i >= 0; i--) {
            if (st.toolCalls[i].stepIndex === ev.stepIndex) { matched = st.toolCalls[i]; break; }
          }
        }
        if (!matched && st.toolCalls.length > 0) matched = st.toolCalls[st.toolCalls.length - 1];
        if (matched) {
          matched.result = ev.text || "";
          matched.status = "done";
          if (ev.durationSec != null) matched.durationSec = ev.durationSec;
        } else {
          st.toolCalls.push({
            stepIndex: ev.stepIndex,
            name: ev.toolName || "tool",
            summary: ev.toolSummary || "",
            result: ev.text || "",
            status: "done",
            durationSec: ev.durationSec,
          });
        }
        if (state.activeSessionId === sid) updateStreamingTraceUI(sid);
      }
    } else if (ev.type === "thinking_stats") {
      const st = state.streaming[sid];
      if (st) {
        st.thinkingTokens = ev.thinkingTokens || st.thinkingTokens || 0;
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
          const preview = (ev.message.text || "Response ready").replace(/[#`*_]/g, "").slice(0, 120);
          nativeBridge()?.notifyTurnComplete?.(ev.title || "AGY Remote", preview);
        } catch (_) {}
      }
    }
  }

  // -------------------------------------------------------------------------
  // Model, Effort & Mode Picker
  // -------------------------------------------------------------------------

  function formatModelDisplay(id, rawLabel = "") {
    if (!id) return "Auto (CLI Default)";
    const clean = id.replace(/^models\//i, "").trim();
    if (rawLabel && rawLabel !== id && rawLabel !== clean && !/^[a-z0-9._-]+$/.test(rawLabel)) {
      return rawLabel;
    }
    const tokens = clean.split(/[-_]+/).filter(Boolean);
    const out = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      const low = t.toLowerCase();
      if (low === "preview" || low === "exp" || /^\d{8}$/.test(t)) continue;
      if (low === "gpt") { out.push("GPT"); continue; }
      if (low === "o1" || low === "o3" || low === "o4") { out.push(t); continue; }
      if (/^\d+$/.test(t) && out.length > 0 && /^\d+$/.test(out[out.length - 1])) {
        out[out.length - 1] += "." + t;
        continue;
      }
      out.push(t.charAt(0).toUpperCase() + t.slice(1));
    }
    return out.join(" ") || clean;
  }

  function detectModelProvider(id) {
    const low = String(id || "").toLowerCase();
    if (low.includes("gemini") || low.includes("gemma")) return "Google Gemini";
    if (low.includes("claude")) return "Anthropic Claude";
    if (low.includes("gpt") || /^o[134]\b/.test(low) || low.includes("codex")) return "OpenAI";
    return "Other";
  }

  const TIER_RE = /[-_](low|medium|high|xhigh|max)$/i;
  const DESC_TIER_RE = /\s*\((low|medium|high|xhigh|max)\)\s*$/i;

  function parseModelTier(m) {
    const id = String(m.id || "").trim();
    const mId = id.match(TIER_RE);
    const tier = mId ? mId[1].toLowerCase() : "";
    const baseId = mId ? id.slice(0, -mId[0].length) : id;
    const rawDesc = String(m.description || "").trim();
    const cleanName = rawDesc
      ? rawDesc.replace(DESC_TIER_RE, "").trim()
      : formatModelDisplay(baseId, "");
    return { baseId, tier, cleanName };
  }

  function getModelFamilies() {
    const map = new Map();
    for (const m of state.models) {
      const { baseId, tier, cleanName } = parseModelTier(m);
      if (!map.has(baseId)) {
        map.set(baseId, { baseId, name: cleanName, provider: detectModelProvider(baseId), tiers: {}, fallbackId: m.id });
      }
      const fam = map.get(baseId);
      if (tier) fam.tiers[tier] = m.id;
      else fam.fallbackId = m.id;
    }
    return Array.from(map.values());
  }

  function findFamilyForModelId(id) {
    if (!id) return null;
    const fams = getModelFamilies();
    for (const f of fams) {
      if (f.baseId === id || f.fallbackId === id || Object.values(f.tiers).includes(id)) return f;
    }
    return null;
  }

  function resolveModelIdForTier(fam, desiredEffort) {
    if (!fam) return "";
    const tiers = fam.tiers || {};
    const keys = Object.keys(tiers);
    if (keys.length === 0) return fam.fallbackId;
    if (desiredEffort && tiers[desiredEffort]) return tiers[desiredEffort];
    return tiers.high || tiers.medium || tiers.low || tiers.xhigh || tiers[keys[0]] || fam.fallbackId;
  }

  function prettifyModel(id) {
    if (!id) return "Auto";
    const fam = findFamilyForModelId(id);
    if (fam) return fam.name;
    const stripped = id.replace(TIER_RE, "");
    return formatModelDisplay(stripped, "");
  }

  function updateComposerControls() {
    const curId = state.config.model || "";
    const fam = findFamilyForModelId(curId);
    const idTierMatch = curId.match(TIER_RE);
    const activeEffort = idTierMatch ? idTierMatch[1].toLowerCase() : (state.config.effort || "");

    el.composerModelLabel.textContent = prettifyModel(curId);
    const eff = EFFORT_LABELS[activeEffort] || "";
    el.composerEffortBadge.textContent = eff;
    el.composerEffortBadge.hidden = !eff;

    const modeKey = state.config.skipPermissions ? "yolo" : (state.config.mode || "auto");
    el.composerModeLabel.textContent = MODE_LABELS[modeKey] || "Auto";

    const hasExplicitTiers = fam && Object.keys(fam.tiers).length > 0;
    document.querySelectorAll(".effort-opt").forEach((b) => {
      const opt = b.dataset.effort || "";
      b.classList.toggle("is-active", opt === activeEffort);
      b.disabled = Boolean(hasExplicitTiers && opt && !fam.tiers[opt]);
    });
    document.querySelectorAll(".mode-choice").forEach((b) => {
      b.classList.toggle("is-selected", b.dataset.mode === modeKey);
    });
  }

  async function refreshModels(showNotice = false) {
    try {
      const res = await api("/api/models");
      state.models = Array.isArray(res.models) ? res.models : [];
      if (res.error && /sign in/i.test(res.error)) {
        state.authSignedIn = false;
        renderAuthUI();
      } else if (state.models.length > 0) {
        state.authSignedIn = true;
        renderAuthUI();
      }
      updateComposerControls();
      renderModelList();
      if (showNotice) {
        const famCount = getModelFamilies().length;
        showToast(famCount ? `${famCount} model${famCount > 1 ? "s" : ""} loaded` : "Sign in to load models");
      }
    } catch (_) { renderModelList(); }
  }

  function renderModelList() {
    const activeId = state.config.model || "";
    const activeFam = findFamilyForModelId(activeId);
    el.modelList.innerHTML = "";

    const addRow = (selected, name, sub, onClick) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "model-row" + (selected ? " is-selected" : "");
      btn.innerHTML = `
        <span class="model-row-main">
          <span class="model-row-name">${escapeHtml(name)}</span>
          ${sub ? `<span class="model-row-sub">${escapeHtml(sub)}</span>` : ""}
        </span>
        ${selected ? '<span class="model-check">✓</span>' : ""}
      `;
      btn.addEventListener("click", onClick);
      el.modelList.appendChild(btn);
    };

    addRow(!activeId, "Auto", "Uses Antigravity CLI default", () => selectModel(""));

    const families = getModelFamilies();
    if (families.length === 0) {
      const hint = document.createElement("div");
      hint.className = "model-empty-hint";
      hint.textContent = state.authSignedIn === false
        ? "Sign in with Google to view available models."
        : "No models returned yet. Tap Refresh.";
      el.modelList.appendChild(hint);
      return;
    }

    const order = ["Google Gemini", "Anthropic Claude", "OpenAI", "Other"];
    const groups = new Map();
    for (const f of families) {
      if (!groups.has(f.provider)) groups.set(f.provider, []);
      groups.get(f.provider).push(f);
    }

    for (const gName of order) {
      const list = groups.get(gName);
      if (!list || list.length === 0) continue;
      const lbl = document.createElement("div");
      lbl.className = "model-group-label";
      lbl.textContent = gName;
      el.modelList.appendChild(lbl);
      for (const fam of list) {
        const tierList = ["low", "medium", "high", "xhigh", "max"]
          .filter((t) => fam.tiers[t])
          .map((t) => EFFORT_LABELS[t] || t);
        const sub = tierList.length > 0 ? tierList.join(" · ") : fam.baseId;
        const isSel = Boolean(activeFam && activeFam.baseId === fam.baseId);
        addRow(isSel, fam.name, sub, () => {
          const targetId = resolveModelIdForTier(fam, state.config.effort || "high");
          selectModel(targetId);
        });
      }
    }
  }

  async function selectModel(modelId) {
    haptic();
    state.config.model = modelId;
    const mTier = modelId ? modelId.match(TIER_RE) : null;
    if (mTier) state.config.effort = mTier[1].toLowerCase();
    updateComposerControls();
    renderModelList();
    closeAllPopovers();
    try {
      await api("/api/config", {
        method: "POST",
        body: JSON.stringify({ model: modelId, effort: state.config.effort || "" }),
      });
      showToast(`Model: ${prettifyModel(modelId)}`);
    } catch (_) {}
  }

  async function selectEffort(effort) {
    haptic();
    state.config.effort = effort;
    const fam = findFamilyForModelId(state.config.model || "");
    if (fam && Object.keys(fam.tiers).length > 0) {
      state.config.model = resolveModelIdForTier(fam, effort);
    }
    updateComposerControls();
    renderModelList();
    try {
      await api("/api/config", {
        method: "POST",
        body: JSON.stringify({ model: state.config.model || "", effort }),
      });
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
      showToast(`Mode: ${MODE_LABELS[mode] || mode}`);
    } catch (_) {}
  }

  // -------------------------------------------------------------------------
  // Sidebar
  // -------------------------------------------------------------------------

  function renderWorkspaceLabel() {
    const proj = state.projects.find((p) => p.id === state.activeProjectId) || state.projects[0];
    const name = proj ? proj.name : "home";
    el.activeWorkspaceLabel.textContent = name;
    if (el.topbarProject) el.topbarProject.textContent = name;
  }

  function renderSidebar() {
    const q = state.searchQuery.trim().toLowerCase();
    const filtered = state.sessions.filter((s) => !q || (s.title || "").toLowerCase().includes(q));
    const unread = filtered.filter((s) => s.unread || s.status === "running" || state.streaming[s.id]);
    const idle = filtered.filter((s) => !unread.includes(s));

    const frag = document.createDocumentFragment();
    const addSection = (label, list, limit = null) => {
      if (list.length === 0) return;
      if (unread.length > 0) {
        const head = document.createElement("div");
        head.className = "conv-section-label";
        head.textContent = label;
        frag.appendChild(head);
      }

      const visible = limit && !state.showAllSessions ? list.slice(0, limit) : list;
      for (const s of visible) {
        const isRunning = s.status === "running" || Boolean(state.streaming[s.id]);
        const row = document.createElement("div");
        row.className =
          "conv-row" +
          (s.id === state.activeSessionId ? " is-active" : "") +
          (s.unread ? " is-unread" : "") +
          (isRunning ? " is-running" : "");
        row.innerHTML = `
          <span class="conv-dot"></span>
          <span class="conv-title">${escapeHtml(s.title || "New Chat")}</span>
          <span class="conv-age">${formatRelTime(s.updatedAt)}</span>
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
        more.textContent = `Show ${list.length - limit} more`;
        more.addEventListener("click", () => { state.showAllSessions = true; renderSidebar(); });
        frag.appendChild(more);
      }
    };

    addSection("Active", unread);
    addSection("Recent", idle, 10);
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
      el.topbarTitle.textContent = sess.title || "New Chat";
      renderWorkspaceLabel();
      renderSidebar();
      renderChat();
      updateSendButton();
      refreshGitChanges();
      preloadWorkspaceFiles();
    } catch (_) { showToast("Failed to load chat"); }
  }

  // -------------------------------------------------------------------------
  // Markdown Renderer
  // -------------------------------------------------------------------------

  function renderInline(text) {
    let out = escapeHtml(text);
    out = out.replace(/\[([^\]]+)\]\((file:\/\/[^\s)]+)\)/g, (_, label, url) => {
      const enc = encodeURIComponent(url);
      return `<button type="button" class="inline-file-link" data-preview-file="${enc}">📄 ${label}</button>`;
    });
    out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener" style="color:#0a84ff">$1</a>');
    out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
    out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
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
                ${isShell ? `<button type="button" class="code-action-btn" data-run-code="${encoded}" title="Run in Terminal">${TERM_SVG}</button>` : ""}
                <button type="button" class="code-action-btn" data-copy-code="${encoded}" title="Copy">${COPY_SVG}</button>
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
            for (const r of rows) html += `<tr>${r.map((c) => `<td>${renderInline(c)}</td>`).join("")}</tr>`;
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

          if (h) { closeLists(); html += `<h${h[1].length}>${renderInline(h[2])}</h${h[1].length}>`; }
          else if (chk) {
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
  // Chat Render
  // -------------------------------------------------------------------------

  function renderMinimap(msgs) {
    if (!msgs || msgs.length < 2) { el.minimap.innerHTML = ""; return; }
    el.minimap.innerHTML = "";
    const userMsgs = msgs.filter((m) => m.role === "user");
    userMsgs.forEach((m, idx) => {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = "minimap-dot" + (idx === userMsgs.length - 1 ? " is-active" : "");
      dot.title = (m.text || "").slice(0, 40);
      dot.addEventListener("click", () => {
        el.chatMessages.querySelector(`[data-msg-id="${m.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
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
      const needsSignIn = state.connected && state.authSignedIn === false;
      el.chatMessages.innerHTML = `
        <div class="empty-state">
          <img class="empty-glyph" src="./icon-eclipse.jpg" alt="" aria-hidden="true">
          ${needsSignIn ? `<h2>Sign in to Agy</h2>
          <p>Connect your Google account to access models and services.</p>
          <button type="button" id="btn-empty-google-signin" class="signin-cta-btn">
            <svg viewBox="0 0 24 24"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.89c2.28-2.1 3.53-5.19 3.53-8.87z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.89-3c-1.08.72-2.45 1.16-4.04 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.09A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.28 14.29A7.18 7.18 0 0 1 4.9 12c0-.79.14-1.56.38-2.29V6.62H1.29a12 12 0 0 0 0 10.76l3.99-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l3.99 3.09c.95-2.85 3.6-4.96 6.72-4.96z"/></svg>
            <span>Continue with Google</span>
          </button>` : `<p>Ready</p>`}
        </div>
      `;
      const cta = el.chatMessages.querySelector("#btn-empty-google-signin");
      if (cta) cta.addEventListener("click", openAuthDialog);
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
        thinkingTokens: stream.thinkingTokens || 0,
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
      bubble.addEventListener("click", () => copyText(m.text));
      row.appendChild(bubble);
      return row;
    }

    row.classList.add("msg-assistant");
    const stepCount = Array.isArray(m.toolCalls) ? m.toolCalls.length : 0;
    const hasThoughts = Boolean(m.thoughts && m.thoughts.trim());
    const thinkingTokens = Number(m.thinkingTokens || 0);
    const hasTrace = hasThoughts || stepCount > 0 || thinkingTokens > 0;
    const activeTool = isStreaming && stepCount > 0 && m.toolCalls[stepCount - 1]?.status === "running"
      ? m.toolCalls[stepCount - 1]
      : null;
    const traceSummary = buildTraceLabel(isStreaming, m.workedMs, stepCount, hasThoughts, thinkingTokens, activeTool);

    const diffBarHtml = m.diffSummary && m.diffSummary.filesChanged > 0
      ? `<div class="diff-inline-row">
           <span>${m.diffSummary.filesChanged} file${m.diffSummary.filesChanged > 1 ? "s" : ""} changed</span>
           <span class="diff-add">+${m.diffSummary.insertions}</span>
           <span class="diff-del">-${m.diffSummary.deletions}</span>
           <button type="button" class="diff-review-link" data-open-review>Review ›</button>
         </div>`
      : "";

    row.innerHTML = `
      <button type="button" class="thought-toggle${hasTrace && isStreaming ? " is-open" : ""}" data-role="worked">
        <span>${traceSummary}</span>
        ${hasTrace ? '<span class="thought-chev">›</span>' : ""}
      </button>
      <div class="trace-drawer" data-role="trace" ${hasTrace && isStreaming ? "" : "hidden"}>
        ${renderTraceHtml(m.toolCalls, m.thoughts, thinkingTokens)}
      </div>
      <div class="agent-body" data-role="body">
        ${m.text ? renderMarkdown(m.text) : (isStreaming ? '<p style="color:#636366">...</p>' : "")}
      </div>
      ${diffBarHtml}
      ${
        isStreaming
          ? ""
          : `<div class="msg-footer">
               <button type="button" class="msg-footer-btn" data-action="copy" title="Copy">${COPY_SVG}</button>
               <button type="button" class="msg-footer-btn" data-action="raw" title="Raw text">A|</button>
               <button type="button" class="msg-footer-btn" data-action="share" title="Share">${SHARE_SVG}</button>
               <button type="button" class="msg-footer-btn" data-action="revert" title="Revert to before this turn">${REVERT_SVG}</button>
               ${isLast ? `<button type="button" class="msg-footer-btn" data-action="retry" title="Retry">${RETRY_SVG}</button>` : ""}
             </div>`
      }
    `;

    const workedBtn = row.querySelector('[data-role="worked"]');
    const traceEl = row.querySelector('[data-role="trace"]');
    workedBtn.addEventListener("click", () => {
      if (!traceEl.innerHTML.trim()) return;
      traceEl.hidden = !traceEl.hidden;
      workedBtn.classList.toggle("is-open", !traceEl.hidden);
    });

    bindMessageBodyActions(row);

    row.querySelector("[data-open-review]")?.addEventListener("click", () => openAuxPane("changes"));
    row.querySelector('[data-action="copy"]')?.addEventListener("click", () => copyText(m.text || ""));
    row.querySelector('[data-action="share"]')?.addEventListener("click", () => shareText(state.activeSession?.title || "AGY Remote", m.text || ""));
    row.querySelector('[data-action="revert"]')?.addEventListener("click", async () => {
      if (!state.activeSessionId) return;
      haptic();
      const msgs = state.activeSession?.messages || [];
      const idx = msgs.findIndex((x) => x.id === m.id);
      const prevUserText = idx > 0 && msgs[idx - 1]?.role === "user" ? msgs[idx - 1].text : "";
      if (!window.confirm("Revert conversation to before this turn?")) return;
      try {
        const updated = await api(`/api/sessions/${encodeURIComponent(state.activeSessionId)}/revert`, {
          method: "POST",
          body: JSON.stringify({ messageId: m.id }),
        });
        state.activeSession = updated;
        renderChat();
        renderSidebar();
        if (prevUserText) {
          el.promptInput.value = prevUserText;
          autoSizePrompt();
          el.promptInput.focus();
        }
        showToast("Reverted");
      } catch (_) { showToast("Revert failed"); }
    });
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

  function bindMessageBodyActions(container) {
    container.querySelectorAll("[data-copy-code]").forEach((b) => {
      b.addEventListener("click", () => copyText(decodeURIComponent(b.dataset.copyCode)));
    });
    container.querySelectorAll("[data-run-code]").forEach((b) => {
      b.addEventListener("click", () => {
        const cmd = decodeURIComponent(b.dataset.runCode).trim();
        openAuxPane("terminal");
        setTimeout(() => sendTerminalKey(cmd + "\r"), 350);
        showToast("Sent to Terminal");
      });
    });
    container.querySelectorAll("[data-preview-file]").forEach((b) => {
      b.addEventListener("click", () => openRichFilePreview(decodeURIComponent(b.dataset.previewFile)));
    });
  }

  function buildTraceLabel(isStreaming, workedMs, stepCount, hasThoughts, thinkingTokens = 0, activeTool = null) {
    const dur = formatDuration(workedMs);
    if (isStreaming && activeTool) {
      const cmd = activeTool.summary ? `: ${String(activeTool.summary).slice(0, 32)}` : "";
      return `Running ${activeTool.name}${cmd} · ${dur}`;
    }
    const parts = [];
    if (isStreaming) parts.push(hasThoughts || thinkingTokens > 0 ? "Thinking" : "Working");
    else parts.push(hasThoughts || thinkingTokens > 0 ? "Thought" : "Worked");
    if (stepCount > 0) parts.push(`${stepCount} step${stepCount === 1 ? "" : "s"}`);
    if (thinkingTokens > 0 && !isStreaming) parts.push(`${thinkingTokens} tok`);
    parts.push(dur);
    return parts.join(" · ") + (isStreaming ? "..." : "");
  }

  function renderTraceHtml(toolCalls, thoughts, thinkingTokens = 0) {
    let html = "";
    if (thoughts && thoughts.trim()) {
      html += `<div class="trace-thought-block">${escapeHtml(thoughts.trim())}</div>`;
    } else if (thinkingTokens > 0) {
      html += `<div class="trace-thought-block" style="color:#71717a">Internal reasoning: ${thinkingTokens} thinking tokens (CLI summary mode).</div>`;
    }
    if (Array.isArray(toolCalls) && toolCalls.length > 0) {
      html += '<div class="trace-steps">';
      for (const tc of toolCalls) {
        const summary = tc.summary || (tc.args && typeof tc.args === "object" ? (tc.args.CommandLine || tc.args.command || tc.args.path || tc.args.Path || tc.args.file_path || tc.args.query || "") : "");
        const isRun = tc.status === "running";
        const durTxt = tc.durationSec != null ? `${Number(tc.durationSec).toFixed(1)}s` : "";
        html += `<div class="trace-step">
          <div class="trace-step-head">
            ${isRun ? '<span class="trace-step-dot"></span>' : '<span class="trace-step-ok">✓</span>'}
            <span>${escapeHtml(tc.name || "tool")}</span>
            ${durTxt ? `<span class="trace-step-dur">${escapeHtml(durTxt)}</span>` : ""}
          </div>
          ${summary ? `<div class="trace-step-cmd">${escapeHtml(String(summary).slice(0, 220))}</div>` : ""}
          ${tc.result ? `<div class="trace-step-res">${escapeHtml(String(tc.result).slice(0, 340))}</div>` : ""}
        </div>`;
      }
      html += "</div>";
    }
    return html;
  }

  function updateStreamingTimerUI(sid) {
    const st = state.streaming[sid];
    if (!st) return;
    const node = el.chatMessages.querySelector(`[data-msg-id="${st.assistantId}"] [data-role="worked"] span`);
    if (node) {
      const lastTc = st.toolCalls.length > 0 && st.toolCalls[st.toolCalls.length - 1]?.status === "running"
        ? st.toolCalls[st.toolCalls.length - 1] : null;
      node.textContent = buildTraceLabel(true, Date.now() - st.startedAt, st.toolCalls.length, Boolean(st.thoughts.trim()), st.thinkingTokens || 0, lastTc);
    }
  }

  function updateStreamingBodyUI(sid) {
    const st = state.streaming[sid];
    if (!st) return;
    const body = el.chatMessages.querySelector(`[data-msg-id="${st.assistantId}"] [data-role="body"]`);
    if (body) {
      body.innerHTML = renderMarkdown(st.text);
      bindMessageBodyActions(body);
      el.chatMessages.scrollTop = el.chatMessages.scrollHeight;
    }
  }

  function updateStreamingTraceUI(sid) {
    const st = state.streaming[sid];
    if (!st) return;
    const msgEl = el.chatMessages.querySelector(`[data-msg-id="${st.assistantId}"]`);
    const trace = msgEl?.querySelector('[data-role="trace"]');
    const btn = msgEl?.querySelector('[data-role="worked"]');
    if (trace) {
      trace.innerHTML = renderTraceHtml(st.toolCalls, st.thoughts, st.thinkingTokens || 0);
      trace.hidden = false;
    }
    if (btn) {
      btn.classList.add("is-open");
      if (!btn.querySelector(".thought-chev")) {
        btn.insertAdjacentHTML("beforeend", '<span class="thought-chev">›</span>');
      }
      updateStreamingTimerUI(sid);
    }
  }

  // -------------------------------------------------------------------------
  // Attachments & Autocomplete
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
        ${att.previewUrl ? `<img src="${att.previewUrl}" alt="">` : ""}
        <span class="mono">${escapeHtml(att.name)}</span>
        <button type="button" aria-label="Remove">×</button>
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
    if (!state.connected) { showToast("Not connected"); return; }
    showToast("Uploading...");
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
        showToast(`Attached: ${file.name}`);
      } catch (_) { showToast("Upload failed"); }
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
    if (val.startsWith("/") && !val.includes(" ")) {
      const q = val.toLowerCase();
      const matches = SLASH_COMMANDS.filter((c) => c.cmd.toLowerCase().startsWith(q));
      if (matches.length > 0) {
        el.autoPopover.innerHTML = `<div class="popover-head">Commands</div>`;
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

    const atMatch = val.match(/(?:^|\s)@([^\s]*)$/);
    if (atMatch && state.workspaceFilesCache.length > 0) {
      const q = atMatch[1].toLowerCase();
      const matches = state.workspaceFilesCache.filter((f) => f.name.toLowerCase().includes(q)).slice(0, 8);
      if (matches.length > 0) {
        el.autoPopover.innerHTML = `<div class="popover-head">Workspace Files</div>`;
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
      const sess = await api("/api/sessions", { method: "POST", body: JSON.stringify({ projectId: pid, title: "New Chat" }) });
      state.sessions.unshift({
        id: sess.id, projectId: sess.projectId, title: sess.title, status: "idle", unread: false, updatedAt: sess.updatedAt, messageCount: 0,
      });
      await loadSession(sess.id);
      closeMobileDrawers();
      el.promptInput.focus();
    } catch (_) { showToast("Service not connected"); }
  }

  function isCurrentRunning() { return Boolean(state.activeSessionId && state.streaming[state.activeSessionId]); }

  function updateSendButton() {
    const running = isCurrentRunning();
    const hasContent = el.promptInput.value.trim().length > 0 || state.attachments.length > 0;
    el.btnSend.classList.toggle("is-running", running);
    el.btnSend.classList.toggle("has-text", !running && hasContent);
    el.btnSend.setAttribute("aria-label", running ? "Stop" : "Send");
    if (running) {
      el.sendArrow.setAttribute("hidden", "");
      el.sendStop.removeAttribute("hidden");
    } else {
      el.sendArrow.removeAttribute("hidden");
      el.sendStop.setAttribute("hidden", "");
    }
  }

  async function sendPrompt() {
    if (isCurrentRunning()) {
      haptic();
      await api(`/api/sessions/${encodeURIComponent(state.activeSessionId)}/cancel`, { method: "POST" }).catch(() => {});
      showToast("Stopped");
      return;
    }

    let prompt = el.promptInput.value.trim();
    if (state.attachments.length > 0) {
      const refs = state.attachments.map((a) => `Attached file: ${a.path}`).join("\n");
      prompt = prompt ? `${prompt}\n\n${refs}` : refs;
    }
    if (!prompt) return;

    if (prompt === "/clear" && state.activeSessionId) {
      el.promptInput.value = "";
      autoSizePrompt();
      await clearCurrentChat();
      return;
    }

    if (!state.connected) { showToast("Starting background service..."); triggerStartBridge(); return; }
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
    } catch (_) { showToast("Failed to send"); }
  }

  async function clearCurrentChat() {
    if (!state.activeSessionId) return;
    await api(`/api/sessions/${encodeURIComponent(state.activeSessionId)}`, {
      method: "PATCH",
      body: JSON.stringify({ clearMessages: true }),
    }).catch(() => {});
    if (state.activeSession) { state.activeSession.messages = []; renderChat(); }
    showToast("Cleared");
  }

  function exportCurrentChat() {
    if (!state.activeSession) return;
    const title = state.activeSession.title || "AGY Remote Chat";
    const lines = [`# ${title}\n`];
    for (const m of state.activeSession.messages || []) {
      lines.push(m.role === "user" ? `## User\n${m.text}\n` : `## Assistant\n${m.text}\n`);
    }
    shareText(title, lines.join("\n"));
  }

  function autoSizePrompt() {
    el.promptInput.style.height = "auto";
    el.promptInput.style.height = Math.min(el.promptInput.scrollHeight, 150) + "px";
    updateSendButton();
  }

  // -------------------------------------------------------------------------
  // Right Auxiliary Pane + Resizer
  // -------------------------------------------------------------------------

  function applyAuxWidth() {
    if (window.innerWidth > 1020) el.auxPane.style.width = `${state.settings.auxWidth || 410}px`;
    else el.auxPane.style.width = "";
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
      theme: { background: "#000000", foreground: "#f5f5f7", cursor: "#0a84ff" },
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
        else if (msg.type === "exit") state.term.write(`\r\n\x1b[90m[Session exited (${msg.code}) — tap ↻ to restart]\x1b[0m\r\n`);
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

  // Git Changes & Diff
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
        el.changesSummary.textContent = "Not a Git repository";
        el.gitCommitBar.hidden = true;
        el.changesList.innerHTML = '<div style="color:#71717a;padding:12px 2px;font-size:13px">No Git repository detected.</div>';
        el.diffViewer.hidden = true;
        return;
      }

      el.changesSummary.innerHTML = `${escapeHtml(res.branch || "HEAD")} · ${count} file${count === 1 ? "" : "s"} · <span class="diff-add">+${res.insertions}</span> <span class="diff-del">-${res.deletions}</span>`;
      el.gitCommitBar.hidden = count === 0;
      const revAllBtn = document.getElementById("btn-git-revert-all");
      if (revAllBtn) revAllBtn.hidden = count === 0;
      el.changesList.innerHTML = "";
      if (count === 0) {
        el.changesList.innerHTML = '<div style="color:#71717a;padding:12px 2px;font-size:13px">Working tree clean.</div>';
        el.diffViewer.hidden = true;
        return;
      }
      for (const f of res.files) {
        const row = document.createElement("div");
        row.className = "file-row";
        row.style.padding = "6px 2px";
        row.innerHTML = `
          <span class="git-status-pill">${escapeHtml(f.status)}</span>
          <span class="file-row-name mono">${escapeHtml(f.path)}</span>
          <span><span class="diff-add">+${f.insertions}</span> <span class="diff-del">-${f.deletions}</span></span>
          <button type="button" class="git-revert-btn" title="Revert file">↩</button>
        `;
        row.addEventListener("click", (ev) => {
          if (ev.target.closest(".git-revert-btn")) return;
          loadFileDiff(f.path);
        });
        row.querySelector(".git-revert-btn").addEventListener("click", async (ev) => {
          ev.stopPropagation();
          haptic();
          if (!window.confirm(`Revert changes in ${f.path}?`)) return;
          try {
            await api("/api/git/discard", { method: "POST", body: JSON.stringify({ projectId: pid, file: f.path }) });
            showToast(`Reverted ${f.path}`);
            refreshGitChanges();
          } catch (_) { showToast("Revert failed"); }
        });
        el.changesList.appendChild(row);
      }
    } catch (_) {}
  }

  async function loadFileDiff(filePath) {
    const pid = state.activeProjectId || "";
    el.diffViewer.hidden = false;
    el.diffViewer.textContent = "Loading diff...";
    try {
      const res = await api(`/api/git/diff?projectId=${encodeURIComponent(pid)}&file=${encodeURIComponent(filePath)}`);
      const lines = (res.diff || "(No diff)").split("\n");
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
    el.filesList.innerHTML = '<div style="color:#71717a;padding:10px 2px">Loading...</div>';
    try {
      const res = await api(`/api/fs/list?path=${encodeURIComponent(dirPath)}&includeFiles=1`);
      state.currentFilesPath = res.path;
      el.filesPathLabel.textContent = res.path;
      el.filesList.innerHTML = "";
      for (const d of res.dirs || []) {
        const row = document.createElement("button");
        row.type = "button"; row.className = "file-row";
        row.innerHTML = `<span class="file-row-name">${escapeHtml(d.name)}/</span>`;
        row.addEventListener("click", () => loadWorkspaceFiles(d.path));
        el.filesList.appendChild(row);
      }
      for (const f of res.files || []) {
        const row = document.createElement("button");
        row.type = "button"; row.className = "file-row";
        row.innerHTML = `<span class="file-row-name mono">${escapeHtml(f.name)}</span>`;
        row.addEventListener("click", () => previewWorkspaceFile(f.path));
        el.filesList.appendChild(row);
      }
    } catch (e) { el.filesList.innerHTML = `<div style="color:#ff453a;padding:10px 2px">${escapeHtml(e.message)}</div>`; }
  }

  function formatBytes(bytes) {
    if (!bytes) return "";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  let currentPreviewRawUrl = "";

  async function openRichFilePreview(filePath) {
    haptic();
    const titleEl = document.getElementById("preview-title");
    const metaEl = document.getElementById("preview-meta");
    const bodyEl = document.getElementById("preview-body");
    const extBtn = document.getElementById("btn-preview-external");
    const cleanName = decodeURIComponent(String(filePath || "").split("/").pop() || "Preview");
    titleEl.textContent = cleanName;
    metaEl.textContent = "Loading...";
    bodyEl.innerHTML = '<div style="color:#8e8e93;padding:24px 0;text-align:center">Loading preview...</div>';
    currentPreviewRawUrl = "";
    extBtn.hidden = true;
    if (!el.previewDialog.open) el.previewDialog.showModal();

    try {
      const res = await api(`/api/fs/preview?path=${encodeURIComponent(filePath)}`);
      titleEl.textContent = res.name || cleanName;
      const metaParts = [formatBytes(res.size)];
      if (res.kind === "docx" && res.imageCount) metaParts.push(`${res.imageCount} image${res.imageCount > 1 ? "s" : ""}`);
      metaEl.textContent = metaParts.filter(Boolean).join(" · ");

      if (res.rawUrl) {
        const tok = state.settings.token ? `&token=${encodeURIComponent(state.settings.token)}` : "";
        currentPreviewRawUrl = apiBase() + res.rawUrl + tok;
        extBtn.hidden = false;
      }

      if (res.kind === "docx") {
        bodyEl.innerHTML = `<div class="docx-view">${res.html || ""}</div>`;
      } else if (res.kind === "image") {
        bodyEl.innerHTML = `<div class="preview-img-wrap"><img src="${escapeHtml(currentPreviewRawUrl)}" alt="${escapeHtml(res.name || "")}"></div>`;
      } else if (res.kind === "markdown") {
        bodyEl.innerHTML = `<div class="agent-body">${renderMarkdown(res.content || "")}</div>`;
        bindMessageBodyActions(bodyEl);
      } else if (res.kind === "html") {
        bodyEl.innerHTML = `<iframe class="preview-iframe" sandbox="allow-same-origin" src="${escapeHtml(currentPreviewRawUrl)}"></iframe>`;
      } else if (res.kind === "pdf") {
        bodyEl.innerHTML = `<div style="text-align:center;padding:24px 0;color:#a1a1aa">
          <p style="margin:0 0 14px">PDF document (${escapeHtml(formatBytes(res.size))})</p>
          <button type="button" class="primary-btn" id="btn-open-pdf-ext">Open PDF</button>
        </div>`;
        bodyEl.querySelector("#btn-open-pdf-ext")?.addEventListener("click", () => openExternal(currentPreviewRawUrl));
      } else if (res.kind === "binary") {
        bodyEl.innerHTML = `<div style="text-align:center;padding:24px 0;color:#a1a1aa">
          <p style="margin:0 0 14px">Binary file (${escapeHtml(formatBytes(res.size))})</p>
          <button type="button" class="primary-btn" id="btn-open-bin-ext">Download / Open</button>
        </div>`;
        bodyEl.querySelector("#btn-open-bin-ext")?.addEventListener("click", () => openExternal(currentPreviewRawUrl));
      } else {
        bodyEl.innerHTML = `<pre class="preview-code">${escapeHtml(res.content || "")}</pre>`;
      }
    } catch (e) {
      metaEl.textContent = "Error";
      bodyEl.innerHTML = `<div style="color:#ff6961;padding:12px 0">${escapeHtml(e.message || "Could not preview file")}</div>`;
    }
  }

  async function previewWorkspaceFile(filePath) {
    if (/\.(docx|png|jpe?g|gif|webp|svg|bmp|pdf|html?|md|markdown)$/i.test(filePath)) {
      openRichFilePreview(filePath);
      return;
    }
    state.previewFilePath = filePath;
    el.filePreviewBox.hidden = false;
    el.filePreviewName.textContent = filePath.split("/").pop();
    el.filePreviewCode.textContent = "Loading...";
    try {
      const res = await api(`/api/fs/preview?path=${encodeURIComponent(filePath)}`);
      if (res.kind === "binary") {
        el.filePreviewBox.hidden = true;
        openRichFilePreview(filePath);
        return;
      }
      el.filePreviewCode.textContent = res.content || "";
    } catch (e) { el.filePreviewCode.textContent = e.message; }
  }

  // -------------------------------------------------------------------------
  // Device & Tools Dialog (Storage, Toolchains, Termux:API, Permissions, Usage)
  // -------------------------------------------------------------------------

  let deviceJobPollTimer = null;

  function openDeviceDialog() {
    if (!el.deviceDialog.open) el.deviceDialog.showModal();
    refreshDeviceCapabilities();
  }

  async function refreshDeviceCapabilities() {
    if (!state.connected) {
      showToast("Service not connected");
      return;
    }
    let apiAppParam = "";
    try {
      if (nativeBridge()?.isTermuxApiInstalled) {
        apiAppParam = `?termuxApiApp=${nativeBridge().isTermuxApiInstalled() ? "1" : "0"}`;
      }
    } catch (_) {}

    try {
      const caps = await api(`/api/device/capabilities${apiAppParam}`);
      document.getElementById("cfg-allow-non-ws").checked = Boolean(caps.agentSettings?.allowNonWorkspaceAccess);
      document.getElementById("cfg-use-g1-credits").checked = Boolean(caps.agentSettings?.useG1Credits);

      const stGranted = Boolean(caps.storage?.granted);
      document.getElementById("dev-storage-sub").textContent = stGranted
        ? "Granted (~/storage/shared)"
        : "Not granted — tap Grant to access Downloads & Photos";
      document.getElementById("btn-dev-storage").hidden = stGranted;

      const pkgOk = Boolean(caps.termuxApi?.package);
      const appOk = caps.termuxApi?.app !== false;
      document.getElementById("dev-api-sub").textContent = pkgOk && appOk
        ? "Ready"
        : !pkgOk && !appOk
          ? "Install both package and Termux:API app"
          : !pkgOk
            ? "Install termux-api package"
            : "Install Termux:API companion app";
      document.getElementById("btn-dev-api-pkg").hidden = pkgOk;
      document.getElementById("btn-dev-api-app").hidden = appOk;

      const list = document.getElementById("dev-tools-list");
      list.innerHTML = "";
      for (const t of (caps.tools || []).filter((x) => x.id !== "termux-api")) {
        const row = document.createElement("div");
        row.className = "tool-row";
        row.innerHTML = `
          <div class="tool-row-info">
            <div class="tool-row-name">${escapeHtml(t.label)}</div>
          </div>
          ${t.installed
            ? '<span class="tool-badge-ok">Installed</span>'
            : `<button type="button" class="ghost-btn wiz-action" data-install-tool="${escapeHtml(t.id)}">Install</button>`}
        `;
        row.querySelector("[data-install-tool]")?.addEventListener("click", () => startDeviceInstall([t.id]));
        list.appendChild(row);
      }

      if (Array.isArray(caps.jobs) && caps.jobs.length > 0) {
        pollDeviceJob(caps.jobs[0].id);
      }
    } catch (e) {
      showToast("Update background service first");
    }
  }

  async function startDeviceInstall(ids) {
    haptic();
    try {
      const res = await api("/api/device/install", { method: "POST", body: JSON.stringify({ ids }) });
      if (res.jobId) {
        showToast(`Installing ${res.title}...`);
        pollDeviceJob(res.jobId);
      }
    } catch (e) {
      showToast("Could not start install");
    }
  }

  function pollDeviceJob(jobId) {
    const banner = document.getElementById("device-job-banner");
    const titleEl = document.getElementById("device-job-title");
    const lineEl = document.getElementById("device-job-line");
    banner.hidden = false;
    clearInterval(deviceJobPollTimer);
    const tick = async () => {
      try {
        const j = await api(`/api/jobs/${encodeURIComponent(jobId)}`);
        titleEl.textContent = j.status === "running" ? `Installing ${j.title}...` : `${j.title}: ${j.status}`;
        lineEl.textContent = j.lastLine || "";
        if (j.status !== "running") {
          clearInterval(deviceJobPollTimer);
          setTimeout(() => { banner.hidden = true; }, 2200);
          showToast(j.status === "done" ? "Installed" : "Install failed");
          refreshDeviceCapabilities();
        }
      } catch (_) {
        clearInterval(deviceJobPollTimer);
        banner.hidden = true;
      }
    };
    tick();
    deviceJobPollTimer = setInterval(tick, 1800);
  }

  async function refreshAccountUsage() {
    const box = document.getElementById("dev-usage-box");
    box.textContent = "Checking usage...";
    try {
      const res = await api("/api/usage");
      box.textContent = res.text || "(No usage info)";
    } catch (e) {
      box.textContent = "Could not load usage.";
    }
  }

  async function refreshPlugins() {
    el.pluginsContent.innerHTML = '<div style="color:#71717a;padding:10px 2px">Loading...</div>';
    try {
      const res = await api("/api/plugins");
      el.pluginsContent.innerHTML = `
        <div class="plugins-block"><h3>MCP Servers</h3><pre>${escapeHtml(res.mcp || "(None)")}</pre></div>
        <div class="plugins-block"><h3>Plugins</h3><pre>${escapeHtml(res.plugins || "(None)")}</pre></div>
        <div class="plugins-block"><h3>Agents</h3><pre>${escapeHtml(res.agents || "(None)")}</pre></div>
      `;
    } catch (e) { el.pluginsContent.innerHTML = `<div style="color:#ff453a;padding:10px 2px">${escapeHtml(e.message)}</div>`; }
  }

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
        <button type="button" class="primary-btn" data-run style="padding:5px 10px;font-size:12px">Run</button>
        <button type="button" class="flat-icon-btn" data-del title="Delete" style="color:#ff453a">×</button>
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

  function openProjectDialog() {
    const saved = document.getElementById("saved-projects-list");
    saved.innerHTML = "";
    for (const p of state.projects) {
      const row = document.createElement("div");
      row.className = "file-row";
      row.innerHTML = `
        <span class="file-row-name"><strong>${escapeHtml(p.name)}</strong><br><small class="mono" style="color:#71717a">${escapeHtml(p.path)}</small></span>
        ${p.id === state.activeProjectId ? '<span style="color:#0a84ff;font-weight:700">✓</span>' : ""}
        ${state.projects.length > 1 ? '<button type="button" class="flat-icon-btn" data-del-proj style="color:#ff453a">×</button>' : ""}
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
    box.innerHTML = '<div style="color:#71717a;font-size:12.5px;padding:6px 0">Loading...</div>';
    try {
      const res = await api(`/api/fs/list?path=${encodeURIComponent(path)}`);
      document.getElementById("proj-path-input").value = res.path;
      box.innerHTML = "";
      if (res.parent) {
        const up = document.createElement("button");
        up.type = "button"; up.className = "file-row"; up.textContent = ".. (Up)";
        up.addEventListener("click", () => browseProjectDir(res.parent));
        box.appendChild(up);
      }
      for (const d of res.dirs || []) {
        const b = document.createElement("button");
        b.type = "button"; b.className = "file-row"; b.textContent = `${d.name}/`;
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
    renderAuthUI();
    el.settingsDialog.showModal();
    if (state.connected) checkAuthStatus(false, false);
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
    if (!SR) { showToast("Voice input unavailable"); return; }
    const r = new SR();
    r.lang = "en-US";
    r.onresult = (e) => window.__onAndroidVoiceResult(e.results?.[0]?.[0]?.transcript || "");
    r.start();
    showToast("Listening...");
  }

  function triggerStartBridge() {
    haptic();
    if (nativeBridge()?.startTermuxBridge) {
      nativeBridge().startTermuxBridge();
      showToast("Starting background service...");
      setTimeout(syncAll, 1600);
    } else {
      showToast("Run in Termux: agy-bridge start");
    }
  }

  // -------------------------------------------------------------------------
  // Event Wiring
  // -------------------------------------------------------------------------

  el.chatMessages.addEventListener("scroll", () => {
    const dist = el.chatMessages.scrollHeight - el.chatMessages.scrollTop - el.chatMessages.clientHeight;
    el.scrollBottomBtn.hidden = dist < 140;
  });
  el.scrollBottomBtn.addEventListener("click", () => { el.chatMessages.scrollTop = el.chatMessages.scrollHeight; });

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
  if (el.popoverBackdrop) el.popoverBackdrop.addEventListener("click", closeAllPopovers);

  // Touch-First Edge Swipe Gestures (Portrait & Tablet)
  (() => {
    let sx = 0;
    let sy = 0;
    let tracking = false;
    let blocked = false;
    document.addEventListener("touchstart", (e) => {
      if (e.touches.length !== 1 || document.querySelector("dialog[open]")) { tracking = false; return; }
      const t = e.touches[0];
      sx = t.clientX;
      sy = t.clientY;
      tracking = true;
      blocked = Boolean(e.target.closest(".term-keybar-scroll, .code-block pre, .md-table-wrap, .diff-viewer"));
    }, { passive: true });
    document.addEventListener("touchend", (e) => {
      if (!tracking || blocked || !e.changedTouches.length) return;
      tracking = false;
      const t = e.changedTouches[0];
      const dx = t.clientX - sx;
      const dy = t.clientY - sy;
      if (Math.abs(dx) < 55 || Math.abs(dx) < Math.abs(dy) * 1.45) return;
      const sidebarOpen = el.app.classList.contains("sidebar-open");
      const auxOpen = el.app.classList.contains("aux-open");
      if (!sidebarOpen && !auxOpen && sx <= 34 && dx >= 58 && window.innerWidth <= 840) {
        haptic();
        el.app.classList.add("sidebar-open");
        el.backdrop.hidden = false;
      } else if (sidebarOpen && dx <= -55) {
        haptic();
        closeMobileDrawers();
      } else if (auxOpen && window.innerWidth <= 1020 && dx >= 80) {
        haptic();
        closeAuxPane();
      }
    }, { passive: true });
  })();

  document.getElementById("btn-search-toggle").addEventListener("click", () => {
    el.searchWrap.hidden = !el.searchWrap.hidden;
    if (!el.searchWrap.hidden) el.searchInput.focus();
    else { el.searchInput.value = ""; state.searchQuery = ""; renderSidebar(); }
  });
  el.searchInput.addEventListener("input", () => { state.searchQuery = el.searchInput.value; renderSidebar(); });

  document.getElementById("btn-new-chat").addEventListener("click", createNewChat);
  document.getElementById("nav-device").addEventListener("click", () => { closeMobileDrawers(); openDeviceDialog(); });
  document.getElementById("nav-automations").addEventListener("click", () => { closeMobileDrawers(); openAutomationsDialog(); });
  document.getElementById("nav-plugins").addEventListener("click", () => { closeMobileDrawers(); openAuxPane("plugins"); });
  document.getElementById("btn-workspace-picker").addEventListener("click", openProjectDialog);
  document.getElementById("btn-add-project").addEventListener("click", openProjectDialog);
  document.getElementById("btn-open-settings").addEventListener("click", openSettingsDialog);
  el.statusPill.addEventListener("click", triggerStartBridge);

  document.getElementById("btn-nav-chat").addEventListener("click", () => {
    haptic();
    document.getElementById("btn-nav-chat").classList.add("is-active");
    document.getElementById("btn-nav-term").classList.remove("is-active");
    closeAuxPane();
    closeMobileDrawers();
  });
  document.getElementById("btn-nav-term").addEventListener("click", () => {
    haptic();
    document.getElementById("btn-nav-term").classList.add("is-active");
    document.getElementById("btn-nav-chat").classList.remove("is-active");
    closeMobileDrawers();
    openAuxPane("terminal");
  });
  document.getElementById("btn-toggle-aux").addEventListener("click", () => {
    haptic();
    if (el.app.classList.contains("aux-open")) closeAuxPane();
    else openAuxPane(state.settings.auxTab || "terminal");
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
    syncPopoverBackdrop();
  });
  el.morePopover.querySelectorAll("[data-more]").forEach((b) => {
    b.addEventListener("click", async () => {
      const act = b.dataset.more;
      closeAllPopovers();
      if (act === "rename") openRenameDialog();
      else if (act === "export") exportCurrentChat();
      else if (act === "changes") openAuxPane("changes");
      else if (act === "files") openAuxPane("files");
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

  document.getElementById("btn-plus").addEventListener("click", (e) => {
    e.stopPropagation(); haptic();
    const wasHidden = el.plusPopover.hidden;
    closeAllPopovers();
    el.plusPopover.hidden = !wasHidden;
    syncPopoverBackdrop();
  });
  document.getElementById("btn-model-picker").addEventListener("click", (e) => {
    e.stopPropagation(); haptic();
    const wasHidden = el.modelPopover.hidden;
    closeAllPopovers();
    el.modelPopover.hidden = !wasHidden;
    if (!el.modelPopover.hidden) renderModelList();
    syncPopoverBackdrop();
  });
  document.getElementById("btn-mode-picker").addEventListener("click", (e) => {
    e.stopPropagation(); haptic();
    const wasHidden = el.modePopover.hidden;
    closeAllPopovers();
    el.modePopover.hidden = !wasHidden;
    syncPopoverBackdrop();
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".popover-menu") && !e.target.closest(".meta-text-btn") && !e.target.closest("#btn-plus") && !e.target.closest("#btn-more-menu")) {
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
      else if (b.dataset.plus === "open-changes") openAuxPane("changes");
    });
  });
  el.hiddenFileInput.addEventListener("change", () => {
    const f = el.hiddenFileInput.files?.[0];
    el.hiddenFileInput.value = "";
    if (f) handleFileUpload(f);
  });

  document.getElementById("btn-refresh-models").addEventListener("click", () => refreshModels(true));
  document.querySelectorAll(".effort-opt").forEach((b) => b.addEventListener("click", () => selectEffort(b.dataset.effort || "")));
  document.querySelectorAll(".mode-choice").forEach((b) => b.addEventListener("click", () => selectMode(b.dataset.mode)));

  el.promptInput.addEventListener("input", () => { autoSizePrompt(); updateAutocomplete(); });
  el.promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && window.innerWidth >= 768) { e.preventDefault(); sendPrompt(); }
  });
  el.btnSend.addEventListener("click", sendPrompt);
  document.getElementById("btn-mic").addEventListener("click", startVoice);

  document.getElementById("btn-git-commit").addEventListener("click", async () => {
    const msg = el.gitCommitMsg.value.trim();
    if (!msg) { showToast("Enter a commit message"); return; }
    haptic();
    try {
      await api("/api/git/commit", { method: "POST", body: JSON.stringify({ projectId: state.activeProjectId || "", message: msg }) });
      el.gitCommitMsg.value = "";
      showToast("Committed");
      refreshGitChanges();
    } catch (_) { showToast("Commit failed"); }
  });
  document.getElementById("btn-git-push").addEventListener("click", async () => {
    haptic();
    showToast("Pushing...");
    try {
      await api("/api/git/push", { method: "POST", body: JSON.stringify({ projectId: state.activeProjectId || "" }) });
      showToast("Pushed");
    } catch (_) { showToast("Push failed"); }
  });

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

  document.getElementById("btn-refresh-changes").addEventListener("click", refreshGitChanges);
  document.getElementById("btn-git-revert-all").addEventListener("click", async () => {
    haptic();
    if (!window.confirm("Revert all uncommitted changes in this workspace?")) return;
    try {
      await api("/api/git/discard", { method: "POST", body: JSON.stringify({ projectId: state.activeProjectId || "", all: true }) });
      showToast("Reverted all changes");
      refreshGitChanges();
    } catch (_) { showToast("Revert failed"); }
  });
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
    showToast("Attached to prompt");
  });

  document.querySelectorAll("[data-close-dialog]").forEach((b) => {
    b.addEventListener("click", () => document.getElementById(b.dataset.closeDialog)?.close());
  });
  document.getElementById("btn-termux-start").addEventListener("click", triggerStartBridge);
  document.getElementById("btn-termux-autoinstall").addEventListener("click", () => {
    haptic();
    if (nativeBridge()?.autoInstallBridge) {
      nativeBridge().autoInstallBridge();
      showToast("Updating background service...");
      setTimeout(syncAll, 6000);
    } else {
      showToast("Available in Android app");
    }
  });
  document.getElementById("btn-open-device").addEventListener("click", () => {
    el.settingsDialog.close();
    openDeviceDialog();
  });
  document.getElementById("btn-open-wizard").addEventListener("click", () => {
    el.settingsDialog.close();
    openWizard();
  });

  // Device & Tools Actions
  document.getElementById("cfg-allow-non-ws").addEventListener("change", async (e) => {
    try {
      await api("/api/agent-settings", { method: "POST", body: JSON.stringify({ allowNonWorkspaceAccess: e.target.checked }) });
      showToast(e.target.checked ? "Outside workspace enabled" : "Workspace-only mode");
    } catch (_) { showToast("Could not save setting"); }
  });
  document.getElementById("cfg-use-g1-credits").addEventListener("change", async (e) => {
    try {
      await api("/api/agent-settings", { method: "POST", body: JSON.stringify({ useG1Credits: e.target.checked }) });
      showToast(e.target.checked ? "G1 AI Credits enabled" : "G1 AI Credits disabled");
    } catch (_) { showToast("Could not save setting"); }
  });
  document.getElementById("btn-dev-storage").addEventListener("click", async () => {
    haptic();
    try {
      await api("/api/device/storage", { method: "POST" });
      showToast("Approve storage prompt in Android");
      setTimeout(refreshDeviceCapabilities, 3000);
    } catch (_) { showToast("Could not request storage"); }
  });
  document.getElementById("btn-dev-api-pkg").addEventListener("click", () => startDeviceInstall(["termux-api"]));
  document.getElementById("btn-dev-api-app").addEventListener("click", () => {
    haptic();
    if (nativeBridge()?.openTermuxApiDownloadPage) nativeBridge().openTermuxApiDownloadPage();
    else openExternal("https://github.com/termux/termux-api/releases/latest");
  });
  document.getElementById("btn-dev-install-essentials").addEventListener("click", () => startDeviceInstall(["git", "node", "python", "cli"]));
  document.getElementById("btn-dev-refresh").addEventListener("click", refreshDeviceCapabilities);
  document.getElementById("btn-dev-refresh-usage").addEventListener("click", refreshAccountUsage);
  document.getElementById("btn-preview-external").addEventListener("click", () => {
    if (currentPreviewRawUrl) openExternal(currentPreviewRawUrl);
  });

  // Setup Wizard Actions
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
    btn.textContent = "Installing...";
    desc.textContent = "Setting up background service...";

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
          btn.textContent = "Install";
          await syncAll();
          await refreshWizardState();
          showToast("Connected");
          return;
        }
      } catch (_) {}
      if (!dispatched || tries >= 10) {
        clearInterval(wizardPollTimer);
        btn.disabled = false;
        btn.textContent = "Retry";
        desc.textContent = "First-time Termux unlock required";
        document.getElementById("wiz-unlock-box").hidden = false;
      }
    }, 1500);
  });
  document.getElementById("btn-wiz-unlock-termux").addEventListener("click", () => {
    haptic();
    copyText(BOOTSTRAP_UNLOCK_CMD);
    showToast("Copied — paste in Termux and press Enter");
    setTimeout(() => nativeBridge()?.openTermux?.(), 350);
  });
  document.getElementById("btn-wiz-install-agy").addEventListener("click", async () => {
    haptic();
    const btn = document.getElementById("btn-wiz-install-agy");
    const desc = document.getElementById("wiz-desc-agy");
    btn.disabled = true;
    btn.textContent = "Installing...";
    desc.textContent = "Downloading and installing...";
    try {
      const res = await api("/api/install-agy", { method: "POST" });
      await syncAll();
      await refreshWizardState();
      if (res.agyFound) showToast("CLI installed");
      else desc.textContent = "Installation failed, please retry";
    } catch (_) {
      desc.textContent = "Update the service first, then retry";
      showToast("Install failed");
    } finally {
      btn.disabled = false;
      btn.textContent = "Install";
    }
  });
  document.getElementById("btn-wiz-open-term").addEventListener("click", () => {
    el.wizardDialog.close();
    openAuthDialog();
  });
  document.getElementById("btn-settings-google-auth").addEventListener("click", () => {
    el.settingsDialog.close();
    openAuthDialog();
  });
  document.getElementById("btn-settings-google-logout").addEventListener("click", signOutGoogle);

  document.getElementById("btn-google-signin").addEventListener("click", () => startGoogleSignIn("google"));
  document.getElementById("btn-gcp-signin").addEventListener("click", () => startGoogleSignIn("gcp"));
  document.getElementById("btn-auth-paste").addEventListener("click", pasteAuthCode);
  document.getElementById("btn-auth-submit").addEventListener("click", submitAuthCode);
  document.getElementById("auth-code-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); submitAuthCode(); }
  });
  document.getElementById("btn-auth-reopen").addEventListener("click", () => {
    if (state.authUrl) openExternal(state.authUrl);
  });
  document.getElementById("btn-auth-copy-url").addEventListener("click", () => {
    if (state.authUrl) copyText(state.authUrl);
  });
  const dismissAuthDialog = () => {
    state.authPromptDismissed = true;
    el.authDialog.close();
  };
  document.getElementById("btn-auth-close").addEventListener("click", dismissAuthDialog);
  document.getElementById("btn-auth-skip").addEventListener("click", dismissAuthDialog);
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

  document.getElementById("btn-termux-stop").addEventListener("click", () => { nativeBridge()?.stopTermuxBridge?.(); showToast("Stopped"); });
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
    showToast("Saved");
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
      showToast(`Added: ${proj.name}`);
    } catch (_) { showToast("Could not add folder"); }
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

  try { nativeBridge()?.keepScreenOn?.(Boolean(state.settings.keepAwake)); } catch (_) {}
  updateComposerControls();
  updateSendButton();
  if (state.settings.auxOpen && window.innerWidth > 1020) {
    openAuxPane(state.settings.auxTab || "terminal");
  }
  syncAll();
})();
