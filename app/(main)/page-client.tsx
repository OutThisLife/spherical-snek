'use client'

import { Stats } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { DepthOfField, EffectComposer } from '@react-three/postprocessing'
import { folder, useControls } from 'leva'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'

import {
  FOREGROUND_LAYER,
  NODE_ANGLE,
  TIME_BASE,
  TIME_MAX,
  TIME_ACCEL,
  TIME_MIN,
  TIME_DECEL,
  TICK_MS
} from './constants'
import {
  easeInOut,
  lerp3,
  projectToMorphSurface,
  type ShapeName
} from './shapes'
import useGame from './use-game'
import { depth, toCanonical, toWorld, type Basis3 } from './utils'

function GridDots({
  grids,
  shapeName,
  prevShapeName,
  morphProgress,
  cfg
}: {
  grids: Record<ShapeName, Point3D[]>
  shapeName: ShapeName
  prevShapeName: ShapeName
  morphProgress: number
  cfg: Config
}) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const count = grids.sphere.length
  const order = useMemo(
    () => Array.from({ length: count }, (_, i) => i),
    [count]
  )
  const depths = useMemo(() => new Float32Array(count), [count])

  const scratch = useMemo(
    () => ({ color: new THREE.Color(), mat: new THREE.Matrix4() }),
    []
  )

  const baseColor = useMemo(
    () => new THREE.Color(cfg.gridColor),
    [cfg.gridColor]
  )

  useFrame(() => {
    const t = easeInOut(morphProgress)

    if (!ref.current) return

    const prevGrid = grids[prevShapeName]
    const nextGrid = grids[shapeName]

    // sort back-to-front so transparent + depthWrite behaves, and DOF gets correct depth
    for (let i = 0; i < count; i++) {
      const a = prevGrid[i]
      const b = nextGrid[i]
      depths[i] = a.z + (b.z - a.z) * t
    }
    order.sort((ia, ib) => depths[ia] - depths[ib])

    for (let k = 0; k < count; k++) {
      const i = order[k]
      const p = lerp3(prevGrid[i], nextGrid[i], t)

      const a = depth(p.z)
      const scale = 0.005 + a * 0.012 + (1 - t) * 0.003

      scratch.mat
        .identity()
        .setPosition(p.x, p.y, p.z)
        .scale(new THREE.Vector3(scale, scale, scale))

      ref.current.setMatrixAt(k, scratch.mat)

      const morphGlow = (1 - t) * 0.4
      scratch.color.copy(baseColor).multiplyScalar(a + morphGlow)
      ref.current.setColorAt(k, scratch.color)
    }

    ref.current.instanceMatrix.needsUpdate = true
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true
  })

  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, count]}
      renderOrder={0}
    >
      <sphereGeometry args={[1, 4, 4]} />
      <meshBasicMaterial transparent depthWrite depthTest />
    </instancedMesh>
  )
}

