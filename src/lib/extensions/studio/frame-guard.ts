/**
 * Before the extension runs: the WebView's own menu (Refresh, Back, Inspect)
 * and its reload keys do nothing in the frame, as in the Studio around it
 * (lib/host/browser-chrome.ts). Text fields keep cut, copy and paste.
 * Registered first, in the capture phase, so the extension cannot get ahead of it.
 */
export const frameGuard = [
  "(()=>{const editable=(t)=>t instanceof Element&&(t.isContentEditable||!!t.closest('input,textarea,[contenteditable]'));",
  "addEventListener('contextmenu',(e)=>{if(!editable(e.target)&&!String(getSelection()||'').trim())e.preventDefault();},true);",
  "addEventListener('keydown',(e)=>{const k=e.key.toLowerCase();const mod=e.ctrlKey||e.metaKey;",
  "if(k==='f5'||k==='browserrefresh'||k==='browserback'||k==='browserforward'||(mod&&(k==='r'||k==='p')))e.preventDefault();},true);})();",
].join("");
