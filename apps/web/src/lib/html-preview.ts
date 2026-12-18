/** No same-origin: document scripts run in an opaque origin and cannot reach EdgeEver.
 *  Do not add allow-same-origin, top-navigation, popups, or forms. */
export const HTML_PREVIEW_IFRAME_SANDBOX = "allow-scripts";

export const HTML_PREVIEW_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "connect-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

const CSP_META = `<meta http-equiv="Content-Security-Policy" content="${HTML_PREVIEW_CSP}">`;

/** Put our policy before all author markup so later meta tags cannot loosen it. */
export const buildHtmlPreviewSrcdoc = (html: string) => {
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? "";
  return `${doctype}${CSP_META}${html.slice(doctype.length)}`;
};
