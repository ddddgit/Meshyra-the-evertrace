/**
 * settings.js — the single source of truth for every tweakable value in the sandbox.
 *
 * Nothing in the renderer owns state that lives here: shaders, particle systems,
 * lights and post processing all *read* these objects every frame. That is what
 * makes the real-time editor work without rebuilding anything — mutating a field
 * is immediately visible on screen, including on an ice field that is already
 * standing, and including while the clock is paused (`P`), which is when the
 * shapes are actually worth tuning.
 *
 * The one rule that keeps that promise: a system may only ever *sample* these
 * values. It must never copy one into a record at spawn time and read it back
 * later — see `IceAbility`, whose spike records hold nothing but unitless dice
 * rolls, and resolve every metre, radian and second against this file each frame.
 *
 * Conventions
 *  - Colours are stored as `#rrggbb` strings so lil-gui can bind them directly.
 *    Use `utils/color.js#getColor()` to read them as a cached THREE.Color.
 *  - `global` holds multipliers that scale everything at once (1 = neutral).
 *  - The per-ability blocks (`ice`, `thunder`, `meteor`, `beam`) hold absolute values.
 *
 * Every ability block is keyed by its id in `ELEMENTS`, and the shared systems
 * that need to know about "the ability the player is currently holding" — the
 * aim controller, the cooldown, the HUD — look it up as `settings[element]`.
 * The four fields they rely on being present are `range`, `minRange`, `speed`
 * and `cooldown`; everything else in a block is that ability's own business.
 * A **far cast** (`CastShape.ZONE`, declared in `ELEMENT_META`) adds a fifth:
 * `zoneRadius`, the footprint the circle indicator measures out.
 */

/**
 * The cast animations shipped alongside the rig, in `public/models/<id>.fbx`.
 *
 * Every ability block carries a `castAnim` naming one of these, so each spell
 * can throw the body differently; `CharacterController` loads all of them once
 * at boot and keeps only their clips, and the editor turns this array straight
 * into the per-ability dropdown.
 */
export const CAST_ANIMATIONS = ['cast1', 'cast2', 'cast3'];

