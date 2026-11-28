// The virtual-reality-style walkaround — built from the photographs the listing
// already has, with no service, no key and no cost.
//
// 2026-11-28 (owner, third pass): "i want the customers to have a realistic
// experience of the car like they can take tour of the realistically or a
// walkaround like in virtual reality style. not just the 360 pics rotation and
// i want you to do it from available pics, is till cant see that".
//
// A photograph is not flat: it holds a depth map, and an open-source monocular
// depth model can read it. That model runs HERE, in the visitor's browser
// (transformers.js + Depth Anything, both free and open) — nothing is uploaded,
// nothing is bought, and every car on the site gets it, because every car has
// photographs.
//
// The photograph is pushed into real geometry (a displaced 3D surface), so
// moving around it produces genuine parallax: the car stands out of the picture
// instead of being a flat card you spin. Add the phone's own gyroscope and a
// side-by-side stereo pair, and it works in a cardboard headset.
//
// The limits are honest and stated: one photograph only contains one viewpoint's
// worth of truth, so the camera may travel about ±22°, not all the way around.
// What was never photographed is never invented.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEPTH_ENGINE_URL, DEPTH_MODELS, clampView, displacementFor, depthCanvas,
  depthCostNote, depthIntro, depthLabel, depthPhoto
} from './depth-photo.js';

const PHASE = { IDLE: 'idle', LOADING: 'loading', READY: 'ready', ERROR: 'error' };

/** Photographs go through our own proxy: the listing CDN sends no CORS headers,
 *  and a WebGL texture cannot read a picture it is not allowed to touch. */
const proxied = url => `/api/site-content?imgprox=${encodeURIComponent(url)}`;

/** Load the free depth engine, preferring the GPU and falling back to the CPU,
 *  and trying a second model id if the first has moved. */
