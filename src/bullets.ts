export const bulletIcons = ['disc', 'circle', 'square', 'dash', 'diamond', 'arrow'] as const

export type BulletIcon = (typeof bulletIcons)[number]

const shapes: Record<BulletIcon, string> = {
  disc: '<circle cx="8" cy="8" r="5" fill="black"/>',
  circle: '<circle cx="8" cy="8" r="4.2" fill="none" stroke="black" stroke-width="1.8"/>',
  square: '<rect x="4" y="4" width="8" height="8" fill="black"/>',
  dash: '<rect x="2" y="7" width="12" height="2" rx="1" fill="black"/>',
  diamond: '<path d="M8 2.5 13.5 8 8 13.5 2.5 8Z" fill="black"/>',
  arrow: '<path d="M5 3.2 12.2 8 5 12.8Z" fill="black"/>',
}

function svgMarkup(icon: BulletIcon) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">${shapes[icon]}</svg>`
}

export function normalizeBulletIcon(value: unknown): BulletIcon {
  return bulletIcons.includes(value as BulletIcon) ? (value as BulletIcon) : 'disc'
}

export function bulletMask(icon: BulletIcon) {
  return `url('data:image/svg+xml,${encodeURIComponent(svgMarkup(icon))}')`
}

export function bulletSvg(icon: BulletIcon) {
  return svgMarkup(icon)
}