function Snake({
  data,
  time,
  basis,
  shapeName,
  prevShapeName,
  morphProgress,
  cfg
}: {
  data: React.RefObject<SnakeNode[]>
  time: React.RefObject<number>
  basis: Basis3
  shapeName: ShapeName
  prevShapeName: ShapeName
  morphProgress: number
  cfg: Config
}) {
  const ref = useRef<THREE.Group>(null)
  const meshes = useRef<
    {
      core: THREE.Mesh
      wire: THREE.Mesh
      coreMat: THREE.MeshBasicMaterial
      wireMat: THREE.MeshBasicMaterial
    }[]
  >([])

  const headColor = useMemo(
    () => new THREE.Color(cfg.snakeHead),
    [cfg.snakeHead]
  )

  const bodyColor = useMemo(
    () => new THREE.Color(cfg.snakeBody),
    [cfg.snakeBody]
  )

  useFrame(() => {
    if (!ref.current || !data.current) return

    const t = time.current
    const nodes = data.current

    while (meshes.current.length < nodes.length) {
      const geo = new THREE.OctahedronGeometry(1, 0)

      const coreMat = new THREE.MeshBasicMaterial({
        transparent: true,
        depthWrite: true,
        depthTest: false
      })

      const wireMat = new THREE.MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        wireframe: true
      })

      const core = new THREE.Mesh(geo, coreMat)
      const wire = new THREE.Mesh(geo, wireMat)

      core.layers.set(FOREGROUND_LAYER)
      wire.layers.set(FOREGROUND_LAYER)

      meshes.current.push({ core, wire, coreMat, wireMat })
      ref.current.add(core, wire)
    }

    for (let i = nodes.length; i < meshes.current.length; i++) {
      meshes.current[i].core.visible = false
      meshes.current[i].wire.visible = false
    }

    const mt = easeInOut(morphProgress)

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]
      const { core, wire, coreMat, wireMat } = meshes.current[i]

      // Project node onto current shape
      const proj = toWorld(
        projectToMorphSurface(
          toCanonical(node, basis),
          prevShapeName,
          shapeName,
          mt
        ),
        basis
      )
      const a = depth(proj.z)
      const fade = 0.1 + a * 0.9
      const isHead = i === 0
      const pulse = isHead ? 1 + Math.sin(t * 12) * 0.15 : 1
      const scale = NODE_ANGLE * (0.4 + a * 0.6) * pulse

      core.visible = wire.visible = true
      core.position.set(proj.x, proj.y, proj.z)
      wire.position.set(proj.x, proj.y, proj.z)
      core.rotation.set(t * 2 + i * 0.5, t * 3 + i * 0.3, t * 1.5 + i * 0.4)
      wire.rotation.copy(core.rotation)
      core.scale.setScalar(scale)
      wire.scale.setScalar(scale * 1.3)
      core.renderOrder = 2
      wire.renderOrder = 1

      const grad = 1 - i / nodes.length

      if (isHead) {
        coreMat.color
          .copy(headColor)
          .multiplyScalar(0.8 + Math.sin(t * 12) * 0.2)
      } else {
        coreMat.color.copy(bodyColor).lerp(headColor, grad * 0.3)
      }

      coreMat.opacity = fade
      wireMat.color.copy(coreMat.color).multiplyScalar(0.5)
      wireMat.opacity = fade * 0.6
    }
  })

  return <group {...{ ref }} />
}

function Pellet({
  data,
  time,
  basis,
  shapeName,
  prevShapeName,
  morphProgress,
  cfg
}: {
  data: React.RefObject<Point3D>
  time: React.RefObject<number>
  basis: Basis3
  shapeName: ShapeName
  prevShapeName: ShapeName
  morphProgress: number
  cfg: Config
}) {
  const group = useRef<THREE.Group>(null)
  const core = useRef<THREE.Mesh>(null)

  const rings = [
    useRef<THREE.Mesh>(null),
    useRef<THREE.Mesh>(null),
    useRef<THREE.Mesh>(null)
  ]

  const coreMat = useRef<THREE.MeshBasicMaterial>(null)

  const ringMats = [
    useRef<THREE.MeshBasicMaterial>(null),
    useRef<THREE.MeshBasicMaterial>(null),
    useRef<THREE.MeshBasicMaterial>(null)
  ]

  const baseColor = useMemo(
    () => new THREE.Color(cfg.pelletColor),
    [cfg.pelletColor]
  )

  useEffect(
    () => void group.current?.traverse(o => o.layers.set(FOREGROUND_LAYER)),
    []
  )

  useFrame(() => {
    if (!group.current || !data.current) return

    const mt = easeInOut(morphProgress)
    const proj = toWorld(
      projectToMorphSurface(
        toCanonical(data.current, basis),
        prevShapeName,
        shapeName,
        mt
      ),
      basis
    )
    const t = time.current
    const a = depth(proj.z)
    const fade = 0.5 + a * 0.8
    const pulse = 1 + Math.sin(t * 5) * 0.25
    const scale = NODE_ANGLE * (0.5 + a * 0.5) * cfg.pelletScale

    group.current.position.set(proj.x, proj.y, proj.z)
    group.current.rotation.set(t * 0.7, t * 0.5, t * 0.3)

    core.current?.scale.setScalar(scale * 0.5 * pulse)

    rings[0].current?.rotation.set(0, t * 3, 0)
    rings[0].current?.scale.setScalar(scale * 1.2)

    rings[1].current?.rotation.set(Math.PI / 2, 0, t * 2.5)
    rings[1].current?.scale.setScalar(scale * 1.4)

    rings[2].current?.rotation.set(Math.PI / 3, t * 2, Math.PI / 4)
    rings[2].current?.scale.setScalar(scale * 1.6)

    if (coreMat.current) {
      coreMat.current.color.copy(baseColor).multiplyScalar(1.4 * fade * pulse)
      coreMat.current.opacity = fade
    }

    const opacities = [0.9, 0.7, 0.5]

    ringMats.forEach((mat, i) => {
      if (mat.current) {
        mat.current.color.copy(baseColor).multiplyScalar((0.9 - i * 0.2) * fade)
        mat.current.opacity = fade * opacities[i]
      }
    })
  })

  return (
    <group ref={group}>
      <mesh ref={core} renderOrder={4}>
        <octahedronGeometry args={[1, 0]} />
        <meshBasicMaterial
          ref={coreMat}
          transparent
          depthWrite
          depthTest={false}
        />
      </mesh>

      <mesh ref={rings[0]} renderOrder={3}>
        <torusGeometry args={[1, 0.08, 6, 32]} />
        <meshBasicMaterial
          ref={ringMats[0]}
          transparent
          depthWrite
          depthTest={false}
        />
      </mesh>

      <mesh ref={rings[1]} renderOrder={2}>
        <torusGeometry args={[1, 0.06, 6, 32]} />
        <meshBasicMaterial
          ref={ringMats[1]}
          transparent
          depthWrite
          depthTest={false}
        />
      </mesh>

      <mesh ref={rings[2]} renderOrder={1}>
        <torusGeometry args={[1, 0.04, 6, 32]} />
        <meshBasicMaterial
          ref={ringMats[2]}
          transparent
          depthWrite
          depthTest={false}
        />
      </mesh>
    </group>
  )
}

