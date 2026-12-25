// Vitest runs outside Next's bundler, where the real "server-only" marker always throws. Tests that render
// storefront components reach server actions through client components, so the marker is a no-op here.
// The real package still guards every production and development build.
export {};
