/**
 * Tap feedback: a dot leaves the tapped button and drops into whichever cart target is on screen.
 * Decoration only: the cart is already updated when it starts, and it is skipped with reduced motion.
 */
export function flyToCart(from: Element) {
  const root = from.closest(".sf-root");
  if (!root || typeof Element.prototype.animate !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const target = [...root.querySelectorAll("[data-cart-target]")].map((el) => el.getBoundingClientRect()).find((r) => r.width > 0 && r.bottom > 0 && r.top < window.innerHeight);
  if (!target) return;
  const a = from.getBoundingClientRect();
  const dot = document.createElement("span");
  dot.setAttribute("aria-hidden", "true");
  dot.className = "pointer-events-none fixed z-[60] size-6 rounded-full bg-sf-accent ring-4 ring-sf-primary";
  const x = a.left + a.width / 2 - 12;
  const y = a.top + a.height / 2 - 12;
  dot.style.left = `${x}px`;
  dot.style.top = `${y}px`;
  root.appendChild(dot);
  const dx = target.left + target.width / 2 - 12 - x;
  const dy = target.top + target.height / 2 - 12 - y;
  const lift = Math.min(-60, dy / 2 - 60);
  const run = dot.animate(
    [
      { transform: "translate(0,0) scale(.5)", easing: "cubic-bezier(.2,.8,.4,1)" },
      { transform: `translate(${dx * 0.45}px, ${dy > 0 ? lift / 2 : dy * 0.6 - 40}px) scale(1.15)`, offset: 0.45, easing: "cubic-bezier(.6,0,.9,.5)" },
      { transform: `translate(${dx}px, ${dy}px) scale(.35)`, opacity: 0.6 },
    ],
    { duration: 560 },
  );
  run.onfinish = run.oncancel = () => dot.remove();
}
