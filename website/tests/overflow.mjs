// (The off-screen skip link is left out.) No element sticks out of the viewport, except inside a box that scrolls sideways on purpose.
// (The pages clip overflow-x, so document.scrollWidth can never show a problem.)
export function noOverflow(page) {
  return page.evaluate(() => {
    const w = window.innerWidth;
    const scrolls = (el) => {
      for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
        if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return true;
      }
      return false;
    };
    const out = [];
    for (const el of document.body.querySelectorAll("*")) {
      const r = el.getBoundingClientRect();
      if (el.matches(".skip") || !r.width || !r.height || getComputedStyle(el).visibility === "hidden") continue;
      if ((r.right > w + 1 || r.left < -1) && !scrolls(el)) out.push(el.tagName.toLowerCase() + "." + el.className);
    }
    return out.length ? out.slice(0, 5).join(" ") : "";
  });
}
