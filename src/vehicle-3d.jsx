// The real 3D walkaround: the listing's own photographs, reconstructed into a
// .glb by a 3D service, shown here as an orbitable model of THAT car.
//
// 2026-11-28 (owner: "i dont have paid 3d service but i want realistic 3d model
// of the same cars in the pics, realistic walkaround of the same car").
//
// This component never invents a car. It renders a model URL that the CRM
// produced (api/_model3d.js → Meshy free plan → our storage), and if there is
// no model for this stock it renders nothing at all — the walkaround falls back
// to the photographs, which are the car.
//
// three.js + GLTFLoader are behind a dynamic import, so a visitor who never
// opens the 3D tab downloads none of it.
import { useEffect, useRef, useState } from 'react';

export default function Vehicle3D({ glb, title = 'Vehicle', className = '' }) {
  const hostRef = useRef(null);
  const stateRef = useRef(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [autoRotate, setAutoRotate] = useState(true);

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
      host.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = null;
      scene.add(new THREE.HemisphereLight(0xffffff, 0x1a2a24, 1.4));
      const key = new THREE.DirectionalLight(0xffffff, 2.1);
      key.position.set(4, 7, 5);
      scene.add(key);
      const rim = new THREE.DirectionalLight(0xa8d8ff, 1.1);
      rim.position.set(-5, 3, -4);
      scene.add(rim);
      const floor = new THREE.Mesh(
        new THREE.CircleGeometry(12, 48),
        new THREE.ShadowMaterial({ opacity: 0.35 })
      );
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      scene.add(floor);

      const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 200);
      const state = { theta: 0.8, phi: 1.25, radius: 6, target: null, auto: true, dragging: false, velocity: 0 };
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
              // A reconstructed mesh can come in with baked-in lighting; keep
              // its own materials but make sure they respond to ours.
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
          setStatus('ready');
        },
        undefined,
        () => { if (!disposed) { setStatus('error'); setError('The 3D model could not be loaded.'); } }
      );

      const pointers = new Map();
      let last = null;
      const el = renderer.domElement;
      el.style.touchAction = 'pan-y';
      const onDown = event => {
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        el.setPointerCapture?.(event.pointerId);
        state.dragging = true;
        last = { x: event.clientX, y: event.clientY };
      };
      const onMove = event => {
        if (!pointers.has(event.pointerId) || !last) return;
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        const dx = event.clientX - last.x;
        const dy = event.clientY - last.y;
        last = { x: event.clientX, y: event.clientY };
        state.theta -= dx * 0.008;
        state.phi = Math.max(0.25, Math.min(1.9, state.phi - dy * 0.006));
        state.velocity = -dx * 0.008;
      };
      const onUp = event => {
        pointers.delete(event.pointerId);
        if (!pointers.size) { state.dragging = false; last = null; }
      };
      const onWheel = event => {
        event.preventDefault();
        state.radius = Math.max(3, Math.min(14, state.radius + event.deltaY * 0.005));
      };
      el.addEventListener('pointerdown', onDown);
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointercancel', onUp);
      el.addEventListener('wheel', onWheel, { passive: false });

      const clock = new THREE.Clock();
      const tick = () => {
        frame = requestAnimationFrame(tick);
        const delta = Math.min(0.05, clock.getDelta());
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
      stateRef.current = { setAuto: value => { state.auto = value; } };
    })().catch(err => {
      if (disposed) return;
      setStatus('error');
      setError(err?.message ? String(err.message).slice(0, 140) : 'The 3D view could not start.');
    });

    return () => { disposed = true; cleanup(); stateRef.current = null; };
  }, [glb]);

  useEffect(() => {
    stateRef.current?.setAuto?.(autoRotate);
  }, [autoRotate, status]);

  if (!glb) return null;

  return (
    <div className={`v3d ${className}`.trim()}>
      <div
        className="v3d-stage"
        ref={hostRef}
        role="img"
        aria-label={`3D model of the ${title}, reconstructed from its photographs — drag to orbit`}
      >
        {status === 'loading' && <p className="v3d-status">Loading the 3D model…</p>}
        {status === 'error' && <p className="v3d-status v3d-error">{error} The photographs tab shows this same car.</p>}
      </div>
      <div className="v3d-controls">
        <button type="button" aria-pressed={autoRotate} onClick={() => setAutoRotate(v => !v)}>
          {autoRotate ? 'Stop rotation' : 'Auto-rotate'}
        </button>
        <span className="v3d-note">Drag to orbit · scroll or pinch to zoom</span>
      </div>
      {/* Said plainly, every time: this is a reconstruction of the photographed
          car, not a factory CAD model. The photographs stay the record. */}
      <p className="v3d-credit">Reconstructed from this listing’s own photographs · the photographs are the record</p>
    </div>
  );
}
