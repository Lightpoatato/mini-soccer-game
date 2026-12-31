// Side-on match camera. The pitch runs left to right on screen. The camera is
// zoomed in to a narrow slice of the pitch so players are easy to see, and it
// pans along the pitch to follow the ball and the nearest player to the ball.
// The goals can move off screen. The goal celebration keeps its close-up cut,
// and the menu keeps its slow orbit.
import { FIELD } from './constants.js';
import { Game } from './game.js';
import { clamp } from '../core/textures.js';

const CAM = { y: 36, z: 74 };
const LOOK = { y: 0, z: 12 };
const FOV = 20; // vertical FOV in degrees: zoomed in so the field looks small and players are big
const BALL_WEIGHT = 0.65; // share of the focus that follows the ball; the rest follows the nearest player
const Z_FOLLOW = 0.6; // how much the view slides across the pitch width with the play
const Z_LIMIT = 10; // deepest slide toward either touchline

Game.prototype._updateCamera = function (dtReal) {
  const cam = this.camera;
  let px, py, pz, lx, ly, lz, fov, damp;
  if (this.phase === 'menu' || this.phase === 'ended') {
    const a = this.realTime * 0.055 + 0.7;
    px = Math.cos(a) * 47; py = 17.5; pz = Math.sin(a) * 47;
    lx = 0; ly = 1.2; lz = 0; fov = 42; damp = 2.2;
  } else if (this.phase === 'goal' && this.goalScorer) {
    const s = this.goalScorer;
    const a = this.goalCamAngle + this.goalTime * 0.42;
    const radius = 5.0 + Math.min(1.4, this.goalTime * 0.35);
    px = clamp(s.pos.x + Math.cos(a) * radius, -FIELD.BALL_WALL_X, FIELD.BALL_WALL_X);
    pz = clamp(s.pos.y + Math.sin(a) * radius, -FIELD.PLAYER_WALL_Z + 0.3, FIELD.PLAYER_WALL_Z - 0.3);
    py = 2.15 + Math.sin(this.goalTime * 1.3) * 0.14 + Math.min(1.1, this.goalTime * 0.28);
    lx = s.pos.x; ly = 0.95 + s.airY * 0.4; lz = s.pos.y;
    fov = 44; damp = 6.5;
  } else {
    fov = FOV;
    const ball = this.ball;
    let focusX = 0, focusZ = 0;
    if (ball) {
      const all = this.all || [...this.home, ...this.away];
      let near = null, nearD = 1e9;
      for (const p of all) {
        const dx = p.pos.x - ball.pos.x, dz = p.pos.y - ball.pos.z;
        const d = dx * dx + dz * dz;
        if (d < nearD) { nearD = d; near = p; }
      }
      const bx = ball.pos.x, bz = ball.pos.z;
      const nx = near ? near.pos.x : bx;
      const nz = near ? near.pos.y : bz;
      focusX = bx * BALL_WEIGHT + nx * (1 - BALL_WEIGHT);
      focusZ = bz * BALL_WEIGHT + nz * (1 - BALL_WEIGHT);
      // small lead so the view opens up in the direction of travel
      focusX += clamp(ball.vel.x * 0.16, -2.2, 2.2);
    }
    const limit = FIELD.PLAYER_WALL_X - 1;
    const anchorX = clamp(focusX, -limit, limit);
    const zOff = clamp(focusZ * Z_FOLLOW, -Z_LIMIT, Z_LIMIT);
    px = anchorX; py = CAM.y; pz = CAM.z + zOff;
    lx = anchorX; ly = LOOK.y; lz = LOOK.z + zOff;
    damp = 4.4;
    if (this.phase === 'kickoff') damp = 3.2;
  }
  if (this.camSnap) {
    this.camPos.set(px, py, pz); this.camLook.set(lx, ly, lz);
    this.camSnap = false;
    cam.position.copy(this.camPos);
    cam.lookAt(this.camLook);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
  } else {
    const k = 1 - Math.exp(-damp * dtReal);
    this.camPos.lerp(this._tmpVec.set(px, py, pz), k);
    this.camLook.lerp(this._tmpVec.set(lx, ly, lz), Math.min(1, k * 1.15));
    cam.position.copy(this.camPos);
    if (this.shake > 0.002) {
      const s = this.shake;
      cam.position.x += Math.sin(this.realTime * 93) * s * 0.55;
      cam.position.y += Math.sin(this.realTime * 117 + 1.3) * s * 0.45;
      cam.position.z += Math.cos(this.realTime * 87 + 0.4) * s * 0.55;
    }
    cam.lookAt(this.camLook);
    const nf = cam.fov + (fov - cam.fov) * (1 - Math.exp(-5 * dtReal));
    if (Math.abs(nf - cam.fov) > 0.005) { cam.fov = nf; cam.updateProjectionMatrix(); }
  }
};
