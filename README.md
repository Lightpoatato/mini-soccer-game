# Flare FC · Night League 11v11

A self-contained 11v11 football game that runs in the browser. It uses Vite and Three.js. All art is generated in code: textures, stadium, crowd, ball, sky, HDR environment, and effects. There are no external images, fonts, or audio files.

## Play now

Play the game in your browser: **https://lightpoatato.github.io/mini-soccer-game/**

Pick **Winter Cup** in the menu for a snow-covered pitch, falling snow and frost team kits. Earn coins in matches and spend them in the **Shop** on new kits and ball skins.

The match is shown in a side-on view: the pitch runs left to right. The camera is zoomed in and follows the ball and the nearest player, so the visible field is small and players are large on screen. The goals can move off screen. Open **SETTINGS** in the menu to pick the event, graphics quality and see the controls. When you pass, control moves to the receiving team mate. The ball path is tracked live: when the ball rolls loose or a pass goes astray, control moves to the team mate who can reach it first. With the ball, **KICK** and **PASS** are active. Without the ball, the same buttons become **SLIDE** and **SWITCH**.

## Run

Requirements: Node.js 18 or newer, and a browser with WebGL 2.

```bash
npm install
npm run dev
```

Open the URL that Vite prints (default port `3000`, or the URL in the dev output). The dev server listens on `0.0.0.0` so it also works from a phone on the same network.

Production build:

```bash
npm run build
npm run preview
```

## Play on GitHub Pages

The game is a fully static site. GitHub can build and host it for free. No Node server is needed after the build.

1. Create a new empty repository on GitHub (do not add a README or .gitignore there).
2. Push this project to the `main` branch of the new repository:

   ```bash
   git remote add origin https://github.com/<user>/<repo>.git
   git add .
   git commit -m "Flare FC 3v3"
   git branch -M main
   git push -u origin main
   ```

   If this folder is not a Git repository yet, run `git init -b main` first.
3. In the repository, open **Settings > Pages** and set **Source** to **GitHub Actions**.
4. The push to `main` starts the **Deploy to GitHub Pages** workflow. When it finishes, the site is live at `https://<user>.github.io/<repo>/`. The deploy step prints this URL; you can also find it under **Settings > Pages**.

The workflow builds with `npm ci` and `npm run build`, then deploys the `dist` folder. All asset paths are relative, so the site works under any repository name. The build includes a `.nojekyll` file for GitHub Pages.

## How to play

A 2:00 match of 11v11 (4-3-3). You start as the striker for **FLARE FC** (teal), with ten AI team mates and eleven AI opponents. You can switch to any home outfield player at any time: the switch picks the team mate nearest the ball. Most goals after 2:00 wins. A draw is possible.

The camera is a side view. The pitch is horizontal on screen: your team attacks to the right, and the stick and keys move on screen (right is right, up is toward the far touchline). The camera is zoomed in to a small part of the pitch so players are easy to see. It pans along the pitch to follow the ball and the nearest player to the ball, and it slides across the pitch width to keep the play in view. The goals can move off screen.

Control switches to the team mate who receives your pass, and to any home team mate who wins the ball. You do not need to press SWITCH after a pass. The ball path is predicted live from its speed, rolling friction and rebounds: when the ball rolls loose or a bad pass runs away, control moves to the team mate who can reach the predicted path first. Use SWITCH to pick another team mate when you do not have the ball.

Kicks are physical: the boot must reach the ball during the swing. Dribble close, face the ball, and kick. A ball rolling away needs a faster stride; the player steps through the ball automatically.

### Keyboard (desktop)

| Action | Keys |
| --- | --- |
| Move | `W A S D` or arrow keys |
| Kick (with the ball) | `Space` (hold to charge power until contact) |
| Slide tackle (without the ball) | `Space` |
| Pass (with the ball) | `F` or `X` |
| Switch player (without the ball) | `F`, `X`, `Q` or `Tab` |
| Sprint | `Shift` |
| Pause | `Esc` or `P` |
| Start match from menu / end screen | `Enter` |

The movement keys also set the kick and slide direction. Up on the stick aims toward the far touchline. There is no jump button and no call for a pass.

### Touch (phone / tablet)

- **Joystick**: drag on the left half of the screen to move and aim. The joystick appears where your thumb lands.
- **KICK / SLIDE**: one button. With the ball it is **KICK**: tap to kick, or hold to charge power until contact. Without the ball it is **SLIDE**: lunge into a tackle.
- **PASS / SWITCH**: one button. With the ball it is **PASS**: pass to the marked team mate. Without the ball it is **SWITCH**: take control of the team mate nearest the ball.
- **SPRINT**: hold to run faster while stamina lasts.

