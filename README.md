# Penumbra

A free IES profile and light cone editor for lighting artists. Shape a light with a top-down map, editable curves and composited layers, then save a standard `.ies` file. Switch to Light cone and the same layers become the fake volumetric for that light: cards, meshes, textures and a material recipe.

It runs in your browser with nothing to install, no network use and no engine plugin. Your files stay on your machine.

## Run it
Download the repo and open `index.html` in Chrome, Edge or Firefox. Keep the folder together, because the page loads its files from `js/` and `css/`.

In Chrome and Edge, Save overwrites the same file after you pick it once, which suits reimporting into an engine. In Firefox, each save downloads a new copy.

## Why it exists
I'm a lighting artist, and I wanted an IES tool that goes beyond fixed 10° sliders, two planes and a view from the side, with a preview closer to what you see in the game.

## IES can do more than you think
An IES profile can be asymmetric and hold noise like lens grime, so a beam can carry texture all on its own.

## Light cones
A light cone is the unlit card or mesh that stands in for a beam in haze. The Light cone switch in the top bar turns the layer stack into the opening the light shines through, and builds the cone from it. The profile and the cone come from one set of layers, so they match.

- **Opening mask:** the light seen along its beam, on a flat plane. Every layer works here, with handles to drag. Polygon, Vent and Perforation layers cut panel shapes, and Mask image brings in a picture of a vent, grate, window or gobo. A photo or screenshot is cleaned up as it comes in: it is cut into open and blocked at the level that best splits it, specks and slivers are dropped, and the outline is smoothed. Cut, Tidy and Smooth on the layer adjust that, and Keep greys turns it off.
- **Cards:** one to eight flat cards through the beam. Each card shows the beam from its own side, packed side by side in one texture, so an uneven beam reads right from anywhere. New cones start with a single card that turns to face the camera.
- **Shell:** a skin that follows the mask's outline and widens with the beam. Each separate opening gets its own shaft, or Merge wraps neighbours in one skin. The outlines are drawn on the mask in blue.
- **Slices:** planes across the beam that show the mask, for looking along the beam.
- **Spread:** match the profile, so the cone leaves at the light's own angles, or set an opening width and a spread yourself. Zero spread is a parallel shaft.
- **Fades:** Edge fade softens the cone's outline and is baked into the textures, so it costs nothing at runtime. View fade hides cards and shell when the camera looks along the beam. Facing, depth and camera fades round it out.
- **Length chart:** the beam from the side, with a falloff curve to drag.
- **Motion:** two panning layers of a tiling noise texture, flicker, and a spin that turns the whole light. The noise can move along the beam, or hang in the world: dust that sinks straight down through the shaft whichever way it points, with specks that glint on the cards.
- **Preview:** the cone drawn over the room the profile lights, with the same material the recipe describes. Fly around and through it in Free view.
- **Export cone:** one zip with a `.glb` and `.obj`, the card, mask and noise textures at 8 or 16 bits, the matching `.ies`, the same profile as a lossless 16-bit light function texture (a gobo for a spot, the whole sphere for a point light), and a material recipe with every value and a Custom node. The `.glb` opens here again with its layers.

Starting points for a spot cone, stage beam, window shaft, vent, grate and fan are under Start from.

## Features
- **Top-down map:** see the whole light at once, in linear, stops or false colour, with draggable layer handles. The spot's inner and outer cone are marked on the map and the slice, so you can see what is projected while authoring the whole profile.
- **Trace image:** lay a photo of a real beam on a wall, or a drawing, over the map as a guide. It is only a guide: no image data ever goes into the profile.
- **Slice curve:** drag to draw a curve, or type each point's angle, value and sharpness.
- **Composited layers:** Beam, Ring, Lobe, Cutoff, Repeat, Free curve and Imperfection, with blend modes, EV gain, mix, clipping, solo and placement.
- **Rectangle and Blinds layers:** straight-edged shapes and slatted bars that land as straight lines on a wall, for slots, barn doors and blind shadows.
- **Adjustment layers:** Curves, Levels and Contrast reshape everything below them.
- **Slider base layer:** C0-180 and C90-270 sliders at 10° steps with %, candela and lux, for anyone coming from slider-based tools.
- **Preview:** First person, Free, Wall, Floor and Side views, with spot cone, inverse-square falloff, a grey or checker room, GGX metal and optional shadows. Free view flies around the room, and you can place and aim the light. Wall, Floor and Free can repeat the light in a row to judge overlap, and a colour temperature tints the preview.
- **Brightness references:** 16 cited real-world lights, from a candle to a stadium pole.
- **Import and export:** open any type C `.ies`, add one as a layer, or load one as the comparison reference. Saved files carry their editable layers, and radially symmetric profiles save as a single plane. The map and preview save as PNG.
- **Share links:** Copy link puts the whole layered profile in a link. Nothing is uploaded; the profile travels inside the link.
- **Session restore:** your profile and view settings come back when you reopen the page, and opening a file or preset is an undo step.

## Limits
- A light cone's material is a recipe, not an asset. You build it once in the engine and make instances.
- The cone preview's brightness comes from its Intensity, not from EV100.
- A shell takes up to 48 outlines. Past that, use slices.
- The preview's tonemap is an ACES approximation, with no GI or reflections. Only the test ball casts shadows, and Source radius softens them with an approximation. Use the engine for final judgement.
- Side view brightness is illustrative and scales with Haze.
- Profiles are previewed and saved on a 256 x 256 grid, so very sharp edges soften.
- Layer groups aren't in yet.
- A profile built on an imported file is too large for a share link. Send the `.ies` instead.

## Tests
```bash
node --test test/
```

## License
[MIT](LICENSE).
