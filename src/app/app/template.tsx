/** Remounts on every navigation, so each admin page arrives with one short rise. */
export default function AppTemplate({ children }: { children: React.ReactNode }) {
  return <div className="animate-rise-in">{children}</div>;
}
