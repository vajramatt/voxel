// Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0.

import * as THREE from 'three';

const SUN_DIR = new THREE.Vector3(0.62, 0.34, -0.45).normalize();
const FOG_COLOR = 0xfcd6a6; // matches the sky shader's horizon exactly
const CLOUD_SPAN = 1300;
const CLOUD_COUNT = 380;

const skyVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const skyFragment = /* glsl */ `
varying vec3 vDir;
uniform vec3 sunDir;
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 zenith = vec3(0.42, 0.60, 0.82);
  vec3 mid = vec3(0.70, 0.80, 0.90);
  vec3 horizon = vec3(0.988, 0.839, 0.651);
  vec3 col = mix(horizon, mid, smoothstep(0.0, 0.10, h));
  col = mix(col, zenith, smoothstep(0.10, 0.45, h));
  float s = max(dot(d, sunDir), 0.0);
  col += vec3(1.0, 0.72, 0.45) * pow(s, 5.0) * 0.30;
  col += vec3(1.0, 0.92, 0.78) * pow(s, 90.0) * 0.85;
  vec3 sea = vec3(0.86, 0.79, 0.68);
  col = mix(col, sea, smoothstep(0.0, -0.2, h));
  gl_FragColor = vec4(col, 1.0);
}
`;

function wrapAround(v: number, span: number): number {
  const half = span / 2;
  return ((((v + half) % span) + span) % span) - half;
}

/**
 * Golden-hour atmosphere: gradient dome with a sun glow, warm fog that matches
 * the horizon, and a field of flat voxel clouds drifting around the camera.
 */
export class Sky {
  private dome: THREE.Mesh;
  private clouds: THREE.InstancedMesh;
  private cloudBase: Float32Array; // x, y, z, sx, sy, sz per puff
  private cloudDummy = new THREE.Object3D();

  constructor(scene: THREE.Scene) {
    scene.fog = new THREE.Fog(FOG_COLOR, 170, 320);

    scene.add(new THREE.HemisphereLight(0xbdd7ee, 0x5a6a4e, 1.1));
    const sun = new THREE.DirectionalLight(0xffd9a3, 1.5);
    sun.position.copy(SUN_DIR).multiplyScalar(300);
    scene.add(sun);

    const domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { sunDir: { value: SUN_DIR } },
      vertexShader: skyVertex,
      fragmentShader: skyFragment,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), domeMat);
    scene.add(this.dome);

    // Unlit so the cloud undersides stay bright cream instead of going dark.
    const cloudMat = new THREE.MeshBasicMaterial({
      color: 0xfff3e2,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.clouds = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), cloudMat, CLOUD_COUNT);
    this.clouds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.clouds.frustumCulled = false;

    this.cloudBase = new Float32Array(CLOUD_COUNT * 6);
    for (let i = 0; i < CLOUD_COUNT; i++) {
      const o = i * 6;
      this.cloudBase[o] = Math.random() * CLOUD_SPAN;
      this.cloudBase[o + 1] = 92 + Math.random() * 34;
      this.cloudBase[o + 2] = Math.random() * CLOUD_SPAN;
      this.cloudBase[o + 3] = 9 + Math.random() * 21;
      this.cloudBase[o + 4] = 1.6 + Math.random() * 1.8;
      this.cloudBase[o + 5] = 7 + Math.random() * 11;
    }
    scene.add(this.clouds);
  }

  update(t: number, camPos: THREE.Vector3): void {
    this.dome.position.copy(camPos);

    const dummy = this.cloudDummy;
    for (let i = 0; i < CLOUD_COUNT; i++) {
      const o = i * 6;
      const x = wrapAround(this.cloudBase[o] + t * 1.6 - camPos.x, CLOUD_SPAN) + camPos.x;
      const z = wrapAround(this.cloudBase[o + 2] - camPos.z, CLOUD_SPAN) + camPos.z;
      dummy.position.set(x, this.cloudBase[o + 1], z);
      dummy.scale.set(this.cloudBase[o + 3], this.cloudBase[o + 4], this.cloudBase[o + 5]);
      dummy.updateMatrix();
      this.clouds.setMatrixAt(i, dummy.matrix);
    }
    this.clouds.instanceMatrix.needsUpdate = true;
  }
}