import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  START_DIR,
  GRID,
  QUEUE_SIZE,
  NODE_ANGLE,
  TURN,
  VELOCITY,
  COLLISION_DIST
} from './constants'
import { type SnakeNode, type Point3D } from './page-client'
import {
  easeInOut,
  makeGrid,
  projectToMorphSurface,
  projectToSurface,
  SHAPE_NAMES,
  type ShapeName
} from './shapes'
import {
  dist,
  basisIdentity,
  isAccel,
  isDecel,
  isLeft,
  isRight,
  resetBasis,
  rot,
  spherical,
  toCanonical,
  toWorld
} from './utils'

export default function useGame(parts: number) {
  const [score, setScore] = useState(0)
  const [over, setOver] = useState(false)
  const [shapeIdx, setShapeIdx] = useState(0)
  const [morphProgress, setMorphProgress] = useState(1) // 1 = fully morphed

  const dir = useRef(START_DIR)
  const steer = useRef(0)
  const timeAccel = useRef(0)
  const keys = useRef({ left: false, right: false, accel: false, decel: false })
  const basis = useRef(basisIdentity())
  const safeTicks = useRef(0)

  const shapeName = SHAPE_NAMES[shapeIdx]
  const prevShapeIdx = (shapeIdx - 1 + SHAPE_NAMES.length) % SHAPE_NAMES.length
  const prevShapeName = SHAPE_NAMES[prevShapeIdx]

  // Grids for each shape - morph between them
  const grids = useMemo(
    () =>
      Object.fromEntries(
        SHAPE_NAMES.map(s => [s, makeGrid(s, GRID)])
      ) as Record<ShapeName, Point3D[]>,
    []
  )

  const randPelletOn = useCallback(
    (shape: (typeof SHAPE_NAMES)[number], snakeNodes?: SnakeNode[]) => {
      const h = 1 / Math.sqrt(3)
      const proj = (p: Point3D) =>
        toWorld(
          projectToSurface(toCanonical(p, basis.current), shape),
          basis.current
        )

      let p: Point3D
      do {
        if (shape === 'cube') {
          const face = Math.floor(Math.random() * 6)
          const a = (Math.random() * 2 - 1) * h
          const b = (Math.random() * 2 - 1) * h
          const q =
            face === 0
              ? { x: h, y: a, z: b }
              : face === 1
                ? { x: -h, y: a, z: b }
                : face === 2
                  ? { x: a, y: h, z: b }
                  : face === 3
                    ? { x: a, y: -h, z: b }
                    : face === 4
                      ? { x: a, y: b, z: h }
                      : { x: a, y: b, z: -h }

          // store canonical direction; projecting back hits the same face point
          const len = Math.sqrt(q.x ** 2 + q.y ** 2 + q.z ** 2) || 1
          p = toWorld(
            { x: q.x / len, y: q.y / len, z: q.z / len },
            basis.current
          )
        } else {
          p = toWorld(
            spherical(Math.random() * Math.PI * 2, Math.random() * Math.PI),
            basis.current
          )
        }
      } while (snakeNodes?.some(n => dist(proj(p), proj(n)) < COLLISION_DIST))

      return p
    },
    []
  )

  const makeSnake = useCallback((count: number): SnakeNode[] => {
    const nodes: SnakeNode[] = []

    for (let i = 0; i < count; i++) {
      const node: SnakeNode = {
        x: 0,
        y: 0,
        z: -1,
        q: Array(QUEUE_SIZE).fill(null)
      }

      if (nodes.length) {
        const last = nodes.at(-1)!

        node.x = last.x
        node.y = last.y
        node.z = last.z

        rot('z', -START_DIR, [node])
        rot('y', -NODE_ANGLE * 2, [node])
        rot('z', START_DIR, [node])
      }

      nodes.push(node)
    }

    return nodes
  }, [])

  const snake = useRef(makeSnake(parts))
  const pellet = useRef(randPelletOn(shapeName, snake.current))

  const grow = useCallback(() => {
    const last = snake.current.at(-1)!
    const pos = last.q.at(-1) ?? last

    const node: SnakeNode = {
      x: pos.x,
      y: pos.y,
      z: pos.z,
      q: Array(QUEUE_SIZE).fill(null)
    }

    if (!last.q.at(-1)) {
      rot('z', -START_DIR, [node])
      rot('y', -NODE_ANGLE * 2, [node])
      rot('z', START_DIR, [node])
    }

    snake.current.push(node)
  }, [])

  const tick = useCallback(() => {
    if (over) {
      return
    }

    const mt = easeInOut(morphProgress)
    const proj = (p: Point3D) =>
      toWorld(
        projectToMorphSurface(
          toCanonical(p, basis.current),
          prevShapeName,
          shapeName,
          mt
        ),
        basis.current
      )

    dir.current += steer.current * TURN

    const d = dir.current
    let next: Point3D | null = null

    for (const [i, node] of snake.current.entries()) {
      const old: Point3D = { x: node.x, y: node.y, z: node.z }

      if (i === 0) {
        rot('z', -d, [node])
        rot('y', VELOCITY, [node])
        rot('z', d, [node])
      } else if (next) {
        ;[node.x, node.y, node.z] = [next.x, next.y, next.z]
      } else {
        rot('z', -START_DIR, [node])
        rot('y', VELOCITY, [node])
        rot('z', START_DIR, [node])
      }

      node.q.unshift(old)
      next = node.q.pop() ?? null
    }

    // Rotate world: pellet, all grids, snake + trail
    const all = [
      pellet.current,
      ...SHAPE_NAMES.flatMap(s => grids[s]),
      ...snake.current.flatMap(n => [n, ...(n.q.filter(Boolean) as Point3D[])])
    ]

    rot('z', -d, all)
    rot('y', -VELOCITY, all)
    rot('z', d, all)

    // Track cumulative world rotation basis (keeps projections glued to rotated geometry)
    const frame = [basis.current.x, basis.current.y, basis.current.z]
    rot('z', -d, frame)
    rot('y', -VELOCITY, frame)
    rot('z', d, frame)

    if (
      safeTicks.current <= 0 &&
      morphProgress >= 1 &&
      snake.current
        .slice(2)
        .some(n => dist(proj(snake.current[0]), proj(n)) < COLLISION_DIST)
    ) {
      setOver(true)
      return
    }

    if (dist(proj(snake.current[0]), proj(pellet.current)) < COLLISION_DIST) {
      const nextShapeIdx = (shapeIdx + 1) % SHAPE_NAMES.length
      const nextShape = SHAPE_NAMES[nextShapeIdx]

      pellet.current = randPelletOn(nextShape, snake.current)
      grow()
      setScore(s => s + 1)
      setShapeIdx(nextShapeIdx)
      setMorphProgress(0)
      safeTicks.current = 24
    }
    if (safeTicks.current > 0) safeTicks.current--
  }, [
    grids,
    grow,
    morphProgress,
    over,
    prevShapeName,
    randPelletOn,
    shapeIdx,
    shapeName
  ])

  const restart = useCallback(() => {
    resetBasis(basis.current)
    for (const s of SHAPE_NAMES) {
      const next = makeGrid(s, GRID)
      grids[s].length = 0
      grids[s].push(...next)
    }

    snake.current = makeSnake(parts)
    pellet.current = randPelletOn(SHAPE_NAMES[0], snake.current)
    dir.current = START_DIR
    steer.current = 0

    setScore(0)
    setOver(false)
    setShapeIdx(0)
    setMorphProgress(1)
  }, [grids, makeSnake, parts, randPelletOn])

  useEffect(() => {
    const sync = () => {
      const k = keys.current
      steer.current = (k.left ? 1 : 0) - (k.right ? 1 : 0)
      timeAccel.current = (k.accel ? 1 : 0) - (k.decel ? 1 : 0)
    }

    const down = (e: KeyboardEvent) => {
      if (isLeft(e.key)) keys.current.left = true
      if (isRight(e.key)) keys.current.right = true
      if (isAccel(e.key)) keys.current.accel = true
      if (isDecel(e.key)) keys.current.decel = true
      if (e.key === ' ' && over) restart()

      sync()
    }

    const up = (e: KeyboardEvent) => {
      if (isLeft(e.key)) keys.current.left = false
      if (isRight(e.key)) keys.current.right = false
      if (isAccel(e.key)) keys.current.accel = false
      if (isDecel(e.key)) keys.current.decel = false

      sync()
    }

    addEventListener('keydown', down)
    addEventListener('keyup', up)

    return () => {
      removeEventListener('keydown', down)
      removeEventListener('keyup', up)
    }
  }, [over, restart])

  return {
    score,
    over,
    snake,
    pellet,
    shapeIdx,
    prevShapeIdx,
    shapeName,
    prevShapeName,
    grids,
    basis: basis.current,
    morphProgress,
    setMorphProgress,
    steer,
    timeAccel,
    tick,
    restart
  } as const
}
