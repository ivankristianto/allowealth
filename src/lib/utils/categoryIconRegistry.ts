import {
  Banknote,
  Briefcase,
  Car,
  CircleDollarSign,
  CircleDot,
  Film,
  Gift,
  GraduationCap,
  Hammer,
  Heart,
  HeartPulse,
  House,
  Package,
  PiggyBank,
  Plane,
  Repeat,
  Shield,
  Shirt,
  ShoppingBasket,
  ShoppingCart,
  FaceSlightlySmiling,
  Tag,
  TrendingUp,
  Tv,
  User,
  Users,
  Utensils,
  Wallet,
  Zap,
} from '@lucide/astro';
import {
  isCategoryIconKey,
  normalizeCategoryIconName,
  type CategoryIconKey,
} from '@/lib/utils/supportedCategoryIcons';

export type CategoryIconComponent = typeof Tag;

const CATEGORY_ICON_COMPONENTS: Record<CategoryIconKey, CategoryIconComponent> = {
  // Housing
  house: House,
  home: House,
  hammer: Hammer,
  // Food
  'shopping-cart': ShoppingCart,
  'shopping-basket': ShoppingBasket,
  utensils: Utensils,
  // Transport
  car: Car,
  plane: Plane,
  // Entertainment
  film: Film,
  smile: FaceSlightlySmiling,
  tv: Tv,
  // Utilities
  zap: Zap,
  shield: Shield,
  // Work / people
  briefcase: Briefcase,
  user: User,
  users: Users,
  // Health / education
  heart: Heart,
  'heart-pulse': HeartPulse,
  'graduation-cap': GraduationCap,
  // Shopping / gifts
  shirt: Shirt,
  gift: Gift,
  package: Package,
  // Financial
  wallet: Wallet,
  repeat: Repeat,
  banknote: Banknote,
  'trending-up': TrendingUp,
  'circle-dollar-sign': CircleDollarSign,
  'circle-dot': CircleDot,
  'piggy-bank': PiggyBank,
  // Fallback
  tag: Tag,
};

export function resolveCategoryIconComponent(
  iconName: string | null | undefined,
  fallback: CategoryIconComponent = Tag
): CategoryIconComponent {
  const key = iconName ? normalizeCategoryIconName(iconName) : '';
  return isCategoryIconKey(key) ? CATEGORY_ICON_COMPONENTS[key] : fallback;
}
