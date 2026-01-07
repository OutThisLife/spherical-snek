import type { Point3D } from './page-client'

export const lerp3 = (a: Point3D, b: Point3D, t: number): Point3D => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t
})

export const easeInOut = (t: number) =>
  t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2

export const SHAPE_NAMES = ['sphere', 'cube', 'torus'] as const
export type ShapeName = (typeof SHAPE_NAMES)[number]

const norm = (p: Point3D): Point3D => {
  const len = Math.sqrt(p.x ** 2 + p.y ** 2 + p.z ** 2) || 1
  return { x: p.x / len, y: p.y / len, z: p.z / len }
}

// Shape params
const CUBE_HALF = 0.85
const TORUS_R = 0.65 // major radius (center of tube)
const TORUS_r = 0.35 // minor radius (tube thickness)

// Torus parametric surface
const torusPoint = (u: number, v: number): Point3D => ({
  x: (TORUS_R + TORUS_r * Math.cos(v)) * Math.cos(u),
  y: (TORUS_R + TORUS_r * Math.cos(v)) * Math.sin(u),
  z: TORUS_r * Math.sin(v)
})

// Project any 3D point onto the torus surface
const projectToTorus = (p: Point3D): Point3D => {
  // Major angle from x,y plane
  const u = Math.atan2(p.y, p.x)

  // Point on the major circle (center of tube at this angle)
  const cx = TORUS_R * Math.cos(u)
  const cy = TORUS_R * Math.sin(u)

  // Vector from major circle to input point
  const dx = p.x - cx
  const dy = p.y - cy
  const dz = p.z

  // Minor angle: angle around the tube
  // The "radial" direction in the tube cross-section
  const radial = Math.sqrt(dx * dx + dy * dy)
  const v = Math.atan2(dz, radial)

  return torusPoint(u, v)
}

// Project sphere point to each shape
export const projectToSurface = (p: Point3D, shape: ShapeName): Point3D => {
  const u = norm(p)

  switch (shape) {
    case 'sphere':
      return u

    case 'cube': {
      const max = Math.max(Math.abs(u.x), Math.abs(u.y), Math.abs(u.z)) || 1
      const s = CUBE_HALF / max
      return { x: u.x * s, y: u.y * s, z: u.z * s }
    }

    case 'torus':
      return projectToTorus(u)
  }
}

export const projectToMorphSurface = (
  p: Point3D,
  prev: ShapeName,
  next: ShapeName,
  t: number
): Point3D => lerp3(projectToSurface(p, prev), projectToSurface(p, next), t)

// Grid generators for each shape
export const makeSphereGrid = (n: number): Point3D[] =>
  Array.from({ length: n * n }, (_, i) => {
    const theta = ((i % n) / n) * Math.PI * 2
    const phi = (Math.floor(i / n) / n) * Math.PI
    return {
      x: Math.cos(theta) * Math.sin(phi),
      y: Math.sin(theta) * Math.sin(phi),
      z: Math.cos(phi)
    }
  })

export const makeCubeGrid = (n: number): Point3D[] => {
  const total = n * n
  const h = CUBE_HALF

  const base = Math.max(2, Math.floor(Math.sqrt(total / 6)))
  const baseCount = base * base
  const left = total - 6 * baseCount

  const faces: Point3D[][] = Array.from({ length: 6 }, () => [])

  // Base full grids (no missing cells)
  for (let iu = 0; iu < base; iu++) {
    for (let iv = 0; iv < base; iv++) {
      const u = base > 1 ? (iu / (base - 1)) * 2 - 1 : 0
      const v = base > 1 ? (iv / (base - 1)) * 2 - 1 : 0
      const a = u * h
      const b = v * h

      faces[0].push({ x: h, y: a, z: b })
      faces[1].push({ x: -h, y: a, z: b })
      faces[2].push({ x: a, y: h, z: b })
      faces[3].push({ x: a, y: -h, z: b })
      faces[4].push({ x: a, y: b, z: h })
      faces[5].push({ x: a, y: b, z: -h })
    }
  }

  // Sprinkle remaining points on a slightly denser lattice (adds density, no "holes")
  if (left > 0) {
    const extra = base + 1
    const extraCount = extra * extra
    const per = Math.floor(left / 6)
    const rem = left - per * 6

    for (let f = 0; f < 6; f++) {
      const m = per + (f < rem ? 1 : 0)
      for (let j = 0; j < m; j++) {
        const idx = Math.floor(((j + 0.5) / m) * extraCount)
        const iu = idx % extra
        const iv = Math.floor(idx / extra)
        const u = extra > 1 ? (iu / (extra - 1)) * 2 - 1 : 0
        const v = extra > 1 ? (iv / (extra - 1)) * 2 - 1 : 0
        const a = u * h
        const b = v * h

        switch (f) {
          case 0:
            faces[f].push({ x: h, y: a, z: b })
            break
          case 1:
            faces[f].push({ x: -h, y: a, z: b })
            break
          case 2:
            faces[f].push({ x: a, y: h, z: b })
            break
          case 3:
            faces[f].push({ x: a, y: -h, z: b })
            break
          case 4:
            faces[f].push({ x: a, y: b, z: h })
            break
          case 5:
            faces[f].push({ x: a, y: b, z: -h })
            break
        }
      }
    }
  }

  // Interleave from all faces to match sphere point count
  const pts: Point3D[] = []
  for (let i = 0; pts.length < total; i++) {
    for (let f = 0; f < 6 && pts.length < total; f++) {
      if (i < faces[f].length) pts.push(faces[f][i])
    }
  }
  return pts
}

export const makeTorusGrid = (n: number): Point3D[] =>
  Array.from({ length: n * n }, (_, i) => {
    const u = ((i % n) / n) * Math.PI * 2
    const v = (Math.floor(i / n) / n) * Math.PI * 2
    return torusPoint(u, v)
  })

// Map shape name to grid generator
export const makeGrid = (shape: ShapeName, n: number): Point3D[] => {
  switch (shape) {
    case 'sphere':
      return makeSphereGrid(n)
    case 'cube':
      return makeCubeGrid(n)
    case 'torus':
      return makeTorusGrid(n)
  }
}
