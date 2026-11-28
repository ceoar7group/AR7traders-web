// The exterior of the 3D experience: the listing's own car, reconstructed into
// a .glb (api/_model3d.js → Meshy free plan → our own storage), shown two ways.
//
// 2026-11-25 (owner: "add a 3D/4D walkaround / 360° view with its own dedicated
// button, using the best free AI/tech for it").
// 2026-11-28 ("realistic walkaround of the same car").
// 2026-11-28, second pass — the owner clarified what he actually wanted:
// "complete experience of the car like he can rotate tilt or even sit inside
// the car and view like he is sitting himself in real like a realistic car
// experience on web, from 360 all i want was that, not some random 360 views".
//
// So the model is not a turntable you spin from a distance. It has two ways to
// be near it:
//
//   • WALK — first person, standing next to the car at eye height. Drag to look
//     up/down/around, step forward and back, walk the length of it. This is the
//     "walkaround" in the sense a buyer at an auction yard means it.
//   • INSPECT — the orbit view: the whole car, turning, from any angle.
//
// And the walk ends where a real walkaround ends: at the driver's door, with
// "Sit inside" (src/vehicle-cockpit.jsx) when this listing has cabin photos.
//
// This component never invents a car. No stored model, no 3D tab: the
// walkaround falls back to the photographs, which are the car. three.js and
// GLTFLoader sit behind a dynamic import, so a visitor who never opens this tab
// downloads none of it.
import { useCallback, useEffect, useRef, useState } from 'react';

const MODE_WALK = 'walk';
const MODE_ORBIT = 'orbit';

