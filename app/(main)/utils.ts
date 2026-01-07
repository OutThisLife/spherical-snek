import { COLLISION_DIST } from './constants'
import { type Point3D, type SnakeNode } from './page-client'

export const spherical = (theta: number, phi: number): Point3D => ({
  x: Math.cos(theta) * Math.sin(phi),
  y: Math.sin(theta) * Math.sin(phi),
  z: Math.cos(phi)
})

export type Basis3 = { x: Point3D; y: Point3D; z: Point3D }

export const basisIdentity = (): Basis3 => ({
  x: { x: 1, y: 0, z: 0 },
  y: { x: 0, y: 1, z: 0 },
  z: { x: 0, y: 0, z: 1 }
})

export const resetBasis = (b: Basis3) => {
  ;[b.x.x, b.x.y, b.x.z] = [1, 0, 0]
  ;[b.y.x, b.y.y, b.y.z] = [0, 1, 0]
  ;[b.z.x, b.z.y, b.z.z] = [0, 0, 1]
}

export const dot = (a: Point3D, b: Point3D) => a.x * b.x + a.y * b.y + a.z * b.z

// world -> canonical (inverse rotation via transpose)
export const toCanonical = (p: Point3D, b: Basis3): Point3D => ({
  x: dot(p, b.x),
  y: dot(p, b.y),
  z: dot(p, b.z)
})

// canonical -> world
export const toWorld = (p: Point3D, b: Basis3): Point3D => ({
  x: b.x.x * p.x + b.y.x * p.y + b.z.x * p.z,
  y: b.x.y * p.x + b.y.y * p.y + b.z.y * p.z,
  z: b.x.z * p.x + b.y.z * p.y + b.z.z * p.z
})

export const dist = (a: Point3D, b: Point3D) =>
  Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2)

export const randPellet = (snake?: SnakeNode[]): Point3D => {
  let p: Point3D
  do {
    p = spherical(Math.random() * Math.PI * 2, Math.random() * Math.PI)
  } while (snake?.some(n => dist(p, n) < COLLISION_DIST))
  return p
}

export const depth = (z: number) => (1 - z) / 2

export const isLeft = (k: string) => k === 'ArrowLeft' || k === 'a' || k === 'A'

export const isRight = (k: string) =>
  k === 'ArrowRight' || k === 'd' || k === 'D'

export const isAccel = (k: string) => k === 'w' || k === 'W' || k === 'ArrowUp'

export const isDecel = (k: string) =>
  k === 's' || k === 'S' || k === 'ArrowDown'

export const rot = (axis: 'y' | 'z', angle: number, pts: Point3D[]) => {
  const c = Math.cos(angle)
  const s = Math.sin(angle)

  for (const p of pts) {
    if (axis === 'z') {
      ;[p.x, p.y] = [c * p.x - s * p.y, s * p.x + c * p.y]
    } else {
      ;[p.x, p.z] = [c * p.x + s * p.z, -s * p.x + c * p.z]
    }
  }
}
