/**
 * Each ability's sound cues, keyed by element (see SfxTrack for what a cue
 * can do). Files are under public/sfx/. They were generated for these
 * effects with ElevenLabs' sound-effects model (`npm run sfx`; prompts in
 * tools/sfx/prompts.json), and timed to the beats of each original prefab:
 * times are prefab seconds. Volumes even out the files' own loudness
 * (measured with the port skill's sfx_measure.py): hits peak near -9 dB,
 * casts -12, tails -15, held sounds sit near -27 dB on average.
 */
export const SFX_CUES = {
  /*
   * Storm Sigil: the warning circle crackles louder and louder (a steady
   * loop, faded in over the charge) until the strike at 3.0 s cuts it.
   */
  sigil: [
    { at: 0, sound: 'sigil/charge.mp3', loop: true, until: 3.0, fadeIn: 2.4, fadeOut: 0.06, volume: 7.2 },
    { at: 3.0, sound: 'sigil/strike.mp3', volume: 1.57 }
  ],

  /* Tide Rune: water churns in the rune for 3 s, then erupts at 3.0 s. */
  rune: [
    { at: 0, sound: 'rune/charge.mp3', loop: true, until: 3.0, fadeIn: 0.4, fadeOut: 0.15, volume: 0.43 },
    // the eruption opens with 0.2 s of build-up
    { at: 2.8, sound: 'rune/burst.mp3', volume: 1.05 }
  ],

  /*
   * Projectiles: the muzzle at the cast, the bullet from 0.12 s (its hum
   * follows it and stops on impact), the hit where it lands.
   */
  venom: [
    { on: 'cast', sound: 'venom/shot.mp3', volume: 1.2 },
    { at: 0.12, sound: 'venom/fly.mp3', loop: true, stopOn: 'impact', fadeIn: 0.05, fadeOut: 0.08, volume: 5.7 },
    { on: 'impact', sound: 'venom/hit.mp3', volume: 4.27 }
  ],
  plasma: [
    { on: 'cast', sound: 'plasma/shot.mp3', volume: 0.82 },
    { at: 0.12, sound: 'plasma/fly.mp3', loop: true, stopOn: 'impact', fadeIn: 0.05, fadeOut: 0.08, volume: 1.26 },
    { on: 'impact', sound: 'plasma/hit.mp3', volume: 1.5 }
  ],
  frostbolt: [
    { on: 'cast', sound: 'frostbolt/shot.mp3', volume: 5.7 },
    { at: 0.12, sound: 'frostbolt/fly.mp3', loop: true, stopOn: 'impact', fadeIn: 0.05, fadeOut: 0.08, volume: 0.63 },
    { on: 'impact', sound: 'frostbolt/hit.mp3', volume: 1.36 }
  ],
  orb: [
    { on: 'cast', sound: 'orb/shot.mp3', volume: 0.77 },
    { at: 0.12, sound: 'orb/fly.mp3', loop: true, stopOn: 'impact', fadeIn: 0.05, fadeOut: 0.08, volume: 0.92 },
    { on: 'impact', sound: 'orb/hit.mp3', volume: 1.35 }
  ],
  /*
   * Astral Bolt is the sandbox's own effect: no prefab, so times are its age.
   * The star flashes at the hand, the bolt leaves at launchDelay (0.12 s),
   * and the hit covers the starburst and the nebula dispersing after it.
   * The flight's take is steady from 1.0 s (-40 to -35 dB) after a quieter
   * opening (-44 to -51), and flights last under a second, so it starts and
   * loops from 1.0 s.
   */
  astral: [
    { on: 'cast', sound: 'astral/shot.mp3', volume: 5.2 }, // loudest -26.3 dB, to -12
    // steady part's mean about -37.5 dB, to -28
    { at: 0.12, sound: 'astral/fly.mp3', from: 1.0, loop: true, stopOn: 'impact', fadeIn: 0.05, fadeOut: 0.08, volume: 3.0 },
    { on: 'impact', sound: 'astral/hit.mp3', volume: 1.19 } // loudest -11.5 dB, to -10
  ],

  /* Water Shield: the dome rises (formed at 0.5 s), flows until 9.5 s, then drains away. */
  shield: [
    { at: 0, sound: 'shield/form.mp3', volume: 1.27 },
    { at: 0.5, sound: 'shield/loop.mp3', loop: true, until: 9.5, fadeIn: 0.8, fadeOut: 1.2, volume: 6.2 },
    { at: 9.3, sound: 'shield/end.mp3', volume: 1.58 }
  ],

  /*
   * Torrent Beam: water gathers at the hand for 3 s (a loop faded in over
   * the charge), the beam fires at 3.0 s and blasts for 2.8 s.
   */
  torrent: [
    { at: 0, sound: 'torrent/charge.mp3', loop: true, until: 3.0, fadeIn: 2.4, fadeOut: 0.06, volume: 0.55 },
    { at: 3.0, sound: 'torrent/fire.mp3', volume: 1.48 },
    { at: 3.0, sound: 'torrent/beam.mp3', loop: true, until: 5.8, fadeIn: 0.15, fadeOut: 0.5, volume: 0.49 }
  ],

  /*
   * Icicle Rain: a freezing storm for the 8 s it rains, and a crack where each
   * icicle lands (its collision layer), at most one every 0.09 s.
   */
  icicle: [
    { at: 0, sound: 'icicle/storm.mp3', loop: true, until: 8.25, fadeIn: 0.5, fadeOut: 1.5, volume: 3.2 },
    {
      on: 'trigger',
      layer: 'LightFlash_Soft',
      sound: ['icicle/impact1.mp3', 'icicle/impact2.mp3', 'icicle/impact3.mp3'],
      gap: 0.09,
      vary: 0.1,
      volume: 1.68
    }
  ],

  /* Shield Break: the shield bursts at once and breaks at 0.1 s. */
  shatter: [{ at: 0, sound: 'shatter/break.mp3', volume: 1.0 }],

  /* Flame Cone: the cone of fire bursts at 0, then the scorched wedge burns out. */
  cone: [
    { at: 0, sound: 'cone/blast.mp3', volume: 1.11 },
    { at: 0.3, sound: 'cone/burn.mp3', loop: true, until: 6.0, fadeIn: 0.6, fadeOut: 2.0, volume: 3.3 }
  ],

  /* Necro Vortex: tears open at 0.1 s, whirls until 8 s, then dies away. */
  vortex: [
    { at: 0, sound: 'vortex/open.mp3', volume: 1.58 },
    { at: 0.1, sound: 'vortex/loop.mp3', loop: true, until: 8.0, fadeIn: 0.6, fadeOut: 1.5, volume: 0.72 },
    { at: 7.8, sound: 'vortex/close.mp3', volume: 0.6 }
  ],

  /*
   * Deathfrost Rune: the runes write themselves one every 0.05 s (20 bursts
   * of the rune layer), the ring bursts at 1.05 s, and the frozen circle
   * crackles as it fades.
   */
  frostrune: [
    { on: 'burst', layer: 'ArcaneRunes_Atlas_002', sound: 'frostrune/rune.mp3', volume: 0.79, pitchStep: 0.015, vary: 0.04 },
    { at: 1.05, sound: 'frostrune/burst.mp3', volume: 1.4 },
    // the file opens with 0.3 s of near silence, so its crackle starts at 1.3 s
    { at: 1.0, sound: 'frostrune/frost.mp3', volume: 3.27 }
  ],

  /* --- The frost row (Shift+1 ... Shift+8) ------------------------------ */

  /*
   * Ice Lance: thrown with a crack, rushes while it flies, and breaks where it
   * lands: the ice shatters, with a splash under it for the water hit.
   */
  icelance: [
    { on: 'cast', sound: 'icelance/shot.mp3', volume: 0.92 },
    { at: 0.05, sound: 'icelance/fly.mp3', loop: true, stopOn: 'impact', fadeIn: 0.05, fadeOut: 0.1, volume: 0.33 },
    { on: 'impact', sound: 'icelance/hit.mp3', volume: 1.78 },
    { on: 'impact', sound: 'icelance/splash.mp3', volume: 1.78 }
  ],

  /*
   * Frost Orb: the orb gathers for 1.5 s, forms with a burst and hums until
   * 6.5 s, when it shatters into 8 crystals; each crystal bursts where it is
   * as it dies, 2-3 s later (its death sub-emitters, the layer "Flare"), with
   * Icicle Rain's cracks. The preview video shows only this last part.
   */
  frostorb: [
    { at: 0, sound: 'frostorb/charge.mp3', loop: true, until: 1.5, fadeIn: 1.0, fadeOut: 0.06, volume: 0.59 },
    // its peak is 0.4 s in
    { at: 1.1, sound: 'frostorb/form.mp3', volume: 4.1 },
    { at: 1.6, sound: 'frostorb/hum.mp3', loop: true, until: 6.5, fadeIn: 0.5, fadeOut: 0.08, volume: 3.67 },
    // its peak is 0.3 s in
    { at: 6.2, sound: 'frostorb/shatter.mp3', volume: 1.62 },
    {
      on: 'trigger',
      layer: 'Flare',
      sound: ['icicle/impact1.mp3', 'icicle/impact2.mp3', 'icicle/impact3.mp3'],
      gap: 0.09,
      vary: 0.1,
      volume: 1.4
    }
  ],

  /* Ice Nova: one burst of frost out from the caster. */
  icenova: [{ at: 0, sound: 'icenova/burst.mp3', volume: 1.11 }],

  /* Ice Shield: the shell freezes shut, hums while it holds, and breaks up at the end. */
  iceshield: [
    { at: 0, sound: 'iceshield/form.mp3', volume: 1.16 },
    { at: 0.5, sound: 'iceshield/loop.mp3', loop: true, until: 9.5, fadeIn: 0.8, fadeOut: 1.2, volume: 5.0 },
    { at: 9.3, sound: 'iceshield/end.mp3', volume: 0.97 }
  ],

  /* Ice Beam: charges for 3 s like Torrent Beam, then fires and holds. */
  icebeam: [
    { at: 0, sound: 'icebeam/charge.mp3', loop: true, until: 3.0, fadeIn: 2.4, fadeOut: 0.06, volume: 4.07 },
    { at: 3.0, sound: 'icebeam/fire.mp3', volume: 4.37 },
    { at: 3.0, sound: 'icebeam/beam.mp3', loop: true, until: 5.8, fadeIn: 0.15, fadeOut: 0.5, volume: 1.64 }
  ],

  /* Frozen Ground: the ground freezes at once, then a cold wind while it lasts. */
  frozenground: [
    { at: 0, sound: 'frozenground/freeze.mp3', volume: 2.34 },
    { at: 0.3, sound: 'frozenground/wind.mp3', loop: true, until: 8.0, fadeIn: 0.6, fadeOut: 1.5, volume: 5.8 }
  ],

  /* Ice Slash: one crescent cut. */
  iceslash: [{ at: 0, sound: 'iceslash/slash.mp3', volume: 1.01 }],

  /* Ice Rune: frost gathers in the rune for 3 s, then it bursts at 3.0 s (peak 0.1 s in). */
  icerune: [
    { at: 0, sound: 'icerune/charge.mp3', loop: true, until: 3.0, fadeIn: 0.4, fadeOut: 0.06, volume: 2.02 },
    { at: 2.9, sound: 'icerune/burst.mp3', volume: 0.77 }
  ],

  /* ---- The fire row (红焰·…): Alt+1 … Alt+0 ---- */

  /* Ember Bolt: the same throw, a lighter flight (the Fireball's loop, quieter: its own came
     out with a 0.7 s lead-in, longer than the flight), a fan of fire where it lands. */
  emberbolt: [
    { on: 'cast', sound: 'fireflash/flash.mp3', volume: 0.73 },
    { at: 0.05, sound: 'fireball/fly.mp3', loop: true, stopOn: 'impact', fadeIn: 0.05, fadeOut: 0.1, vary: 0.1, volume: 0.35 },
    { on: 'impact', sound: 'conehit/hit.mp3', volume: 0.98 }
  ],

  /* Cone Burst: a fan of fire, on its own. */
  conehit: [{ at: 0, sound: 'conehit/hit.mp3', volume: 0.98 }],

  /* Hand Flame: fire bursts into the hand and swirls there for five seconds. */
  firehand: [
    { at: 0, sound: 'firehand/ignite.mp3', volume: 1.48 },
    { at: 0.3, sound: 'firehand/loop.mp3', loop: true, until: 4.8, fadeIn: 0.4, fadeOut: 0.6, volume: 0.62 }
  ],

  /* Fire Orbs: the orbs hum, burst one by one from 4 s, and the ground explodes at 5.5 s. */
  fireorbs: [
    { at: 0, sound: 'fireorbs/hum.mp3', loop: true, until: 4.0, fadeIn: 0.8, fadeOut: 0.3, volume: 1.32 },
    { at: 4.0, sound: 'fireorbs/pop.mp3', vary: 0.08, volume: 1.07 },
    { at: 4.3, sound: 'fireorbs/pop.mp3', vary: 0.08, volume: 1.07 },
    { at: 4.6, sound: 'fireorbs/pop.mp3', vary: 0.08, volume: 1.07 },
    { at: 4.9, sound: 'fireorbs/pop.mp3', vary: 0.08, volume: 1.07 },
    { at: 5.2, sound: 'fireorbs/pop.mp3', vary: 0.08, volume: 1.07 },
    { at: 5.4, sound: 'fireorbs/blast.mp3', volume: 0.95 }
  ],

  /* Inferno Beam: fires at once and pours out. */
  firebeam: [
    { at: 0, sound: 'firebeam/fire.mp3', volume: 0.7 },
    { at: 0.2, sound: 'firebeam/beam.mp3', loop: true, until: 3.6, fadeIn: 0.3, fadeOut: 0.8, volume: 0.78 }
  ],

  /* Charged Slam: wind and fire gather for 2.5 s, then the strike lands. */
  fireslam: [
    { at: 0, sound: 'fireslam/charge.mp3', fadeIn: 0.6, volume: 0.6 },
    { at: 2.4, sound: 'fireslam/slam.mp3', volume: 0.91 }
  ],

  /* Flamethrower: a jet of fire that turns to a beam at 2.5 s. */
  flamethrower: [
    { at: 0, sound: 'flamethrower/jet.mp3', loop: true, until: 2.6, fadeIn: 0.1, fadeOut: 0.3, volume: 0.43 },
    { at: 2.4, sound: 'flamethrower/beam.mp3', volume: 3.2 }
  ],

  /* Fire Rune: the rune wakes, and at 2 s the pillar roars up. */
  firerune: [
    { at: 0, sound: 'firerune/charge.mp3', fadeIn: 0.4, volume: 0.87 },
    { at: 1.95, sound: 'firerune/pillar.mp3', volume: 1.74 }
  ],

  /* Fissure: the ground splits ahead and the cracks burn. */
  fissure: [
    { at: 0, sound: 'fissure/crack.mp3', volume: 1.19 },
    { at: 0.4, sound: 'cone/burn.mp3', loop: true, until: 4.0, fadeIn: 0.6, fadeOut: 1.5, volume: 3.3 }
  ],

  /* Fire Portal: rocks burst up, the ring opens at 1 s and burns. */
  fireportal: [
    { at: 0, sound: 'fireportal/burst.mp3', volume: 0.83 },
    { at: 0.95, sound: 'fireportal/open.mp3', volume: 1.4 },
    { at: 1.5, sound: 'fireportal/loop.mp3', loop: true, until: 5.5, fadeIn: 0.6, fadeOut: 1.0, volume: 1.41 }
  ],

  /*
   * Volt Ring (雷暴·环形电弹): the ring of current tightens for 1.3 s (a
   * crackling hum swelling in), collapses with a flash at 1.3 s, and its
   * fifteen bolts tear outward at 1.38 s.
   */
  voltring: [
    { at: 0, sound: 'voltring/charge.mp3', loop: true, until: 1.3, fadeIn: 1.1, fadeOut: 0.05, volume: 7.7 },
    { at: 1.2, sound: 'voltring/burst.mp3', volume: 2.4 } // 0.1 s of silence first: it cracks at 1.3, loudest as the bolts leave
  ],

  /*
   * Shock Rift (雷暴·地面电裂): the burst on the cast (its file opens with
   * 0.1 s of quiet), then current crackling in the cracks until they fade
   * at about 2.3 s.
   */
  shockrift: [
    { at: 0, sound: 'shockrift/crack.mp3', volume: 1.4 },
    { at: 0.15, sound: 'shockrift/crackle.mp3', loop: true, until: 1.6, fadeIn: 0.1, fadeOut: 0.7, volume: 1.2 }
  ],

  /*
   * Mythic Chest (宝箱开启·神话耀紫): the chest stands open in its violet glow
   * from the first frame (every layer starts at 0 and loops), holds for
   * impactTime, then the glow fades and the chest sinks over fadeOut (1.2 s).
   * The glow loop is quiet (mean -39.5 dB), hence its gain; it stops on the
   * fade phase so it follows impactTime.
   */
  mythicchest: [
    { at: 0, sound: 'mythicchest/open.mp3', volume: 1.4 },
    { at: 0.1, sound: 'mythicchest/glow.mp3', loop: true, stopOn: 'fade', fadeIn: 0.8, fadeOut: 1.2, volume: 3.0 }
  ],

  /*
   * Storm Field (雷暴·落雷领域): the storm swirls for six seconds, and
   * lightning strikes inside it three times a second, each heard where it
   * lands (a trigger cue on a layer every strike sets off).
   */
  stormfield: [
    { at: 0, sound: 'stormfield/storm.mp3', loop: true, until: 6.0, fadeIn: 0.3, fadeOut: 1.2, volume: 1.0 },
    {
      on: 'trigger',
      layer: 'Wind_floor_Ring_add_Soft',
      sound: ['stormfield/strike1.mp3', 'stormfield/strike2.mp3'],
      gap: 0.12,
      vary: 0.1,
      volume: 1.8 // three a second: kept under a single hit's level
    }
  ],

  /*
   * The poison row (剧毒系列01). Charges are steady loops faded in up to the
   * prefab's burst beat, the way the other rows do it.
   */
  // Toxic Bubble: the orb brews over its pool, then bursts at 2.0 s.
  venombubble: [
    { at: 0, sound: 'venombubble/brew.mp3', loop: true, until: 2.0, fadeIn: 1.5, fadeOut: 0.1, volume: 4.9 },
    { at: 1.9, sound: 'venombubble/burst.mp3', volume: 2.7 } // 0.1 s of silence first
  ],
  // Venom Nova: a short gathering glow, then the ring bursts at 0.8 s.
  venomnova: [
    { at: 0, sound: 'venomnova/charge.mp3', loop: true, until: 0.8, fadeIn: 0.6, fadeOut: 0.05, volume: 4.6 },
    { at: 0.8, sound: 'venomnova/burst.mp3', volume: 1.1 }
  ],
  // Venom Darts: thrown at once, they strike at 0.4 s.
  venomdarts: [
    { at: 0, sound: 'venomdarts/throw.mp3', volume: 1.1 },
    { at: 0.4, sound: 'venomdarts/hit.mp3', volume: 4.8 }
  ],
  // Acid Eruption: everything happens on the first frame.
  venomburst: [
    { at: 0, sound: 'venomburst/erupt.mp3', volume: 2.1 }
  ],
  // Venom Ray: venom gathers for 1.9 s, then the beam pours for 2.5 s.
  venomray: [
    { at: 0, sound: 'venomray/gather.mp3', loop: true, until: 1.9, fadeIn: 1.6, fadeOut: 0.05, volume: 4.5 },
    { at: 1.9, sound: 'venomray/fire.mp3', volume: 2.8 },
    { at: 1.9, sound: 'venomray/beam.mp3', loop: true, until: 4.4, fadeIn: 0.08, fadeOut: 0.6, volume: 0.5 }
  ]
};
