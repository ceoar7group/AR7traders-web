// "Sit inside the car" — the seated cabin viewer.
//
// 2026-11-28. The owner was explicit about what he wanted from the 360° button:
// "i want the viewer to have complete experience of the car like he can rotate
// tilt or even sit inside the car and view like he is sitting himself in real
// like a realistic car experience on web, from 360 all i want was that, not some
// random 360 views".
//
// So this is not a turntable. The camera is placed where a person sits, at seat
// height, and the buyer looks around from there:
//
//   • the car's own cabin photographs are wrapped around the seat on soft-edged
//     curved panels, so turning the head turns the cabin;
//   • a real 360° interior panorama, if the listing has one, is mapped onto the
//     inside of a sphere — that is the true "I am in this car" view;
//   • drag / swipe to look, tilt the phone to look (one tap), wheel or pinch to
//     lean in toward the dash, arrow keys for the desk;
//   • the wheel is on the side the listing records (RHD for Japan stock).
//
// Nothing is invented. If a listing has no cabin photographs there is no cabin
// tab at all — see src/cockpit.js → cabinFor(), and the CRM card that asks for
// them.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  cabinLabel, clampFov, clampPitch, compassLabel, panelLayout,
  seatFor, shortLabel, wrapYaw, FOV_SEATED
} from './cockpit.js';

const RADIUS = 3.1;          // metres-ish: a cabin's own size at seat scale
const deg = Math.PI / 180;

