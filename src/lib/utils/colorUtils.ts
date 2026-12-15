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
 * - Semantic class names (bg-primary, bg-primary, etc.)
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
