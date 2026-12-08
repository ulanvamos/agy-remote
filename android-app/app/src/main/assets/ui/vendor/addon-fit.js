/* Built-in FitAddon fallback (replaced with official @xterm/addon-fit in CI APK build) */
(function (global) {
  if (global.FitAddon) return;
  class FitAddon {
    activate() {}
    fit() {}
  }
  global.FitAddon = { FitAddon };
})(window);
