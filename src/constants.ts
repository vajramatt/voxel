// Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0.

// Everything below is in world units except CHUNK, which is a block count.
// VOXEL is the edge length of one block; CHUNK_SIZE / VOXEL must be an integer
// (1, 0.5, 0.25 all work). Halving it quadruples the columns per chunk.
export const VOXEL = 0.5; // world units per block
export const CHUNK_SIZE = 32; // chunk footprint in world units (x/z)
export const CHUNK = Math.round(CHUNK_SIZE / VOXEL); // chunk size in blocks (x/z)
export const WORLD_H = 128; // max world height
export const SEA = 12; // water level
export const VIEW = 10; // view distance in chunks (radius)
export const SNOW_LINE = 48; // terrain above this is snow-capped
export const ROCK_LINE = 36; // terrain above this is bare rock
export const CLIFF_EXPOSE = 16; // how deep cliff sides expose blocks

// Weapons and ground targets. The chin gun is a rate of fire, not per-shot
// damage: sustained fire chews through a magazine, then a short reload.
// Ammo regenerates slowly so you are never fully dry.
export const GUN_ROUNDS_PER_SEC = 16;
export const GUN_MAG_SIZE = 480;
export const GUN_RELOAD_SECONDS = 2.2;
export const ROCKET_COOLDOWN = 0.9;
export const ROCKET_SPEED = 90;
// Destruction: rocket blasts crater the ground; guns and rockets fell trees
// around whatever they hit. Radii are in world units.
export const ROCKET_CRATER_RADIUS = 5; // world units, bowl radius
export const ROCKET_CRATER_DEPTH = 2.4; // world units dug at the center
export const GUN_FELL_RADIUS = 5; // tree felling around a gun impact
export const ROCKET_FELL_RADIUS = 8; // tree felling around a rocket blast
/** Ground targets live within this many world units of the camera. */
export const TARGET_RADIUS = 240;