export default function Vehicle3D({
  glb, title = 'Vehicle', className = '', mode: modeProp = MODE_WALK,
  onSitInside = null, sitInsideLabel = 'Sit inside'
}) {
  const hostRef = useRef(null);
  const stateRef = useRef(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [mode, setMode] = useState(modeProp);
  const [autoRotate, setAutoRotate] = useState(true);
  const [walking, setWalking] = useState(false);

  useEffect(() => {
    if (!glb) return undefined;
    let disposed = false;
    let frame = 0;
    let cleanup = () => {};
    const host = hostRef.current;
    if (!host) return undefined;

    (async () => {
      const THREE = await import('three');
      const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
      if (disposed) return;

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.shadowMap.enabled = true;
      renderer.domElement.setAttribute('aria-hidden', 'true');
      renderer.domElement.style.touchAction = 'none';
      host.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = null;
      scene.fog = new THREE.Fog(0x0a1210, 12, 30);
      scene.add(new THREE.HemisphereLight(0xffffff, 0x1a2a24, 1.5));
      const key = new THREE.DirectionalLight(0xffffff, 2.1);
      key.position.set(4, 7, 5);
      key.castShadow = true;
      scene.add(key);
      const rim = new THREE.DirectionalLight(0xa8d8ff, 1.1);
      rim.position.set(-5, 3, -4);
      scene.add(rim);

      // A yard floor, so a first-person walk has something to stand on.
      const ground = new THREE.Mesh(
        new THREE.CircleGeometry(26, 64),
        new THREE.MeshStandardMaterial({ color: 0x121a17, roughness: 0.95, metalness: 0 })
      );
      ground.rotation.x = -Math.PI / 2;
      ground.receiveShadow = true;
      scene.add(ground);
      const shadowCatcher = new THREE.Mesh(
        new THREE.CircleGeometry(12, 48),
        new THREE.ShadowMaterial({ opacity: 0.42 })
      );
      shadowCatcher.rotation.x = -Math.PI / 2;
      shadowCatcher.position.y = 0.002;
      shadowCatcher.receiveShadow = true;
      scene.add(shadowCatcher);

      const camera = new THREE.PerspectiveCamera(52, 1, 0.05, 200);
      const state = {
        // orbit
        theta: 0.8, phi: 1.25, radius: 6.4, target: null,
        // walk — a person standing on the yard, not a drone
        mode: modeProp,
        eye: 1.55,
        x: 0, z: 5.2,
        yaw: Math.PI, // facing the car
        pitch: -0.06,
        vy: 0, vp: 0,
        auto: true,
        dragging: false,
        velocity: 0,
        walking: 0,
        carSpan: 5
      };

      const resize = () => {
        const rect = host.getBoundingClientRect();
        renderer.setSize(Math.max(240, rect.width), Math.max(200, rect.height), false);
        camera.aspect = Math.max(0.2, rect.width / Math.max(1, rect.height));
        camera.updateProjectionMatrix();
      };
      const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
      observer?.observe(host);
      resize();

      new GLTFLoader().load(
        glb,
        model => {
          if (disposed) return;
          const root = model.scene;
          root.traverse(object => {
            if (object.isMesh) {
              object.castShadow = true;
              object.receiveShadow = true;
              if (object.material) {
                object.material.side = THREE.FrontSide;
                if ('envMapIntensity' in object.material) object.material.envMapIntensity = 0.8;
              }
            }
          });
          // Centre and scale to a car-sized stage, whatever units came back.
          const box = new THREE.Box3().setFromObject(root);
          const size = new THREE.Vector3();
          box.getSize(size);
          const centre = new THREE.Vector3();
          box.getCenter(centre);
          const span = Math.max(size.x, size.y, size.z) || 1;
          const scale = 5 / span;
          root.scale.setScalar(scale);
          root.position.set(-centre.x * scale, -box.min.y * scale, -centre.z * scale);
          scene.add(root);
          state.target = new THREE.Vector3(0, (size.y * scale) / 2, 0);
          state.radius = 6.4;
          // Eye height follows the real car: a person's eyes sit just above a
          // sports car's roofline and level with an SUV's glass.
          const carHeight = Math.max(0.6, size.y * scale);
          state.eye = carHeight * 1.08;
          state.carSpan = 5;
          setStatus('ready');
        },
        undefined,
        () => { if (!disposed) { setStatus('error'); setError('The 3D model could not be loaded.'); } }
      );

      const el = renderer.domElement;
      const pointers = new Map();
      let last = null;
      let pinch = null;

      const onDown = event => {
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        el.setPointerCapture?.(event.pointerId);
        state.dragging = true;
        state.auto = false;
        setAutoRotate(false);
        last = { x: event.clientX, y: event.clientY };
        if (pointers.size === 2) {
          const [a, b] = [...pointers.values()];
          pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), radius: state.radius };
        }
      };
      const onMove = event => {
        if (!pointers.has(event.pointerId) || !last) return;
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pointers.size === 2 && pinch) {
          const [a, b] = [...pointers.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          state.radius = Math.max(3, Math.min(14, pinch.radius * (pinch.d / Math.max(1, d))));
          return;
        }
        const dx = event.clientX - last.x;
        const dy = event.clientY - last.y;
        last = { x: event.clientX, y: event.clientY };
        if (state.mode === MODE_ORBIT) {
          state.theta -= dx * 0.008;
          state.phi = Math.max(0.25, Math.min(1.9, state.phi - dy * 0.006));
          state.velocity = -dx * 0.008;
        } else {
          // Look around from where the person is standing.
          state.yaw -= dx * 0.005;
          state.pitch = Math.max(-0.9, Math.min(0.9, state.pitch - dy * 0.004));
          state.vy = -dx * 0.005 * 0.4;
          state.vp = -dy * 0.004 * 0.4;
        }
      };
      const onUp = event => {
        pointers.delete(event.pointerId);
        if (pointers.size < 2) pinch = null;
        if (!pointers.size) { state.dragging = false; last = null; }
      };
      const onWheel = event => {
        event.preventDefault();
        if (state.mode === MODE_ORBIT) {
          state.radius = Math.max(3, Math.min(14, state.radius + event.deltaY * 0.005));
        } else {
          // In the walk view the wheel steps you closer, like walking up to it.
          state.walking = event.deltaY < 0 ? 1 : -1;
        }
      };
      const onKey = event => {
        const k = event.key.toLowerCase();
        if (state.mode === MODE_WALK) {
          if (k === 'w' || k === 'arrowup') { state.walking = 1; setWalking(true); event.preventDefault(); }
          else if (k === 's' || k === 'arrowdown') { state.walking = -1; setWalking(true); event.preventDefault(); }
          else if (k === 'a' || k === 'arrowleft') { state.yaw += 0.08; event.preventDefault(); }
          else if (k === 'd' || k === 'arrowright') { state.yaw -= 0.08; event.preventDefault(); }
          else return;
          state.auto = false;
          setAutoRotate(false);
        }
      };
      el.addEventListener('pointerdown', onDown);
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointercancel', onUp);
      el.addEventListener('wheel', onWheel, { passive: false });
      host.addEventListener('keydown', onKey);

      const clock = new THREE.Clock();
      const lookAt = new THREE.Vector3();
      const tick = () => {
        frame = requestAnimationFrame(tick);
        const delta = Math.min(0.05, clock.getDelta());

        if (state.mode === MODE_ORBIT) {
          if (state.auto && !state.dragging) state.theta += delta * 0.32;
          if (!state.dragging && Math.abs(state.velocity) > 0.0002) {
            state.theta += state.velocity;
            state.velocity *= 0.93;
          }
          camera.position.set(
            Math.sin(state.phi) * Math.cos(state.theta) * state.radius,
            Math.cos(state.phi) * state.radius,
            Math.sin(state.phi) * Math.sin(state.theta) * state.radius
          );
          camera.lookAt(state.target || new THREE.Vector3(0, 1, 0));
        } else {
          if (!state.dragging) {
            state.yaw += state.vy;
            state.pitch = Math.max(-0.9, Math.min(0.9, state.pitch + state.vp));
            state.vy *= 0.9;
            state.vp *= 0.9;
          }
          // Guided walk: with nobody steering, a slow walk around the car that
          // keeps it in view — the way a salesman circles a car, not a turntable.
          if (state.auto && !state.dragging && status === 'ready') {
            const toCentre = Math.atan2(-state.x, -state.z);
            const angle = Math.atan2(state.x, state.z) + delta * 0.22;
            const radius = Math.hypot(state.x, state.z) * 0.995 + 4.6 * 0.005;
            state.x = Math.sin(angle) * radius;
            state.z = Math.cos(angle) * radius;
            state.yaw = toCentre;
            state.pitch = -0.05;
          } else if (state.walking) {
            const speed = 2.4 * state.walking * delta * 4;
            state.x += Math.sin(state.yaw) * speed;
            state.z -= Math.cos(state.yaw) * speed;
            state.walking = 0;
            setWalking(false);
          }
          // Stay on the yard: close enough to touch the car, never inside it.
          const dist = Math.hypot(state.x, state.z);
          const min = 2.2;
          const max = 9.5;
          if (dist < min) {
            const k = min / Math.max(0.001, dist);
            state.x *= k; state.z *= k;
          } else if (dist > max) {
            const k = max / dist;
            state.x *= k; state.z *= k;
          }
          camera.position.set(state.x, state.eye * 0.98, state.z);
          const cosPitch = Math.cos(state.pitch);
          lookAt.set(
            state.x + Math.sin(state.yaw) * cosPitch,
            state.eye * 0.98 + Math.sin(state.pitch),
            state.z - Math.cos(state.yaw) * cosPitch
          );
          camera.lookAt(lookAt);
        }
        if (!document.hidden) renderer.render(scene, camera);
      };
      tick();

      cleanup = () => {
        cancelAnimationFrame(frame);
        observer?.disconnect();
        el.removeEventListener('pointerdown', onDown);
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerup', onUp);
        el.removeEventListener('pointercancel', onUp);
        el.removeEventListener('wheel', onWheel);
        host.removeEventListener('keydown', onKey);
        scene.traverse(object => {
          if (object.isMesh) {
            object.geometry?.dispose?.();
            const material = object.material;
            if (Array.isArray(material)) material.forEach(m => m.dispose?.());
            else material?.dispose?.();
          }
        });
        renderer.dispose();
        renderer.domElement.remove();
      };

      stateRef.current = {
        setAuto: value => { state.auto = value; },
        setMode: next => {
          state.mode = next;
          // Entering the walk view: stand beside the car, facing it.
          if (next === MODE_WALK) {
            state.x = 0;
            state.z = 5.2;
            state.yaw = Math.PI;
            state.pitch = -0.06;
            state.auto = true;
          } else {
            state.auto = false;
          }
        },
        walk: direction => { state.auto = false; state.walking = direction; },
        resetView: () => {
          if (state.mode === MODE_WALK) {
            state.x = 0; state.z = 5.2; state.yaw = Math.PI; state.pitch = -0.06;
          } else {
            state.theta = 0.8; state.phi = 1.25; state.radius = 6.4;
          }
          state.auto = true;
          setAutoRotate(true);
        }
      };
    })().catch(err => {
      if (disposed) return;
      setStatus('error');
      const message = err?.message ? String(err.message) : '';
      setError(/webgl|context/i.test(message)
        ? 'This browser could not start the 3D view (WebGL is unavailable).'
        : (message.slice(0, 140) || 'The 3D view could not start.'));
    });

    return () => {
      disposed = true;
      cleanup();
      stateRef.current = null;
    };
  }, [glb]);

  useEffect(() => { stateRef.current?.setAuto?.(autoRotate); }, [autoRotate, status]);
  useEffect(() => { stateRef.current?.setMode?.(mode); }, [mode, status]);

  const walk = useCallback(direction => stateRef.current?.walk?.(direction), []);

  if (!glb) return null;

  return (
    <div className={`v3d ${className}`.trim()}>
      <div
        className={`v3d-stage ${mode === MODE_WALK ? 'is-walk' : 'is-orbit'}`}
        ref={hostRef}
        tabIndex={0}
        role="img"
        aria-label={
          mode === MODE_WALK
            ? `First-person walkaround of the ${title} at eye height — drag to look around, step forward and back`
            : `3D model of the ${title}, reconstructed from its photographs — drag to orbit`
        }
      >
        {status === 'loading' && <p className="v3d-status">Loading the 3D model…</p>}
        {status === 'error' && <p className="v3d-status v3d-error">{error} The photographs tab shows this same car.</p>}
        {status === 'ready' && mode === MODE_WALK && (
          <span className="v3d-reticle" aria-hidden="true" />
        )}
      </div>

      <div className="v3d-modes" role="group" aria-label="How to move around the car">
        <button type="button" aria-pressed={mode === MODE_WALK} className={mode === MODE_WALK ? 'active' : ''} onClick={() => setMode(MODE_WALK)}>
          Walk around
        </button>
        <button type="button" aria-pressed={mode === MODE_ORBIT} className={mode === MODE_ORBIT ? 'active' : ''} onClick={() => setMode(MODE_ORBIT)}>
          Inspect (orbit)
        </button>
      </div>

      <div className="v3d-controls">
        {mode === MODE_WALK ? (
          <>
            <button type="button" onClick={() => walk(1)} disabled={walking} aria-label="Step forward">Step forward</button>
            <button type="button" onClick={() => walk(-1)} aria-label="Step back">Step back</button>
          </>
        ) : (
          <button type="button" aria-pressed={autoRotate} onClick={() => setAutoRotate(v => !v)}>
            {autoRotate ? 'Stop rotation' : 'Auto-rotate'}
          </button>
        )}
        <button type="button" onClick={() => stateRef.current?.resetView?.()}>Reset view</button>
        {onSitInside && (
          <button type="button" className="v3d-sit" onClick={onSitInside}>{sitInsideLabel}</button>
        )}
        <span className="v3d-note">
          {mode === MODE_WALK
            ? 'Drag to look up and around · W/S to step · wheel to walk in'
            : 'Drag to orbit · scroll or pinch to zoom'}
        </span>
      </div>
      {/* Said plainly, every time: this is a reconstruction of the photographed
          car, not a factory CAD model. The photographs stay the record. */}
      <p className="v3d-credit">Reconstructed from this listing’s own photographs · the photographs are the record</p>
    </div>
  );
}
