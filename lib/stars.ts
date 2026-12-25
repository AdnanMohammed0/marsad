import type { Endpoint } from './map.ts'

/** The parts of the map that the chart needs, so that pages send no more to the browser. */
export const starsOf = (list: Endpoint[]) => list.map(({ origin, path, methods, state, lastRequest, findings }) => ({ origin, path, methods, state, lastRequest, finding: findings[0]?.id ?? null }))
