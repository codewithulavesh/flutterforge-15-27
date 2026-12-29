// Runs in the preview origin. Only Studio may request visible accessibility bounds.
(event => {
  if (event.source !== window.parent || !origins.includes(event.origin)
      || event.data?.type !== 'flutterforge:targets' || typeof event.data.id !== 'string'
      || event.data.id.length > 64) return;
  const root = document.querySelector('flt-glass-pane')?.shadowRoot || document;
  const query = selector => [...new Set([...document.querySelectorAll(selector), ...root.querySelectorAll(selector)])];
  query('flt-semantics-placeholder')[0]?.click();
  const items = [];
  for (const node of query('flt-semantics,button,a,[role="button"],h1,h2,h3')) {
    if (items.length >= 160) break;
    const {x,y,width,height} = node.getBoundingClientRect();
    if (width < 2 || height < 2 || x >= innerWidth || y >= innerHeight || x+width <= 0 || y+height <= 0
        || node.closest('[aria-hidden="true"],[contenteditable="true"]') || node.checkVisibility?.() === false) continue;
    const role = node.getAttribute('role') || '';
    const label = node.getAttribute('aria-label') || node.getAttribute('title')
      || (!node.children.length ? node.textContent : '');
    if (!label?.trim() || role === 'textbox' || node.querySelector('input,textarea')) continue;
    items.push({x,y,width,height,label:label.trim().slice(0,120),role:role.slice(0,30)});
  }
  window.parent.postMessage({type:'flutterforge:bounds', id:event.data.id, items,
    width:innerWidth, height:innerHeight}, event.origin);
})
