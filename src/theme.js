// src/theme.js
// Single source of truth for colours, spacing, type and shadows.
// Import from here instead of copying the tokens into every screen.
import { Platform } from 'react-native';

export const C = {
  primary: '#1B7089',
  primaryDark: '#0F5567',
  primarySoft: '#E3F1F4',
  accent: '#25D1E3',
  accentSoft: '#E3FBFD',
  bg: '#F3F8F9',
  surface: '#FFFFFF',
  ink: '#102A32',
  body: '#4A6670',
  muted: '#8AA3AB',
  line: '#EAF2F3',
  danger: '#B42318',
  dangerSoft: '#FDECEA',
  success: '#1E8E5A',
  overlay: 'rgba(10,45,54,0.55)',
};

export const R = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 };
export const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24 };

export const TYPE = {
  h1: { fontSize: 22, fontWeight: '800', lineHeight: 28, letterSpacing: 0.1 },
  h2: { fontSize: 18, fontWeight: '800', lineHeight: 24 },
  h3: { fontSize: 15.5, fontWeight: '700', lineHeight: 21 },
  body: { fontSize: 14.5, fontWeight: '400', lineHeight: 21 },
  caption: { fontSize: 12.5, fontWeight: '600', lineHeight: 17 },
};

export const SHADOW = Platform.select({
  ios: {
    shadowColor: '#04121D',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
  },
  android: { elevation: 3 },
});

export const SHADOW_SOFT = Platform.select({
  ios: {
    shadowColor: '#04121D',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
  },
  android: { elevation: 1.5 },
});