Touch controls and multi-touch (thumb on joystick plus action buttons) use Pointer Events and show automatically on touch devices.

### Rules and mechanics

- **Ball physics**: gravity, quadratic air drag, bounce restitution with friction-driven spin, Magnus lift from spin, rolling resistance, and rolling spin that matches travel. The ball never stops instantly on the ground.
- **Contacts**: kicks, headers, slide hits, and dribbles use swept contact tests. No phantom kicks: a kick only touches the ball if the foot sweep reaches it.
- **Dribbling**: body touches push the ball ahead of a runner.
- **Tackling**: slides hit the ball or an opponent. A fouled opponent stumbles and the ball can pop loose.
- **Player collisions**: body collisions separate players (sliding players pass through to let the tackle check run).
- **AI**: plays as a team. Players press the ball, cover for each other, mark runners and keep the 4-3-3 shape. With the ball they lead passes into space, make runs, cross from wide areas, recycle possession in the opponent half, shoot at the open corner and clear danger. Goalkeepers pass short to open team mates or clear long upfield.
- **Goal sequence**: slow motion, a close orbit camera on the scorer, scorer and teammates celebrate, confetti and crowd sparkles, then kickoff.
- **End screen**: win, lose, or draw with final score. Play again or return to the main menu.

## Graphics quality

Open **SETTINGS** from the main menu or the pause modal to choose the event, **Auto**, **Low**, **Medium**, or **High** graphics quality, and to read the controls. The quality setting is saved in `localStorage` as `flare-quality`. Auto picks Medium on touch devices and High on desktop.

Lower settings reduce pixel ratio, shadow map size, GTAO, reflection resolution, MSAA, particle counts, and turn some post effects off.

## What is in the rendering pipeline

- **Procedural materials**: grass pitch albedo, normal, and wetness/roughness maps; ball panel maps; crowd maps; ad boards; fabric normals; flags. All are generated with noise in `src/core/textures.js` and used in PBR materials.
- **Environment**: procedural float HDR equirectangular map converted with PMREM, plus a shader sky dome.
- **Lighting**: sun directional light with PCF soft shadows, hemisphere and fill lights, floodlight masts with volumetric cones, lamp glow sprites, and ground light pools.
- **Reflections**: planar reflection render target on the wet pitch, blended with Fresnel, puddle blur, ripples, and grass translucency.
- **Subsurface look**: wrap/backlit translucency injected into skin, ball, and grass materials.
- **Shadows and grounding**: PCF soft shadows plus GTAO and contact blobs under players and the ball.
- **Particles**: instanced CPU billboards for grass kick-up, dust, sparks, confetti, crowd sparkles, and camera flash.
- **Post-processing**: GTAO, accumulation motion blur tied to speed, bloom, and a final grade pass with ACES tone mapping, split-toning, contrast, saturation, vignette, and film grain. GTAO and the accumulation motion blur are off on Low; both are on for Medium and High.

## Project layout

```
index.html            App shell, HUD, menus, overlays, touch controls
src/style.css         UI and responsive layout
src/main.js           Boot, loop, input, UI, quality handling
src/game/constants.js Dimensions, quality presets, team data
src/game/game.js      Match flow, contacts, cameras, celebrations
src/game/wide-camera.js   Side-on camera that follows the ball and nearest player
src/game/switch-player.js Player switching, live ball-path prediction, auto switch, ring, arrow and marker
src/game/winter-game.js   Game subclass: team kits and Winter Cup weather
src/game/player-kit.js    Kit colour swap for players
src/game/ball.js      Ball physics and collisions
src/game/player.js    Player rig, animation, and state machine
src/game/ai.js        Team AI: decisions, pressing, shape
src/game/ai-utils.js  AI helpers: interception, passes, formation, marking
src/core/textures.js  Procedural textures and noise
src/core/environment.js  Sky, HDR environment, lights, floodlights
src/core/reflection.js   Planar reflection for the pitch
src/core/stadium.js      Pitch, goals, boards, stands, crowd
src/core/particles.js    Instanced particle system
src/core/materials.js    Subsurface scattering material patch
src/core/postfx.js       Post-processing chain
```

## Known limits

- There is no audio.
- There is no full replay clip. Goals use slow motion, a camera cut, and celebrations instead.
- Real-device phone performance was not measured. Use the quality setting if the frame rate is low.
- The game needs WebGL 2. Browsers without WebGL 2 show a boot error instead of starting.
