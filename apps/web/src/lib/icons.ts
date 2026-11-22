import {
  Blocks,
  CalendarDays,
  BookOpen,
  GraduationCap,
  IdCard,
  Box,
  KeyRound,
  Lamp,
  LayoutDashboard,
  School,
  ScrollText,
  Settings,
  ShieldCheck,
  Upload,
  type LucideIcon,
} from 'lucide-react';

/** Explicit map keeps the bundle small (no importing every lucide icon by name). */
const ICONS: Record<string, LucideIcon> = {
  blocks: Blocks,
  'calendar-days': CalendarDays,
  'book-open': BookOpen,
  'graduation-cap': GraduationCap,
  'id-card': IdCard,
  'key-round': KeyRound,
  lamp: Lamp,
  'layout-dashboard': LayoutDashboard,
  school: School,
  'scroll-text': ScrollText,
  settings: Settings,
  'shield-check': ShieldCheck,
  upload: Upload,
};

export const iconFor = (name: string | undefined): LucideIcon => (name && ICONS[name]) || Box;
