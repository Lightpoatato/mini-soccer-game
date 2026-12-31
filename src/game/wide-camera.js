// Wide broadcast camera. The pitch runs left-right on screen: the camera sits
// high on the +Z side (side stand) and looks across the full 105 m length, so
// the whole field, both goals and all 22 players are in view. Home attacks to
// the right. The goal celebration keeps its close-up cut, and the menu keeps
// its slow orbit.
import { FIELD } from './constants.js';
import { Game } from './game.js';
import { clamp } from '../core/textures.js';

const CAM = { x: 0, y: 56, z: 58 };
const LOOK = { x: 0, y: 0, z: 8 };
const DIST = Math.hypot(CAM.y - LOOK.y, CAM.z - LOOK.z);

// Vertical FOV in degrees that fits the full pitch length across the screen
// width. It is clamped so the full 68 m pitch depth also stays in view on very
// wide screens.
function wideFov(aspect) {
  const tanHalfH = (FIELD.HALF_X + 2.5) / DIST;
  const fromWidth = 2 * Math.atan(tanHalfH / Math.max(0.5, aspect)) * 180 / Math.PI;
  return clamp(fromWidth, 40, 66);
}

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
    // Side-on wide view. On narrow windows the camera pans a little with the
    // ball so the action stays inside the frame.
    const aspect = cam.aspect || 1.6;
    fov = wideFov(aspect);
    const halfW = DIST * Math.tan(fov * Math.PI / 360) * aspect;
    const followMax = Math.max(0, (FIELD.HALF_X + 3.0) - halfW);
    const ballX = this.ball ? clamp(this.ball.pos.x, -FIELD.PLAYER_WALL_X, FIELD.PLAYER_WALL_X) : 0;
    const anchorX = clamp(ballX, -followMax, followMax);
    px = anchorX + CAM.x; py = CAM.y; pz = CAM.z;
    lx = anchorX + LOOK.x; ly = LOOK.y; lz = LOOK.z;
    damp = 5.5;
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
