/**
 * Color Utilities
 *
 * Utilities for handling color conversions between semantic color
 * class names (bg-primary, bg-success, ...) and hex values.
 */

import { CATEGORY_COLOR_OPTIONS } from '@/lib/category-colors';

// Fixed chart colours for the stored category keys and their bare names; they do not follow the theme
const SEMANTIC_COLOR_HEX: Record<string, string> = Object.fromEntries(
  CATEGORY_COLOR_OPTIONS.flatMap(({ key, hex }) => [
    [key, hex],
    [key.slice('bg-'.length), hex],
  ])
);

/**
 * Check if a string is a valid hex color
 */
export function isValidHexColor(color: string): boolean {
  return /^#[0-9A-Fa-f]{3,8}$/.test(color);
}

/**
 * Convert a color value to hex
 *
 * Supports:
 * - Hex colors (#fff, #ffffff, #ffffffff)
 * - Semantic class names (bg-primary, bg-secondary, etc.)
 * - Tailwind class names (primary, secondary, etc.)
 *
 * @param color - Color value (hex or Tailwind class name)
 * @param fallback - Fallback hex color if conversion fails
 * @returns Hex color value
 */
export function toHexColor(color: string | null | undefined, fallback: string = '#6b7280'): string {
  if (!color) {
    return fallback;
  }

  // Already a hex color
  if (isValidHexColor(color)) {
    return color;
  }

  // Try to convert from a semantic class name
  const normalized = color.toLowerCase().trim();
  const mappedColor = SEMANTIC_COLOR_HEX[normalized];

  if (mappedColor) {
    return mappedColor;
  }

  // Return fallback for unknown colors
  return fallback;
}

/**
 * Get the semantic color name from a class or hex
 *
 * @param color - Color value
 * @returns Semantic color name (e.g., 'primary') or null if not found
 */
export function getSemanticColorName(color: string): string | null {
  if (!color) return null;

  const normalized = color.toLowerCase().trim();

  // Direct match with bg- prefix
  if (normalized.startsWith('bg-')) {
    const name = normalized.replace('bg-', '');
    if (SEMANTIC_COLOR_HEX[name]) {
      return name;
    }
  }

  // Direct match without prefix
  if (SEMANTIC_COLOR_HEX[normalized]) {
    return normalized;
  }

  // Reverse lookup from hex
  for (const [name, hex] of Object.entries(SEMANTIC_COLOR_HEX)) {
    if (!name.startsWith('bg-') && hex.toLowerCase() === normalized) {
      return name;
    }
  }

  return null;
}
