import {
  Boxes,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleCheck,
  CirclePause,
  CircleX,
  Clock,
  Code,
  Copy,
  CreditCard,
  Dot,
  Folders,
  Info,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Menu,
  Mic,
  Package,
  Plug,
  Plus,
  RotateCw,
  Send,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Square,
  Store,
  Tag,
  Truck,
  TriangleAlert,
  Unplug,
  Users,
  UsersRound,
  Volume2,
  Workflow,
  X,
  ArrowRight,
  ArrowLeft,
  ExternalLink,
  Eye,
  Palette,
  Search,
  Heart,
  House,
  MapPin,
  Star,
  User,
  PanelLeftClose,
  PanelLeftOpen,
  Ellipsis,
  Globe,
  Layers,
  Lock,
  Activity,
  BookOpen,
  LayoutTemplate,
  ShoppingCart,
  ArrowUpRight,
  Zap,
  ChevronLeft,
  ChevronsUpDown,
  Building2,
  Server,
  FileText,
  Webhook,
  ListChecks,
  type LucideIcon,
} from "lucide-react";
import type { StatusIcon } from "@/lib/status";
const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

/**
 * Single icon system (lucide-react, MIT). Semantic names follow the Visual Quality directive §6;
 * components never import lucide directly, so family, stroke and size stay consistent.
 */
const registry = {
  // Navigation / capabilities
  overview: LayoutDashboard,
  stores: Store,
  products: Package,
  categories: Folders,
  orders: ShoppingBag,
  customers: Users,
  inventory: Boxes,
  shipping: Truck,
  discounts: Tag,
  automations: Workflow,
  messages: Send,
  audience: UsersRound,
  analytics: ChartNoAxesCombined,
  ai: Sparkles,
  integrations: Plug,
  developers: Code,
  team: ShieldCheck,
  billing: CreditCard,
  settings: Settings,
  // Actions / UI
  menu: Menu,
  close: X,
  add: Plus,
  copy: Copy,
  check: Check,
  next: ArrowRight,
  prev: ArrowLeft,
  external: ExternalLink,
  preview: Eye,
  storefront: Palette,
  search: Search,
  expand: ChevronDown,
  separator: ChevronRight,
  signOut: LogOut,
  info: Info,
  // Shell / marketing (added with the 2026-12 visual system)
  home: House,
  collapse: PanelLeftClose,
  uncollapse: PanelLeftOpen,
  more: Ellipsis,
  globe: Globe,
  layers: Layers,
  lock: Lock,
  activity: Activity,
  docs: BookOpen,
  template: LayoutTemplate,
  cart: ShoppingCart,
  arrowUpRight: ArrowUpRight,
  bolt: Zap,
  back: ChevronLeft,
  chevronsUpDown: ChevronsUpDown,
  organization: Building2,
  server: Server,
  page: FileText,
  webhook: Webhook,
  checklist: ListChecks,
  warning: TriangleAlert,
  success: CircleCheck,
  error: CircleX,
  pending: Clock,
  // Assistant
  mic: Mic,
  stop: Square,
  retry: RotateCw,
  speaker: Volume2,
  // Storefront (buyer side)
  wishlist: Heart,
  account: User,
  address: MapPin,
  star: Star,
} as const satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof registry;

const statusRegistry: Record<StatusIcon, LucideIcon> = {
  circle: Circle,
  dot: Dot,
  spinner: LoaderCircle,
  check: CircleCheck,
  alert: TriangleAlert,
  x: CircleX,
  pause: CirclePause,
  unplug: Unplug,
  clock: Clock,
};

/** One stroke weight everywhere; sizes: sm (badges, inline), md (default), lg (feature tiles), xl (empty states, marketing). */
const STROKE = 1.75;
const sizes = { sm: 14, md: 18, lg: 22, xl: 28 } as const;
export type IconSize = keyof typeof sizes;

export function Icon({ name, size = "md", className }: { name: IconName; size?: IconSize; className?: string }) {
  const Cmp = registry[name];
  return <Cmp aria-hidden="true" focusable="false" size={sizes[size]} strokeWidth={STROKE} className={cx("shrink-0", className)} />;
}

export function StatusGlyph({ icon, size = "sm", className }: { icon: StatusIcon; size?: IconSize; className?: string }) {
  const Cmp = statusRegistry[icon];
  return (
    <Cmp
      aria-hidden="true"
      focusable="false"
      size={sizes[size]}
      strokeWidth={STROKE}
      className={cx("shrink-0", icon === "spinner" && "animate-spin", className)}
    />
  );
}
