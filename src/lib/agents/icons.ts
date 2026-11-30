// Icone dei bot di Nova Home Hub (lucide-react).
//
// Unica fonte di verità per l'icona di ogni bot: BotCard.icon.name è una
// chiave di BOT_ICONS, il colore è un hex applicato via style inline (niente
// classi Tailwind dinamiche: verrebbero eliminate dal purge e l'icona
// perderebbe il colore). Barra dei bot e menu @ usano entrambe questa mappa,
// quindi ogni bot ha UNA sola icona ovunque.

import {
  BedDouble,
  Bot,
  Brain,
  Compass,
  Crown,
  GraduationCap,
  House,
  Music,
  Plane,
  Users,
  type LucideIcon,
} from 'lucide-react';

export const BOT_ICONS = {
  crown: Crown,
  brain: Brain,
  compass: Compass,
  plane: Plane,
  hotel: BedDouble,
  house: House,
  bot: Bot,
  'graduation-cap': GraduationCap,
  users: Users,
  music: Music,
} as const satisfies Record<string, LucideIcon>;

export type BotIconName = keyof typeof BOT_ICONS;

/** Icona di un bot: nome lucide (chiave di BOT_ICONS) + colore hex. */
export interface BotIcon {
  name: BotIconName;
  color: string; // hex, es. '#F59E0B'
}

/** Componente lucide per un nome icona; fallback all'icona generica Bot. */
export function botIconComponent(name: BotIconName | undefined): LucideIcon {
  if (!name) return BOT_ICONS.bot;
  return BOT_ICONS[name] ?? BOT_ICONS.bot;
}