export const settings = {
  /* ------------------------------------------------------------------ */
  /* Global multipliers                                                  */
  /* ------------------------------------------------------------------ */
  global: {
    timeScale: 1.0, // slow-mo / fast forward for the whole simulation
    speed: 1.0, // eruption travel speed multiplier
    lifetime: 1.0, // ability lifetime multiplier
    glow: 1.0, // emissive multiplier fed into bloom
    shaderIntensity: 1.0, // master strength of every procedural shader effect
    noiseStrength: 1.0,
    noiseFrequency: 1.0,
    noiseSpeed: 1.0,
    turbulence: 1.0,
    randomness: 1.0, // per-instance / per-particle jitter multiplier
    particleCount: 1.0,
    particleLifetime: 1.0,
    particleSpeed: 1.0,
    particleSize: 1.0,
    emissionRate: 1.0,
    lightIntensity: 1.0,
    lightRadius: 1.0,
    distortion: 1.0,
    fresnel: 1.0,
    opacity: 1.0,
    animationSpeed: 1.0, // character animation playback rate
    cameraShake: 1.0,
    explosionIntensity: 1.0
  },

  /* ------------------------------------------------------------------ */
  /* The aim indicator — the ground arrow drawn while the cast is armed  */
  /* ------------------------------------------------------------------ */
  /**
   * A League-style skillshot indicator: one ground quad with a signed-distance
   * arrow in its fragment shader, so every dimension below is in *metres* and
   * nothing is a texture. The quad is rebuilt from these numbers each frame,
   * which is why dragging `range` while aiming stretches the arrow live.
   */
  aim: {
    /* --- silhouette (metres) --- */
    shaftWidth: 0.42, // half-width of the shaft
    headLength: 2.6, // length of the arrowhead
    headWidth: 1.35, // half-width at the base of the head
    round: 0.12, // corner rounding of the whole silhouette
    startOffset: 0.9, // gap between the caster and the tail of the arrow

    /* --- rendering --- */
    edge: 0.09, // outline thickness, metres
    edgeGlow: 2.6, // how hard the outline blooms
    softness: 0.06, // feather on the outer edge
    fill: 0.3, // opacity of the interior wash
    fillFalloff: 1.1, // how fast the wash fades from the axis to the edge
    opacity: 1.0,

    /* --- energy running up the shaft --- */
    stripes: 0.55, // chevrons per metre
    stripeSharp: 0.62, // 0 = soft gradient, 1 = hard bars
    stripeDepth: 0.55, // how much they modulate the fill
    scrollSpeed: 2.4, // metres/second they travel toward the tip
    pulse: 0.28, // brightness breathing
    pulseSpeed: 2.2,

    /* --- frost break-up --- */
    noise: 0.45, // how much noise eats into the fill
    noiseScale: 1.6, // features per metre
    noiseSpeed: 0.35,
    crystals: 0.55, // voronoi frost plates over the interior
    crystalScale: 2.4,

    /* --- furniture --- */
    baseRing: 0.62, // radius of the ring at the caster's feet, metres
    baseRingWidth: 0.06,
    tipGlyph: 0.9, // strength of the crystal rosette at the impact point
    tipGlyphSize: 1.15, // radius of that rosette, metres
    tipSpin: 0.45, // revolutions/second
    rangeArc: 0.55, // brightness of the max-range cap
    reveal: 0.055, // seconds for the arrow to sweep out when armed

    /* --- colour --- */
    colorCore: '#ecfbff',
    colorEdge: '#3fb4ff',
    colorInvalid: '#ff6a5c', // shown when the target is inside `minRange`

    height: 0.035 // hover distance above the floor, metres
  },

  /* ------------------------------------------------------------------ */
  /* The far-cast indicator — the circle drawn at the target point       */
  /* ------------------------------------------------------------------ */
  /**
   * The other half of the targeting vocabulary. Where `aim` draws an arrow
   * along a line, this draws the **footprint**: a disc dropped at the cursor
   * with a deliberately thick boundary, because the one thing a ground-targeted
   * AoE has to answer before you click is *how much space is this going to
   * take*. The band is the answer, and the ability's own field is built to land
   * exactly on it.
   *
   * Two meshes, both parametric:
   *  - the **footprint**, a quad whose fragment shader is a signed-distance
   *    ring evaluated in metres from the target;
   *  - the **reach ring**, a ribbon strip bent into a circle at the caster's
   *    feet at `range` — a far cast needs to show where its arm ends.
   *
   * Shared by every far cast, so a new one inherits the whole indicator and
   * only brings its own `zoneRadius`.
   */
  zone: {
    /* --- the boundary (metres) --- */
    boundary: 0.34, // thickness of the band that *is* the footprint edge
    // Held under 2: the band is already the widest mark on the circle, and
    // pushing the gain past this clips it to flat white and throws away the
    // hue that says which ability you are holding.
    boundaryGlow: 1.8, // how hard it blooms
    boundaryBias: 0.35, // <0.5 grows the band inward, >0.5 outward
    liner: 0.05, // thin bright liner riding the inside of the band
    softness: 0.05, // feather on both lips

    /* --- the interior --- */
    fill: 0.22, // opacity of the wash inside the circle
    fillFalloff: 1.5, // >1 keeps the middle clear and crowds it to the rim
    rings: 2.0, // concentric contour rings across the radius
    ringWidth: 0.05,
    ringSpeed: 0.35, // how fast they travel outward, radii/second
    crawl: 0.75, // filaments crawling over the interior
    crawlScale: 1.3, // filaments per metre
    crawlSpeed: 0.45,
    noise: 0.4, // break-up eating into the wash
    noiseScale: 1.2,

    /* --- furniture --- */
    ticks: 24, // marks stepping around the boundary
    tickLength: 0.42, // how far they reach in, metres
    tickWidth: 0.2, // duty cycle, 0..1
    tickSpin: 0.06, // revolutions/second
    sweep: 0.55, // radar sweep brightness
    sweepSpeed: 0.4, // revolutions/second
    core: 0.85, // the mark at the exact target point
    coreSize: 0.4, // its radius, metres
    crosshair: 0.5, // four arms pointing out of the core
    crosshairLength: 1.1,
    pulse: 0.22, // brightness breathing
    pulseSpeed: 2.0,

    /* --- the reach ring at the caster --- */
    reach: 0.7, // brightness of the max-range circle, 0 hides it
    reachWidth: 0.05, // its half-width, metres
    reachDashes: 64, // dashes around it (0 = solid)
    reachDashGap: 0.42, // fraction of each dash that is gap
    reachSpin: 0.03, // revolutions/second the dashes creep
    reachLead: 0.9, // how much brighter the arc nearest the cursor is
    reachSegments: 192, // tessellation of that circle

    /* --- rendering --- */
    opacity: 1.0,
    reveal: 0.07, // seconds the circle takes to snap out when armed
    snap: 1.18, // how far past its radius it overshoots on the way out
    height: 0.035, // hover distance above the floor, metres

    /* --- colour --- */
    colorCore: '#eaf7ff',
    colorEdge: '#7c6bff',
    colorInvalid: '#ff6a5c' // shown when the target is inside `minRange`
  },

  /* ------------------------------------------------------------------ */
  /* Character                                                           */
  /* ------------------------------------------------------------------ */
  character: {
    /* --- blending the cast clip over the idle --- */
    // The idle loops forever; a cast clip is a one-shot laid over the top of it,
    // so these are the two edges of that overlap. In fast, out soft: the throw
    // has to land on the frame you clicked, the recovery does not.
    castBlendIn: 0.12, // seconds to cross-fade from the idle into the cast
    castBlendOut: 0.3, // seconds to fall back to the idle once it finishes

    /* --- how the body sells the cast --- */
    turnToAim: true, // face the arrow while aiming
    turnRate: 0.0002, // fraction of the heading gap left after 1s (lower = snappier)
    castLean: 0.34, // radians the torso pitches forward on release
    castRecoil: 0.16, // metres the body is shoved back
    castSettle: 2.6 // seconds⁻¹ the lunge decays at
  },

  /* ================================================================== */
  /* ICE — ability one                                                   */
  /* ================================================================== */
  /**
   * A glacial eruption: a fracture front races out along the aimed line and a
   * field of crystal spikes tears up out of the floor behind it, small and dense
   * at the caster, tall and violent at the far end.
   *
   * Everything is generated — the crystals are procedural geometry
   * (`assets/ProceduralGeometry.js`), their shading is a patched standard
   * material (`materials/IceMaterial.js`), the frost is a shader on a quad and
   * the mist, shards and glitter are GPU particles. There are no textures and no
   * meshes on disk.
   */
  ice: {
    /* --- the cast itself --- */
    range: 15.0, // maximum cast distance, metres
    minRange: 2.5, // closer than this and the cast is refused
    speed: 26.0, // how fast the fracture front travels, metres/second
    lifetime: 3.6, // seconds the field stands before it withdraws
    cooldown: 0.4, // seconds before the ability can be armed again
    castAnim: 'cast3', // which clip in `CAST_ANIMATIONS` the body throws

    /* --- the footprint the spikes fill --- */
    widthNear: 0.55, // half-width of the band at the caster, metres
    width: 2.5, // half-width at the far end, metres
    widthCurve: 0.75, // <1 flares early, >1 stays narrow then opens out
    spikeCount: 190, // instances spent on one cast (capped at 288)
    density: 1.0, // multiplier on that count
    clumping: 1.35, // >1 pulls spikes toward the centre line
    scatter: 0.55, // extra lateral jitter, fraction of the local half-width
    frontBias: 0.85, // <1 crowds spikes toward the impact point

    /* --- silhouette of the field --- */
    heightNear: 0.5, // spike height at the caster, metres
    height: 3.1, // spike height at the far end, metres
    heightCurve: 1.7, // how late the ramp climbs
    heightJitter: 0.55,
    crown: 0.55, // how much shorter the flank blades are than the spine, 0..1
    peak: 1.45, // extra height multiplier at the impact point
    peakWidth: 0.28, // how much of the line that swell covers, 0..1
    rubble: 0.42, // fraction of the spikes demoted to ankle-height shards
    rubbleScale: 0.3,

    /* --- an individual crystal --- */
    radius: 0.41, // base radius, metres
    radiusJitter: 0.93,
    taper: 0.69, // tip radius as a fraction of the base
    facets: 7, // sides of the prism (5–8 read best)
    roughness: 0.09, // how far the facets are pushed off a clean prism
    bend: 0.66, // sideways curve from base to tip
    lean: 0.42, // radians the spikes lean away from the caster
    leanJitter: 1.5,
    twist: 1.0, // random yaw, 0..1 of a full turn

    /* --- the eruption --- */
    riseTime: 0.17, // seconds from buried to full height
    riseOvershoot: 0.26, // how far past full height the punch carries
    riseStagger: 0.09, // seconds of random delay between neighbours
    settle: 0.55, // seconds the overshoot takes to damp out
    shatterDelay: 0.6, // seconds after `lifetime` before they start to go
    sinkTime: 1.0, // seconds to withdraw into the floor

    /* --- the ice material --- */
    colorDeep: '#3e737a', // the colour thick ice accumulates toward
    colorIce: '#8adaff', // body
    colorRim: '#f2feff', // fresnel edge
    colorCore: '#638797', // the light trapped inside a fresh crystal
    opacity: 0.92,
    depthTint: 1.15, // how fast the deep tint builds with thickness
    fresnel: 2.3,
    fresnelPower: 2.4,
    translucency: 1.5, // light bleeding through from behind
    envIntensity: 0.9, // how much of the HDR probe the facets catch
    facetSharp: 0.68, // crispness of the internal facet shading
    fracture: 0.62, // internal crack planes
    fractureScale: 6.5, // cracks per metre
    veins: 0.45, // milky feather-frost inside the crystal
    veinScale: 3.2,
    // Named `glint*` rather than `sparkle*` on purpose: these are the pinpoint
    // highlights on the crystal *surface*, and the `sparkle*` family further
    // down drives the glitter *particles*. Two different effects.
    glint: 1.1,
    glintScale: 34.0,
    glintSpeed: 0.7,
    frostLine: 0.5, // rime banding climbing the crystal
    glow: 0.85, // overall emissive gain
    edgeGlow: 1.1, // brightness of the silhouette rim
    birthGlow: 1.6, // extra glow on a crystal that has just erupted
    birthFade: 0.45, // seconds that birth flash lasts

    /* --- what the ground does --- */
    frostSpread: 1.35, // frost patch radius, × the local half-width
    frostRate: 3.6, // patches laid per metre of front travel
    frostLife: 7.0, // seconds a patch lingers
    frostIntensity: 0.85,
    frostCrystals: 1.5, // grain of the packed snow
    colorFrost: '#f0f9ff', // the lit face of the snow
    colorFrostEdge: '#79b6dd', // what it goes in its own shadow
    shockRadius: 5.5, // impact shockwave ring, metres
    colorShockA: '#5fd0ff', // body of the shockwave ring
    colorShockB: '#f2feff', // its crest

    /* --- mist, shards and glitter --- */
    /**
     * Every particle system is coloured by a four-stop gradient sampled over the
     * particle's own lifetime: `A` the instant it is born, `D` as it dies. They
     * are spelled out rather than derived from the crystal palette so the fog can
     * be warmed, or the glitter recoloured, without touching the ice itself.
     */
    mistRate: 260, // rolling ground fog, particles/second
    mistSize: 1.15,
    mistSpeed: 1.3,
    mistLifetime: 2.8,
    mistOpacity: 0.05,
    mistRise: 0.35, // how fast the fog lifts, metres/second
    colorMistA: '#f2feff',
    colorMistB: '#cdefff',
    colorMistC: '#a9e4ff',
    colorMistD: '#09304c',
    shardRate: 150, // ice chips thrown off the eruption
    shardSize: 0.075,
    shardSpeed: 7.0,
    shardLifetime: 1.7,
    shardGravity: -14.0,
    colorShardA: '#f2feff',
    colorShardB: '#a9e4ff',
    colorShardC: '#a9e4ff',
    colorShardD: '#12496f',
    sparkleRate: 130, // the rising glitter plume
    sparkleSize: 0.055,
    sparkleSpeed: 3.4,
    sparkleLifetime: 2.6,
    sparkleRise: 1.6, // upward drift, metres/second
    sparkleTurbulence: 0.55,
    colorSparkleA: '#f2feff',
    colorSparkleB: '#57c9ff',
    colorSparkleC: '#a9e4ff',
    colorSparkleD: '#041e32',

    /* --- dynamic light --- */
    lightIntensity: 9,
    lightRadius: 13,
    lightColor: '#7fd4ff',

    /* --- the impact at the far end --- */
    burstSize: 3.6,
    burstIntensity: 0.75,
    burstShards: 90, // extra chips thrown at the impact
    impactShake: 0.7,
    impactFlash: 0.12,
    shakeDuration: 0.9,
    rumble: 0.06, // continuous shake while the front travels
    // The frost shell mixes A→B across its billowing noise and lays C over the
    // crystallised plates and the fresnel rim, so C is the one that reads hot.
    colorBurstA: '#a9e4ff',
    colorBurstB: '#cdefff',
    colorBurstC: '#f2feff',
    colorFlash: '#f2feff' // the full-screen flash on impact
  },

  /* ================================================================== */
  /* THUNDER — ability two                                               */
  /* ================================================================== */
  /**
   * A bolt thrown from the caster's hand along the aimed line: a bundle of
   * lightning filaments that snap into existence, hold while they gutter, and
   * blow out. Reference for the look: `thundercast.jpg`.
   *
   * The bolt is **one mesh**. Every filament is an instance of the same ribbon
   * strip, and its entire shape — the sag of the axis, the fan of the bundle,
   * the kinks in an individual strand, the camera-facing width — is evaluated in
   * the vertex shader from the numbers below. Nothing about the path exists on
   * the CPU, which is why `strands`, `jitter` and `spread` reshape a bolt that
   * is already in the air, and do it with the clock paused.
   *
   * The one thing a cast *does* capture is `uSeed`, a single random number
   * rolled at spawn so two casts do not draw the identical bolt. That is an
   * event, not a dimension — the same rule `IceAbility` follows.
   */
  thunder: {
    /* --- the cast --- */
    range: 24.0, // maximum cast distance, metres
    minRange: 2.0, // closer than this and the cast is refused
    speed: 105.0, // how fast the strike front travels, metres/second
    lifetime: 0.45, // seconds the bolt holds after it lands
    fadeTime: 0.5, // seconds it takes to blow out
    cooldown: 0.5,
    castAnim: 'cast2', // which clip in `CAST_ANIMATIONS` the body throws

    /* --- where the bolt leaves the caster --- */
    // The beam starts at the hand, not at the feet, so these are measured from
    // the caster's origin in the cast's own frame.
    handHeight: 1.28, // metres above the floor
    handForward: 0.55, // metres in front of the caster
    handSide: 0.16, // metres to the side (+ follows `Ability#side`)
    endHeight: 0.35, // height of the bolt where it lands, metres
    sag: 0.22, // metres the mid-span bows upward (negative droops)

    /* --- the bundle of filaments --- */
    strands: 9, // separate filaments (capped at 24)
    spread: 0.75, // metres the bundle fans out at the far end
    spreadNear: 0.05, // ... and at the hand
    spreadCurve: 1.6, // >1 keeps the bundle tight then opens it late
    twist: 0.45, // turns the bundle makes around the axis over its length
    twistSpeed: 0.8, // turns/second it rolls on top of that
    branchDim: 0.72, // how much dimmer an outer filament is than the spine

    /* --- the shape of one filament --- */
    jitter: 0.34, // metres of kink at the coarsest octave
    jitterScale: 0.85, // kinks per metre
    octaves: 4, // 1–5; each one halves the amplitude and doubles the rate
    jitterFalloff: 0.55, // amplitude kept per octave
    crawl: 3.2, // how fast the kinks slide along the bolt
    pinch: 0.14, // fraction of the span the ends are pulled straight over
    converge: 0.8, // how hard the far end is pulled onto the target, 0..1

    /* --- the ribbon --- */
    width: 0.025, // half-width of a filament at the hand, metres
    widthTip: 0.43, // that width at the impact point, as a fraction
    widthCurve: 1.09, // how early the taper happens
    coreWidth: 1.31, // multiplier on the central spine
    coreSharp: 4.95, // how hard the hot core falls off across the ribbon
    glowWidth: 5.7, // the halo, × the core width
    glowFalloff: 2.4, // how fast the halo fades across its ribbon
    glowOpacity: 0.49,
    softFade: 0.78, // metres of soft fade where the bolt meets geometry

    /* --- flicker & restrike --- */
    restrike: 24, // times/second the filaments re-roll their shape
    flicker: 0.3, // depth of the whole-bolt brightness stutter
    flickerSpeed: 34, // stutters/second
    strandFlash: 0.5, // how much individual filaments blink out
    tipGlow: 2.0, // extra heat on the leading edge while it travels
    tipLength: 0.08, // length of that leading edge, fraction of the span

    /* --- colour --- */
    colorCore: '#ffffff', // the centre of a filament
    colorInner: '#c9ecff',
    colorOuter: '#3aa0ff', // the outside of a filament
    colorHalo: '#0b3fc8', // the wide glow around the bundle
    glow: 2.3, // overall emissive gain
    opacity: 1.0,

    /* --- what the ground does --- */
    arcRate: 0.9, // electric burns laid per metre of front travel
    arcRadius: 1.5, // radius of one burn, metres
    arcLife: 0.6, // seconds a burn lingers
    arcIntensity: 1.0,
    arcBranches: 0.6, // how finely the burn splits into filaments
    scorchRadius: 0.5, // dark burn mark under the bolt, metres
    scorchLife: 6.5,
    scorchIntensity: 0.45,
    colorArc: '#9fdcff',
    colorScorch: '#080b11',
    colorEmber: '#4aa8ff',
    shockRadius: 6.5, // impact shockwave ring, metres
    colorShockA: '#c9ecff', // body of the shockwave ring
    colorShockB: '#ffffff', // its crest

    /* --- sparks, motes, smoke and debris --- */
    /**
     * As in `ice`: each system is coloured by a four-stop gradient sampled over
     * the particle's own lifetime, `A` at birth through `D` as it dies. Spelled
     * out rather than derived from the bolt palette, so the sparks can be made
     * to cool to orange while the filaments stay blue.
     */
    sparkRate: 240, // sparks thrown off the bolt, particles/second
    sparkSize: 0.16,
    sparkSpeed: 9.0,
    sparkLifetime: 0.5,
    sparkGravity: -12.0,
    sparkStretch: 0.18, // how far a spark smears along its velocity
    colorSparkA: '#ffffff',
    colorSparkB: '#ffffff',
    colorSparkC: '#c9ecff',
    colorSparkD: '#1e5b95',
    moteRate: 90, // the slow ionised motes drifting off the bolt
    moteSize: 0.05,
    moteSpeed: 1.5,
    moteLifetime: 1.6,
    moteRise: 1.0, // upward drift, metres/second
    moteTurbulence: 0.7,
    colorMoteA: '#ffffff',
    colorMoteB: '#c9ecff',
    colorMoteC: '#3aa0ff',
    colorMoteD: '#02195f',
    smokeRate: 50, // thin haze off the scorched floor
    smokeSize: 1.0,
    smokeSpeed: 1.1,
    smokeLifetime: 2.2,
    smokeOpacity: 0.06,
    smokeRise: 0.55,
    colorSmokeA: '#3d546e',
    colorSmokeB: '#33475e',
    colorSmokeC: '#33475e',
    colorSmokeD: '#1c2938',
    debrisRate: 24, // chips kicked off the floor under the bolt
    debrisSize: 0.055,
    debrisSpeed: 5.0,
    debrisLifetime: 1.3,
    debrisGravity: -17.0,
    colorDebrisA: '#252c36',
    colorDebrisB: '#1c222a',
    colorDebrisC: '#1c222a',
    colorDebrisD: '#1c222a',

    /* --- dynamic light --- */
    lightIntensity: 26,
    lightRadius: 17,
    lightColor: '#63b8ff',
    lightFlicker: 0.4, // depth of the light's gutter, 0 = steady
    lightFlickerSpeed: 26,

    /* --- the muzzle and the impact --- */
    // Both shells are the same shader: A→B is mixed across the billowing noise
    // and stays nearly empty, and C is what the racing filaments and the fresnel
    // rim are drawn in — so C is the one carrying the read.
    muzzleSize: 0.55, // the flash at the hand, metres
    muzzleIntensity: 1.9,
    castFlash: 0.1, // screen flash on release
    colorMuzzleA: '#3aa0ff',
    colorMuzzleB: '#c9ecff',
    colorMuzzleC: '#ffffff',
    colorCastFlash: '#c9ecff',
    burstSize: 3.0, // the shell at the impact point, metres
    burstIntensity: 1.4,
    burstSparks: 170, // extra sparks thrown at the impact
    burstDebris: 45,
    impactShake: 0.8,
    shakeDuration: 0.55,
    impactFlash: 0.28,
    rumble: 0.03, // continuous shake while the front travels
    colorBurstA: '#3aa0ff',
    colorBurstB: '#c9ecff',
    colorBurstC: '#ffffff',
    colorFlash: '#c9ecff' // the full-screen flash on impact
  },

  /* ================================================================== */
  /* METEOR — ability three                                              */
  /* ================================================================== */
  /**
   * A burning rock lobbed along the aimed line, which detonates on arrival.
   *
   * The rock is real geometry — a cratered, faceted asteroid generated by
   * `assets/ProceduralGeometry.js` — shaded by a patched standard material so it
   * casts and receives the stage's shadows. Its signature is the **lava seams**:
   * the zero crossing of an fbm field sampled in the rock's own local space, so
   * the cracks are welded to it and tumble with it. `chargeCurve` decides how
   * fast they prise open on the way in.
   *
   * Behind it hangs the **fire trail**: a black-body volume raymarched inside a
   * camera-facing proxy hull laid along the arc. See the `trail*` block.
   *
   * As in `ice` and `thunder`, a cast captures nothing but dice and timestamps:
   * one seed, one tumble axis and a few unitless rolls per debris chunk. The
   * trajectory, the size of the rock, the width of its seams and the whole
   * ballistic flight of every chunk are resolved against this block each frame —
   * which is why dragging `arc` re-lofts a meteor already in the air, and
   * dragging `chunkSpeed` re-throws debris that has already landed.
   */
  meteor: {
    /* --- the cast --- */
    range: 20.0, // maximum cast distance, metres
    minRange: 3.0, // closer than this and the cast is refused
    speed: 21.0, // how fast the rock travels downrange, metres/second
    lifetime: 2.2, // seconds the crater burns after the impact
    fadeTime: 1.6, // seconds everything takes to clear
    cooldown: 0.9,
    castAnim: 'cast1', // which clip in `CAST_ANIMATIONS` the body throws

    /* --- the flight path --- */
    // The rock is thrown from a hand, so these are measured from the caster's
    // origin in the cast's own frame.
    handHeight: 1.35, // metres above the floor
    handForward: 0.6, // metres in front of the caster
    handSide: 0.2, // metres to the side (+ follows `Ability#side`)
    endHeight: 0.75, // height of the rock where it lands, metres
    arc: 2.6, // metres the mid-span lobs upward
    arcCurve: 0.85, // <1 flattens the top of the arc, >1 peaks it

    /* --- the rock --- */
    radius: 0.8, // metres
    facets: 3, // icosphere subdivisions, 0–3 (3 = 1280 triangles)
    lumpiness: 0.26, // low-frequency deformation, × the radius
    lumpScale: 1.5, // lumps per unit radius
    surfaceRoughness: 0.16, // high-frequency chipping
    cuts: 9, // planar fracture faces sliced off it
    cutDepth: 0.28, // how far in those planes bite, × the radius
    craters: 5, // impact bowls punched into it
    craterDepth: 0.18, // how deep those bowls go, × the radius
    craterSize: 0.5, // their angular radius, radians
    spin: 3.4, // tumble rate, radians/second

    /* --- the lava seams --- */
    chargeCurve: 1.6, // how late the rock heats up on its way in
    crackScale: 0.95, // seams per unit radius
    crackWidth: 0.045, // how wide a seam opens (doubled at full charge)
    crackBranches: 0.5, // strength of the finer seams splitting off
    crackGlow: 2.2,
    crackFlow: 0.7, // how much the magma brightness crawls
    crackFlowSpeed: 0.9,
    rockScale: 3.4, // mottling of the rock between the seams
    facetTint: 0.5, // per-facet value break-up — what makes it read as stone
    cavity: 0.25, // darkening down in the craters and the cut faces
    soot: 0.6, // charring either side of a seam
    rimHeat: 0.7, // heat sheath around the silhouette
    leadGlow: 0.9, // compression heat on the leading facets
    leadSharp: 2.6, // how tightly that hugs the nose
    glow: 0.75, // overall emissive gain
    envIntensity: 1.25, // how much of the HDR probe the rock catches
    colorRock: '#6e675f',
    colorChar: '#17130f',
    colorCrack: '#ff6a12',
    colorHot: '#fff3d0',

    /* --- the fire trail --- */
    /**
     * The burning wake, **raymarched as a black-body volume** — the firebending
     * stream from the freehand sandbox, re-aimed at the meteor's arc. The mesh
     * drawn is only a camera-facing proxy hull; the flame itself is integrated
     * inside it by `materials/VolumetricFireMaterial.js`, which is where the four
     * layers these controls drive (silhouette → vortex roll-up → turbulence →
     * shred) are explained.
     *
     * As with everything else here it is not a recorded history: the hull's
     * centre line is sampled straight off the trajectory, so these reshape fire
     * that is already in the air.
     *
     * The volume borrows the rock's palette — `colorHot`, `colorFlameMid`,
     * `colorFlameEdge`, `colorFlameSmoke` — but only reaches for it in
     * proportion to `trailPalette`; at 0 it is a pure Planckian radiator and the
     * colour comes out of `trailTempCore` / `trailTempEdge` instead.
     */
    trailSpan: 7.0, // metres of arc the fire covers behind the rock
    trailWidth: 0.66, // tube radius, metres
    trailHeadSize: 1.8, // fireball radius at the rock, × trailWidth
    trailPlume: 1.1, // upward stretch of the volume (buoyant elongation)
    trailWakeSpread: 0.22, // how far the spent gas behind the head has ballooned
    trailRise: 0.35, // how far the far end of the wake has floated upward, metres
    // Metre-scale lobes in the silhouette. Without these the outline stays a
    // capsule no matter how much fine turbulence is piled on top of it, and the
    // trail reads as a shaded tube.
    trailBulge: 0.18, // how far those lobes swell and pinch the local radius
    trailBulgeScale: 0.34, // lobes per metre — lower = bigger, slower shapes
    // Ring vortices shed off the head and travelling back down the wake. This is
    // what folds the field into curling, mushrooming billows; fbm alone can only
    // make clouds.
    trailVortex: 0.0, // roll-up strength
    trailRingFrequency: 0.0, // vortices per metre of stream
    trailRingSpeed: 4.0, // how fast they travel backwards
    // Kept low on purpose: rolling the noise frame hard around the axis wraps
    // the filaments circumferentially and the flame reads as concentric contour
    // lines rather than as tongues running along the flow.
    trailCurl: 0.0, // swirl of the density field around the axis
    trailTurbulence: 2.94, // noise amplitude eating into the volume
    trailWarp: 0.45, // domain warp — folds the noise into curling sheets
    trailTongue: 0.94, // < 1 stretches structures upward into licking tongues
    trailStreamStretch: 1.13, // < 1 draws them out along the flow
    // Radial shear: how far the fringe is dragged up and back relative to the
    // axis. This is what makes the edge structures read as licking tongues
    // rather than as blobs of the same shape at every radius.
    trailLick: 3.1,
    trailWisps: 0.81, // ridged filaments shredding the fringe into strands
    trailShred: 1.57, // how violently the fringe tears compared to the core
    trailOctaves: 5, // turbulence octaves (quality ↔ cost)
    trailSpeed: 4.62, // how fast the field streams backwards along the path
    trailBuoyancy: 3.5, // how fast it climbs inside the volume
    trailDetachment: 0.9, // how hard the tail tears into separate puffs
    trailNoiseStrength: 0.78,
    trailNoiseFrequency: 3.23,
    trailSoftness: 0.42, // 0 = hard tongues, 1 = a soft glow
    trailFlicker: 0.74,
    trailDensity: 2.09,
    trailSoot: 1.42, // absorption — how much the cool gas occludes
    trailCoreClarity: 0.54, // extinction left in the hottest gas (low = white blob)
    trailSteps: 35, // raymarch samples per pixel (quality ↔ cost)
    trailGlow: 3.06,
    trailOpacity: 0.96,
    trailTailFade: 0.71, // fraction of the trail that has already burnt out
    trailBurnout: 1.2, // seconds the trail takes to die after the impact
    // Temperature & radiance. The flame is shaded as a Planckian radiator: these
    // are the two ends of its temperature range in kelvin, and the exponent the
    // emitted power follows. 4 would be Stefan-Boltzmann; a little gentler keeps
    // the mid-tones off the floor at this exposure.
    trailTempCore: 1920,
    trailTempEdge: 1590,
    trailEmissionCurve: 4.79,
    trailHeatFocus: 1.54, // how fast the gas reaches full heat inside the surface
    trailHeatFalloff: 2.46, // how sharply it cools toward that surface
    // How far the turbulence is allowed to drag the temperature profile around.
    // Radiated power goes as a high power of T, so this number is amplified
    // several-fold on screen — past ~0.5 the noise's own contour lines start
    // showing through as agate banding.
    trailHeatFollow: 0.26,
    trailTailHeat: 0.36, // temperature of the spent gas at the far end of the wake
    trailPalette: 0.62, // 0 = pure black-body physics, 1 = the colour stops below
    trailScatter: 1.99, // firelight bouncing inside the sooty fringe
    trailScatterFalloff: 4.4, // how fast that bath dies away from the core
    colorFlameMid: '#ffb02e',
    colorFlameEdge: '#ff3d10',
    colorFlameSmoke: '#181616',

    /* --- the debris the rock breaks into --- */
    chunkCount: 18, // chunks thrown at the impact (capped at 28)
    chunkScale: 0.28, // their radius, × the meteor's
    chunkSpeed: 7.5, // metres/second they leave the crater at
    chunkForward: 0.55, // how far the spray is biased downrange
    chunkLoft: 1.0, // how steeply they are thrown
    chunkGravity: -17.0,
    chunkSpin: 6.0, // tumble rate, radians/second
    chunkCool: 2.6, // seconds a chunk's seams take to go out
    chunkLinger: 0.5, // seconds they lie there before sinking
    chunkSink: 1.0, // seconds to withdraw into the floor

    /* --- embers, sparks, smoke and grit --- */
    /**
     * As in `ice` and `thunder`: each system is coloured by a four-stop gradient
     * sampled over the particle's own lifetime, `A` at birth through `D` as it
     * dies. Spelled out rather than derived from the flame palette, so the
     * trail can be cooled to red while the rock itself stays white-hot.
     */
    emberRate: 180, // embers streaming off the rock, particles/second
    emberSize: 0.1,
    emberSpeed: 2.4,
    emberLifetime: 1.5,
    emberRise: 1.5, // buoyancy, metres/second
    emberGlow: 1.2,
    emberTurbulence: 0.5,
    colorEmberA: '#fff3d0',
    colorEmberB: '#ff9a2e',
    colorEmberC: '#ff3b0d',
    colorEmberD: '#2b0d05',
    sparkRate: 110, // sparks flung off it
    sparkSize: 0.14,
    sparkSpeed: 6.5,
    sparkLifetime: 0.8,
    sparkGravity: -11.0,
    sparkStretch: 0.16, // how far a spark smears along its velocity
    colorSparkA: '#fffdf2',
    colorSparkB: '#ffd27a',
    colorSparkC: '#ff6a12',
    colorSparkD: '#3d1103',
    smokeRate: 70, // the trail and the column off the crater
    smokeSize: 1.1,
    smokeSpeed: 1.2,
    smokeLifetime: 3.0,
    smokeOpacity: 0.12,
    smokeRise: 0.9,
    colorSmokeA: '#6b503f',
    colorSmokeB: '#3b2c25',
    colorSmokeC: '#241b17',
    colorSmokeD: '#141010',
    debrisSize: 0.06, // grit kicked off the floor
    debrisSpeed: 6.0,
    debrisLifetime: 1.5,
    debrisGravity: -18.0,
    colorDebrisA: '#3a322c',
    colorDebrisB: '#2a231e',
    colorDebrisC: '#1c1714',
    colorDebrisD: '#151110',

    /* --- the molten cracks torn through the floor --- */
    /**
     * Real geometry, not a decal: arms of crack that meander outward from the
     * impact, shed branches, glow from a white-hot core through a wide orange
     * underglow, and heave basalt up along their lips. See
     * `effects/GroundFissures.js` — the network is baked in a unit disc, so
     * `fissureRadius` re-scales cracks that are already on the ground.
     */
    fissureRadius: 5.2, // how far the cracks reach, metres
    fissureLife: 6.5, // seconds before they close up
    fissureArms: 6, // main cracks radiating from the impact
    fissureWander: 1.6, // how hard an arm veers, radians per unit walked
    fissureBranches: 0.75, // fraction of the generated branches kept, 0..1
    fissureBranchLength: 0.85, // how far along a branch runs before its point, 0..1
    fissureWidth: 0.14, // width of the open seam, metres
    fissureHeat: 1.5, // core temperature
    fissurePulse: 1.0, // speed of the heat waves travelling along them
    fissureGrowth: 9.0, // how fast the cracks race outward, metres/second
    fissureRockSize: 0.3, // basalt heaved up along the lips, metres

    /* --- what else the ground does --- */
    scorchRadius: 2.8, // burnt patch under it, metres
    scorchLife: 8.0,
    scorchIntensity: 0.95,
    shockRadius: 6.0, // impact shockwave ring, metres
    colorScorch: '#0d0907',
    colorShockA: '#ff9a2e', // body of the shockwave ring
    colorShockB: '#fff3d0', // its crest

    /* --- dynamic light --- */
    lightIntensity: 16,
    lightRadius: 14,
    lightColor: '#ff8a3c',
    lightFlicker: 0.25, // depth of the light's gutter, 0 = steady
    lightFlickerSpeed: 13,

    /* --- the launch and the detonation --- */
    muzzleSize: 0.0, // the flare at the hand as the rock leaves it — 0 = none
    muzzleIntensity: 1.6,
    castFlash: 0.08, // screen flash on release
    colorCastFlash: '#ff9a2e',
    burstSize: 3.6, // the fireball at the impact point, metres
    burstIntensity: 1.0,
    burstTurbulence: 2.0, // how hard the noise eats into the fireball's shell
    burstEmbers: 260, // extra embers thrown at the impact
    burstSparks: 180,
    burstDebris: 90,
    burstSmoke: 70,
    impactShake: 1.0,
    shakeDuration: 1.1,
    impactFlash: 0.3,
    rumble: 0.04, // continuous shake while the rock is in the air
    colorFlash: '#ff9a2e' // the full-screen flash on impact
  },

  /* ================================================================== */
  /* BEAM — ability four                                                 */
  /* ================================================================== */
  /**
   * A sustained super beam: the caster winds up a ball of light in both hands,
   * then lets a column of it out along the aimed line, where it *stays* —
   * burning into the floor for `lifetime` before it collapses back to a thread
   * and blinks out. Reference for the look: `superbeam.jpg`.
   *
   * This is the ability with a **fourth beat**. Ice, thunder and meteor all run
   * travel → impact → fade; the beam puts a `charge` in front of that, so the
   * shot is something you watch arrive *and* something that lands and holds.
   * Nothing in the base class needed changing for it — `BeamAbility` simply
   * refuses to let the front leave the hand until the orb is up to power.
   *
   * The column is **one tube** — see `assets/ProceduralGeometry.js` — drawn
   * three times at three radii by `materials/BeamMaterial.js`: a wide halo, a
   * hollow rim-weighted sheath and, inside it, a core weighted the *opposite*
   * way, brightest where the view ray runs down the barrel. That inversion is
   * what makes the middle read as a solid rod of light instead of as a lit
   * pipe. The coils spiralling around it and the shock discs racing down it are
   * two more instanced passes placed against the same radius profile, so all
   * five stay welded together when the shape is dragged.
   *
   * Deliberately *not* electric: no kinks anywhere. The bolt's noise is
   * piecewise-linear so it keeps its corners; every noise term here is smooth
   * and stretched hard along the flow, because a beam that kinks is a bolt.
   *
   * As in every other block, a cast captures nothing but one seed and a few
   * timestamps. The barrel, the flare, the coil pitch and the disc train are all
   * resolved against these numbers each frame — which is why dragging `radius`
   * re-bores a beam that is already burning, with the clock stopped.
   */
  beam: {
    /* --- the cast --- */
    range: 26.0, // maximum cast distance, metres
    minRange: 3.0, // closer than this and the cast is refused
    charge: 0.42, // seconds the orb winds up before the beam is let out
    speed: 150.0, // how fast the leading edge races downrange, metres/second
    lifetime: 1.15, // seconds it burns once it lands
    fadeTime: 0.4, // seconds it takes to collapse
    cooldown: 1.6,
    castAnim: 'cast1', // which clip in `CAST_ANIMATIONS` the body throws

    /* --- where it leaves the caster --- */
    // Both hands, so this one sits on the centre line rather than off a
    // shoulder like the bolt and the rock.
    handHeight: 1.3, // metres above the floor
    handForward: 0.72, // metres in front of the caster
    handSide: 0.0, // metres to the side (+ follows `Ability#side`)
    endHeight: 1.0, // height of the beam where it lands, metres

    /* --- the column --- */
    // A narrow throat that stays tight (`radiusCurve` above 1) and then opens
    // hard over the last tenth of the span: the beam reads as a jet with a bell
    // on the end rather than as a cone, which is what puts the weight at the
    // impact instead of spreading it down the whole line.
    radiusNear: 0.16, // half-width at the muzzle, metres
    radius: 0.77, // half-width at the target
    radiusCurve: 1.27, // <1 opens out early, >1 stays tight then flares late
    flare: 1.74, // extra swell where it lands
    flareWidth: 0.09, // how much of the span that swell covers, 0..1
    // Both wobbles ship at zero. The column reads cleaner with a hard, still
    // silhouette — the coils already give the eye something moving to follow —
    // but the rates below are tuned, so raising either one is a single drag.
    throb: 0.0, // pressure waves travelling out along it
    throbScale: 4.8, // waves over the length
    throbSpeed: 2.6, // waves/second
    wander: 0.0, // metres the axis drifts, pinned at both ends
    wanderScale: 0.9, // drift features per unit length
    wanderSpeed: 0.7,

    /* --- the three tube passes --- */
    // The core is deliberately narrow and not fully opaque. Widen it or push
    // `coreFill` up and the three layers stack into one white rod: the cyan
    // sheath and the gold coils are only readable because the middle leaves
    // them room.
    coreWidth: 0.2, // the hot rod, × the column radius
    coreSharp: 1.55, // how tightly the core hugs the axis
    coreFill: 0.6, // how solid it reads
    shellWidth: 1.0, // the sheath
    shellRim: 1.15, // brightness of its silhouette edges
    shellFill: 0.18, // how much body it has between them
    shellOpacity: 0.95,
    // Wide and faint: the halo is atmosphere, not a second beam. Pushing its
    // opacity up fogs the sheath's silhouette edges, which are the read.
    haloWidth: 2.75, // the outer bloom
    haloRim: 4.3, // how tightly that hugs the silhouette
    haloOpacity: 0.14,
    edgePower: 2.2, // rim exponent shared by the sheath

    /* --- the surface --- */
    ripple: 0.2, // how far the noise pushes the barrel off round
    rippleBands: 2.2, // ripple features around the barrel
    rippleScale: 4.25, // ... and along it
    rippleSpeed: 2.0, // how fast they crawl downrange
    streak: 1.1, // filaments streaming along the flow
    streakSharp: 0.45, // 0 = a wash, 1 = hard threads
    streakScale: 4.2, // threads per unit length
    streakBands: 1.8, // ... and around the barrel
    // Kept low: the threads carry heat into the *sheath*, and pushing this up
    // whitens it out until the beam is one colour from axis to rim.
    streakGlow: 0.55, // how hot a thread burns in the sheath
    flowSpeed: 7.0, // how fast the whole field streams downrange
    mouthGlow: 1.6, // heat where the column leaves the orb
    mouthLength: 0.1, // how far that reaches, fraction of the span
    // Kept below the muzzle's: the flare and the impact shell already carry the
    // far end, and stacking a hot cap on top of them blows it out to a disc.
    tipGlow: 0.6, // heat on the leading edge / the burning end
    tipLength: 0.09, // length of that edge, fraction of the span
    softFade: 0.62, // metres of soft fade where it meets geometry

    /* --- colour --- */
    colorCore: '#ffffff', // the axis
    colorInner: '#d3f4ff',
    colorOuter: '#3ec6ff', // the outside of the sheath
    colorHalo: '#0d3ce0', // the wide bloom around it
    // The column is deliberately held *back*. Three additive tube passes at full
    // strength clip to white and the beam becomes a flat plank; dropping the
    // gain and the opacity keeps it glassy and hands the read to the coils.
    glow: 0.74, // overall emissive gain
    opacity: 0.29,

    /* --- the coils --- */
    /**
     * Ribbons spiralling around the column, on the same strip the bolt is drawn
     * on. Warm on purpose: the reference frames a white-hot beam with gold
     * coils, and the colour split is what stops them dissolving into the sheath.
     */
    coils: 4, // ribbons (capped at 8)
    coilTurns: 1.45, // turns each one makes over the length
    // Negative, so the ribbons roll *against* the direction the charge pulse
    // runs. The two motions reading differently is what keeps a held beam from
    // looking like a single rotating screw.
    coilSpeed: -0.69, // turns/second they roll on top of that
    coilRadius: 1.88, // how far out they ride, × the column radius
    coilFlare: 0.57, // extra opening at the far end
    coilWidth: 0.1, // half-width at the muzzle, metres
    coilWidthTip: 1.9, // that width at the target, as a multiple
    coilSharp: 2.2, // how hard the ribbon falls off across its width
    coilPulse: 0.65, // depth of the charge running along it
    coilPulseFreq: 3.0, // pulses over the length
    coilPulseSpeed: 1.6, // pulses/second
    // Driven hard on purpose. With the column dialled back above, the ribbons
    // are what the eye actually follows down the beam.
    coilGlow: 8.0,
    coilOpacity: 2.0,
    colorCoil: '#ffdc8c',
    colorCoilEdge: '#ff6a12',

    /* --- the shock discs --- */
    rings: 10, // discs in flight (capped at 12)
    ringSpeed: 1.31, // trips down the beam per second
    // Both lips well clear of the sheath, and close together: the discs read as
    // thin hoops orbiting the column rather than as plates growing out of it.
    ringInner: 2.42, // inner lip, × the local column radius
    ringOuter: 2.73, // outer lip
    ringSwell: 0.55, // how much they open out as they travel
    ringFade: 0.18, // how much is left of one by the time it lands
    ringSharp: 1.6, // how thin the band reads
    ringGlow: 2.4,
    ringOpacity: 0.7,
    colorRing: '#9ceeff',

    /* --- the charge orb --- */
    orbSize: 0.39, // radius once it is up to power, metres
    orbThrob: 0.11, // how hard it pulses
    orbThrobSpeed: 6.9,
    orbTurbulence: 0.24, // how far the noise eats into its surface
    orbScale: 2.2, // features over the surface
    orbFlow: 0.9, // how fast they crawl
    orbBands: 5.0, // filament frequency
    orbRim: 1.8, // rim exponent
    orbGlow: 2.8,
    orbOpacity: 1.0,

    /* --- what the ground does --- */
    scorchRate: 1.1, // burns laid per metre of front travel
    scorchRadius: 0.7, // radius of one, metres
    scorchLife: 7.0, // seconds it lingers
    scorchIntensity: 0.55,
    colorScorch: '#0a0d14',
    colorEmber: '#4ad6ff',
    dustRate: 7.0, // dust rings thrown off the burning end, per second
    dustRadius: 2.4, // radius of one, metres
    dustLife: 0.9,
    colorDustA: '#3d5c74',
    colorDustB: '#9ceeff',
    shockRate: 3.5, // pressure rings snapped across the floor, per second
    shockRadius: 7.0, // radius of the one at the impact, metres
    colorShockA: '#3ec6ff', // body of the shockwave ring
    colorShockB: '#ffffff', // its crest

    /* --- sparks, motes, smoke and debris --- */
    /**
     * As in `ice`, `thunder` and `meteor`: each system is coloured by a four-stop
     * gradient sampled over the particle's own lifetime, `A` at birth through
     * `D` as it dies. The motes do double duty — they are the intake spiralling
     * *into* the orb while it charges, and the drift shed off the column once it
     * is firing.
     */
    sparkRate: 300, // sparks shed off the column, particles/second
    sparkSize: 0.15,
    sparkSpeed: 8.0,
    sparkLifetime: 0.55,
    sparkGravity: -9.0,
    sparkStretch: 0.22, // how far a spark smears along its velocity
    sparkForward: 0.9, // how hard the spray is dragged downrange
    colorSparkA: '#ffffff',
    colorSparkB: '#d3f4ff',
    colorSparkC: '#3ec6ff',
    colorSparkD: '#0b2f7a',
    moteRate: 120, // the drift hanging around the column
    moteSize: 0.06,
    moteSpeed: 1.6,
    moteLifetime: 1.5,
    moteRise: 0.9, // upward drift, metres/second
    moteTurbulence: 0.8,
    colorMoteA: '#ffffff',
    colorMoteB: '#9ceeff',
    colorMoteC: '#3ec6ff',
    colorMoteD: '#06205e',
    intakeRate: 260, // motes pulled into the orb while it charges
    intakeRadius: 2.6, // how far out they are drawn from, metres
    intakeSpeed: 7.5, // how fast they fall in
    smokeRate: 90, // steam scoured off the floor under the beam
    smokeSize: 1.1,
    smokeSpeed: 1.4,
    smokeLifetime: 2.4,
    smokeOpacity: 0.07,
    smokeRise: 0.7,
    colorSmokeA: '#41566d',
    colorSmokeB: '#35485e',
    colorSmokeC: '#2a3949',
    colorSmokeD: '#1a2430',
    debrisRate: 34, // chips torn off the floor along the burn line
    debrisSize: 0.06,
    debrisSpeed: 6.0,
    debrisLifetime: 1.4,
    debrisGravity: -18.0,
    colorDebrisA: '#2b323c',
    colorDebrisB: '#1f252d',
    colorDebrisC: '#1a1f26',
    colorDebrisD: '#1a1f26',

    /* --- dynamic light --- */
    // Two lights: one rides the beam, one sits in the caster's hands so the
    // charge actually lights the body that is holding it.
    lightIntensity: 30,
    lightRadius: 20,
    lightColor: '#7fdcff',
    lightPulse: 0.18, // depth of the hum, 0 = steady
    lightPulseSpeed: 5.0, // pulses/second
    muzzleLightIntensity: 16,
    muzzleLightRadius: 9,

    /* --- the wind-up, the release and the burn --- */
    chargeShake: 0.045, // rumble while the orb spools up
    castFlash: 0.22, // screen flash as it is released
    muzzleSize: 1.1, // the pressure shell thrown off the hands, metres
    muzzleIntensity: 2.0,
    colorCastFlash: '#d3f4ff',
    burstSize: 4.2, // the shell at the impact point, metres
    burstIntensity: 1.6,
    burstSparks: 220, // extra sparks thrown when it lands
    burstDebris: 70,
    pulseRate: 2.6, // pressure shells off the burning end, per second
    pulseSize: 2.2, // radius of one, metres
    pulseIntensity: 1.1,
    splashRate: 260, // sparks kicked back up the beam while it burns
    impactShake: 0.9,
    shakeDuration: 0.7,
    burnShake: 0.09, // continuous rumble while the beam is standing
    impactFlash: 0.3,
    rumble: 0.05, // rumble while the leading edge travels
    colorBurstA: '#3ec6ff',
    colorBurstB: '#d3f4ff',
    colorBurstC: '#ffffff',
    colorFlash: '#d3f4ff' // the full-screen flash on impact
  },

  /* ================================================================== */
  /* SNARE — ability five, and the first **far cast**                    */
  /* ================================================================== */
  /**
   * A trap planted at a point rather than a shot fired along a line: the caster
   * whips a leash of current out across the floor, and where it lands the ring
   * snaps open — a column of lightning tears up out of the middle, tendrils
   * crawl outward to the boundary and arcs run around the rim, all of it
   * holding, re-striking and dragging the air upward for `lifetime` before it
   * collapses. Reference for the look: `electricalboost.jpg`.
   *
   * This is the block that defines what a far cast *is* in this project. The
   * targeting is a circle (see the `zone` block) and `zoneRadius` is the promise
   * that circle makes: the boundary the indicator draws is the boundary the
   * field burns, the tendrils reach and the rim arcs run along, so dragging that
   * one number re-scales the indicator and a snare that is already standing
   * together.
   *
   * The whole cage is **one instanced strip** — see `materials/SnareMaterial.js`.
   * Every filament is the same ribbon, and a *role* decided from its instance
   * index (leash → column → tendril → rim) picks which parametric path the
   * vertex shader threads it along. Two draw calls for all four, however many
   * filaments are in the air.
   *
   * As in every other block, a cast captures nothing but a seed and a few
   * timestamps. Every metre, radian and second is resolved against these numbers
   * each frame — including a zero-length one, which is why the trap reshapes
   * under the sliders with the clock stopped.
   */
  snare: {
    /* --- the cast --- */
    range: 20.0, // maximum cast distance, metres
    minRange: 0.0, // a trap can legitimately be dropped on your own feet
    zoneRadius: 4.4, // the footprint — what the circle indicator measures out
    speed: 62.0, // how fast the leash races to the point, metres/second
    snapTime: 0.16, // seconds the ring takes to slam open once it lands
    lifetime: 2.6, // seconds the snare stands
    fadeTime: 0.75, // seconds it takes to collapse
    cooldown: 1.4,
    castAnim: 'cast2', // which clip in `CAST_ANIMATIONS` the body throws

    /* --- the leash that plants it --- */
    // Thrown from a hand, so these are measured from the caster's origin in the
    // cast's own frame, exactly as the bolt and the rock are.
    handHeight: 1.24, // metres above the floor
    handForward: 0.58, // metres in front of the caster
    handSide: 0.18, // metres to the side (+ follows `Ability#side`)
    leashStrands: 3, // filaments in the whip
    leashSag: -0.35, // metres the mid-span bows (negative drops it to the floor)
    leashSpread: 0.22, // how far the filaments separate, metres
    leashKink: 0.3, // kink amplitude on the whip, metres
    leashWidth: 1.0, // × the shared filament width
    leashCling: 0.12, // how far above the floor the tip runs, metres

    /* --- the column --- */
    strands: 15, // filaments in the pillar
    height: 9.2, // how high it reaches, metres
    heightCurve: 1.45, // <1 gets it up fast, >1 makes it climb late
    throat: 0.16, // radius where it leaves the floor, × zoneRadius
    columnSpread: 0.25, // radius at the top, × zoneRadius
    columnCurve: 2.88, // >1 keeps the throat tight then opens it late
    columnFlare: 0.585, // extra opening over the last quarter, × zoneRadius
    columnTwist: 0.22, // turns a filament makes over the climb
    columnSpin: 1.26, // turns/second the whole pillar rolls
    columnKink: 0.27, // kink amplitude, metres
    columnWidth: 1.86, // × the shared filament width
    columnTaper: 1.09, // how much thinner the top is than the base

    /* --- the tendrils crawling out to the boundary --- */
    tendrils: 20, // separate ground filaments (capped with the rest at 56)
    tendrilInner: 0.0, // where they leave the column, × zoneRadius
    tendrilReach: 1.07, // where they end, × zoneRadius (1 = exactly on the band)
    tendrilCurve: 1.18, // <1 throws them outward early
    tendrilWander: 1.41, // radians a tendril veers over its run
    tendrilArch: 1.16, // metres it hops off the floor mid-span
    tendrilHug: 0.005, // how far above the floor it runs, metres
    tendrilSpin: -0.225, // turns/second the whole fan rotates
    tendrilKink: 0.72, // kink amplitude, metres
    tendrilWidth: 0.75, // × the shared filament width
    tendrilDim: 0.8, // how much dimmer than the column

    /* --- the arcs running around the rim --- */
    rimArcs: 14, // arcs on the boundary at once
    rimSpan: 0.335, // fraction of the circle one arc covers
    rimSpeed: -1.84, // revolutions/second they travel
    // High enough to clear the burnt band underneath them: an arc that hops
    // 0.3 m over a band this bright is simply invisible.
    rimHeight: 0.98, // metres they hop at mid-span
    rimJitter: 0.23, // radial wobble, × zoneRadius
    rimKink: 0.15, // kink amplitude, metres
    rimWidth: 0.85, // × the shared filament width
    rimDim: 1.0,

    /* --- the shape every filament shares --- */
    // The same piecewise-linear value noise the bolt uses — linear on purpose,
    // because smoothstep rounds the corners off and the corners are the entire
    // reason it reads as lightning.
    jitter: 1.0, // master multiplier on the four per-role kink amplitudes
    jitterScale: 1.4, // kinks per metre
    octaves: 4, // 1–5; each halves the amplitude and doubles the rate
    jitterFalloff: 0.55, // amplitude kept per octave
    crawl: 2.4, // how fast the kinks slide along a filament
    pinch: 0.16, // fraction of the span the ends are pulled straight over
    restrike: 21, // times/second every filament re-rolls its shape
    flicker: 0.26, // depth of the whole-cage brightness stutter
    flickerSpeed: 30,
    strandFlash: 0.45, // how much individual filaments blink out

    /* --- the ribbon --- */
    width: 0.032, // half-width of a filament, metres
    coreSharp: 4.4, // how hard the hot core falls off across the ribbon
    glowWidth: 6.2, // the halo, × the core width
    glowFalloff: 2.3, // how fast the halo fades across its ribbon
    glowOpacity: 0.44,
    softFade: 0.7, // metres of soft fade where a filament meets geometry

    /* --- colour --- */
    // Violet rather than the Storm Lance's blue: two electric abilities on the
    // bar need to be told apart at a glance, and the hue split does it before
    // the silhouette does.
    colorCore: '#ffffff', // the centre of a filament
    colorInner: '#dcd0ff',
    colorOuter: '#8f6bff', // the outside of a filament
    colorHalo: '#2a0e8c', // the wide glow around the cage
    glow: 2.2, // overall emissive gain
    opacity: 1.0,

    /* --- the field burnt into the floor --- */
    /**
     * The indicator's promise, made real: the same circle, the same thick
     * boundary, now a live shader instead of a targeting aid. It is an
     * ability-owned mesh rather than a decal precisely because a decal captures
     * its radius when it spawns — this one has to re-scale under `zoneRadius`
     * while it is standing.
     */
    fieldBoundary: 0.02, // thickness of the burnt band, metres
    fieldBoundaryGlow: 2.9,
    fieldFill: 0.65, // the wash inside it
    fieldFalloff: 3.6, // how hard that wash crowds to the rim
    fieldVeins: 2.98, // filaments burnt across the disc
    fieldVeinScale: 2.0, // veins per metre
    fieldVeinSharp: 0.72, // 0 = a wash, 1 = hard threads
    fieldWarp: 0.55, // domain warp — what stops the veins reading as spokes
    fieldCrawl: 0.5, // how fast they writhe
    fieldRings: 2.4, // pressure rings travelling out from the middle
    fieldRingSpeed: 0.8, // rings/second
    fieldSpokes: 20, // ticks stepping around the boundary
    fieldSpokeLength: 0.5, // how far they reach in, metres
    fieldSpin: 0.05, // revolutions/second the ticks step around
    fieldCore: 1.3, // brightness of the pool the column stands in
    fieldCoreSize: 0.22, // its radius, × zoneRadius
    fieldPulse: 0.0, // brightness breathing
    fieldPulseSpeed: 3.95,
    fieldOpacity: 1.0,
    fieldHeight: 0.03, // hover distance above the floor, metres
    colorField: '#8f6bff', // the wash and the veins
    colorFieldEdge: '#ffffff', // the boundary band and the core pool

    /* --- what else the ground does --- */
    arcRate: 5.0, // branching burns laid around the rim, per second
    arcRadius: 1.2, // radius of one, metres
    arcLife: 0.75,
    arcIntensity: 0.9,
    arcBranches: 0.7, // how finely a burn splits into filaments
    trailRate: 1.1, // burns laid per metre while the leash races out
    scorchRadius: 1.6, // dark burn under the column, metres
    scorchLife: 7.5,
    scorchIntensity: 0.5,
    colorArc: '#c3b0ff',
    colorEmber: '#8f6bff',
    colorScorch: '#0b0813',
    shockRadius: 7.0, // the ring that snaps out when the trap opens, metres
    colorShockA: '#8f6bff', // body of the shockwave ring
    colorShockB: '#ffffff', // its crest

    /* --- sparks, updraft, smoke and debris --- */
    /**
     * As in every other block: a four-stop gradient sampled over the particle's
     * own lifetime, `A` at birth through `D` as it dies. The **updraft** is this
     * ability's signature system — motes drawn off the whole disc and hauled
     * inward and up into the column, which is the read that says the trap is
     * pulling on the air rather than just sitting in it.
     */
    sparkRate: 320, // sparks thrown off the cage, particles/second
    sparkSize: 0.15,
    sparkSpeed: 8.5,
    sparkLifetime: 0.55,
    sparkGravity: -13.0,
    sparkStretch: 0.2, // how far a spark smears along its velocity
    colorSparkA: '#ffffff',
    colorSparkB: '#dcd0ff',
    colorSparkC: '#8f6bff',
    colorSparkD: '#2a0e8c',
    updraftRate: 210, // motes hauled up the column, particles/second
    updraftSize: 0.07,
    updraftSpeed: 6.0, // how fast they are pulled in
    updraftLifetime: 1.4,
    updraftRise: 5.5, // upward acceleration once they are inside, m/s²
    updraftInset: 0.15, // how far inside the boundary they are picked up
    updraftTurbulence: 0.9,
    colorUpdraftA: '#8f6bff',
    colorUpdraftB: '#dcd0ff',
    colorUpdraftC: '#ffffff',
    colorUpdraftD: '#1b0a5e',
    smokeRate: 70, // haze scoured off the burnt floor
    smokeSize: 1.05,
    smokeSpeed: 1.2,
    smokeLifetime: 2.4,
    smokeOpacity: 0.06,
    smokeRise: 0.6,
    colorSmokeA: '#4a4368',
    colorSmokeB: '#3a3554',
    colorSmokeC: '#2b2740',
    colorSmokeD: '#191728',
    debrisRate: 30, // chips torn off the floor inside the ring
    debrisSize: 0.055,
    debrisSpeed: 5.5,
    debrisLifetime: 1.3,
    debrisGravity: -17.0,
    colorDebrisA: '#2a2733',
    colorDebrisB: '#201e28',
    colorDebrisC: '#1a1822',
    colorDebrisD: '#1a1822',

    /* --- dynamic light --- */
    lightIntensity: 24,
    lightRadius: 18,
    lightHeight: 0.38, // how far up the column the light sits, 0..1
    lightColor: '#a98bff',
    lightFlicker: 0.38, // depth of the light's gutter, 0 = steady
    lightFlickerSpeed: 24,

    /* --- the throw, the snap and the hold --- */
    muzzleSize: 0.5, // the flash at the hand as the leash leaves it
    muzzleIntensity: 1.7,
    castFlash: 0.09, // screen flash on release
    colorCastFlash: '#c3b0ff',
    burstSize: 2.8, // the shell thrown off when the ring opens, metres
    burstIntensity: 1.5,
    burstSparks: 200, // extra sparks at the snap
    burstDebris: 60,
    pulseRate: 1.5, // pressure shells shed off the column while it holds, /s
    pulseSize: 1.2, // radius of one, metres
    pulseIntensity: 0.5,
    ringRate: 1.4, // dust rings pushed across the floor while it holds, /s
    impactShake: 0.85,
    shakeDuration: 0.6,
    holdShake: 0.07, // continuous rumble while the snare stands
    impactFlash: 0.26,
    rumble: 0.025, // rumble while the leash races out
    colorBurstA: '#8f6bff',
    colorBurstB: '#dcd0ff',
    colorBurstC: '#ffffff',
    colorFlash: '#c3b0ff' // the full-screen flash when it snaps open
  },

  /* ================================================================== */
  /* GLACIER — ability six, and the far cast that comes out of the floor */
  /* ================================================================== */
  /**
   * A cold front races along the floor to the aimed point, the disc freezes out
   * to the boundary the circle drew, and a wall of crystal tears up out of the
   * ground around it: a ring of blades leaning outward with a skirt of wreckage
   * banked against their feet. It stands, glints, breathes cold off its rim —
   * and then breaks into plates and sinks back into the floor. Reference for the
   * look: `Hud7Xfg3LH.jpg`.
   *
   * The **middle stays open**: every shard is seated in a band about
   * `zoneRadius` and nothing is planted in the centre, because the read is a
   * wall you are looking into and filling the disc stops it being a ring. What
   * lives inside it is air and frozen ground.
   *
   * The second **far cast**, and the counterpart to the Voltaic Snare: same
   * circle, same promise, opposite answer. The snare fills the footprint with
   * current standing in the air; this one fills it with geometry standing on the
   * ground, so `zoneRadius` is again the one number that matters — it is where
   * the ring of blades is seated, where the sheet's boundary band burns, where
   * the curtain of cold air stands and where the rime creeps.
   *
   * Three things carry it, and each has its own group below:
   *
   *  - **the sweep.** The ring does not appear; it *closes*. The blade nearest
   *    the caster goes up first and the wave runs around both sides to meet
   *    behind the crown (`sweepTime`), with the skirt banking up behind the wave
   *    (`skirtDelay`, `skirtWave`).
   *  - **the freeze front.** Every shard crystallises upward along its own axis
   *    while it rises (`frontRough`, `frontWidth`, `frontGlow` — see
   *    `materials/GlacierMaterial.js`), so the ice *forms* rather than sliding
   *    out of a hole.
   *  - **the shatter.** It leaves the same way it arrived, in pieces: a
   *    per-shard ramp against a chunk id made of voronoi cells and flat facets,
   *    so plates and wedges come away one at a time (`shatterScale`,
   *    `shatterEdge`, `shatterGlow`).
   *
   * As in every other block, a cast captures nothing but a seed and a handful of
   * timestamps. Every metre, radian and second is resolved against these numbers
   * each frame — including a zero-length one, which is why the crown reshapes
   * under the sliders with the clock stopped.
   */
  glacier: {
    /* --- the cast --- */
    range: 18.0, // maximum cast distance, metres
    minRange: 0.0, // a wall of ice around your own feet is a legitimate play
    zoneRadius: 4.6, // the footprint — what the circle indicator measures out
    speed: 44.0, // how fast the front races to the point, metres/second
    snapTime: 0.22, // seconds the sheet takes to freeze out to the boundary
    lifetime: 4.2, // seconds the crown stands
    shatterDelay: 0.5, // seconds after `lifetime` before the ice starts to break
    shatterStagger: 0.45, // seconds of random delay between neighbours
    sinkTime: 1.15, // seconds one shard takes to crumble and withdraw
    cooldown: 1.6,
    castAnim: 'cast3', // which clip in `CAST_ANIMATIONS` the body throws

    /* --- where the front leaves the caster --- */
    // Thrown from a hand, so these are measured from the caster's origin in the
    // cast's own frame, exactly as the bolt, the rock and the leash are.
    handHeight: 1.22, // metres above the floor
    handForward: 0.6, // metres in front of the caster
    handSide: 0.18, // metres to the side (+ follows `Ability#side`)

    /* --- how the footprint is filled --- */
    /**
     * Everything is seated in a band about `zoneRadius`; the middle of the
     * circle is left empty on purpose, because the read of the ability is a wall
     * you are looking *into* and filling the disc stops it being a ring. The
     * spire in the middle is kept as a control and ships at zero.
     */
    spikeCount: 220, // instances spent on one cast (capped at 320)
    density: 1.0, // multiplier on that count
    ringShare: 0.6, // fraction of them spent on the wall at the boundary
    coreShare: 0.0, // ... on the spire in the middle (0 = the middle stays open)
    lateShare: 0.12, // ... held back to push up during the hold
    ringSeat: 0.94, // where the wall stands, × zoneRadius
    ringScatter: 0.16, // radial jitter of the wall, × zoneRadius
    skirtSeat: 0.74, // inner lip of the wreckage banked against it, × zoneRadius
    skirtBand: 0.42, // how wide that band is, × zoneRadius
    skirtBias: 0.9, // <1 pushes the skirt outward, >1 crowds it inward
    coreSpread: 0.16, // radius of the cluster in the middle, × zoneRadius

    /* --- the silhouette --- */
    /**
     * The reference is a *starburst*, not a fence: long needles thrown outward
     * from the rim at a steep angle, fanned off the radius so they cross, with
     * wildly uneven lengths. `ringLean` is the single control that decides
     * whether this reads as a crown or a picket line — at 0 it is a fence, and
     * the higher it goes the further the blades are thrown out over the floor.
     */
    ringHeight: 1.4, // length of a blade on the wall, metres
    ringWave: 0.61, // how uneven the crest of that wall is, 0..1
    skirtHeight: 1.7, // length of a shard in the skirt, metres
    coreHeight: 5.2, // length of the spire, metres
    heightJitter: 0.65,
    ringLean: 0.33, // radians the wall is thrown outward (≈19°)
    skirtLean: 0.3, // ... and the skirt
    coreLean: 0.2, // the spire stands nearly upright
    leanJitter: 1.3,
    fan: 1.16, // radians a blade is splayed off its own radius, ± — the crossing
    twist: 1.0, // random yaw, 0..1 of a full turn
    rubble: 0.53, // fraction of the skirt demoted to ankle-height wreckage
    rubbleScale: 0.34,

    /* --- an individual crystal --- */
    // Blunt wedges rather than needles: a thick base that only narrows to about
    // a third at the tip, so each facet stays wide enough to catch a flash.
    radius: 0.375, // base radius, metres
    radiusJitter: 0.94,
    taper: 0.36, // tip radius as a fraction of the base
    facets: 7, // sides of the prism — fewer, so each facet is a broad flash
    roughness: 0.0, // how far the facets are pushed off a clean prism
    bend: 0.0, // sideways curve from base to tip — nearly straight

    /* --- the bloom: when each shard goes up --- */
    riseTime: 0.2, // seconds from buried to full height
    riseOvershoot: 0.3, // how far past full height the punch carries
    settle: 0.5, // seconds the overshoot takes to damp out
    sweepTime: 0.42, // seconds the wave takes to run around the ring
    skirtDelay: 0.1, // seconds before the skirt starts
    skirtWave: 0.26, // ... and how long it takes to cross the band
    coreDelay: 0.2, // seconds before the spire comes up
    stagger: 0.07, // seconds of random delay on top of all of it
    bloomSpread: 0.7, // fraction of the hold the late shards are scattered over

    /* --- the ice: prismatic glass, not the Lance's quarried crystal --- */
    /**
     * Deliberately the *opposite* treatment to `ice`. Two frost abilities on one
     * bar have to be told apart before the silhouette does it, and a recolour is
     * not enough — so where the Frost Lance is milky, diffuse and tinted deeper
     * the thicker it gets, these blades are near-empty glass carried entirely by
     * their edges: a chromatically split fresnel (`dispersion`), light piped up
     * the body to an incandescent point (`pipe`, `tipBias`, `tipGlow`), flow
     * lines instead of feather frost (`stria`) and one real reflection of the
     * stage off every facet (`envIntensity`, `specular`).
     * See `materials/GlacierMaterial.js`.
     */
    colorGlass: '#0e4a66', // the little body it has
    colorEdge: '#ffffff', // the silhouette, the flow lines and the glint
    colorPrismA: '#57f0ff', // one end of the dispersion split
    colorPrismB: '#8f9bff', // ... and the other
    colorCore: '#a8f4ff', // the light piped up the blade
    colorTip: '#ffffff', // the incandescent point
    body: 1.37, // how much of a body it has at all, 0 = pure edges
    edgePower: 1.14, // how tightly the silhouette hugs the rim
    edgeGain: 0.81, // how hard it burns
    dispersion: 0.73, // how far the red, green and blue fresnels come apart
    pipe: 1.09, // light piped along the blade
    tipBias: 1.6, // how hard that light crowds toward the point
    bands: 1.4, // slow waves travelling up it
    pulseSpeed: 0.6,
    tipStart: 0.6, // where the incandescent tip begins, 0..1 up the blade
    tipGlow: 1.5,
    stria: 0.75, // flow lines running the blade's length
    striaScale: 6.0,
    envIntensity: 0.6, // how much of the HDR probe the facets catch
    specular: 2.0, // the tight sun lobe off them
    glow: 1.0, // overall emissive gain
    opacity: 1.0,
    birthGlow: 2.2, // extra glow on a shard that has just erupted
    birthFade: 0.5, // seconds that birth flash lasts

    /* --- the freeze front and the shatter --- */
    /**
     * The two things that make this ability's ice *arrive* and *leave* rather
     * than fade in and out. Both are per-instance ramps the ability drives; what
     * lives here is only their look.
     */
    frontRough: 0.35, // how ragged the crystallising edge is
    frontWidth: 0.12, // how much of the shard is lit behind that edge
    frontGlow: 2.4, // how hard it burns
    shatterScale: 7.0, // break-up cells per unit of the crystal
    shatterEdge: 0.08, // width of the lit rim on a fresh break
    shatterGlow: 3.0,

    /* --- the sheet of ice on the floor --- */
    /**
     * The indicator's promise, made real: the same circle and the same thick
     * boundary, now a frozen sheet instead of a targeting aid. An ability-owned
     * mesh rather than a decal precisely because a decal captures its radius
     * when it spawns — this one has to re-scale under `zoneRadius` while the
     * crown is standing, and to run its own front outward and back.
     */
    fieldBoundary: 0.4, // thickness of the band at the edge, metres
    fieldBoundaryGlow: 2.4,
    fieldFill: 0.26, // the wash inside it
    fieldFalloff: 1.4, // how hard that wash crowds to the rim
    fieldPlates: 1.0, // tonal break-up between plates
    fieldPlateScale: 2.2, // plates per metre
    fieldSeam: 0.8, // rime piled in the seams between them
    fieldFingers: 0.9, // frost fingers crawling over the sheet
    fieldFingerScale: 1.6, // fingers per metre
    fieldWarp: 0.5, // domain warp — what stops them reading as spokes
    fieldCrawl: 0.12, // how fast they writhe
    fieldRings: 2.6, // pressure rings travelling in toward the spire
    fieldRingSpeed: -0.5, // rings/second (negative travels inward)
    fieldSweep: 0.4, // slow cold sweep around the disc
    fieldSweepSpeed: 0.12, // revolutions/second
    fieldCore: 1.0, // brightness of the pool the spire stands in
    fieldCoreSize: 0.2, // its radius, × zoneRadius
    fieldPulse: 0.18, // brightness breathing
    fieldPulseSpeed: 1.6,
    fieldOpacity: 1.0,
    fieldHeight: 0.03, // hover distance above the floor, metres
    colorField: '#a7e6ff', // the wash, the plates and the fingers
    colorFieldEdge: '#ffffff', // the boundary band, the seams and the pool

    /* --- the curtain of cold air standing on the ring --- */
    /**
     * An open cylinder seated on the boundary, eroded by ridged noise stretched
     * hard vertically and scrolled downward. This is the piece that frames the
     * crown from the outside: without it the wall of blades ends at its own
     * silhouette, and a wall of ice that is not shedding cold reads as glass.
     * Set `veil` to 0 to take it off.
     */
    veil: 0.5, // master opacity of the curtain, 0 hides it
    veilHeight: 1.9, // how high it stands, metres
    veilRadius: 1.02, // where it stands, × zoneRadius
    veilFlare: 0.32, // how far it leans outward at the top
    veilBillow: 0.22, // metre-scale lobes pushing its silhouette off round
    veilScale: 1.4, // noise features per metre
    veilStretch: 0.5, // <1 draws the structures out into vertical falls
    veilFlow: 0.4, // how fast they pour downward
    veilErode: 0.55, // how much harder the top is eaten away than the base
    veilFalloff: 1.8, // how fast it thins with height
    veilSpin: 0.02, // revolutions/second the whole curtain turns
    veilSoftFade: 0.8, // metres of soft fade where it meets geometry
    colorVeil: '#8cd2ff',
    colorVeilCrest: '#ffffff',

    /* --- what the ground does --- */
    trailFrostRate: 2.2, // rime patches laid per metre of front travel
    trailFrostRadius: 1.0, // radius of one, metres
    frostSpread: 1.5, // the rime sheet under the crown, × zoneRadius
    frostLife: 7.5, // seconds a rime patch lingers
    frostIntensity: 0.85,
    frostCrystals: 1.5, // grain of the packed snow
    frostCollar: 2.6, // rime around the foot of a blade, × its own radius
    rimeRate: 3.0, // rime patches creeping around the boundary, per second
    rimeRadius: 1.0, // radius of one, metres
    colorFrost: '#f0f9ff', // the lit face of the snow
    colorFrostEdge: '#79b6dd', // what it goes in its own shadow
    shockRadius: 7.5, // the ring that snaps out when the crown blooms, metres
    ringRate: 0.9, // pressure rings pushed out while it stands, per second
    colorShockA: '#8ee8ff', // body of the shockwave ring
    colorShockB: '#ffffff', // its crest

    /* --- mist, chips, glitter and snow --- */
    /**
     * As in every other block: a four-stop gradient sampled over the particle's
     * own lifetime, `A` at birth through `D` as it dies. The **snow** is this
     * ability's signature system — ice dust spawned *above* the crown and left
     * to fall back down through it. Everything else in the project is thrown
     * upward, and a slow fall inside the ring is what says the air over it is
     * freezing rather than burning.
     */
    mistRate: 240, // cold air pouring off the rim, particles/second
    mistSize: 1.1,
    mistSpeed: 1.6,
    mistLifetime: 3.0,
    mistOpacity: 0.055,
    mistRise: -0.12, // negative: cold air is heavy, it falls and spreads
    mistTurbulence: 0.4,
    colorMistA: '#f2feff',
    colorMistB: '#cdefff',
    colorMistC: '#8ec9e8',
    colorMistD: '#0a2c42',
    shardSize: 0.07, // ice chips
    shardSpeed: 6.5,
    shardLifetime: 1.6,
    shardGravity: -15.0,
    breachShards: 3, // chips thrown as one shard breaks the surface
    shatterShards: 5, // ... and as it comes apart
    colorShardA: '#ffffff',
    colorShardB: '#cdefff',
    colorShardC: '#8ee8ff',
    colorShardD: '#0a3c55',
    glitterRate: 150, // the sparkle lifting off the sheet
    glitterSize: 0.05,
    glitterSpeed: 2.6,
    glitterLifetime: 2.4,
    glitterRise: 1.3, // upward drift, metres/second
    glitterTurbulence: 0.6,
    glitterGlow: 1.0,
    colorGlitterA: '#ffffff',
    colorGlitterB: '#6fe0ff',
    colorGlitterC: '#bdeeff',
    colorGlitterD: '#062434',
    snowRate: 110, // ice dust falling back through the crown
    snowSize: 0.045,
    snowSpeed: 0.9, // how hard it is pushed downward to start with
    snowLifetime: 3.2,
    snowFall: -1.1, // gravity on it, metres/second²
    snowTurbulence: 0.85, // what turns the fall into a drift
    snowGlow: 0.9,
    snowInset: 0.85, // how far inside the boundary it falls, × zoneRadius
    snowHeight: 1.35, // where it starts, × the height of the wall
    colorSnowA: '#ffffff',
    colorSnowB: '#e4f9ff',
    colorSnowC: '#a7e6ff',
    colorSnowD: '#0c3348',

    /* --- dynamic light --- */
    lightIntensity: 14,
    lightRadius: 16,
    lightHeight: 0.45, // how far up the crown the light sits, 0..1
    lightColor: '#8ee8ff',

    /* --- the throw, the bloom and the hold --- */
    muzzleSize: 0.55, // the puff at the hand as the front leaves it
    muzzleIntensity: 1.5,
    castFlash: 0.08, // screen flash on release
    colorCastFlash: '#cdefff',
    burstSize: 4.0, // the vapour shell thrown off at the bloom, metres
    burstIntensity: 1.1,
    burstShards: 120, // extra chips at the bloom
    burstMist: 70,
    burstGlitter: 140,
    vapourRate: 1.6, // vapour shells shed off the wall while it stands, /s
    vapourSize: 1.4, // radius of one, metres
    vapourIntensity: 0.7,
    impactShake: 0.85,
    shakeDuration: 0.85,
    holdShake: 0.05, // continuous rumble while the crown stands
    impactFlash: 0.2,
    rumble: 0.045, // rumble while the front races out
    colorBurstA: '#a7e6ff',
    colorBurstB: '#cdefff',
    colorBurstC: '#ffffff',
    colorFlash: '#cdefff' // the full-screen flash when it blooms
  },

  /* ------------------------------------------------------------------ */
  /* Camera rig                                                          */
  /* ------------------------------------------------------------------ */
  camera: {
    distance: 11.5,
    minDistance: 3.5,
    maxDistance: 30,
    zoomSpeed: 1.0,
    zoomDamping: 0.002,
    minPolar: 0.35,
    maxPolar: 1.32,
    fov: 46,
    targetHeight: 1.35,
    damping: 0.06,
    autoFrame: 0.35 // how strongly the rig drifts toward an active cast
  },

  /* ------------------------------------------------------------------ */
  /* Environment & lighting                                              */
  /* ------------------------------------------------------------------ */
  environment: {
    // A dark cinematic stage: one cool key, a colder rim from behind, and very
    // little fill, so the ice is the brightest thing on screen and the fog can
    // swallow the floor into the backdrop.
    sunIntensity: 2.6,
    sunColor: '#e8f3ff',
    sunAzimuth: 2.95,
    sunElevation: 0.6,
    ambientIntensity: 0.14,
    ambientColor: '#8ea8d8',
    hemiIntensity: 0.36,
    hemiSkyColor: '#bdd7ff',
    hemiGroundColor: '#3a4552',
    rimIntensity: 1.1,
    rimColor: '#9ec2ff',
    rimAzimuth: 5.45,
    rimElevation: 0.35,
    envIntensity: 0.32,
    backgroundColor: '#121820',
    // Fog is pulled well back so it only dissolves the far edge of the floor into
    // the backdrop rather than sitting on top of the action. Toggle and range are
    // both live in the editor (Environment → Backdrop, fog & dust).
    fogEnabled: true,
    fogColor: '#121820',
    fogNear: 26,
    fogFar: 135,
    shadowBias: -0.0008,
    shadowRadius: 2.2,
    floorColor: '#191f27',
    floorTint: '#232b35',
    floorRoughness: 0.88,
    floorSheen: 0.34,
    floorPool: 0.8,
    // The stone tiling that dresses the floor: ambientCG Rock030 (CC0), a rough
    // natural rock, living in public/textures/cathedral. `floorTextureScale` is metres of floor
    // one tile covers; `floorTexTint` grades the grey stone toward `floorTint` so
    // it sits inside the cool stage palette instead of fighting it.
    floorTexture: false,
    floorTextureScale: 12.0,
    floorNormalScale: 0.85,
    floorTexTint: 0.4,
    dustAmount: 0.85,
    contactShadow: 0.55
  },

  /* ------------------------------------------------------------------ */
  /* Post processing                                                     */
  /* ------------------------------------------------------------------ */
  post: {
    enabled: true,
    exposure: 1.05,
    // Threshold sits above the ice body's lit value on purpose: only the rim,
    // the glints and the impact should bloom, not the whole crystal field.
    // Strength is deliberately near zero — the crystal silhouette carries the
    // read, and bloom was the thing eating it. Push it up if you want the halo.
    bloomStrength: 0.03,
    bloomRadius: 0.6,
    bloomThreshold: 0.88,
    vignette: 0.52,
    chromaticAberration: 0.4,
    contrast: 1.12,
    saturation: 1.08,
    temperature: -0.03, // + warm / - cool
    lift: -0.008,
    gain: 1.0,
    grain: 0.045,
    // Master gain on the screen-space warp written by LAYER.DISTORTION — the
    // last link in the heat-haze chain. Screen widths, so it stays put when the
    // window resizes.
    distortion: 0.045,
    flashStrength: 1.0
  },

  // Astral Bolt: the sandbox's settings, as they are there.
  /**
   * A projectile in three beats — muzzle star, comet flight, nebula burst —
   * timed after the reference: the bolt leaves 0.12 s after the flash and
   * crosses 12 m in half a second. Everything is procedural (see
   * `materials/AstralMaterial.js`); sizes are metres, times are seconds.
   */
  astral: {
    /* --- the cast --- */
    range: 22.0,
    minRange: 2.0,
    speed: 24.0, // metres/second the bolt flies
    launchDelay: 0.12, // seconds the bolt waits in the muzzle flash
    impactTime: 0.35, // seconds the burst burns at full strength
    fadeTime: 0.6, // seconds the nebula takes to disperse
    cooldown: 0.4,
    castAnim: 'cast1',

    /* --- where it leaves the hand --- */
    handHeight: 1.3,
    handForward: 0.6,
    handSide: 0.18,
    endHeight: 1.0, // height of the burst at the target

    /* --- the muzzle --- */
    muzzleStarSize: 1.7, // the four-pointed star, metres across
    muzzleStarLife: 0.16,
    muzzleRingSize: 1.5,
    muzzleRingLife: 0.4,
    muzzleIntensity: 1.8,
    muzzleSparks: 40,
    muzzleSparkSpeed: 4.0,

    /* --- the bolt head --- */
    headSize: 0.6, // the flare, metres tall
    headStretch: 2.6, // how far the flare reaches along the flight line
    headVertical: 0.35, // strength of the cross ray
    headIntensity: 3.2,
    haloSize: 2.4,
    haloOpacity: 0.32,
    shellSize: 0.85, // the spinning ring around the head
    shellSpin: 3.0,
    shellOpacity: 0.8,
    ringRate: 9, // rings thrown off behind the head per second
    ringSize: 0.55,
    ringGrow: 2.2, // how much a ring widens over its life
    ringLife: 0.45,
    ringOpacity: 0.4,

    /* --- the tail --- */
    tailLength: 3.8,
    tailWidth: 0.28, // half-width just behind the head
    tailWidthEnd: 0.12, // width at the far end, fraction
    tailCurve: 0.9, // >1 keeps it thin longer
    tailSharp: 1.5, // how hard the hot core falls off across it
    tailScroll: 7.0, // how fast the gas streams back
    tailWisp: 0.6, // how broken-up the streak is
    tailSway: 0.08, // metres the far end wanders
    tailIntensity: 2.2,
    tailOpacity: 0.95,
    darkTrailWidth: 1.7, // the dark wake, × the streak's width
    darkTrailOpacity: 0.4,
    tailCollapse: 0.14, // seconds the tail takes to catch up after impact
    sparkleRate: 110, // sparkles shed off the tail per second
    sparkleSize: 0.045,
    sparkleLife: 0.45,
    sparkleDrift: 0.5,

    /* --- the impact --- */
    burstSize: 3.4, // the starburst, metres across
    burstRays: 14,
    burstLife: 0.28,
    burstIntensity: 3.0,
    flareWidth: 5.5, // the horizontal flare across the burst
    darkSize: 3.6, // the dark disc behind it
    darkOpacity: 0.45,
    nebulaSize: 2.8,
    nebulaOpacity: 0.85,
    nebulaSwirl: 1.1, // radians/second the cloud turns
    starDensity: 0.12, // share of the cloud's cells holding a star
    shardCount: 26,
    shardSpeed: 9.0,
    shardLife: 0.4,
    shardSize: 0.08,
    shardStretch: 0.12,
    smokeDelay: 0.08, // the gas rolls out this long after the flash
    smokeCount: 30,
    smokeSpeed: 3.2,
    smokeSize: 1.0,
    smokeLife: 0.85,
    smokeOpacity: 0.6,
    dustCount: 90, // star dust left hanging in the air
    dustLife: 1.0,

    /* --- feedback --- */
    lightColor: '#8f7bff',
    lightIntensity: 22,
    lightRadius: 11,
    castFlash: 0.05,
    impactFlash: 0.14,
    impactShake: 0.35,
    shakeDuration: 0.4,
    glow: 1.0,

    /* --- colour --- */
    colorCore: '#ffffff',
    colorStar: '#c9d4ff', // the four-pointed star and the head flare
    colorGlow: '#7d5cff', // halos
    colorShell: '#b9a6ff', // the spinning ring and the rings it throws
    colorTailHead: '#ece6ff',
    colorTail: '#8a63ff',
    colorTailEnd: '#3d1fc0',
    colorDarkTrail: '#12062e',
    colorBurst: '#c4d8ff',
    colorBurstEdge: '#4a72ff',
    colorNebula: '#5b34d8',
    colorNebulaDark: '#120733',
    colorStarSpeck: '#e6deff',
    colorSparkA: '#ffffff',
    colorSparkB: '#c2d4ff',
    colorSparkC: '#7f6bff',
    colorSparkD: '#2c1680',
    colorDustA: '#ffffff',
    colorDustB: '#d4c8ff',
    colorDustC: '#8a6bff',
    colorDustD: '#3a1f9a',
    colorSmokeA: '#3b2390',
    colorSmokeB: '#2a1470',
    colorSmokeC: '#1a0b4a',
    colorSmokeD: '#0c0624',
    colorFlash: '#b7adff'
  },

  // Storm Sigil: the sandbox's settings, as they are there.
  sigil: {
    /* --- the cast --- */
    range: 20.0, // maximum cast distance, metres
    minRange: 0.0,
    zoneRadius: 3.0, // the footprint: the effect is scaled so its ring sits here
    speed: 30.0, // not used by the effect (nothing travels); the shared systems expect it
    cooldown: 0.6,
    castAnim: 'cast2',

    /*
     * --- the effect ---
     * "03 雷电·圆形范围预警（蓝）", played from its own prefab, materials,
     * textures and meshes in the local kfang-fx library (dev server only; see
     * vite.config.js). Reference-only assets: nothing is copied into the repo.
     */
    playbackSpeed: 1.0, // 1 = Unity's own timing: the strike lands 3 s after the cast
    intensity: 1.0, // brightness of every layer
    softParticles: 1.0, // scales soft fading of camera-facing layers; 0 = off
    colorClip: 1.0, // per-channel ceiling per layer, as Unity's 8-bit target has; 0 = off
    groundHeight: 0.02, // lift off the floor, metres
    impactTime: 0.45, // seconds after the strike that count as the impact (light, shake)

    /* --- light, flash & shake --- */
    lightColor: '#4f9dff',
    lightIntensity: 16,
    lightRadius: 10,
    lightHeight: 0.8, // metres
    chargeLight: 0.35, // share of the light while the circle charges
    impactFlash: 0.18,
    impactShake: 0.5,
    shakeDuration: 0.35,
    colorFlash: '#9fd0ff'
  },

  // Tide Rune: the sandbox's settings, as they are there.
  rune: {
    /* --- the cast --- */
    range: 20.0, // maximum cast distance, metres
    minRange: 0.0,
    zoneRadius: 3.0, // the footprint: the effect is scaled so the rune's edge sits here
    speed: 30.0, // not used by the effect (nothing travels); the shared systems expect it
    cooldown: 0.6,
    castAnim: 'cast2',

    /*
     * --- the effect ---
     * "流水·符文爆炸", played from its own prefab, materials, textures and
     * meshes in the local kfang-fx library (dev server only; see
     * vite.config.js). Reference-only assets: nothing is copied into the repo.
     */
    playbackSpeed: 1.0, // 1 = Unity's own timing: the rune bursts 3 s after the cast
    intensity: 1.0, // brightness of every layer
    softParticles: 1.0, // scales soft fading of camera-facing layers; 0 = off
    colorClip: 16.0, // per-channel ceiling per layer, as Unity's 8-bit target has; 0 = off
    groundHeight: 0.02, // lift off the floor, metres
    impactTime: 0.45, // seconds after the burst that count as the impact (light, shake)

    /* --- light, flash & shake --- */
    lightColor: '#5ec8ff',
    lightIntensity: 14,
    lightRadius: 10,
    lightHeight: 0.8, // metres
    chargeLight: 0.3, // share of the light while the rune charges
    impactFlash: 0.14,
    impactShake: 0.4,
    shakeDuration: 0.35,
    colorFlash: '#a8e4ff'
  },

  // Venom Shot: the sandbox's settings, as they are there.
  venom: {
    /* --- the cast --- */
    range: 22.0,
    minRange: 2.0,
    speed: 24.0, // metres/second the bullet flies: the studio's preview covers 12 m in 0.5 s
    cooldown: 0.25,
    castAnim: 'cast1',

    /* --- where it leaves the hand and where it lands --- */
    handHeight: 1.3,
    handForward: 0.6,
    handSide: 0.18,
    endHeight: 1.0, // height of the hit at the target

    /* --- the effect --- */
    playbackSpeed: 1.0, // 1 = Unity's own timing; slows the flight too
    scale: 1.0, // size of all three prefabs; 1 = the pack's own, in metres
    intensity: 1.0, // brightness of every layer
    softParticles: 1.0, // the pack's shaders have no soft fading; kept for the shared knobs
    colorClip: 1.0, // the pack's shaders never go past 1, so this only bites if brightness is raised
    impactTime: 0.15, // seconds after the hit that count as the impact (light, shake)

    /* --- light, flash & shake --- */
    lightColor: '#8cff3c',
    lightIntensity: 6,
    lightRadius: 6,
    impactFlash: 0.05,
    impactShake: 0.12,
    shakeDuration: 0.2,
    colorFlash: '#c8ff8a'
  },

  // Plasma Bolt: the sandbox's settings, as they are there.
  plasma: {
    /* --- the cast --- */
    range: 22.0,
    minRange: 2.0,
    speed: 24.0, // metres/second: the studio's preview covers 12 m in 0.5 s
    cooldown: 0.35,
    castAnim: 'cast1',

    /* --- where it leaves the hand and where it lands --- */
    handHeight: 1.3,
    handForward: 0.6,
    handSide: 0.18,
    endHeight: 1.0,

    /* --- the effect --- */
    playbackSpeed: 1.0,
    scale: 1.0,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 1.0,
    impactTime: 0.2,

    /* --- light, flash & shake --- */
    lightColor: '#6fd6ff',
    lightIntensity: 9,
    lightRadius: 7,
    impactFlash: 0.08,
    impactShake: 0.18,
    shakeDuration: 0.25,
    colorFlash: '#bdeeff'
  },

  // Water Shield: the sandbox's settings, as they are there.
  shield: {
    /* --- the cast --- */
    range: 0.0, // a self cast: nothing is aimed
    minRange: 0.0,
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast3',

    /*
     * --- the effect ---
     * "流水·水流护盾", played from its own prefab, materials, textures and
     * meshes in the local kfang-fx library (dev server only; see
     * vite.config.js). Reference-only assets: nothing is copied into the repo.
     */
    playbackSpeed: 1.0, // 1 = Unity's own timing: the dome stands for ten seconds
    scale: 0.5, // 1 = the prefab's own 8 m dome; 0.5 puts its top just over the character's head
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0, // as Tide Rune (same pack); 0 = off
    groundHeight: 0.02,
    holdUntil: 9.5, // prefab seconds the dome counts as up (its mesh layers live 10 s)

    /* --- light, flash & shake --- */
    lightColor: '#58c4ff',
    lightIntensity: 10,
    lightRadius: 8,
    lightHeight: 1.0,
    formFlash: 0.08,
    formShake: 0.15,
    shakeDuration: 0.3,
    colorFlash: '#a8e4ff'
  },

  // Torrent Beam: the sandbox's settings, as they are there.
  torrent: {
    /* --- the cast --- */
    range: 24.0,
    minRange: 2.0,
    speed: 30.0, // not used (the beam is drawn whole); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast1',

    /* --- where it leaves the hand --- */
    handHeight: 1.3,
    handForward: 0.6,
    handSide: 0.0,

    /*
     * --- the effect ---
     * "流水·水流光束", played from its own prefab, materials, textures and
     * meshes in the local kfang-fx library (dev server only; see
     * vite.config.js). Reference-only assets: nothing is copied into the repo.
     */
    playbackSpeed: 1.0, // 1 = Unity's own timing: three seconds of charge, then the beam
    scale: 1.0,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0, // as Tide Rune (same pack); 0 = off
    beamTime: 2.8, // prefab seconds the beam counts as firing (its layers live 3 s)

    /* --- light, flash & shake --- */
    lightColor: '#5ab8ff',
    lightIntensity: 12,
    lightRadius: 9,
    chargeLight: 0.35, // share of the light while it charges
    fireFlash: 0.12,
    fireShake: 0.3,
    shakeDuration: 0.4,
    colorFlash: '#a8e4ff'
  },

  // Necro Vortex: the sandbox's settings, as they are there.
  vortex: {
    /* --- the cast --- */
    range: 20.0, // maximum cast distance, metres
    minRange: 0.0,
    zoneRadius: 3.0, // the vortex's outer edge, metres; the prefab's own is 4.5
    speed: 30.0, // not used by the effect (nothing travels); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast2',

    /*
     * --- the effect ---
     * "死灵·漩涡", played from its own prefab, materials, textures and
     * meshes in the local kfang-fx library (dev server only; see
     * vite.config.js). Reference-only assets: nothing is copied into the repo.
     */
    playbackSpeed: 1.0, // 1 = Unity's own timing: the vortex opens a tenth of a second after the cast and holds for eight
    intensity: 1.0, // brightness of every layer
    softParticles: 1.0, // scales soft fading of camera-facing layers; 0 = off
    colorClip: 16.0, // per-channel ceiling per layer, as Unity's 8-bit target has; 0 = off
    groundHeight: 0.02, // lift off the floor, metres

    /* --- light, flash & shake --- */
    lightColor: '#3fe0c8',
    lightIntensity: 6,
    lightRadius: 8,
    lightHeight: 1.0, // metres
    impactFlash: 0.06,
    impactShake: 0.18,
    shakeDuration: 0.4,
    colorFlash: '#b8fff0'
  },

  // Deathfrost Rune: the sandbox's settings, as they are there.
  frostrune: {
    /* --- the cast --- */
    range: 20.0, // maximum cast distance, metres
    minRange: 0.0,
    zoneRadius: 2.66, // the frozen circle's radius, metres; 2.66 is the prefab's own size
    speed: 30.0, // not used by the effect (nothing travels); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast2',

    /*
     * --- the effect ---
     * "死亡寒冰·符文增益区域", played from its own prefab, materials,
     * textures and meshes in the local kfang-fx library (dev server only; see
     * vite.config.js). Reference-only assets: nothing is copied into the repo.
     */
    playbackSpeed: 1.0, // 1 = Unity's own timing: the runes burst 1.05 s after the cast
    impactTime: 0.5, // seconds the burst counts as the impact phase
    intensity: 1.0, // brightness of every layer
    softParticles: 1.0, // scales soft fading of camera-facing layers; 0 = off
    colorClip: 16.0, // per-channel ceiling per layer, as Unity's 8-bit target has; 0 = off
    groundHeight: 0.02, // lift off the floor, metres

    /* --- light, flash & shake --- */
    lightColor: '#bfe6ff',
    lightIntensity: 9,
    lightRadius: 7,
    lightHeight: 1.0, // metres
    chargeLight: 0.25, // share of the light while the runes are written
    impactFlash: 0.12,
    impactShake: 0.3,
    shakeDuration: 0.35,
    colorFlash: '#e6f6ff'
  },

  // The sandbox's five skill rows (thunder, water, poison, fire, frost) and its sounds: their settings, as they are there.
  shatter: {
    /* --- the cast --- */
    range: 0.0, // a self cast: nothing is aimed
    minRange: 0.0,
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 0.8,
    castAnim: 'cast3',

    /*
     * --- the effect ---
     * "雷暴·护盾破碎", played from its own prefab, materials, textures and
     * meshes in the local kfang-fx library (dev server only; see
     * vite.config.js). Reference-only assets: nothing is copied into the repo.
     */
    playbackSpeed: 1.0, // 1 = Unity's own timing: it breaks a tenth of a second after the cast
    scale: 1.0, // 1 = the prefab's own 3 m bubble
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0, // as Storm Sigil; 0 = off
    groundHeight: 0.0,
    impactTime: 0.4, // seconds after the break that count as the impact (light, shake)

    /* --- light, flash & shake --- */
    lightColor: '#4aa8ff',
    lightIntensity: 12,
    lightRadius: 8,
    lightHeight: 1.4, // the bubble's centre
    breakFlash: 0.12,
    breakShake: 0.35,
    shakeDuration: 0.3,
    colorFlash: '#bfe2ff'
  },
  voltring: {
    /* --- the cast: 雷暴·环形电弹, a self cast round the caster (the thunder row, R) --- */
    range: 0.0, // a self cast: nothing is aimed
    minRange: 0.0,
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast3',

    /*
     * --- the effect ---
     * Played from its own prefab in the local kfang-fx library (dev server
     * only). The ring tightens for 1.3 s, collapses, and fires its bolts.
     */
    playbackSpeed: 1.0,
    scale: 0.5, // 1 = the prefab's own size: a 2 m ring whose bolts fly about 12 m
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0, // as Storm Sigil; 0 = off
    groundHeight: 1.0, // the flat ring at waist height, so the bolts fly out at the body
    impactTime: 0.4,

    /* --- light, flash & shake --- */
    lightColor: '#5fb4ff',
    lightIntensity: 14,
    lightRadius: 10,
    lightHeight: 1.2,
    chargeLight: 0.6,
    impactLight: 1.8,
    impactFlash: 0.16,
    impactShake: 0.4,
    shakeDuration: 0.3,
    colorFlash: '#d6ecff'
  },
  shockrift: {
    /* --- the cast: 雷暴·地面电裂, the floor cracks open with current (the thunder row, D) --- */
    range: 20.0, // maximum cast distance, metres
    minRange: 0.0,
    zoneRadius: 2.5, // the scorch's edge, metres; the prefab's own is 2.0
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast2',

    /*
     * --- the effect ---
     * Played from its own prefab in the local kfang-fx library (dev server
     * only). It strikes on the cast; the cracks glow for about two seconds
     * (the prefab's thrown rocks are left out at the user's request).
     */
    playbackSpeed: 1.0,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0, // as Storm Sigil; 0 = off
    groundHeight: 0.02,
    impactTime: 0.3,

    /* --- light, flash & shake --- */
    lightColor: '#7fb6ff',
    lightIntensity: 10,
    lightRadius: 8,
    lightHeight: 1.0,
    chargeLight: 1.0,
    impactLight: 1.4,
    impactFlash: 0.1,
    impactShake: 0.45,
    shakeDuration: 0.35,
    colorFlash: '#dbe9ff'
  },
  stormfield: {
    /* --- the cast: 雷暴·落雷领域, a storm over a patch of floor (the thunder row, F) --- */
    range: 20.0, // maximum cast distance, metres
    minRange: 0.0,
    zoneRadius: 4.0, // the storm's outer ring, metres; the prefab's own is 4.5
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast2',

    /*
     * --- the effect ---
     * Played from its own prefab in the local kfang-fx library (dev server
     * only). The storm holds for about six seconds; lightning strikes inside
     * it three times a second.
     */
    playbackSpeed: 1.0,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0, // as Storm Sigil; 0 = off
    groundHeight: 0.02,
    impactTime: 0.3,

    /* --- light, flash & shake --- */
    lightColor: '#7fb6ff',
    lightIntensity: 10,
    lightRadius: 10,
    lightHeight: 1.5,
    chargeLight: 1.0,
    impactLight: 1.2,
    impactFlash: 0.08,
    impactShake: 0.2,
    shakeDuration: 0.3,
    colorFlash: '#dbe9ff'
  },
  venombubble: {
    /* --- the cast: 剧毒·毒泡爆炸, a far cast: the orb rises over its pool and bursts at 2 s --- */
    range: 20.0,
    minRange: 0.0,
    zoneRadius: 3.0, // the swirling pool, metres; the prefab's own is 3.4
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast2',
    playbackSpeed: 1.0,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    groundHeight: 0.02,
    impactTime: 1.0,
    lightColor: '#9dff4a',
    lightIntensity: 12,
    lightRadius: 10,
    lightHeight: 1.5,
    chargeLight: 0.5,
    impactLight: 1.6,
    impactFlash: 0.12,
    impactShake: 0.4,
    shakeDuration: 0.4,
    colorFlash: '#e2ffb8'
  },
  venomnova: {
    /* --- the cast: 剧毒·自身爆发, a self cast: the glow gathers, the burst at 0.8 s --- */
    range: 0.0, // a self cast: nothing is aimed
    minRange: 0.0,
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast3',
    playbackSpeed: 1.0,
    scale: 0.5, // 1 = the prefab's own size: a burst 5 m in radius
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    groundHeight: 0.02,
    impactTime: 0.8,
    lightColor: '#9dff4a',
    lightIntensity: 12,
    lightRadius: 9,
    lightHeight: 1.2,
    chargeLight: 0.6,
    impactLight: 1.8,
    impactFlash: 0.14,
    impactShake: 0.4,
    shakeDuration: 0.3,
    colorFlash: '#e2ffb8'
  },
  venomdarts: {
    /* --- the cast: 剧毒·飞弹攻击, a line cast from the hand: three darts that strike at 0.4 s --- */
    range: 7.8, // the darts land 13 prefab units ahead, times `scale`: the aim only turns them
    minRange: 1.0,
    speed: 30.0, // not used (the darts fly by themselves); the shared systems expect it
    cooldown: 0.6,
    castAnim: 'cast1',
    handHeight: 1.3,
    handForward: 0.6,
    handSide: 0.0,
    playbackSpeed: 1.0,
    scale: 0.6,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    impactTime: 0.5,
    lightColor: '#9dff4a',
    lightIntensity: 10,
    lightRadius: 8,
    lightHeight: 1.3,
    lightAhead: 7.0, // the light sits on the strike
    chargeLight: 0.4,
    impactLight: 1.4,
    impactFlash: 0.08,
    impactShake: 0.25,
    shakeDuration: 0.25,
    colorFlash: '#e2ffb8'
  },
  venomburst: {
    /* --- the cast: 剧毒·地面爆发, a far cast: venom erupts from the ground at once --- */
    range: 20.0,
    minRange: 0.0,
    zoneRadius: 2.5, // the splash, metres; the prefab's own is 2
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 0.8,
    castAnim: 'cast2',
    playbackSpeed: 1.0,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    groundHeight: 0.02,
    impactTime: 0.6,
    lightColor: '#9dff4a',
    lightIntensity: 12,
    lightRadius: 9,
    lightHeight: 1.2,
    chargeLight: 0.0,
    impactLight: 1.6,
    impactFlash: 0.12,
    impactShake: 0.4,
    shakeDuration: 0.3,
    colorFlash: '#e2ffb8'
  },
  venomray: {
    /* --- the cast: 剧毒·射线光束, a line cast from the hand: 1.9 s of gathering, then the beam --- */
    range: 12.0, // the beam is 20 prefab units long, times `scale`: the aim only turns it
    minRange: 2.0,
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast1',
    handHeight: 1.3,
    handForward: 0.6,
    handSide: 0.0,
    playbackSpeed: 1.0,
    scale: 0.6,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    impactTime: 2.5, // how long the beam counts as firing
    lightColor: '#9dff4a',
    lightIntensity: 12,
    lightRadius: 10,
    lightHeight: 1.3,
    lightAhead: 2.0,
    chargeLight: 0.5,
    impactLight: 1.2,
    impactFlash: 0.1,
    impactShake: 0.3,
    shakeDuration: 0.4,
    colorFlash: '#e2ffb8'
  },
  icelance: {
    /* --- the cast: 冰霜·寒冰弹道, a lance of ice (the pack has no muzzle or hit) --- */
    range: 22.0,
    minRange: 2.0,
    speed: 20.0, // the lance's flight speed, metres per second
    cooldown: 0.45,
    castAnim: 'cast1',
    handHeight: 1.3,
    handForward: 0.6,
    handSide: 0.18,
    endHeight: 1.0, // where it lands, metres off the floor
    playbackSpeed: 1.0,
    scale: 0.4,
    hitScale: 0.8, // the break where it lands (冰霜·命中特效 + 流水·命中特效), drawn larger than the lance
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    impactTime: 0.2,
    fadeTime: 2.5, // prefab seconds for the frost it trails to clear after it lands
    lightColor: '#9fdcff',
    lightIntensity: 9,
    lightRadius: 7,
    impactFlash: 0.08,
    impactShake: 0.18,
    shakeDuration: 0.25,
    colorFlash: '#e2f6ff'
  },
  frostorb: {
    /* --- the cast: 冰霜·冰球爆炸, a far cast --- */
    range: 20.0,
    minRange: 0.0,
    zoneRadius: 2.2, // the shards' ring, metres; the orb hangs 1.05 × this above the floor
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 0.8,
    castAnim: 'cast2',
    playbackSpeed: 1.0, // the orb forms 1.5 s after the cast and bursts at 6.5 s
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    groundHeight: 0.02,
    impactTime: 0.45,
    lightColor: '#a8dcff',
    lightIntensity: 12,
    lightRadius: 9,
    lightHeight: 1.0,
    chargeLight: 0.3,
    impactLight: 1.4,
    impactFlash: 0.12,
    impactShake: 0.35,
    shakeDuration: 0.35,
    colorFlash: '#dff4ff'
  },
  icenova: {
    /* --- the cast: 冰霜·寒冰新星, a self cast round the caster's feet --- */
    range: 0.0, // a self cast: nothing is aimed
    minRange: 0.0,
    speed: 30.0,
    cooldown: 0.8,
    castAnim: 'cast3',
    playbackSpeed: 1.0,
    scale: 0.6, // 1 = the prefab's own size
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    groundHeight: 0.02,
    impactTime: 0.4,
    lightColor: '#a8dcff',
    lightIntensity: 14,
    lightRadius: 10,
    lightHeight: 0.8,
    chargeLight: 0.6,
    impactLight: 1.6,
    impactFlash: 0.14,
    impactShake: 0.45,
    shakeDuration: 0.35,
    colorFlash: '#dff4ff'
  },
  iceshield: {
    /* --- the cast: 冰霜·寒冰护盾, a self cast that stays on the caster --- */
    range: 0.0,
    minRange: 0.0,
    speed: 30.0,
    cooldown: 1.0,
    castAnim: 'cast3',
    playbackSpeed: 1.0,
    scale: 0.5,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    groundHeight: 0.02,
    impactTime: 9.0, // the wall holds from the beat (0.5 s) to 9.5 s, then melts
    lightColor: '#9fd8ff',
    lightIntensity: 10,
    lightRadius: 8,
    lightHeight: 1.0,
    chargeLight: 0.5,
    impactLight: 0.8,
    impactFlash: 0.08,
    impactShake: 0.15,
    shakeDuration: 0.3,
    colorFlash: '#dff4ff'
  },
  icebeam: {
    /* --- the cast: 冰霜·寒冰光束, a line cast from the hand --- */
    range: 24.0,
    minRange: 2.0,
    speed: 30.0,
    cooldown: 1.0,
    castAnim: 'cast1',
    handHeight: 1.3,
    handForward: 0.6,
    handSide: 0.0,
    playbackSpeed: 1.0, // the beam fires 3 s after the cast, as in the prefab
    scale: 1.0, // the beam is as long as the prefab draws it; the aim sets its direction
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    impactTime: 2.8, // how long the beam counts as firing
    lightColor: '#8fd0ff',
    lightIntensity: 12,
    lightRadius: 9,
    lightHeight: 1.3,
    lightAhead: 1.5,
    chargeLight: 0.35,
    impactLight: 1.2,
    impactFlash: 0.12,
    impactShake: 0.3,
    shakeDuration: 0.4,
    colorFlash: '#dff4ff'
  },
  frozenground: {
    /* --- the cast: 冰霜·冰封地面, a far cast that freezes the floor at once --- */
    range: 20.0,
    minRange: 0.0,
    zoneRadius: 3.0,
    speed: 30.0,
    cooldown: 0.8,
    castAnim: 'cast2',
    playbackSpeed: 1.0,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    groundHeight: 0.02,
    impactTime: 0.3,
    lightColor: '#a8dcff',
    lightIntensity: 10,
    lightRadius: 9,
    lightHeight: 0.8,
    chargeLight: 1.0,
    impactLight: 1.2,
    impactFlash: 0.1,
    impactShake: 0.25,
    shakeDuration: 0.3,
    colorFlash: '#dff4ff'
  },
  iceslash: {
    /* --- the cast: 冰霜·寒冰斩击, a line cast cut just in front of the caster --- */
    range: 8.0, // only the direction counts: the slash is cut where the caster stands
    minRange: 0.0,
    speed: 30.0,
    cooldown: 0.4,
    castAnim: 'cast1',
    forward: 0.6, // how far ahead of the caster the slash is centred, metres
    playbackSpeed: 1.0,
    scale: 0.5,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    groundHeight: 1.0, // the cut's height off the floor, metres
    impactTime: 0.25,
    lightColor: '#a8dcff',
    lightIntensity: 10,
    lightRadius: 7,
    lightHeight: 1.0,
    lightAhead: 0.6,
    chargeLight: 1.0,
    impactLight: 1.2,
    impactFlash: 0.08,
    impactShake: 0.25,
    shakeDuration: 0.2,
    colorFlash: '#e2f6ff'
  },
  icerune: {
    /* --- the cast: 冰霜·符文爆炸, a far cast: an ice rune charges, then bursts --- */
    range: 20.0,
    minRange: 0.0,
    zoneRadius: 3.0, // the rune's edge sits here
    speed: 30.0,
    cooldown: 0.6,
    castAnim: 'cast2',
    playbackSpeed: 1.0, // the rune bursts 3 s after the cast
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    groundHeight: 0.02,
    impactTime: 0.45,
    lightColor: '#a8dcff',
    lightIntensity: 14,
    lightRadius: 10,
    lightHeight: 0.8,
    chargeLight: 0.3,
    impactLight: 1.6,
    impactFlash: 0.14,
    impactShake: 0.4,
    shakeDuration: 0.35,
    colorFlash: '#dff4ff'
  },
  emberbolt: {
    /* --- the cast: 红焰·小型火球弹道, thrown with the muzzle flash, bursting with the cone hit --- */
    range: 22.0,
    minRange: 2.0,
    speed: 16.0, // flight speed, metres per second
    cooldown: 0.45,
    castAnim: 'cast1',
    handHeight: 1.3,
    handForward: 0.6,
    handSide: 0.18,
    endHeight: 1.0, // where it lands, metres off the floor
    playbackSpeed: 1.0,
    scale: 0.8,
    hitScale: 1.2, // the hit where it lands, drawn larger than the bullet
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    impactTime: 0.2,
    fadeTime: 1.5, // prefab seconds for what it trails to clear after it lands
    tailSpeed: 3.0, // once it lands, what it trailed plays out this many times faster (1 = as authored)
    lightColor: '#ff8a3c',
    lightIntensity: 10,
    lightRadius: 7,
    impactFlash: 0.1,
    impactShake: 0.25,
    shakeDuration: 0.25,
    colorFlash: '#ffd2a0'
  },
  conehit: {
    /* --- the cast: 红焰·弹道锥形命中, the cone hit at the aimed point --- */
    range: 18.0,
    minRange: 1.0,
    zoneRadius: 0.8, // only the aim marker
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 0.3,
    castAnim: 'cast1',
    playbackSpeed: 1.0,
    scale: 2.0,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    groundHeight: 1.0, // the hit's height off the floor, metres
    impactTime: 0.15,
    lightColor: '#ff8a3c',
    lightIntensity: 10,
    lightRadius: 7,
    lightHeight: 1.0,
    chargeLight: 1.0,
    impactLight: 1.3,
    impactFlash: 0.1,
    impactShake: 0.25,
    shakeDuration: 0.25,
    colorFlash: '#ffd2a0'
  },
  firehand: {
    /* --- the cast: 红焰·施法手部附着, a self cast: fire held in the casting hand --- */
    range: 8.0,
    minRange: 0.0,
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast2',
    handHeight: 1.3,
    handForward: 0.6,
    handSide: 0.0,
    playbackSpeed: 1.0,
    scale: 0.5,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    impactTime: 4.0, // how long it counts as held (the prefab lasts 5 s)
    lightColor: '#ff8a3c',
    lightIntensity: 8,
    lightRadius: 6,
    lightHeight: 1.3,
    chargeLight: 1.0,
    impactLight: 1.0,
    impactFlash: 0.04,
    impactShake: 0.05,
    shakeDuration: 0.2,
    colorFlash: '#ffd2a0'
  },
  fireorbs: {
    /* --- the cast: 红焰·法球爆炸, a far cast: five orbs burst from 4 s, the ground at 5.5 s --- */
    range: 20.0,
    minRange: 0.0,
    zoneRadius: 3.0, // the pentagon, metres
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast2',
    playbackSpeed: 1.0,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    groundHeight: 0.02,
    impactTime: 0.3,
    lightColor: '#ff8a3c',
    lightIntensity: 14,
    lightRadius: 10,
    lightHeight: 1.0,
    chargeLight: 0.4,
    impactLight: 1.4,
    impactFlash: 0.12,
    impactShake: 0.35,
    shakeDuration: 0.35,
    colorFlash: '#ffd2a0'
  },
  firebeam: {
    /* --- the cast: 红焰·大型光束, a line cast from the hand --- */
    range: 24.0,
    minRange: 2.0,
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast1',
    handHeight: 1.3,
    handForward: 0.6,
    handSide: 0.0,
    playbackSpeed: 1.0,
    scale: 0.6, // the beam is as long as the prefab draws it, times this
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    impactTime: 3.0, // how long the beam counts as firing
    lightColor: '#ff8a3c',
    lightIntensity: 14,
    lightRadius: 10,
    lightHeight: 1.3,
    lightAhead: 2.0,
    chargeLight: 0.5,
    impactLight: 1.2,
    impactFlash: 0.12,
    impactShake: 0.3,
    shakeDuration: 0.4,
    colorFlash: '#ffd2a0'
  },
  fireslam: {
    /* --- the cast: 红焰·蓄力重击, a 2.5 s charge, then the strike just ahead of the caster --- */
    range: 8.0, // only the direction counts
    minRange: 0.0,
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast2',
    forward: 1.5, // metres ahead of the caster
    playbackSpeed: 1.0,
    scale: 0.6,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    groundHeight: 0.02,
    impactTime: 0.4,
    lightColor: '#ff8a3c',
    lightIntensity: 14,
    lightRadius: 10,
    lightHeight: 1.0,
    lightAhead: 1.5,
    chargeLight: 0.4,
    impactLight: 1.6,
    impactFlash: 0.15,
    impactShake: 0.6,
    shakeDuration: 0.45,
    colorFlash: '#ffd2a0'
  },
  flamethrower: {
    /* --- the cast: 红焰·蓄力喷火, a line cast from the hand; the jet turns to a beam at 2.5 s --- */
    range: 16.0,
    minRange: 1.0,
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast1',
    handHeight: 1.3,
    handForward: 0.6,
    handSide: 0.0,
    playbackSpeed: 1.0,
    scale: 0.6,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    impactTime: 2.5, // the jet counts as the impact until the beam
    lightColor: '#ff8a3c',
    lightIntensity: 12,
    lightRadius: 9,
    lightHeight: 1.3,
    lightAhead: 2.0,
    chargeLight: 1.0,
    impactLight: 1.0,
    impactFlash: 0.06,
    impactShake: 0.15,
    shakeDuration: 0.3,
    colorFlash: '#ffd2a0'
  },
  firerune: {
    /* --- the cast: 红焰·符文范围伤害, a far cast: the rune glows, the pillar rises at 2 s --- */
    range: 20.0,
    minRange: 0.0,
    zoneRadius: 2.5, // the rune circle, metres
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast2',
    playbackSpeed: 1.0,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    groundHeight: 0.02,
    impactTime: 1.5,
    lightColor: '#ff8a3c',
    lightIntensity: 14,
    lightRadius: 10,
    lightHeight: 1.0,
    chargeLight: 0.4,
    impactLight: 1.5,
    impactFlash: 0.12,
    impactShake: 0.4,
    shakeDuration: 0.4,
    colorFlash: '#ffd2a0'
  },
  fissure: {
    /* --- the cast: 红焰·锥形裂地, a cone of molten spikes along the floor ahead of the caster --- */
    range: 10.0, // only the direction counts
    minRange: 0.0,
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 0.8,
    castAnim: 'cast2',
    forward: 0.5, // metres ahead of the caster where the cone starts
    playbackSpeed: 1.0,
    scale: 0.5,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    groundHeight: 0.02,
    impactTime: 0.3,
    lightColor: '#ff8a3c',
    lightIntensity: 12,
    lightRadius: 10,
    lightHeight: 1.0,
    lightAhead: 3.0,
    chargeLight: 1.0,
    impactLight: 1.3,
    impactFlash: 0.1,
    impactShake: 0.45,
    shakeDuration: 0.35,
    colorFlash: '#ffd2a0'
  },
  fireportal: {
    /* --- the cast: 红焰·传送门, a ring of fire opening a few metres ahead of the caster --- */
    range: 10.0, // only the direction counts
    minRange: 0.0,
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast2',
    forward: 3.0, // metres ahead of the caster
    playbackSpeed: 1.0,
    scale: 0.6,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0,
    groundHeight: 0.02,
    impactTime: 3.0, // how long the portal counts as open
    lightColor: '#ff8a3c',
    lightIntensity: 12,
    lightRadius: 9,
    lightHeight: 1.5,
    lightAhead: 3.0,
    chargeLight: 0.5,
    impactLight: 1.2,
    impactFlash: 0.1,
    impactShake: 0.3,
    shakeDuration: 0.35,
    colorFlash: '#ffd2a0'
  },
  audio: {
    volume: 0.8, // master
    muted: false,
    refDistance: 8, // metres within which a sound plays at full volume
    rolloff: 1.0, // how fast it falls off beyond that
    skills: {} // per-ability volume, by element; 1 when not set
  },

  // Flame Cone and Icicle Rain: the sandbox's settings for its two prefab abilities, as they are there.
  /**
   * ICICLE RAIN — a ground zone: icicles rain into the circle for a few
   * seconds, each landing in a flash of frost, and the ground ices over.
   *
   * The original prefab played by src/unityfx (see abilities/IcicleAbility.js).
   */
  icicle: {
    /* --- the cast --- */
    range: 20.0, // maximum cast distance, metres
    minRange: 0.0,
    zoneRadius: 3.5, // where the icicles land: 3.5 is the prefab's own size
    speed: 30.0, // not used by the effect (nothing travels); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast2',

    /*
     * --- the effect ---
     * "冰霜·冰锥雨", played from its own prefab, materials, textures and
     * meshes in the local kfang-fx library (dev server only; see
     * vite.config.js). Reference-only assets: nothing is copied into the repo.
     */
    playbackSpeed: 1.0, // 1 = Unity's own timing: the first icicles land a quarter second after the cast
    rainTime: 8.0, // seconds it rains (prefab time); the prefab drops icicles for at most 8
    intensity: 1.0, // brightness of every layer
    softParticles: 1.0, // scales soft fading of camera-facing layers; 0 = off
    colorClip: 16.0, // per-channel ceiling per layer, as Unity's 8-bit target has; 0 = off
    groundHeight: 0.02, // lift off the floor, metres

    /* --- light, flash & shake --- */
    lightColor: '#9edcff',
    lightIntensity: 10,
    lightRadius: 9,
    lightHeight: 1.2, // metres
    chargeLight: 0.4, // share of the light while the first icicles fall
    impactFlash: 0.08,
    impactShake: 0.25,
    shakeDuration: 0.3,
    colorFlash: '#d6f2ff'
  },

  /**
   * FLAME CONE — a line cast: a cone of fire blows out from the caster's feet
   * along the aim and leaves a scorched wedge of embers on the ground.
   *
   * The original prefab played by src/unityfx (see abilities/FlameConeAbility.js).
   * The cone is as long as the prefab draws it; the aim only sets direction.
   */
  cone: {
    /* --- the cast --- */
    range: 14.0,
    minRange: 1.0,
    speed: 30.0, // not used (the cone is drawn whole); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast1',
    apexForward: 0.4, // metres in front of the caster where the cone starts

    /*
     * --- the effect ---
     * "红焰·锥形爆炸", played from its own prefab, materials, textures and
     * meshes in the local kfang-fx library (dev server only; see
     * vite.config.js). Reference-only assets: nothing is copied into the repo.
     */
    playbackSpeed: 1.0, // 1 = Unity's own timing: the blast lands a tenth of a second in
    scale: 1.0, // 1 = the prefab's own size
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0, // as Tide Rune (same pack); 0 = off
    groundHeight: 0.0,
    blastTime: 0.6, // prefab seconds the blast counts as burning (the cone flash lives 0.6 s)

    /* --- light, flash & shake --- */
    lightColor: '#ff7a2e',
    lightIntensity: 14,
    lightRadius: 10,
    lightHeight: 1.0,
    lightAhead: 3.0, // metres along the cone (times scale)
    igniteLight: 0.5, // share of the light before the blast lands
    blastFlash: 0.12,
    blastShake: 0.35,
    shakeDuration: 0.35,
    colorFlash: '#ffb27a'
  },

  mythicchest: {
    /* --- the cast: 宝箱开启·神话耀紫, an open treasure chest glowing violet (the loot row, Shift+9) --- */
    range: 14.0, // maximum cast distance, metres
    minRange: 1.5, // not on the caster's toes
    zoneRadius: 1.5, // only the aim marker: the wisps reach about this far at scale 0.6
    speed: 30.0, // not used (nothing travels); the shared systems expect it
    cooldown: 1.0,
    castAnim: 'cast2',

    /*
     * --- the effect ---
     * Played from its own prefab in the local kfang-fx library (dev server
     * only): the chest and coins (the pack's PBR graph) in an aura that loops
     * for ever. The chest is set down facing the caster and glows for
     * `impactTime` prefab seconds; then the aura fades and the chest sinks
     * into the floor over `fadeOut`.
     */
    playbackSpeed: 1.0,
    intensity: 1.0,
    softParticles: 1.0,
    colorClip: 16.0, // as Storm Sigil; 0 = off
    groundHeight: 0.0,
    scale: 0.6, // the pack's chest is 1.6 m wide: about 1 m beside the character
    impactTime: 6.0, // how long it glows (prefab s)
    fadeOut: 1.2, // then fades and sinks (prefab s)

    /* --- light, flash & shake --- */
    lightColor: '#c06cff',
    lightIntensity: 9,
    lightRadius: 7,
    lightHeight: 1.2,
    chargeLight: 1.0,
    impactLight: 1.3,
    impactFlash: 0.12,
    impactShake: 0.12,
    shakeDuration: 0.3,
    colorFlash: '#ead2ff'
  }
};

