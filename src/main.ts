// Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0.

import * as THREE from 'three';
import { Terrain, type Biome } from './terrain.ts';
import { World } from './world.ts';
import { Sky } from './sky.ts';
import { Flight } from './flight.ts';
import { MissionAudio } from './audio.ts';
import { RegionHud } from './hud.ts';
import { Cockpit } from './cockpit.ts';
import { CockpitHud } from './cockpitHud.ts';
import { TargetField } from './targets.ts';
import { Weapons } from './weapons.ts';
import { RadioChatter } from './radio.ts';
import {
  GUN_FELL_RADIUS,
  ROCKET_CRATER_DEPTH,
  ROCKET_CRATER_RADIUS,
  ROCKET_FELL_RADIUS,
} from './constants.ts';
import { fellTreesNear, updateWater } from './chunk.ts';

// Region names as they read over the radio during the mission.
const REGION_NAMES: Record<Biome, string> = {
  water: 'the waterway',
  jungle: 'aggressor country',
  plains: 'the open plains',
  highlands: 'the ridgeline',
  peaks: 'the high peaks',
};

function main(): void {
  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  const hudCanvas = document.getElementById('hud-canvas') as HTMLCanvasElement;
  const overlay = document.getElementById('overlay') as HTMLDivElement;
  const regionEl = document.getElementById('region') as HTMLDivElement;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.NoToneMapping; // sky colors are authored as-is

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    70,
    window.innerWidth / window.innerHeight,
    0.1,
    2400,
  );
  camera.rotation.order = 'YXZ'; // FPS-style yaw then pitch
  // The cockpit rides on the camera, so the camera must be in the scene graph
  // for its children to render.
  scene.add(camera);

  // A new world on every visit.
  const terrain = new Terrain((Math.random() * 0xffffffff) >>> 0);
  const spawn = terrain.findSpawn();
  camera.position.copy(spawn.position);

  const world = new World(scene, terrain);
  world.preload(spawn.position.x, spawn.position.z, 3);

  const sky = new Sky(scene);
  const flight = new Flight(camera, canvas, terrain);
  flight.lookAt(spawn.lookAt);

  const cockpit = new Cockpit(camera);
  const hud = new CockpitHud(hudCanvas, camera.fov);
  const targets = new TargetField(scene, terrain, terrain.seed);
  const audio = new MissionAudio();
  const radio = new RadioChatter();
  const weapons = new Weapons(scene, cockpit, terrain, targets, audio);

  // Battle-damage assessment: the Marines on the ground call out enemy kills.
  targets.onKill = (t) => {
    if (t.faction === 'hostile') radio.reportKill();
  };

  // Destruction: a rocket strike carves a crater and flattens trees around
  // the blast; gun fire on the ground tops nearby trees. The world rebuilds
  // the affected chunks, and survivors of a crater are re-seated on it.
  weapons.onImpact = (at, kind) => {
    if (kind === 'rocket') {
      terrain.addCrater(at.x, at.z, ROCKET_CRATER_RADIUS, ROCKET_CRATER_DEPTH);
      world.invalidateCircle(at.x, at.z, ROCKET_CRATER_RADIUS);
      for (const root of fellTreesNear(terrain, at.x, at.z, ROCKET_FELL_RADIUS)) {
        world.invalidateBlock(root.x, root.z);
      }
      targets.resnap(at.x, at.z, ROCKET_FELL_RADIUS);
    } else {
      for (const root of fellTreesNear(terrain, at.x, at.z, GUN_FELL_RADIUS)) {
        world.invalidateBlock(root.x, root.z);
      }
    }
  };

  const regionHud = new RegionHud(regionEl);

  let flying = false;

  // --- pointer lock lifecycle -------------------------------------------------
  const setFlying = (f: boolean): void => {
    flying = f;
    overlay.classList.toggle('hidden', f);
    document.body.classList.toggle('flying', f);
    flight.setEnabled(f);
    if (!f) {
      audio.setAirspeed(0);
      radio.hush(); // no chatter while the aircraft is parked
    }
  };

  overlay.addEventListener('click', () => {
    canvas.requestPointerLock();
    audio.start();
    radio.unlock(); // the click is the user gesture that unlocks audio
  });

  document.addEventListener('pointerlockchange', () => {
    setFlying(document.pointerLockElement === canvas);
    if (flying) {
      // The first region name arrives gently once the world settles.
      window.setTimeout(() => regionHud.show(regionName(camera.position)), 900);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyM') {
      audio.toggle();
      radio.toggleMute();
    }
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // ?fly skips the pointer-lock prompt — used for headless screenshots.
  if (new URLSearchParams(window.location.search).has('fly')) {
    setFlying(true);
  }

  function regionName(p: THREE.Vector3): string {
    if (p.y > 96) return 'flank altitude';
    const { biome } = terrain.sample(p.x, p.z);
    return REGION_NAMES[biome];
  }

  // --- main loop ----------------------------------------------------------------
  const clock = new THREE.Clock();
  let regionTimer = 0;
  const aim = new THREE.Vector3();

  // Debug handle for dev tools / smoke tests.
  (window as unknown as Record<string, unknown>).voxel = {
    camera,
    terrain,
    world,
    scene,
    spawn,
    flight,
    targets,
    weapons,
    radio,
  };

  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;

    flight.update(dt);
    world.update(camera.position.x, camera.position.z, 6);
    sky.update(t, camera.position);
    updateWater(t);

    camera.getWorldDirection(aim);
    targets.update(camera.position, dt);
    const gunBefore = weapons.gun;
    const rocketsBefore = weapons.rockets;
    weapons.update(dt, camera, aim, flight.gun, flight.consumeRocketFire());

    if (flying) {
      // Reactions to whatever actually left the aircraft this frame.
      if (weapons.gun < gunBefore || weapons.rockets < rocketsBefore) {
        radio.reactToFire();
      }
      radio.update(dt);
    }

    // Shared radar picture: live contacts only, feeding HUD scope and MFD.
    const contacts = targets.targets.filter((tg) => tg.alive);

    const hs = flight.hudState;
    cockpit.update(dt, t, {
      heading: hs.heading,
      alt: hs.alt,
      speed: flight.speed01,
      climb: hs.climb,
      gun: weapons.gun,
      gunReloading: weapons.gunReloading,
      rockets: weapons.rockets,
      x: camera.position.x,
      z: camera.position.z,
      contacts,
    });
    if (flying) {
      hud.draw(hs, {
        gun: weapons.gun,
        gunReloading: weapons.gunReloading,
        rockets: weapons.rockets,
        kills: targets.kills,
      }, contacts);
      audio.setAirspeed(flight.speed01);
    }

    regionTimer += dt;
    if (regionTimer > 0.5) {
      regionTimer = 0;
      regionHud.show(regionName(camera.position));
    }

    renderer.render(scene, camera);
  });
}

main();