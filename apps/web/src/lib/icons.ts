import {
  Bell,
  Blocks,
  CalendarCheck,
  CalendarDays,
  BookOpen,
  GraduationCap,
  IdCard,
  Box,
  KeyRound,
  Lamp,
  LayoutDashboard,
  Megaphone,
  School,
  ScrollText,
  Settings,
  ShieldCheck,
  Upload,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

/** Explicit map keeps the bundle small (no importing every lucide icon by name). */
const ICONS: Record<string, LucideIcon> = {
  bell: Bell,
  blocks: Blocks,
  'calendar-check': CalendarCheck,
  'calendar-days': CalendarDays,
  'book-open': BookOpen,
  'graduation-cap': GraduationCap,
  'id-card': IdCard,
  'key-round': KeyRound,
  lamp: Lamp,
  'layout-dashboard': LayoutDashboard,
  megaphone: Megaphone,
  school: School,
  'scroll-text': ScrollText,
  settings: Settings,
  'shield-check': ShieldCheck,
  upload: Upload,
  wallet: Wallet,
};

export const iconFor = (name: string | undefined): LucideIcon => (name && ICONS[name]) || Box;