async function loadDepthEngine(onStep) {
  onStep?.('Downloading the free depth engine…');
  const mod = await import(/* @vite-ignore */ DEPTH_ENGINE_URL);
  const { pipeline, env } = mod;
  if (env) env.allowLocalModels = false;
  const gpu = typeof navigator !== 'undefined' && !!navigator.gpu;
  const attempts = [];
  for (const id of DEPTH_MODELS) {
    if (gpu) attempts.push({ id, device: 'webgpu' });
    attempts.push({ id, device: 'wasm' });
  }
  let lastError = null;
  for (const attempt of attempts) {
    try {
      onStep?.(`Starting the depth model (${attempt.device === 'webgpu' ? 'graphics card' : 'processor'})…`);
      const estimate = await pipeline('depth-estimation', attempt.id, { device: attempt.device });
      return { estimate, device: attempt.device, model: attempt.id };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('The depth model could not start.');
}

export default function DepthView({ photo, title = 'Vehicle', className = '', onPhotographs = null }) {
  const source = useMemo(() => depthPhoto([photo]), [photo]);
  const hostRef = useRef(null);
  const stateRef = useRef(null);
  const engineRef = useRef(null);
  // The depth canvas is produced before three.js is asked for a scene, and is
  // handed over through a ref so the READY render can pick it up unchanged.
  const depthRef = useRef(null);
  const driftRef = useRef(true);
  const stereoRef = useRef(false);
  const [phase, setPhase] = useState(PHASE.IDLE);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [drift, setDrift] = useState(true);
  const [stereo, setStereo] = useState(false);
  const [device, setDevice] = useState('wasm');
  const [tilt, setTilt] = useState(false);
  const tiltOff = useRef(null);

  const start = useCallback(async () => {
    if (!source) return;
    setPhase(PHASE.LOADING);
    setError('');
    try {
      if (!engineRef.current) engineRef.current = await loadDepthEngine(setStatus);
      const { estimate, device: used } = engineRef.current;
      setDevice(used);
      setStatus('Reading the depth in this photograph…');
      const output = await estimate(proxied(source));
      const canvas = depthCanvas(output?.depth || output, output?.depth?.width, output?.depth?.height);
      if (!canvas) throw new Error('The depth map came back empty.');
      setStatus('Building the 3D scene…');
      depthRef.current = canvas;
      setPhase(PHASE.READY);
    } catch (err) {
      setPhase(PHASE.ERROR);
      setError(/webgl|context/i.test(String(err?.message))
        ? 'This browser could not open a 3D view (WebGL is unavailable). The photographs tab shows this car in full.'
        : `The 3D walkaround could not start here (${String(err?.message || 'unknown error').slice(0, 120)}). The photographs tab is unaffected.`);
    }
  }, [source]);

  // three.js scene: the photograph displaced by its depth map.
  useEffect(() => {
    if (phase !== PHASE.READY || !source) return undefined;
    const host = hostRef.current;
    if (!host) return undefined;
    let disposed = false;
    let cleanup = () => {};
    let frame = 0;

    (async () => {
      const THREE = await import('three');
      if (disposed) return;
      const depthReady = depthRef.current;

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.setClearColor(0x080d0b, 1);
      renderer.domElement.style.touchAction = 'none';
      renderer.domElement.setAttribute('aria-hidden', 'true');
      host.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.add(new THREE.AmbientLight(0xffffff, 1.35));
      const hemi = new THREE.HemisphereLight(0xffffff, 0x121a17, 1.15);
      scene.add(hemi);

      const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 40);
      const eyeLeft = camera.clone();
      const eyeRight = camera.clone();
      const view = { yaw: 0, pitch: 0.05, zoom: 1.5, drift: 0 };

      // Photograph + depth, both through our proxy (CORS-safe for a texture).
      const loader = new THREE.TextureLoader();
      loader.setCrossOrigin('anonymous');
      const photoTexture = await new Promise(resolve => {
        loader.load(proxied(source), texture => resolve(texture), undefined, () => resolve(null));
      });
      if (disposed) return;
      if (!photoTexture) {
        setPhase(PHASE.ERROR);
        setError('This photograph could not be loaded for the 3D view. The photographs tab is unaffected.');
        return;
      }
      photoTexture.colorSpace = THREE.SRGBColorSpace;
      photoTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 1);

      const aspect = (photoTexture.image?.width || 4) / (photoTexture.image?.height || 3);
      const depthTexture = new THREE.CanvasTexture(depthReady || document.createElement('canvas'));
      depthTexture.wrapS = depthTexture.wrapT = THREE.ClampToEdgeWrapping;

      // A soft radial edge, so the photograph dissolves into the dark instead of
      // ending in a rectangle you can see the borders of.
      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = 256;
      maskCanvas.height = 256;
      const ctx = maskCanvas.getContext('2d');
      const gradient = ctx.createRadialGradient(128, 128, 60, 128, 128, 128);
      gradient.addColorStop(0, 'rgba(255,255,255,1)');
      gradient.addColorStop(0.72, 'rgba(255,255,255,1)');
      gradient.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 256, 256);
      const alphaMap = new THREE.CanvasTexture(maskCanvas);

      const width = 2.35 * (aspect > 1 ? 1 : 1 / aspect);
      const geometry = new THREE.PlaneGeometry(width, width / aspect, 220, 140);
      const material = new THREE.MeshStandardMaterial({
        map: photoTexture,
        displacementMap: depthTexture,
        displacementScale: displacementFor(view.zoom),
        displacementBias: -displacementFor(view.zoom) * 0.45,
        alphaMap,
        transparent: true,
        roughness: 0.95,
        metalness: 0.02
      });
      const car = new THREE.Mesh(geometry, material);
      scene.add(car);

      const resize = () => {
        const rect = host.getBoundingClientRect();
        renderer.setSize(Math.max(240, rect.width), Math.max(200, rect.height), false);
        const ratio = Math.max(0.2, rect.width / Math.max(1, rect.height));
        for (const cam of [camera, eyeLeft, eyeRight]) {
          cam.aspect = ratio;
          cam.updateProjectionMatrix();
        }
      };
      const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
      observer?.observe(host);
      resize();

      const place = cam => {
        const radius = 2.1 / view.zoom;
        const cosPitch = Math.cos(view.pitch);
        cam.position.set(
          Math.sin(view.yaw) * cosPitch * radius,
          Math.sin(view.pitch) * radius,
          Math.cos(view.yaw) * cosPitch * radius
        );
        cam.lookAt(0, 0, 0);
      };

      // Stereo: two cameras a head's width apart, drawn side by side — the same
      // picture in each eye is what makes a cardboard headset work.
      const draw = () => {
        const { width: w, height: h } = renderer.getSize(new THREE.Vector2());
        if (stereoRef.current) {
          const half = Math.floor(w / 2);
          renderer.setScissorTest(true);
          renderer.setViewport(0, 0, half, h);
          renderer.setScissor(0, 0, half, h);
          renderer.render(scene, eyeLeft);
          renderer.setViewport(half, 0, w - half, h);
          renderer.setScissor(half, 0, w - half, h);
          renderer.render(scene, eyeRight);
          renderer.setScissorTest(false);
        } else {
          renderer.setViewport(0, 0, w, h);
          renderer.setScissorTest(false);
          renderer.render(scene, camera);
        }
      };

      const pointers = new Map();
      let last = null;
      let pinch = null;
      const el = renderer.domElement;
      const onDown = event => {
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        el.setPointerCapture?.(event.pointerId);
        last = { x: event.clientX, y: event.clientY };
        driftRef.current = false;
        setDrift(false);
        if (pointers.size === 2) {
          const [a, b] = [...pointers.values()];
          pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: view.zoom };
        }
      };
      const onMove = event => {
        if (!pointers.has(event.pointerId) || !last) return;
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pointers.size === 2 && pinch) {
          const [a, b] = [...pointers.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          const next = clampView({ ...view, zoom: pinch.zoom * (d / Math.max(1, pinch.d)) });
          view.zoom = next.zoom;
          view.yaw = next.yaw;
          view.pitch = next.pitch;
          return;
        }
        const dx = event.clientX - last.x;
        const dy = event.clientY - last.y;
        last = { x: event.clientX, y: event.clientY };
        const next = clampView({ yaw: view.yaw - dx * 0.0026, pitch: view.pitch + dy * 0.002, zoom: view.zoom });
        view.yaw = next.yaw;
        view.pitch = next.pitch;
      };
      const onUp = event => {
        pointers.delete(event.pointerId);
        if (pointers.size < 2) pinch = null;
        if (!pointers.size) last = null;
      };
      const onWheel = event => {
        event.preventDefault();
        const next = clampView({ ...view, zoom: view.zoom - event.deltaY * 0.0016 });
        view.zoom = next.zoom;
        view.yaw = next.yaw;
        view.pitch = next.pitch;
      };
      el.addEventListener('pointerdown', onDown);
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointercancel', onUp);
      el.addEventListener('wheel', onWheel, { passive: false });

      const tick = () => {
        frame = requestAnimationFrame(tick);
        if (driftRef.current) {
          view.drift += 0.0045;
          const next = clampView({ yaw: Math.sin(view.drift) * 0.26, pitch: 0.06 + Math.cos(view.drift * 0.6) * 0.05, zoom: view.zoom });
          view.yaw = next.yaw;
          view.pitch = next.pitch;
        }
        material.displacementScale = displacementFor(view.zoom);
        material.displacementBias = -material.displacementScale * 0.45;
        place(camera);
        const eyeGap = 0.024;
        const right = new THREE.Vector3(Math.cos(view.yaw), 0, -Math.sin(view.yaw)).normalize();
        eyeLeft.position.copy(camera.position).addScaledVector(right, -eyeGap);
        eyeRight.position.copy(camera.position).addScaledVector(right, eyeGap);
        eyeLeft.quaternion.copy(camera.quaternion);
        eyeRight.quaternion.copy(camera.quaternion);
        if (!document.hidden) draw();
      };
      tick();

      stateRef.current = {
        ...(stateRef.current || {}),
        reset: () => { view.yaw = 0; view.pitch = 0.05; view.zoom = 1.5; driftRef.current = true; setDrift(true); },
        aim: (yaw, pitch) => {
          const next = clampView({ yaw, pitch, zoom: view.zoom });
          view.yaw = next.yaw;
          view.pitch = next.pitch;
        },
        enterFullscreen: () => { host.requestFullscreen?.().catch(() => {}); }
      };

      cleanup = () => {
        cancelAnimationFrame(frame);
        observer?.disconnect();
        el.removeEventListener('pointerdown', onDown);
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerup', onUp);
        el.removeEventListener('pointercancel', onUp);
        el.removeEventListener('wheel', onWheel);
        geometry.dispose();
        material.dispose();
        photoTexture.dispose();
        depthTexture.dispose();
        alphaMap.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    })().catch(err => {
      if (disposed) return;
      setPhase(PHASE.ERROR);
      setError(`The 3D scene could not be built (${String(err?.message || 'unknown error').slice(0, 120)}). The photographs tab is unaffected.`);
    });

    return () => { disposed = true; cleanup(); };
  }, [phase, source]);

  // Drift and stereo are read inside the render loop; keep them in refs.
  useEffect(() => { driftRef.current = drift; }, [drift]);
  useEffect(() => { stereoRef.current = stereo; }, [stereo]);
  useEffect(() => () => { tiltOff.current?.(); }, []);

  const enableTilt = useCallback(async () => {
    try {
      const api = typeof window !== 'undefined' ? window.DeviceOrientationEvent : null;
      if (!api) return false;
      if (typeof api.requestPermission === 'function') {
        const granted = await api.requestPermission();
        if (granted !== 'granted') return false;
      }
      let base = null;
      const onTilt = event => {
        if (event.beta == null || event.gamma == null) return;
        if (!base) base = { beta: event.beta, gamma: event.gamma };
        stateRef.current?.aim?.((event.gamma - base.gamma) * 0.02, -(event.beta - base.beta) * 0.012);
      };
      window.addEventListener('deviceorientation', onTilt);
      tiltOff.current = () => window.removeEventListener('deviceorientation', onTilt);
      setTilt(true);
      return true;
    } catch { return false; }
  }, []);

  if (!source) return null;

  return (
    <div className={`vdepth ${className}`.trim()}>
      {phase !== PHASE.READY && (
        <div className="vdepth-cover">
          <p className="vdepth-kicker">3D walkaround — free, in your browser</p>
          <h4>{phase === PHASE.LOADING ? 'Building the 3D view…' : 'Walk around this car in 3D'}</h4>
          <p className="vdepth-intro">
            {phase === PHASE.ERROR ? error : depthIntro()}
          </p>
          {phase === PHASE.IDLE && <p className="vdepth-cost">{depthCostNote()}</p>}
          {phase === PHASE.LOADING && <p className="vdepth-cost">{status}</p>}
          {phase === PHASE.IDLE && (
            <button type="button" className="vdepth-start" onClick={start}>Start the 3D walkaround</button>
          )}
          {phase === PHASE.ERROR && (
            <div className="vdepth-retry">
              <button type="button" className="vdepth-start" onClick={start}>Try again</button>
              {onPhotographs && (
                <button type="button" className="vdepth-link" onClick={onPhotographs}>See the photographs</button>
              )}
            </div>
          )}
        </div>
      )}

      <div
        className={`vdepth-stage ${phase === PHASE.READY ? 'is-ready' : ''}`}
        ref={hostRef}
        role="img"
        aria-label={`3D depth view of the ${title}, reconstructed in this browser from its photograph — drag to walk around it`}
      />

      {phase === PHASE.READY && (
        <>
          <div className="vdepth-controls">
            <button type="button" aria-pressed={drift} onClick={() => setDrift(v => !v)}>
              {drift ? 'Pause tour' : 'Auto tour'}
            </button>
            <button type="button" aria-pressed={stereo} onClick={() => setStereo(v => !v)}>
              VR (side by side)
            </button>
            <button type="button" aria-pressed={tilt} onClick={enableTilt} disabled={tilt}>
              {tilt ? 'Tilt on' : 'Tilt to look'}
            </button>
            <button type="button" onClick={() => stateRef.current?.reset?.()}>Reset view</button>
            <button type="button" onClick={() => stateRef.current?.enterFullscreen?.()}>Full screen</button>
            {onPhotographs && (
              <button type="button" onClick={onPhotographs}>Photographs</button>
            )}
          </div>
          <p className="vdepth-note">{depthLabel({ engines: device })}</p>
        </>
      )}
    </div>
  );
}
