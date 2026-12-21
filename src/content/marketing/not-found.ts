export const notFound = {
  title: "Page not found",
  eyebrow: "404",
  heading: "This page does not exist.",
  body: "The address may be mistyped, or the page may have moved. These links will get you back on track.",
  links: [
    { href: "/", label: "Home" },
    { href: "/features", label: "Features" },
    { href: "/roadmap", label: "Roadmap" },
    { href: "/login", label: "Sign in" },
  ],
} as const;