function ForegroundRender() {
  const { gl, scene, camera } = useThree()

  useFrame(() => {
    const prevAutoClear = gl.autoClear
    const prevMask = camera.layers.mask

    gl.autoClear = false
    camera.layers.set(FOREGROUND_LAYER)
    gl.clearDepth()
    gl.render(scene, camera)

    camera.layers.mask = prevMask
    gl.autoClear = prevAutoClear
  }, 2)

  return null
}

function Scene({
  snake,
  pellet,
  grids,
  basis,
  shapeName,
  prevShapeName,
  morphProgress,
  setMorphProgress,
  tick,
  timeAccel,
  cfg
}: {
  snake: React.RefObject<SnakeNode[]>
  pellet: React.RefObject<Point3D>
  grids: Record<ShapeName, Point3D[]>
  basis: Basis3
  shapeName: ShapeName
  prevShapeName: ShapeName
  morphProgress: number
  setMorphProgress: (p: number) => void
  tick: () => void
  timeAccel: React.RefObject<number>
  cfg: Config
}) {
  const { camera, gl, scene } = useThree()
  const acc = useRef(0)
  const time = useRef(0)
  const timeScale = useRef(TIME_BASE)

  useEffect(() => {
    camera.position.set(0, 0, cfg.cameraZ)
    camera.lookAt(0, 0, 0)
    gl.setClearColor(0x000000, 0)
    scene.background = null
  }, [camera, cfg.cameraZ, gl, scene])

  useFrame((_, dt) => {
    const t = timeScale.current
    if (timeAccel.current > 0) {
      timeScale.current = Math.min(TIME_MAX, t + TIME_ACCEL)
    } else if (timeAccel.current < 0) {
      timeScale.current = Math.max(TIME_MIN, t - TIME_DECEL)
    } else if (t !== TIME_BASE) {
      timeScale.current = t + (TIME_BASE - t) * 0.02
    }

    time.current += dt * timeScale.current
    acc.current += dt * 1000 * timeScale.current

    // Animate morph progress
    if (morphProgress < 1) {
      setMorphProgress(Math.min(1, morphProgress + dt * 3))
    }

    while (acc.current >= TICK_MS) {
      acc.current -= TICK_MS
      tick()
    }
  })

  return (
    <>
      <GridDots
        grids={grids}
        shapeName={shapeName}
        prevShapeName={prevShapeName}
        morphProgress={morphProgress}
        cfg={cfg}
      />
      <Snake
        {...{
          data: snake,
          time,
          basis,
          shapeName,
          prevShapeName,
          morphProgress,
          cfg
        }}
      />
      <Pellet
        {...{
          data: pellet,
          time,
          basis,
          shapeName,
          prevShapeName,
          morphProgress,
          cfg
        }}
      />

      <EffectComposer depthBuffer multisampling={0} renderPriority={1}>
        <DepthOfField
          worldFocusDistance={cfg.dofFocusDist}
          worldFocusRange={cfg.dofFocusRange}
          focalLength={cfg.dofFocalLength}
          bokehScale={cfg.dofBokeh}
        />
      </EffectComposer>

      <ForegroundRender />
    </>
  )
}

