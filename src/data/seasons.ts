export type SeasonId = 'winter' | 'spring' | 'summer' | 'autumn';

export interface SeasonConfig {
  id: SeasonId;
  label: string;
  subtitle: string;
  image: string;
  particleLabel: string;
  rimHex: string;
  keyHex: string;
  keyIntensity: number;
  rimIntensity: number;
  pinHex: string;
  pinEmissive: string;
  ribbonHex: string;
  veilTint: string;
}

export const SEASONS: SeasonConfig[] = [
  {
    id: 'winter',
    label: 'Winter',
    subtitle: 'Festive Snow, Pine & Fairy Lights',
    image: '/seasons/winter.jpg',
    particleLabel: 'Snowflakes & fairy lights',
    rimHex: '#BFD8F5',
    keyHex: '#FFF0D8',
    keyIntensity: 1.58,
    rimIntensity: 1.25,
    pinHex: '#B84A58',
    pinEmissive: '#A63A49',
    ribbonHex: '#8F3B47',
    veilTint: 'rgba(243, 247, 250, 0.24)',
  },
  {
    id: 'spring',
    label: 'Spring',
    subtitle: 'Cherry Blossoms & Morning Petals',
    image: '/seasons/spring.jpg',
    particleLabel: 'Blossom petals',
    rimHex: '#F7C2D0',
    keyHex: '#FFFDF8',
    keyIntensity: 1.62,
    rimIntensity: 1.22,
    pinHex: '#D1788E',
    pinEmissive: '#C4647B',
    ribbonHex: '#C46F84',
    veilTint: 'rgba(253, 246, 248, 0.22)',
  },
  {
    id: 'summer',
    label: 'Summer',
    subtitle: 'Golden Sunshine & Wildflowers',
    image: '/seasons/summer.jpg',
    particleLabel: 'Golden sunbeams & motes',
    rimHex: '#FFD594',
    keyHex: '#FFE9C2',
    keyIntensity: 1.88,
    rimIntensity: 1.25,
    pinHex: '#D9993E',
    pinEmissive: '#C9852E',
    ribbonHex: '#C98836',
    veilTint: 'rgba(254, 249, 238, 0.2)',
  },
  {
    id: 'autumn',
    label: 'Autumn',
    subtitle: 'Falling Maple Leaves & Spiced Amber',
    image: '/seasons/autumn.jpg',
    particleLabel: 'Falling autumn leaves',
    rimHex: '#E59F76',
    keyHex: '#FFE0BA',
    keyIntensity: 1.68,
    rimIntensity: 1.32,
    pinHex: '#C45B32',
    pinEmissive: '#AD4824',
    ribbonHex: '#B85A34',
    veilTint: 'rgba(250, 240, 230, 0.22)',
  },
];

export const VALID_SEASON_IDS = new Set<SeasonId>(['winter', 'spring', 'summer', 'autumn']);

export function getSeasonConfig(id: string | undefined | null): SeasonConfig {
  return SEASONS.find((s) => s.id === id) || SEASONS[0];
}