export default function VehicleCockpit({
  photos = [], panorama = null, steering = '', title = 'Vehicle',
  className = '', labelled = false, onExit = null
}) {
  const hostRef = useRef(null);
  const stateRef = useRef(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [gyro, setGyro] = useState(false);
  const [aim, setAim] = useState({ yaw: 0, pitch: 0 });
  const seat = seatFor(steering);
  // Identity matters here: the three.js scene is rebuilt only when the cabin
  // itself changes, never on every render.
  const photoKey = photos.join('|');
  const cabinPhotos = useMemo(() => photos.filter(Boolean), [photoKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const panels = useMemo(() => (panorama ? [] : panelLayout(cabinPhotos.length)), [panorama, cabinPhotos.length]);
  const hasView = !!(panorama || cabinPhotos.length);

  useEffect(() => {
    if (!hasView) { setStatus('empty'); return undefined; }
    const host = hostRef.current;
    if (!host) return undefined;
    let disposed = false;
    let frame = 0;
    let cleanup = () => {};

    (async () => {
      const THREE = await import('three');
      if (disposed) return;

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.domElement.setAttribute('aria-hidden', 'true');
      renderer.setClearColor(0x0a0d0c, 1);
      host.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x0a0d0c);
      scene.add(new THREE.AmbientLight(0xffffff, 1));

      const camera = new THREE.PerspectiveCamera(FOV_SEATED, 1, 0.05, 60);
      camera.position.set(0, 0, 0);
      const state = { yaw: 0, pitch: 0, vy: 0, vp: 0, fov: FOV_SEATED, dragging: false };
      setAim({ yaw: 0, pitch: 0 });

      const resize = () => {
        const rect = host.getBoundingClientRect();
        renderer.setSize(Math.max(240, rect.width), Math.max(200, rect.height), false);
        camera.aspect = Math.max(0.2, rect.width / Math.max(1, rect.height));
        camera.updateProjectionMatrix();
      };
      const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
      observer?.observe(host);
      resize();

      // A soft horizontal fade so adjacent photographs meet without a hard seam.
      const fadeCanvas = document.createElement('canvas');
      fadeCanvas.width = 128;
      fadeCanvas.height = 8;
      const ctx = fadeCanvas.getContext('2d');
      const gradient = ctx.createLinearGradient(0, 0, 128, 0);
      gradient.addColorStop(0, 'rgba(0,0,0,0)');
      gradient.addColorStop(0.12, 'rgba(0,0,0,1)');
      gradient.addColorStop(0.88, 'rgba(0,0,0,1)');
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 128, 8);
      const fade = new THREE.CanvasTexture(fadeCanvas);
      fade.colorSpace = THREE.NoColorSpace;

      const loader = new THREE.TextureLoader();
      loader.setCrossOrigin('anonymous');
      const disposables = [];
      const pending = [];
      let loaded = 0;

      const loadTexture = url => new Promise(resolve => {
        pending.push(url);
        loader.load(
          url,
          texture => {
            if (!disposed) {
              texture.colorSpace = THREE.SRGBColorSpace;
              texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 1);
              // Photographs are shown unlit, at the brightness they were taken.
              texture.minFilter = THREE.LinearMipmapLinearFilter;
            }
            loaded += 1;
            if (loaded === pending.length && !disposed) setStatus('ready');
            resolve(texture);
          },
          undefined,
          () => {
            loaded += 1;
            if (loaded === pending.length && !disposed) setStatus(loaded > 0 ? 'ready' : 'error');
            resolve(null);
          }
        );
      });

      if (panorama) {
        // A true interior panorama: the camera sits inside the sphere.
        const texture = await loadTexture(panorama);
        if (disposed) return;
        if (!texture) { setStatus('error'); setError('The cabin panorama could not be loaded.'); return; }
        texture.mapping = THREE.EquirectangularReflectionMapping;
        const geometry = new THREE.SphereGeometry(12, 64, 40);
        geometry.scale(-1, 1, 1);
        const material = new THREE.MeshBasicMaterial({ map: texture });
        const sphere = new THREE.Mesh(geometry, material);
        scene.add(sphere);
        disposables.push(geometry, material, texture);
      } else {
        // Cabin photographs around the seat, first one ahead.
        const textures = await Promise.all(cabinPhotos.map(url => loadTexture(url).catch(() => null)));
        if (disposed) return;
        cabinPhotos.forEach((_url, i) => {
          const layout = panels[i];
          if (!layout) return;
          const width = 2 * RADIUS * Math.tan((layout.width * deg) / 2) * 1.12;
          const height = 2 * RADIUS * Math.tan((Math.min(150, layout.height) * deg) / 2);
          const texture = textures[i] || null;
          const geometry = new THREE.PlaneGeometry(width, height);
          const material = new THREE.MeshBasicMaterial({
            map: texture,
            transparent: true,
            alphaMap: fade,
            // A photograph that failed to load leaves its slice dark rather than
            // putting a placeholder inside a real car's cabin.
            opacity: texture ? 1 : 0.32,
            color: texture ? 0xffffff : 0x141d19
          });
          if (texture) disposables.push(texture);
          const mesh = new THREE.Mesh(geometry, material);
          const yaw = layout.yaw * deg;
          mesh.position.set(Math.sin(yaw) * RADIUS, 0, -Math.cos(yaw) * RADIUS);
          mesh.lookAt(0, 0, 0);
          scene.add(mesh);
          disposables.push(geometry, material);
        });
        setStatus('ready');
      }

      const el = renderer.domElement;
      el.style.touchAction = 'none';
      const pointers = new Map();
      let last = null;
      let pinch = null;

      const onDown = event => {
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        el.setPointerCapture?.(event.pointerId);
        state.dragging = true;
        state.vy = 0;
        state.vp = 0;
        last = { x: event.clientX, y: event.clientY };
        if (pointers.size === 2) {
          const [a, b] = [...pointers.values()];
          pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), fov: state.fov };
        }
      };
      const onMove = event => {
        if (!pointers.has(event.pointerId)) return;
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pointers.size === 2 && pinch) {
          const [a, b] = [...pointers.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          state.fov = clampFov(pinch.fov * (pinch.d / Math.max(1, d)));
          camera.fov = state.fov;
          camera.updateProjectionMatrix();
          return;
        }
        if (!last) return;
        const dx = event.clientX - last.x;
        const dy = event.clientY - last.y;
        last = { x: event.clientX, y: event.clientY };
        state.yaw -= dx * 0.0045;
        state.pitch = clampPitch(state.pitch - dy * 0.0035);
        state.vy = -dx * 0.0045 * 0.35;
        state.vp = -dy * 0.0035 * 0.35;
        setAim({ yaw: state.yaw, pitch: state.pitch });
      };
      const onUp = event => {
        pointers.delete(event.pointerId);
        if (pointers.size < 2) pinch = null;
        if (!pointers.size) { state.dragging = false; last = null; }
      };
      const onWheel = event => {
        event.preventDefault();
        state.fov = clampFov(state.fov + (event.deltaY > 0 ? 3 : -3));
        camera.fov = state.fov;
        camera.updateProjectionMatrix();
      };
      el.addEventListener('pointerdown', onDown);
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointercancel', onUp);
      el.addEventListener('wheel', onWheel, { passive: false });

      const onKey = event => {
        const step = 6 * deg;
        if (event.key === 'ArrowLeft') { state.yaw += step; event.preventDefault(); }
        else if (event.key === 'ArrowRight') { state.yaw -= step; event.preventDefault(); }
        else if (event.key === 'ArrowUp') { state.pitch = clampPitch(state.pitch + step); event.preventDefault(); }
        else if (event.key === 'ArrowDown') { state.pitch = clampPitch(state.pitch - step); event.preventDefault(); }
        else return;
        setAim({ yaw: state.yaw, pitch: state.pitch });
      };
      // Arrow keys only while the pointer is over the cabin, so the page keeps
      // its own scrolling everywhere else.
      el.addEventListener('keydown', onKey);
      host.addEventListener('keydown', onKey);

      const clock = new THREE.Clock();
      const tick = () => {
        frame = requestAnimationFrame(tick);
        const delta = Math.min(0.05, clock.getDelta());
        if (!state.dragging) {
          state.yaw += state.vy;
          state.pitch = clampPitch(state.pitch + state.vp);
          state.vy *= 0.9;
          state.vp *= 0.9;
        }
        void delta;
        const y = wrapYaw(state.yaw);
        const cosPitch = Math.cos(state.pitch);
        const target = new THREE.Vector3(
          Math.sin(y) * cosPitch,
          Math.sin(state.pitch),
          -Math.cos(y) * cosPitch
        );
        camera.lookAt(target);
        if (!document.hidden) renderer.render(scene, camera);
      };
      tick();

      stateRef.current = {
        lookTo: yawDegrees => {
          state.yaw = wrapYaw(yawDegrees * deg);
          state.pitch = clampPitch(state.pitch);
          state.vy = 0;
          state.vp = 0;
          setAim({ yaw: state.yaw, pitch: state.pitch });
        },
        aimAt: (yawDegrees, pitchDegrees) => {
          state.yaw = wrapYaw(yawDegrees * deg);
          state.pitch = clampPitch(pitchDegrees * deg);
          setAim({ yaw: state.yaw, pitch: state.pitch });
        },
        reset: () => {
          state.yaw = 0; state.pitch = 0; state.vy = 0; state.vp = 0;
          state.fov = FOV_SEATED;
          camera.fov = FOV_SEATED;
          camera.updateProjectionMatrix();
          setAim({ yaw: 0, pitch: 0 });
        },
        setOrientation: (yawDegrees, pitchDegrees) => {
          state.yaw = wrapYaw(-yawDegrees * deg);
          state.pitch = clampPitch(pitchDegrees * deg);
          setAim({ yaw: state.yaw, pitch: state.pitch });
        }
      };

      cleanup = () => {
        cancelAnimationFrame(frame);
        observer?.disconnect();
        el.removeEventListener('pointerdown', onDown);
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerup', onUp);
        el.removeEventListener('pointercancel', onUp);
        el.removeEventListener('wheel', onWheel);
        el.removeEventListener('keydown', onKey);
        host.removeEventListener('keydown', onKey);
        disposables.forEach(item => item?.dispose?.());
        fade.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    })().catch(err => {
      if (disposed) return;
      setStatus('error');
      const message = err?.message ? String(err.message) : '';
      setError(/webgl|context/i.test(message)
        ? 'This browser could not start the 3D cabin view (WebGL is unavailable).'
        : (message.slice(0, 140) || 'The cabin view could not start.'));
    });

    return () => {
      disposed = true;
      cleanup();
      stateRef.current = null;
    };
  }, [panorama, cabinPhotos, hasView, panels]);

  // Tilt to look: one tap, because iOS asks permission and a silent failure is
  // worse than not offering it.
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
        if (event.alpha == null || event.beta == null) return;
        if (!base) base = { alpha: event.alpha, beta: event.beta };
        stateRef.current?.setOrientation?.(event.alpha - base.alpha, (event.beta - base.beta) * 0.9);
      };
      window.addEventListener('deviceorientation', onTilt);
      stateRef.current.onTiltOff = () => window.removeEventListener('deviceorientation', onTilt);
      setGyro(true);
      return true;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => () => { stateRef.current?.onTiltOff?.(); }, []);

  if (!hasView) return null;

  return (
    <div className={`vcabin ${className}`.trim()}>
      <div
        className="vcabin-stage"
        ref={hostRef}
        tabIndex={0}
        role="img"
        aria-label={`Seated cabin view of the ${title}${seat.side ? ', ' + seat.label.toLowerCase() : ''} — drag to look around`}
      >
        {status === 'loading' && <p className="vcabin-status">Stepping inside…</p>}
        {status === 'error' && <p className="vcabin-status vcabin-error">{error || 'The cabin view could not load.'} The photographs tab shows this same car.</p>}
        {status === 'ready' && <span className="vcabin-aperture" aria-hidden="true" />}
      </div>

      <div className="vcabin-controls">
        {panels.map(panel => (
          <button
            key={panel.index}
            type="button"
            onClick={() => stateRef.current?.lookTo?.(panel.yaw)}
            title={compassLabel(panel.yaw)}
          >
            {shortLabel(panel.yaw)}
          </button>
        ))}
        <button type="button" className="vcabin-tilt" onClick={enableTilt} aria-pressed={gyro} disabled={gyro}>
          {gyro ? 'Tilt to look on' : 'Tilt to look'}
        </button>
        <button type="button" onClick={() => stateRef.current?.reset?.()} aria-label="Look straight ahead again">Reset view</button>
        {onExit && (
          <button type="button" className="vcabin-exit" onClick={onExit}>Get out</button>
        )}
      </div>

      <p className="vcabin-note">
        {cabinLabel({ panorama, count: photos.length, tagged: labelled })}
        {' '}{seat.label}.
        {' '}Drag to look around, tilt up and down, scroll to lean in.
      </p>
    </div>
  );
}
