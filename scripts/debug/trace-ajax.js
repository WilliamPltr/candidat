// Logs the start and success of the portal's WCN.ajax calls into window.__candidatTrace
// (Morgan Stanley / tal.net). Keeps WCN.ajax's own properties (handle_errors_on_complete...).
(() => {
  const t0 = (window.__candidatT0 ??= performance.now());
  window.__candidatTrace ??= [];
  if (!window.WCN?.ajax || WCN.ajax.__traced) return "skip";
  const ajax = WCN.ajax;
  const wrapped = function (opts) {
    window.__candidatTrace.push({ t: Math.round(performance.now() - t0), what: "AJAX start" });
    const success = opts.success;
    opts.success = function (...a) {
      window.__candidatTrace.push({ t: Math.round(performance.now() - t0), what: "AJAX success" });
      return success?.apply(this, a);
    };
    return ajax.apply(this, arguments);
  };
  Object.assign(wrapped, ajax, { __traced: true });
  WCN.ajax = wrapped;
  return "ok";
})();
