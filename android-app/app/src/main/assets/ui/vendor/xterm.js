/* Built-in fallback terminal (replaced with official @xterm/xterm in CI APK build) */
(function (global) {
  if (global.Terminal) return;
  const ANSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g;
  class FallbackTerminal {
    constructor(opts = {}) {
      this.options = opts;
      this.cols = 90;
      this.rows = 28;
      this._listeners = [];
      this._out = null;
      this._input = null;
    }
    loadAddon() {}
    open(container) {
      container.innerHTML = "";
      const wrap = document.createElement("div");
      wrap.className = "fallback-term";
      const out = document.createElement("pre");
      out.className = "fallback-term-out";
      const inp = document.createElement("input");
      inp.className = "fallback-term-in";
      inp.type = "text";
      inp.placeholder = "Komut yaz ve Enter'a bas...";
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          const v = inp.value + "\r";
          inp.value = "";
          this._emit(v);
        }
      });
      wrap.appendChild(out);
      wrap.appendChild(inp);
      container.appendChild(wrap);
      this._out = out;
      this._input = inp;
    }
    onData(fn) { this._listeners.push(fn); }
    _emit(data) { this._listeners.forEach((fn) => fn(data)); }
    write(chunk) {
      if (!this._out) return;
      const clean = String(chunk).replace(ANSI_RE, "");
      this._out.textContent += clean;
      if (this._out.textContent.length > 40000) {
        this._out.textContent = this._out.textContent.slice(-30000);
      }
      this._out.scrollTop = this._out.scrollHeight;
    }
    clear() { if (this._out) this._out.textContent = ""; }
    focus() { this._input?.focus(); }
  }
  global.Terminal = FallbackTerminal;
})(window);