/**
 * How an ability is aimed.
 *
 * `LINE` is the skillshot the sandbox started with: an arrow swung about the
 * caster, cast along its length. `ZONE` is the **far cast** — a circle with a
 * thick boundary dropped at the cursor, which answers the only question a
 * ground-targeted AoE has to answer before you commit: how much space is this
 * going to take. Both resolve to the same `cast(origin, direction, distance)`
 * event, so an ability never has to care which one aimed it; a zone ability
 * simply reads its target as `pointAt(1)` and works outward from there.
 */
export const CastShape = Object.freeze({
  LINE: 'line',
  ZONE: 'zone'
});

/**
 * Ability ids, in slot order.
 *
 * `AbilityManager`, the HUD, the aim controller and the editor all key off this
 * array, and the index is the slot the keyboard binds to — adding a third
 * ability is a new file, an entry here and a settings block above.
 */
export const ELEMENTS = ['ice', 'thunder', 'meteor', 'beam', 'snare', 'glacier'];

/**
 * Registry metadata: how an ability is presented, and how it is aimed.
 *
 * `key` must match `InputManager`. `cast` is read by `AimController` to pick
 * between the arrow and the circle; omit it and the ability is a line cast.
 */
export const ELEMENT_META = {
  ice: { label: 'Frost Lance', accent: '#5fd0ff', key: 'Q', hint: 'Frost Lance' },
  thunder: { label: 'Storm Lance', accent: '#7fb4ff', key: 'E', hint: 'Storm Lance' },
  meteor: { label: 'Cinder Fall', accent: '#ff8a3c', key: 'R', hint: 'Cinder Fall' },
  beam: { label: 'Nova Beam', accent: '#7ff0ff', key: 'F', hint: 'Nova Beam' },
  snare: {
    label: 'Voltaic Snare',
    accent: '#a98bff',
    key: 'V',
    hint: 'Voltaic Snare',
    cast: CastShape.ZONE
  },
  glacier: {
    label: 'Glacial Crown',
    accent: '#8ee8ff',
    key: 'X',
    hint: 'Glacial Crown',
    cast: CastShape.ZONE
  }
};

/** How the given ability is aimed. Line unless its metadata says otherwise. */
export function castShapeOf(element) {
  return ELEMENT_META[element]?.cast ?? CastShape.LINE;
}

/** The footprint a far cast will cover, metres. 0 for a line cast. */
export function zoneRadiusOf(element) {
  return castShapeOf(element) === CastShape.ZONE ? (settings[element]?.zoneRadius ?? 0) : 0;
}

/** Immutable snapshot used by "Reset to defaults" and the preset system. */
export const DEFAULT_SETTINGS = structuredClone(settings);

/**
 * Deep-merge a plain object into `settings` in place.
 * Existing object identity is preserved so every live binding keeps working.
 */
export function applySettings(patch, target = settings) {
  for (const key of Object.keys(patch)) {
    const value = patch[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      if (target[key] && typeof target[key] === 'object') applySettings(value, target[key]);
    } else if (key in target) {
      target[key] = value;
    }
  }
  return target;
}

/** Restore every value to the shipped defaults (in place). */
export function resetSettings() {
  applySettings(structuredClone(DEFAULT_SETTINGS));
}

/** Serialisable clone of the current state. */
export function snapshotSettings() {
  return structuredClone(settings);
}
