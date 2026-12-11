/* The cue that a sheet scrolls: while content lies below the foot of a scroll area it carries `data-more-below`,
   and the stylesheet draws a shadow along its foot. An improvement on the current game, which shows nothing. */

/** Content within this many pixels of the foot is at the foot. */
const SLACK = 1;

/** Keeps `data-more-below` on a scroll area true to what lies below its window: as it is scrolled, as its content
 *  is drawn again, as it is shown, and as the view changes size. Returns the call that gives it up. */
export function mountScrollCue(el: HTMLElement): () => void {
  const view = el.ownerDocument.defaultView!;
  const update = (): void => { el.toggleAttribute('data-more-below', el.scrollHeight - el.clientHeight - el.scrollTop > SLACK); };
  const observer = new view.MutationObserver(update);
  observer.observe(el, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style', 'hidden', 'class'] });
  // An area filled before it is on the page has no size until it is: where the browser can tell of that, it does.
  const sized = view.ResizeObserver === undefined ? null : new view.ResizeObserver(update);
  sized?.observe(el);
  el.addEventListener('scroll', update, { passive: true });
  view.addEventListener('resize', update);
  update();
  return () => {
    observer.disconnect();
    sized?.disconnect();
    el.removeEventListener('scroll', update);
    view.removeEventListener('resize', update);
  };
}

/** The same for an area that scrolls sideways (a row of tabs): `data-more-left` and `data-more-right` say at which of
 *  its edges it is cut, and the stylesheet draws the cue there. Returns the call that gives it up. */
export function mountSideCue(el: HTMLElement): () => void {
  const view = el.ownerDocument.defaultView!;
  const update = (): void => {
    el.toggleAttribute('data-more-left', el.scrollLeft > SLACK);
    el.toggleAttribute('data-more-right', el.scrollWidth - el.clientWidth - el.scrollLeft > SLACK);
  };
  const observer = new view.MutationObserver(update);
  observer.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'data-fit'] });
  const sized = view.ResizeObserver === undefined ? null : new view.ResizeObserver(update);
  sized?.observe(el);
  el.addEventListener('scroll', update, { passive: true });
  update();
  return () => {
    observer.disconnect();
    sized?.disconnect();
    el.removeEventListener('scroll', update);
  };
}
