// Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0.

import * as THREE from 'three';
import { Terrain, type Biome } from './terrain.ts';
import { World } from './world.ts';
import { Sky } from './sky.ts';
import { Flight } from './flight.ts';
import { AmbientAudio } from './audio.ts';
import { RegionHud } from './hud.ts';
import { updateWater } from './chunk.ts';

const REGION_NAMES: Record<Biome, string> = {
  water: 'the still water',
  jungle: 'the green deeps',
  plains: 'the quiet meadows',
  highlands: 'the old stones',
  peaks: 'the high peaks',
};

function main(): void {
  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  const overlay = document.getElementById('overlay') as HTMLDivElement;
  const regionEl = document.getElementById('region') as HTMLDivElement;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.NoToneMapping; // sky colors are authored as-is

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    68,
    window.innerWidth / window.innerHeight,
    0.1,
    2400,
  );
  camera.rotation.order = 'YXZ'; // FPS-style yaw then pitch

  // A new world on every visit.
  const terrain = new Terrain((Math.random() * 0xffffffff) >>> 0);
  const spawn = terrain.findSpawn();
  camera.position.copy(spawn.position);

  const world = new World(scene, terrain);
  world.preload(spawn.position.x, spawn.position.z, 3);

  const sky = new Sky(scene);
  const flight = new Flight(camera, canvas, terrain);
  flight.lookAt(spawn.lookAt);

  const audio = new AmbientAudio();
  const hud = new RegionHud(regionEl);

  // --- pointer lock lifecycle -------------------------------------------------
  const setFlying = (flying: boolean): void => {
    overlay.classList.toggle('hidden', flying);
    document.body.classList.toggle('flying', flying);
    flight.setEnabled(flying);
  };

  overlay.addEventListener('click', () => {
    canvas.requestPointerLock();
    audio.start();
  });

  document.addEventListener('pointerlockchange', () => {
    const flying = document.pointerLockElement === canvas;
    setFlying(flying);
    if (flying) {
      // The first region name arrives gently once the world settles.
      window.setTimeout(() => hud.show(regionName(camera.position)), 900);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyM') audio.toggle();
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  function regionName(p: THREE.Vector3): string {
    if (p.y > 96) return 'the open sky';
    const { biome } = terrain.sample(p.x, p.z);
    return REGION_NAMES[biome];
  }

  // --- main loop ----------------------------------------------------------------
  const clock = new THREE.Clock();
  let regionTimer = 0;

  // Debug handle for dev tools / smoke tests.
  (window as unknown as Record<string, unknown>).voxel = { camera, terrain, world, scene, spawn };

  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;

    flight.update(dt);
    world.update(camera.position.x, camera.position.z, 6);
    sky.update(t, camera.position);
    updateWater(t);

    regionTimer += dt;
    if (regionTimer > 0.5) {
      regionTimer = 0;
      hud.show(regionName(camera.position));
    }

    renderer.render(scene, camera);
  });
}

main();