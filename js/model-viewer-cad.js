/* ============================================================
   MODEL-VIEWER-CAD.JS — Interactive Three.js viewer for
   SolidWorks-exported mesh formats (.stl, .3mf, .ply)
   ============================================================ */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { ThreeMFLoader } from 'three/addons/loaders/3MFLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';

function createCadMaterial(hasVertexColors) {
  return new THREE.MeshStandardMaterial({
    color: hasVertexColors ? 0xffffff : 0x8ea4bf,
    vertexColors: Boolean(hasVertexColors),
    metalness: hasVertexColors ? 0.15 : 0.35,
    roughness: hasVertexColors ? 0.48 : 0.42
  });
}

function getFilename(url) {
  try {
    return decodeURIComponent(url.split('/').pop().split('?')[0]);
  } catch (e) {
    return url.split('/').pop();
  }
}

export function mountCadViewer(container, url, ext, title) {
  var formatLabel = ext.toUpperCase();
  var filename = getFilename(url);

  container.classList.add('cad-viewer');
  container.innerHTML =
    '<div class="cad-viewer__canvas"></div>' +
    '<div class="cad-viewer__status">' +
      '<div class="spinner" style="margin:0 auto 0.5rem;"></div>' +
      '<span>Loading ' + formatLabel + ' model...</span>' +
    '</div>' +
    '<div class="cad-viewer__toolbar">' +
      '<span class="cad-viewer__badge">' + formatLabel + '</span>' +
      '<div class="cad-viewer__controls">' +
        '<button type="button" class="cad-viewer__btn is-active" data-action="rotate" title="Toggle auto-rotate">Auto-Rotate</button>' +
        '<button type="button" class="cad-viewer__btn" data-action="wireframe" title="Toggle wireframe">Wireframe</button>' +
        '<button type="button" class="cad-viewer__btn" data-action="reset" title="Reset camera view">Reset</button>' +
        '<a class="cad-viewer__btn" href="' + url + '" download="' + filename + '" title="Download ' + filename + '">Download</a>' +
      '</div>' +
    '</div>';

  var canvasHost = container.querySelector('.cad-viewer__canvas');
  var statusEl = container.querySelector('.cad-viewer__status');
  var rotateBtn = container.querySelector('[data-action="rotate"]');
  var wireframeBtn = container.querySelector('[data-action="wireframe"]');
  var resetBtn = container.querySelector('[data-action="reset"]');

  var scene = new THREE.Scene();

  var width = canvasHost.clientWidth || 640;
  var height = canvasHost.clientHeight || 400;

  var camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 10000);
  var renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  canvasHost.appendChild(renderer.domElement);

  // Studio lighting suited for CAD surfaces & fillets
  var hemiLight = new THREE.HemisphereLight(0xffffff, 0x94a3b8, 1.35);
  hemiLight.position.set(0, 1, 0);
  scene.add(hemiLight);

  var keyLight = new THREE.DirectionalLight(0xffffff, 1.4);
  keyLight.position.set(6, 10, 7);
  scene.add(keyLight);

  var fillLight = new THREE.DirectionalLight(0xdbeafe, 0.75);
  fillLight.position.set(-7, 4, -5);
  scene.add(fillLight);

  var rimLight = new THREE.DirectionalLight(0xe2e8f0, 0.55);
  rimLight.position.set(0, -6, 6);
  scene.add(rimLight);

  var controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 1.6;

  // Pause auto-rotate when the user interacts so it doesn't fight them
  controls.addEventListener('start', function () {
    if (controls.autoRotate) {
      controls.autoRotate = false;
      rotateBtn.classList.remove('is-active');
    }
  });

  var modelGroup = new THREE.Group();
  scene.add(modelGroup);

  var meshMaterials = [];
  var initialCameraPos = new THREE.Vector3(3, 2, 3);
  var initialTarget = new THREE.Vector3(0, 0, 0);
  var isWireframe = false;

  function frameObject(object) {
    // SolidWorks exports STL/3MF with Z-up; rotate to Three.js Y-up
    if (ext === 'stl' || ext === '3mf') {
      object.rotation.x = -Math.PI / 2;
    }

    modelGroup.add(object);
    modelGroup.updateMatrixWorld(true);

    var box = new THREE.Box3().setFromObject(modelGroup);
    if (box.isEmpty()) return;

    var size = new THREE.Vector3();
    var center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    // Center model horizontally and rest its base on y = 0
    modelGroup.position.x -= center.x;
    modelGroup.position.z -= center.z;
    modelGroup.position.y -= box.min.y;
    modelGroup.updateMatrixWorld(true);

    var maxDim = Math.max(size.x, size.y, size.z, 0.001);
    var gridSize = maxDim * 2.2;
    var grid = new THREE.GridHelper(gridSize, 16, 0x94a3b8, 0xcbd5e1);
    grid.material.opacity = 0.45;
    grid.material.transparent = true;
    scene.add(grid);

    var targetY = size.y * 0.5;
    initialTarget.set(0, targetY, 0);

    var fovRad = camera.fov * (Math.PI / 180);
    var dist = (maxDim / (2 * Math.tan(fovRad / 2))) * 1.65;
    initialCameraPos.set(dist * 0.85, targetY + dist * 0.55, dist * 0.95);

    camera.near = Math.max(maxDim / 1000, 0.001);
    camera.far = Math.max(maxDim * 100, 100);
    camera.position.copy(initialCameraPos);
    camera.updateProjectionMatrix();

    controls.target.copy(initialTarget);
    controls.minDistance = maxDim * 0.25;
    controls.maxDistance = maxDim * 8;
    controls.update();
  }

  function collectMaterials(obj) {
    obj.traverse(function (child) {
      if (child.isMesh && child.material) {
        if (Array.isArray(child.material)) {
          child.material.forEach(function (m) { meshMaterials.push(m); });
        } else {
          meshMaterials.push(child.material);
        }
      }
    });
  }

  function showLoadError(err) {
    console.error('CAD viewer load error:', err);
    statusEl.innerHTML =
      '<span style="color:var(--danger);font-weight:600;">Could not display ' + formatLabel + ' model.</span>' +
      '<span style="font-size:0.75rem;color:var(--muted);">Try downloading the file directly using the button below.</span>';
    statusEl.style.display = 'flex';
  }

  // Pick loader by extension
  var loader;
  if (ext === 'stl') {
    loader = new STLLoader();
    loader.load(
      url,
      function (geometry) {
        geometry.computeVertexNormals();
        var mesh = new THREE.Mesh(geometry, createCadMaterial(false));
        collectMaterials(mesh);
        frameObject(mesh);
        statusEl.style.display = 'none';
      },
      undefined,
      showLoadError
    );
  } else if (ext === '3mf') {
    loader = new ThreeMFLoader();
    loader.load(
      url,
      function (group) {
        // Ensure meshes without materials still render nicely
        group.traverse(function (child) {
          if (child.isMesh) {
            if (!child.geometry.attributes.normal) {
              child.geometry.computeVertexNormals();
            }
            if (!child.material) {
              child.material = createCadMaterial(Boolean(child.geometry.attributes.color));
            }
          }
        });
        collectMaterials(group);
        frameObject(group);
        statusEl.style.display = 'none';
      },
      undefined,
      showLoadError
    );
  } else if (ext === 'ply') {
    loader = new PLYLoader();
    loader.load(
      url,
      function (geometry) {
        geometry.computeVertexNormals();
        var hasColors = Boolean(geometry.attributes.color);
        var mesh = new THREE.Mesh(geometry, createCadMaterial(hasColors));
        collectMaterials(mesh);
        frameObject(mesh);
        statusEl.style.display = 'none';
      },
      undefined,
      showLoadError
    );
  } else {
    showLoadError(new Error('Unsupported format: ' + ext));
  }

  // Toolbar controls
  rotateBtn.addEventListener('click', function () {
    controls.autoRotate = !controls.autoRotate;
    rotateBtn.classList.toggle('is-active', controls.autoRotate);
  });

  wireframeBtn.addEventListener('click', function () {
    isWireframe = !isWireframe;
    wireframeBtn.classList.toggle('is-active', isWireframe);
    meshMaterials.forEach(function (mat) {
      if ('wireframe' in mat) mat.wireframe = isWireframe;
    });
  });

  resetBtn.addEventListener('click', function () {
    camera.position.copy(initialCameraPos);
    controls.target.copy(initialTarget);
    controls.update();
  });

  // Accessible label
  renderer.domElement.setAttribute('role', 'img');
  renderer.domElement.setAttribute('aria-label', (title || 'Project') + ' interactive 3D ' + formatLabel + ' model');

  // Keep renderer crisp on resize
  var resizeObserver = new ResizeObserver(function (entries) {
    for (var i = 0; i < entries.length; i++) {
      var rect = entries[i].contentRect;
      if (rect.width > 0 && rect.height > 0) {
        camera.aspect = rect.width / rect.height;
        camera.updateProjectionMatrix();
        renderer.setSize(rect.width, rect.height);
      }
    }
  });
  resizeObserver.observe(canvasHost);

  var rafId;
  function animate() {
    rafId = requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
  }
  animate();

  return function destroy() {
    cancelAnimationFrame(rafId);
    resizeObserver.disconnect();
    controls.dispose();
    renderer.dispose();
  };
}