export default function PageClient() {
  const cfg = useControls({
    grid: folder({
      gridColor: { value: '#776d86', label: 'Color' }
    }),
    snake: folder({
      snakeHead: { value: '#ffffff', label: 'Head' },
      snakeBody: { value: '#8d1b74', label: 'Body' },
      snakeParts: { value: 8, min: 3, max: 50, step: 1, label: 'Parts' }
    }),
    pellet: folder({
      pelletColor: { value: '#348b96', label: 'Color' },
      pelletScale: { value: 1.4, min: 0.5, max: 4, step: 0.1, label: 'Scale' }
    }),
    camera: folder({
      cameraZ: { value: 2.8, min: 1.5, max: 5, step: 0.1, label: 'Zoom' }
    }),
    dof: folder({
      dofFocusDist: {
        value: 4.05,
        min: 0.5,
        max: 8,
        step: 0.05,
        label: 'Focus Dist'
      },
      dofFocusRange: {
        value: 2.55,
        min: 0.05,
        max: 6,
        step: 0.05,
        label: 'Focus Range'
      },
      dofFocalLength: {
        value: 0.04,
        min: 0.0,
        max: 0.2,
        step: 0.005,
        label: 'Focal Len'
      },
      dofBokeh: { value: 7, min: 0, max: 20, step: 1, label: 'Bokeh' }
    })
  }) as Config

  const {
    score,
    over,
    snake,
    pellet,
    shapeName,
    prevShapeName,
    grids,
    basis,
    morphProgress,
    setMorphProgress,
    steer,
    timeAccel,
    tick,
    restart
  } = useGame(cfg.snakeParts)

  const startX = useRef<number | null>(null)

  const onPointerDown = (e: React.PointerEvent) => (startX.current = e.clientX)

  const onPointerMove = (e: React.PointerEvent) => {
    if (startX.current === null) return

    const delta = e.clientX - startX.current
    const deadzone = 10
    const maxDelta = 100

    steer.current =
      Math.abs(delta) < deadzone
        ? 0
        : ((delta > 0 ? 1 : -1) *
            Math.min(Math.abs(delta) - deadzone, maxDelta)) /
          maxDelta
  }

  const onPointerUp = () => {
    startX.current = null
    steer.current = 0
  }

  return (
    <div className="fixed inset-0 touch-none" style={{ zIndex: 1 }}>
      <Canvas
        gl={{ antialias: true, alpha: true, premultipliedAlpha: false }}
        dpr={[1, 2]}
        {...{
          onPointerDown,
          onPointerMove,
          onPointerUp,
          onPointerLeave: onPointerUp,
          onPointerCancel: onPointerUp
        }}
      >
        <Scene
          {...{
            snake,
            pellet,
            grids,
            basis,
            shapeName,
            prevShapeName,
            morphProgress,
            setMorphProgress,
            tick,
            timeAccel,
            cfg
          }}
        />
        <Stats />
      </Canvas>

      <div className="pointer-events-none absolute inset-x-0 top-6 text-center">
        <span className="font-mono text-sm tracking-[0.3em] text-white/40">
          {score}
        </span>
        <div className="mt-1 font-mono text-[10px] tracking-[0.4em] text-white/20 uppercase">
          {shapeName}
        </div>
      </div>

      {over && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-4">
            <span className="font-mono text-xs tracking-[0.5em] text-white/50">
              GAME OVER
            </span>

            <button
              onClick={restart}
              className="pointer-events-auto cursor-pointer font-mono text-xs tracking-[0.3em] text-white/30 transition-colors hover:text-white/60"
            >
              [SPACE]
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export interface Point3D {
  x: number
  y: number
  z: number
}

export interface SnakeNode extends Point3D {
  q: (Point3D | null)[]
}

export interface Config {
  gridColor: string
  snakeHead: string
  snakeBody: string
  snakeParts: number
  pelletColor: string
  pelletScale: number
  cameraZ: number
  dofFocusDist: number
  dofFocusRange: number
  dofFocalLength: number
  dofBokeh: number
}
