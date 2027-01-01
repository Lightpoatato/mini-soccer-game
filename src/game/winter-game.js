// Game subclass with team skins and Winter Cup weather. Extends the base match
// engine: a loadout change only swaps materials, the ball skin, falling snow and
// the stadium weather, so the match state is not touched.
import { TEAMS } from './constants.js';
import { Game as BaseGame } from './game.js';
import './player-kit.js';
import './wide-camera.js';
import './switch-player.js';
import './keeper.js';
import './shooting.js';
import './rules.js';
import './audio.js';
import './plus.css';
import './fouls.js';
import './controls-plus.js';
import './gameplay-plus.js';
import './season.js';
import './stats.js';
import './market.js';
import './striker-plus.js';
import './team-editor.js';
import './modes.js';

function gkKit(teamKit, numberColor) {
  return {
    shirt: teamKit.gkShirt, shirtDark: 0x12151f, shorts: teamKit.gkShorts, socks: teamKit.gkSocks,
    accent: teamKit.accent, numberColor,
  };
}

export class Game extends BaseGame {
  constructor(opts = {}) {
    super(opts);
    this.homeKit = opts.homeKit || TEAMS[0];
    this.awayKit = opts.awayKit || TEAMS[1];
    this.winter = !!opts.winter;
    // Falling snow spawns around the view: pull the focus from the camera toward the pitch centre.
    const particles = this.particles;
    const baseUpdate = particles.update.bind(particles);
    particles.update = (dt, focus) => baseUpdate(dt, focus ?? {
      x: this.camera.position.x * 0.72, z: this.camera.position.z * 0.72,
    });
    this.setLoadout({ homeKit: this.homeKit, awayKit: this.awayKit, winter: this.winter, ballTint: opts.ballTint });
  }

  // Team skins and weather. Safe to call in the menu.
  setLoadout({ homeKit, awayKit, winter, ballTint } = {}) {
    if (homeKit) this.homeKit = homeKit;
    if (awayKit) this.awayKit = awayKit;
    if (winter !== undefined) this.winter = !!winter;
    for (const team of [0, 1]) {
      const kit = team === 0 ? this.homeKit : this.awayKit;
      for (const p of (team === 0 ? this.home : this.away)) {
        p.setKit(p.isKeeper ? gkKit(kit, team === 0 ? '#101522' : '#130f22') : kit);
      }
    }
    if (ballTint !== undefined && this.ball) this.ball.setSkin(ballTint);
    this.particles.setSnow(this.winter);
    this.stadium.setWeather?.(this.winter);
  }
}
