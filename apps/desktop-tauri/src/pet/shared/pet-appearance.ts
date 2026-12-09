import type { DesktopPetDefinition } from './desktop-pet-catalog.js';

/** Builtin pets; each `id` needs a matching atlas at `src/pet/assets/<id>.webp`. */
export const DESKTOP_PETS: DesktopPetDefinition[] = [
  {
    id: 'hawking',
    displayName: 'Hawking',
    description: '橙色、锐眼的土星伙伴',
    glow: {
      primary: '#ff7a1a',
      accent: '#ffd21f',
    },
    source: 'builtin',
  },
  {
    id: 'yoyo',
    displayName: 'Yoyo',
    description: '蓝色、胸前带星标的伙伴',
    glow: {
      primary: '#2f7df6',
      accent: '#ffd84a',
    },
    source: 'builtin',
  },
  {
    id: 'click',
    displayName: 'Click',
    description: '青绿色、亮眼的克里克伙伴',
    glow: {
      primary: '#51d6a2',
      accent: '#ff7b8d',
    },
    source: 'builtin',
  },
];
